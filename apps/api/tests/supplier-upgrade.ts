import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { runner } from 'node-pg-migrate';
import { migrationStatus, migrationsDirectory, runMigrations } from '../scripts/migrations.js';
import { expectedMigrations } from '../src/generated/migrations.js';
import { supplierTransition } from '../src/config/fulfillment-transition.mjs';
import { bpLayout } from '../src/fulfillment/layout.js';
import { strictDatabaseFixture } from './etsy-fixture.js';
import { exportClaims } from '../src/fulfillment/repository.js';

export async function supplierUpgrade(t: TestContext) {
  const { client, database } = await strictDatabaseFixture(t);
  const seven = expectedMigrations.slice(0,7);
  const directory = await mkdtemp(join(tmpdir(),'bp-seven-'));
  t.after(() => rm(directory,{recursive:true}));
  for (const name of seven) {
    const file = `${name}.mjs`;
    await copyFile(join(migrationsDirectory,file),join(directory,file));
  }
  const applied = await runner({ dbClient: client, dir: directory, direction: 'up', count: 6,
    migrationsTable: 'foundation_migrations', schema: 'public', verbose: false });
  assert.equal(applied.at(-1)?.name, '1796860800000-burgerprints-fulfillment');
  const w = randomUUID(), owner = randomUUID(), batch = randomUUID(), operation = randomUUID(), output = randomUUID();
  await client.query(`SET search_path = app_private, public;
    BEGIN;
    INSERT INTO profiles(user_id,display_name) VALUES ('${owner}','Owner');
    INSERT INTO workspaces(id,bootstrap_request_id,bootstrap_fingerprint,display_name)
      VALUES ('${w}',gen_random_uuid(),repeat('a',64),'Synthetic');
    INSERT INTO memberships(workspace_id,user_id,role_code,status) VALUES ('${w}','${owner}','owner','active');
    INSERT INTO bp_assignments VALUES ('${w}',8,true,9);
    INSERT INTO bp_drafts VALUES ('${w}',gen_random_uuid(),8,4,'{"edit":"Đơn"}');
    INSERT INTO bp_batches(workspace_id,id,draft_id,shop_id,actor_id,confirmation_key,draft_revision,summary,rows,csv)
      SELECT workspace_id,'${batch}',id,8,'${owner}',gen_random_uuid(),4,'{}','[]','original' FROM bp_drafts;
    COMMIT`);
  const legacy = (id:string) => client.query('INSERT INTO app_private.bp_export_memberships(workspace_id,shop_id,transaction_id,receipt_id,batch_id) VALUES($1,$2,$3,$4,$5)',[w,8,id,1,batch]);
  await legacy('9007199254740993');
  const baseline = async () => (await client.query(`SELECT a.revision,d.document,d.revision AS draft_revision,b.id,sha256(b.csv) AS hash,
    m.workspace_id,m.shop_id,m.transaction_id,m.receipt_id,m.batch_id FROM bp_assignments a JOIN bp_drafts d USING(workspace_id)
    JOIN bp_batches b ON b.workspace_id=d.workspace_id AND b.draft_id=d.id
    JOIN bp_export_memberships m ON m.workspace_id=b.workspace_id AND m.batch_id=b.id ORDER BY transaction_id`)).rows;
  const before = await baseline();
  assert.equal(before.length,1);
  const previous = expectedMigrations.slice(0,6);
  assert.deepEqual(await migrationStatus(database,directory), { initialized:true, ordered:true, unexpected:[],
    applied:previous, pending:[supplierTransition.migration.name] });
  const report = await runMigrations(database,{directory,expectedBefore:previous});
  assert.equal(report.result,'success');
  assert.equal(report.database_outcome,'committed');
  assert.equal(report.manifest_digest,supplierTransition.targetDigest);
  assert.deepEqual(report.before,previous);
  assert.deepEqual(report.attempted,[{...supplierTransition.migration,outcome:'applied_committed'}]);
  assert.deepEqual(report.after,seven);
  assert.deepEqual(await migrationStatus(database,directory), { initialized:true, ordered:true, unexpected:[],
    applied:seven, pending:[] });
  assert.deepEqual(await baseline(),before);
  const seed = (await client.query(`SELECT s.id,v.id AS version,v.definition FROM suppliers s JOIN supplier_templates t
    ON (s.workspace_id,s.id)=(t.workspace_id,t.supplier_id) JOIN supplier_versions v ON v.id=t.current_version_id WHERE s.builtin_bp`)).rows[0];
  assert.deepEqual(seed.definition.headers,bpLayout.headers);
  const max = '9223372036854775807';
  const claim = (id:string, parent:string|null, old:string|null, workspace:string=w, shop=8, quantity=2) => client.query(
    `INSERT INTO bp_export_memberships(workspace_id,shop_id,transaction_id,receipt_id,batch_id,output_id,quantity)
      VALUES($1,$2,$3,1,$4,$5,$6)`,[workspace,shop,id,old,parent,parent ? quantity : null]);
  await client.query('SET ROLE app_runtime');
  await legacy('2'); await legacy('3'); // Etsy and file use the same five-column statement.
  await assert.rejects(claim(max,output,null),{code:'42501'});
  await assert.rejects(client.query('SELECT * FROM supplier_outputs'),{code:'42501'});
  await client.query('RESET ROLE');
  await client.query(`INSERT INTO supplier_operations(workspace_id,id,shop_id,actor_id) VALUES
    ('${w}','${operation}',8,'${owner}'),('${w}',gen_random_uuid(),8,'${owner}');
    UPDATE supplier_operations SET state='closed' WHERE id<>'${operation}';`);
  const reserve = `UPDATE supplier_operations SET state='reserved',source='csv',request_digest=repeat('a',64),connection_revision=1`;
  await assert.rejects(client.query(`${reserve} WHERE state='closed'`),{code:'23514'});
  await client.query(`${reserve} WHERE id='${operation}';
    INSERT INTO supplier_groups(workspace_id,operation_id,group_id,ordinal,supplier_id,version_id,supplier_revision,
      assignment_revision,configuration_revision,template_revision,routing_revision,grid_digest,identity_digest)
      VALUES ('${w}','${operation}','bp',1,'${seed.id}','${seed.version}',1,9,9,1,1,repeat('a',64),repeat('b',64));
    BEGIN;
    INSERT INTO supplier_outputs(workspace_id,id,shop_id,operation_id,group_id,supplier_name,supplier_code,layout,final_rows,filename,content_type,bytes)
      VALUES ('${w}','${output}',8,'${operation}','bp','BurgerPrints','BP','["Units"]','[["2"]]','test.csv','text/csv','Units,2');
    UPDATE supplier_groups SET state='saved',output_id='${output}';
    COMMIT`);
  await claim(max,output,null);
  await client.query('SET ROLE app_runtime');
  const ids = ['9007199254740993','9223372036854775806',max];
  const claims = await exportClaims(client,w,'8',ids);
  assert.equal(claims.get(ids[0]!),batch);
  assert.equal(claims.get(ids[1]!),undefined);
  assert.equal(claims.get(max),null);
  assert.equal((await exportClaims(client,randomUUID(),'8',ids)).size,0);
  assert.equal((await exportClaims(client,w,'9',ids)).size,0);
  await client.query('RESET ROLE');
  await assert.rejects(legacy(max),{code:'23505'});
  await assert.rejects(claim('2',output,null),{code:'23505'});
  await assert.rejects(claim('4',null,null),{code:'23514'});
  await assert.rejects(claim('4',output,batch),{code:'23514'});
  await assert.rejects(claim('4',randomUUID(),null),{code:'23503'});
  await assert.rejects(claim('4',null,randomUUID()),{code:'23503'});
  for (const [parent,old] of [[output,null],[null,batch]] as const) {
    await assert.rejects(claim('4',parent,old,randomUUID()),{code:'23503'});
    await assert.rejects(claim('4',parent,old,w,9),{code:'23503'});
  }
  await assert.rejects(claim('4',output,null,w,8,0),{code:'23514'});
  await assert.rejects(claim('0',output,null),{code:'23514'});
  await assert.rejects(claim('9223372036854775808',output,null),{code:'22003'});
  for (const sql of ['UPDATE supplier_outputs SET bytes=\'changed\'','DELETE FROM supplier_versions',
    'UPDATE supplier_groups SET state=\'pending\',output_id=NULL','DELETE FROM bp_export_memberships']) {
    await assert.rejects(client.query(sql),{code:'23514'});
  }
  // Compatibility rollback is read-only: no schema reversal or regenerated files.
  const history = (await client.query(`SELECT transaction_id,coalesce(b.csv,o.bytes) AS original,
    coalesce(sha256(b.csv),o.sha256)=sha256(coalesce(b.csv,o.bytes)) AS verified
    FROM bp_export_memberships m LEFT JOIN bp_batches b ON (m.workspace_id,m.batch_id)=(b.workspace_id,b.id)
    LEFT JOIN supplier_outputs o ON (m.workspace_id,m.output_id)=(o.workspace_id,o.id)
    WHERE m.workspace_id=$1 AND m.shop_id=8 ORDER BY transaction_id`,[w])).rows;
  assert.deepEqual(history.map(r=>[r.transaction_id,r.original.toString(),r.verified]),
    [['2','original',true],['3','original',true],['9007199254740993','original',true],[max,'Units,2',true]]);
  assert.deepEqual((await baseline()).slice(2),before);

  // A resumed Etsy draft can change without rewriting the saved projection.
  const run = randomUUID(), etsy = randomUUID(), saved = randomUUID();
  await client.query(`INSERT INTO supplier_runs(workspace_id,id,shop_id,actor_id,revision,connection_revision,document)
      VALUES ('${w}','${run}',8,'${owner}',4,1,'{"edit":"original"}');
    INSERT INTO supplier_operations(workspace_id,id,shop_id,actor_id) VALUES
      ('${w}','${etsy}',8,'${owner}'),('${w}',gen_random_uuid(),9,'${owner}')`);
  const bindRun = `UPDATE supplier_operations SET state='reserved',source='etsy',request_digest=repeat('c',64),
    connection_revision=1,run_id='${run}',run_revision=4`;
  await assert.rejects(client.query(`${bindRun} WHERE shop_id=9`),{code:'23503'});
  await client.query(`BEGIN;
    ${bindRun} WHERE id='${etsy}';
    INSERT INTO supplier_groups(workspace_id,operation_id,group_id,ordinal,supplier_id,version_id,supplier_revision,
      assignment_revision,configuration_revision,template_revision,routing_revision,grid_digest,identity_digest)
      VALUES ('${w}','${etsy}','etsy-bp',1,'${seed.id}','${seed.version}',1,9,9,1,1,repeat('d',64),repeat('e',64));
    INSERT INTO supplier_outputs(workspace_id,id,shop_id,operation_id,group_id,supplier_name,supplier_code,layout,final_rows,filename,content_type,bytes)
      VALUES ('${w}','${saved}',8,'${etsy}','etsy-bp','BurgerPrints','BP','["Name"]','[["original"]]','etsy.csv','text/csv',E'Name\\r\\noriginal\\r\\n');
    UPDATE supplier_groups SET state='saved',output_id='${saved}' WHERE operation_id='${etsy}';
    INSERT INTO bp_export_memberships(workspace_id,shop_id,transaction_id,receipt_id,output_id,quantity)
      VALUES ('${w}',8,5,1,'${saved}',1);
    COMMIT`);
  const edited = await client.query(`UPDATE supplier_runs SET revision=revision+1,document='{"edit":"revised"}'
    WHERE workspace_id=$1 AND id=$2 RETURNING revision,document`,[w,run]);
  assert.deepEqual(edited.rows,[{revision:5,document:{edit:'revised'}}]);
  await assert.rejects(client.query('DELETE FROM supplier_runs WHERE workspace_id=$1 AND id=$2',[w,run]),{code:'23503'});
  const original = await client.query(`SELECT op.run_revision,o.final_rows,o.bytes FROM supplier_operations op
    JOIN supplier_outputs o ON (o.workspace_id,o.operation_id)=(op.workspace_id,op.id)
    WHERE op.workspace_id=$1 AND op.run_id=$2 AND o.id=$3`,[w,run,saved]);
  assert.deepEqual(original.rows,[{run_revision:4,final_rows:[['original']],bytes:Buffer.from('Name\r\noriginal\r\n')}]);
}
