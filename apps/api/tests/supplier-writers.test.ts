// From root after API build: NODE_OPTIONS="--import=$PWD/apps/api/build/tests/supplier-writers.test.js" node apps/api/scripts/fulfillment-local-check.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { test } from 'node:test';
import { runner } from 'node-pg-migrate';
import { Client, Pool } from 'pg';
import { migrationsDirectory, runMigrations } from '../scripts/migrations.js';
import { verifyReaderRoles } from '../scripts/reader-roles.js';
import { expectedMigrations } from '../src/generated/migrations.js';
import { AppDatabase } from '../src/app-foundation/adapters/postgres.js';
import { FulfillmentRepository } from '../src/fulfillment/repository.js';
import { SupplierManagement } from '../src/fulfillment/supplier-management.js';
import { TemplateManagement } from '../src/fulfillment/template-management.js';
import { OperationStore } from '../src/fulfillment/operation-store.js';
import { gridDigest } from '../src/fulfillment/runs.js';
import { strictDatabaseFixture, supplierNineDirectory } from './etsy-fixture.js';

// Independent column contract: SELECT, INSERT, UPDATE (in that order).
const assignments = 'workspace_id supplier_id shop_id enabled revision';
const runs = 'workspace_id id shop_id actor_id revision connection_revision document';
const groups = 'workspace_id operation_id group_id ordinal attempt_id supplier_id version_id supplier_revision assignment_revision configuration_revision template_revision routing_revision grid_digest identity_digest retry_of';
const drafts = 'workspace_id id template_id base_version_id revision definition digest';
const receipts = 'workspace_id id draft_id actor_id revision digest';
async function exactAcl(db: Client, execution: boolean, setup: boolean) {
  const expected = new Set<string>(), revoke: string[] = [];
  function columns(table: string, select: string, insert = '', update = '') {
    for (const [right, fields] of Object.entries({ SELECT:select, INSERT:insert, UPDATE:update })) {
      if (!fields) continue;
      for (const field of fields.split(' ')) expected.add(`${table}.${field}:${right}`);
      revoke.push(`REVOKE ${right}(${fields.replaceAll(' ', ',')}) ON app_private.${table} FROM app_runtime`);
    }
  }
  columns('suppliers','workspace_id id name code active builtin_bp revision routing_revision configuration_revision',
    setup ? 'workspace_id id name code active' : '',setup ? 'name code active revision routing_revision' : '');
  columns('supplier_assignments',assignments,setup ? assignments : '',setup ? 'enabled revision' : '');
  columns('supplier_templates','workspace_id id supplier_id name active revision current_version_id',
    setup ? 'workspace_id id supplier_id name active' : '',setup ? 'name active revision current_version_id' : '');
  columns('supplier_versions','workspace_id id template_id supplier_id digest definition',
    setup ? 'workspace_id id supplier_id template_id definition digest test_receipt_id' : '');
  if (setup) {
    columns('supplier_template_drafts',drafts,drafts,'revision definition digest');
    columns('supplier_test_receipts',receipts,receipts);
  }
  if (execution) {
    columns('supplier_runs',runs,runs,'revision document');
    const issue = 'workspace_id id shop_id actor_id', reserve = 'state source request_digest connection_revision run_id run_revision';
    columns('supplier_operations',`${issue} issued_at ${reserve}`,issue,reserve);
    columns('supplier_groups',`${groups} state failure_code output_id`,groups,'state failure_code output_id');
    columns('supplier_outputs','exported_at supplier_name operation_id group_id final_rows',
      'workspace_id id shop_id operation_id group_id supplier_name supplier_code layout final_rows filename content_type bytes');
    columns('bp_export_memberships','','output_id quantity');
  }
  const grants = await db.query(`SELECT relname || '.' || attname || ':' || privilege_type AS permission,is_grantable
    FROM pg_class JOIN pg_attribute ON attrelid=pg_class.oid CROSS JOIN LATERAL aclexplode(attacl)
    WHERE relnamespace='app_private'::regnamespace AND grantee='app_runtime'::regrole`);
  for (const row of grants.rows) if (!row.is_grantable) expected.delete(row.permission);
  assert.deepEqual([...expected],[]);
  // Subtract precisely this delta in a rollback-only transaction. Any extra grant,
  // missing legacy right, role inheritance or PUBLIC leak fails the full eight audit.
  await db.query('SAVEPOINT subtract_writer_grants');
  try {
    await db.query(revoke.join(';'));
    await verifyReaderRoles(db,true);
  } finally { await db.query('ROLLBACK TO subtract_writer_grants; RELEASE SAVEPOINT subtract_writer_grants'); }
}

if (process.env.BP_TEST_FIXTURE_DIRECTORY && process.env.NODE_TEST_CONTEXT) {
  for (const mode of ['execution','setup','combined']) test(`supplier writers: ${mode}`,async t => {
    const { client:db, database, owned } = await strictDatabaseFixture(t);
    assert.equal(owned.port,55442);
    assert.match((await db.query('SHOW server_version')).rows[0].server_version,/^17\./);
    const control = new Client({ ...database,database:'etsy_fixture' });
    await control.connect();
    const password = randomUUID();
    await control.query(`CREATE ROLE app_runtime LOGIN NOINHERIT PASSWORD '${password}'; CREATE ROLE app_operator LOGIN NOINHERIT`);
    t.after(async () => {
      try { await control.query('DROP ROLE app_runtime,app_operator'); } finally { await control.end(); }
    });
    const execution = mode !== 'setup', setup = mode !== 'execution';
    await runner({ dbClient:db,dir:migrationsDirectory,direction:'up',count:mode === 'combined' ? 7 : 8,
      migrationsTable:'foundation_migrations',schema:'public',verbose:false });
    if (mode === 'combined') {
      const report = await runMigrations(database,{ directory:await supplierNineDirectory(t),expectedBefore:expectedMigrations.slice(0,7) });
      assert.equal(report.result,'success');
      assert.deepEqual(report.attempted.map(entry => entry.name),expectedMigrations.slice(7,9));
    } else {
      await verifyReaderRoles(db,true);
      const parts: string[] = [];
      // Load the runner's actual migration asset, not a TypeScript build copy.
      const candidate = await import(join(migrationsDirectory,'1796860800003-supplier-writers.mjs'));
      candidate.up({ sql:(sql: string) => parts.push(sql) });
      assert.equal(parts.length,2);
      await db.query(parts[execution ? 0 : 1]!);
    }
    await db.query('BEGIN');
    try {
      await exactAcl(db,execution,setup);
      await db.query('GRANT SELECT(layout) ON app_private.supplier_outputs TO app_runtime');
      await assert.rejects(exactAcl(db,execution,setup),/BP reader role contract differs/);
    } finally { await db.query('ROLLBACK'); }
    const w = randomUUID(), supplierId = randomUUID(), templateId = randomUUID();
    let versionId: string = randomUUID();
    const identity = () => ({ userId:randomUUID(),sessionId:randomUUID(),email:'owner@example.invalid' });
    const owner = identity(), other = identity(), signal = new AbortController().signal;
    const definition = { language:1,format:'csv',headerRow:1,dataStart:2,dataEnd:21,excludeRows:[],omissions:[],lookups:{},
      columns:[{ position:1,label:'Units',map:{ op:'source',field:'quantity' } }] };
    await db.query(`SET search_path=app_private,public;
      CREATE SCHEMA auth; CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,not_after timestamptz);
      BEGIN;
      INSERT INTO workspaces(id,bootstrap_request_id,bootstrap_fingerprint,display_name) VALUES('${w}',gen_random_uuid(),repeat('a',64),'Synthetic');
      ${[owner,other].map(a => `INSERT INTO profiles(user_id,display_name) VALUES('${a.userId}','Owner');
        INSERT INTO memberships(workspace_id,user_id,role_code,status) VALUES('${w}','${a.userId}','owner','active');
        INSERT INTO auth.sessions(id,user_id) VALUES('${a.sessionId}','${a.userId}');`).join('\n')}
      INSERT INTO etsy_connections(id,workspace_id,app_ref,intended_shop_id,etsy_user_id,shop_id,state,revision,next_version,active_version)
        VALUES(gen_random_uuid(),'${w}','synthetic_bp',8,7,8,'active',1,2,1);
      COMMIT`);
    const pool = new Pool({ ...database,user:'app_runtime',password,max:2 });
    try {
      const repo = new FulfillmentRepository(w,new AppDatabase(pool));
      const denied = ['UPDATE app_private.suppliers SET builtin_bp=true','DELETE FROM app_private.supplier_runs',
        'UPDATE app_private.supplier_versions SET digest=NULL','UPDATE app_private.supplier_test_receipts SET revision=2',
        'UPDATE app_private.supplier_outputs SET bytes=NULL','SELECT layout FROM app_private.supplier_outputs',
        'UPDATE app_private.bp_export_memberships SET quantity=2','UPDATE app_private.supplier_groups SET ordinal=2'];
      if (!setup) denied.push('SELECT revision FROM app_private.supplier_template_drafts','SELECT id FROM app_private.supplier_test_receipts',
        'UPDATE app_private.suppliers SET active=false','INSERT INTO app_private.supplier_versions DEFAULT VALUES');
      if (!execution) denied.push('SELECT final_rows FROM app_private.supplier_outputs','SELECT document FROM app_private.supplier_runs',
        'INSERT INTO app_private.supplier_operations DEFAULT VALUES','INSERT INTO app_private.bp_export_memberships(quantity) VALUES(1)');
      for (const sql of denied) await assert.rejects(pool.query(sql),{ code:'42501' },sql);
      if (setup) {
        const directory = new SupplierManagement(repo), versions = new TemplateManagement(repo);
        await directory.saveSupplier(owner,supplierId,{ expectedRevision:0,name:'Synthetic',code:'ART',active:true },signal);
        await directory.saveAssignment(owner,supplierId,'8',{ expectedRevision:0,enabled:true },signal);
        await directory.saveTemplate(owner,supplierId,templateId,{ expectedRevision:0,name:'Layout',active:true },signal);
        const { draftId } = await versions.saveDraft(owner,templateId,{ expectedRevision:0,baseVersionId:null,definition,mappingsConfirmed:true },signal);
        const { testReceipt } = await versions.testDraft(owner,draftId,{ expectedRevision:1,sample:'synthetic-order' },signal);
        const publish = { expectedRevision:1,expectedCurrentVersionId:null,acknowledgeDownload:true,acceptDiff:true,testReceipt };
        await assert.rejects(versions.publish(other,draftId,publish,signal),{ code:'revision_conflict' });
        versionId = (await versions.publish(owner,draftId,publish,signal)).versionId;
      } else {
        await db.query(`INSERT INTO suppliers(workspace_id,id,name,code) VALUES('${w}','${supplierId}','Synthetic','ART');
          INSERT INTO supplier_assignments(workspace_id,supplier_id,shop_id,enabled,revision) VALUES('${w}','${supplierId}',8,true,1);
          INSERT INTO supplier_templates(workspace_id,id,supplier_id,name) VALUES('${w}','${templateId}','${supplierId}','Layout');
          INSERT INTO supplier_versions(workspace_id,id,supplier_id,template_id,definition,digest)
            VALUES('${w}','${versionId}','${supplierId}','${templateId}','${JSON.stringify(definition)}',repeat('a',64));
          UPDATE supplier_templates SET current_version_id='${versionId}' WHERE id='${templateId}'`);
      }
      await db.query(`INSERT INTO bp_assignments VALUES ($1,8,true,9)`,[w]);
      const versions = await repo.transaction(owner,signal,async client => client.query(`
        SELECT s.code,s.configuration_revision,b.revision AS bp_revision,v.id
        FROM app_private.suppliers s
        JOIN app_private.supplier_versions v ON (v.workspace_id,v.supplier_id)=(s.workspace_id,s.id)
        LEFT JOIN app_private.bp_assignments b ON s.builtin_bp AND (b.workspace_id,b.shop_id)=(s.workspace_id,$2)
        WHERE s.workspace_id=$1 ORDER BY s.code`,[w,'8']));
      assert.deepEqual(versions.rows.map(row => [row.code,row.configuration_revision,row.bp_revision]),
        [['ART',1,null],['BP',1,9]]);
      assert.equal(versions.rows[0].id,versionId);
      if (execution) {
        // Ordinary Orders directory contract: no management-only draft join.
        const directory = await repo.transaction(owner,signal,async client => client.query(`
          SELECT s.id,s.name,s.code,s.builtin_bp,s.revision,t.name AS template,t.revision AS template_revision,
            v.id AS version,v.digest,v.definition,coalesce(b.revision,a.revision) AS assignment_revision
          FROM app_private.suppliers s
          JOIN app_private.supplier_templates t ON (t.workspace_id,t.supplier_id)=(s.workspace_id,s.id)
          JOIN app_private.supplier_versions v ON (v.workspace_id,v.supplier_id,v.template_id,v.id)=
            (s.workspace_id,s.id,t.id,t.current_version_id)
          LEFT JOIN app_private.supplier_assignments a ON (a.workspace_id,a.supplier_id,a.shop_id)=(s.workspace_id,s.id,$2)
          LEFT JOIN app_private.bp_assignments b ON s.builtin_bp AND (b.workspace_id,b.shop_id)=(s.workspace_id,$2)
          WHERE s.workspace_id=$1 AND s.active AND t.active AND coalesce(b.enabled,a.enabled)
          ORDER BY s.code`,[w,'8']));
        assert.deepEqual(directory.rows.map(row => [row.code,row.builtin_bp,row.assignment_revision]),
          [['ART',false,1],['BP',true,9]]);
        assert.equal(directory.rows[0].version,versionId);
        const run = randomUUID();
        await pool.query(`INSERT INTO app_private.supplier_runs(workspace_id,id,shop_id,actor_id,revision,connection_revision,document)
          VALUES($1,$2,8,$3,1,1,'{}')`,[w,run,owner.userId]);
        const edit = (actor: string) => pool.query(`UPDATE app_private.supplier_runs SET revision=revision+1,document='{"edit":true}'
          WHERE workspace_id=$1 AND id=$2 AND actor_id=$3 AND shop_id=8 AND revision=1 RETURNING revision`,[w,run,actor]);
        assert.equal((await edit(other.userId)).rowCount,0);
        assert.deepEqual((await edit(owner.userId)).rows,[{ revision:2 }]);
        assert.equal((await edit(owner.userId)).rowCount,0);
        const store = new OperationStore(repo,owner,'8',signal), key = await store.issue();
        await assert.rejects(new OperationStore(repo,other,'8',signal).get(key.operationId),{ code:'not_found' });
        await assert.rejects(new OperationStore(repo,owner,'9',signal).get(key.operationId),{ code:'reconnect_required' });
        await assert.rejects(new OperationStore(new FulfillmentRepository(randomUUID(),repo.database),owner,'8',signal).get(key.operationId),{ code:'forbidden' });
        const wire = Buffer.from(JSON.stringify({ ...key,shopId:'8',source:'csv',connectionRevision:1,groups:[{
          groupId:'a',supplierId,versionId,supplierRevision:1,assignmentRevision:1,configurationRevision:1,
          rows:[{ transactionId:'9007199254740993',receiptId:'19',quantity:3,cells:['3'] }],gridDigest:gridDigest(['Units'],[['3']]) }] }));
        await store.reserve(wire);
        await store.commit(wire,'a');
        assert.equal((await store.get(key.operationId)).groups?.[0]?.state,'saved');
        const history = await pool.query(`SELECT exported_at,supplier_name,operation_id,group_id,final_rows,bytes FROM app_private.supplier_outputs
          WHERE workspace_id=$1 AND shop_id=8 AND operation_id=$2`,[w,key.operationId]);
        assert.equal(history.rows[0].bytes.toString(),'Units\r\n3\r\n');
        assert.equal(history.rows[0].final_rows[0].transactionId,'9007199254740993');
      }
    } finally { await pool.end(); }
  });
}
