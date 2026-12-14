// From repo root after API build: NODE_OPTIONS="--import=$PWD/apps/api/build/tests/supplier-access.test.js" node apps/api/scripts/fulfillment-local-check.mjs
// Register only in the owned runner's test worker, not its parent or test dispatcher.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Client, Pool } from 'pg';
import { AppDatabase } from '../src/app-foundation/adapters/postgres.js';
import { FulfillmentRepository, exportClaims } from '../src/fulfillment/repository.js';
import { FulfillmentHistory } from '../src/fulfillment/history.js';
import { runner } from 'node-pg-migrate';
import { migrationStatus, migrationsDirectory, runMigrations } from '../scripts/migrations.js';
import { supplierBootstrap } from './supplier-bootstrap.js';
import { expectedMigrations } from '../src/generated/migrations.js';
import { strictDatabaseFixture } from './etsy-fixture.js';

if (process.env.BP_TEST_FIXTURE_DIRECTORY && process.env.NODE_TEST_CONTEXT) {
  test('seven to eight: durable download-only reader without supplier writes', async t => {
    const { client, database, owned } = await strictDatabaseFixture(t);
    assert.equal(owned.port, 55442);
    const control = new Client({ ...database, database: 'etsy_fixture' });
    await control.connect();
    const password = randomUUID();
    await control.query(`CREATE ROLE app_runtime LOGIN PASSWORD '${password}'; CREATE ROLE app_operator NOLOGIN`);
    // strictDatabaseFixture drops the isolated database before this hook runs.
    t.after(async () => {
      try { await control.query('DROP ROLE app_runtime, app_operator'); } finally { await control.end(); }
    });
    await runner({ dbClient: client, dir: migrationsDirectory, direction: 'up', count: 6,
      migrationsTable: 'foundation_migrations', schema: 'public', verbose: false });
    const w = randomUUID(), later = randomUUID(), owner = randomUUID(), batch = randomUUID();
    const workspace = async (db: Client, id: string) => db.query(`SET search_path=app_private,public;
      BEGIN;
      SET LOCAL ROLE app_operator;
      INSERT INTO profiles(user_id,display_name) VALUES ('${owner}','Synthetic Owner');
      INSERT INTO workspaces(id,bootstrap_request_id,bootstrap_fingerprint,display_name)
        VALUES ('${id}',gen_random_uuid(),repeat('a',64),'Synthetic');
      INSERT INTO memberships(workspace_id,user_id,role_code,status) VALUES ('${id}','${owner}','owner','active');
      COMMIT`);
    await workspace(client,w);
    await client.query(`INSERT INTO bp_assignments VALUES ('${w}',8,true,9);
      INSERT INTO bp_drafts VALUES ('${w}',gen_random_uuid(),8,4,'{"edit":"Đơn"}');
      INSERT INTO bp_batches(workspace_id,id,draft_id,shop_id,actor_id,confirmation_key,draft_revision,summary,rows,csv)
        SELECT workspace_id,'${batch}',id,8,'${owner}',gen_random_uuid(),4,
          jsonb_build_object('id','${batch}','shopId','8','csvSha256',encode(sha256('original'::bytea),'hex')),
          '[]','original' FROM bp_drafts;
      INSERT INTO bp_export_memberships VALUES ('${w}',8,9007199254740993,1,'${batch}')`);
    await runner({ dbClient: client, dir: migrationsDirectory, direction: 'up', count: 1,
      migrationsTable: 'foundation_migrations', schema: 'public', verbose: false });
    await client.query('SET search_path=app_private,public');
    const seven = expectedMigrations.slice(0,7);
    assert.deepEqual((await migrationStatus(database)).applied,seven);
    await t.test('bootstrap and rollback',supplierBootstrap);
    const seeds = await client.query(`SELECT s.workspace_id,s.id,v.id AS version FROM suppliers s
      JOIN supplier_templates t ON (t.workspace_id,t.supplier_id)=(s.workspace_id,s.id)
      JOIN supplier_versions v ON (v.workspace_id,v.template_id,v.id)=(t.workspace_id,t.id,t.current_version_id)
      WHERE s.builtin_bp AND s.code='BP'`);
    assert.deepEqual(seeds.rows.map(row => row.workspace_id), [w], 'seven seeds only pre-existing workspaces');

    // Fixture authority alone creates a previously saved mixed output. No runtime write capability.
    const op = randomUUID(), output = randomUUID(), max = '9223372036854775807';
    const seed = seeds.rows[0];
    await client.query(`BEGIN;
      INSERT INTO supplier_operations(workspace_id,id,shop_id,actor_id) VALUES ('${w}','${op}',8,'${owner}');
      UPDATE supplier_operations SET state='reserved',source='csv',request_digest=repeat('a',64),connection_revision=1;
      INSERT INTO supplier_groups(workspace_id,operation_id,group_id,ordinal,supplier_id,version_id,supplier_revision,
        assignment_revision,configuration_revision,template_revision,routing_revision,grid_digest,identity_digest)
        VALUES ('${w}','${op}','bp',1,'${seed.id}','${seed.version}',1,9,9,1,1,repeat('a',64),repeat('b',64));
      INSERT INTO supplier_outputs(workspace_id,id,shop_id,operation_id,group_id,supplier_name,supplier_code,layout,final_rows,filename,content_type,bytes)
        VALUES ('${w}','${output}',8,'${op}','bp','BurgerPrints','BP','["Name"]','[["Đơn"]]','saved.csv','text/csv',E'Name\\r\\nĐơn\\r\\n');
      UPDATE supplier_groups SET state='saved',output_id='${output}';
      INSERT INTO bp_export_memberships(workspace_id,shop_id,transaction_id,receipt_id,output_id,quantity)
        VALUES ('${w}',8,${max},1,'${output}',2);
      UPDATE bp_assignments SET enabled=false,revision=10;
      COMMIT`);
    const history = (workspaceId: string, shop: string) => client.query(`SELECT m.transaction_id,m.batch_id,m.output_id,m.quantity,
      coalesce(b.csv,o.bytes) AS bytes,coalesce(sha256(b.csv),o.sha256) AS digest,o.filename,o.content_type
      FROM bp_export_memberships m LEFT JOIN bp_batches b ON (b.workspace_id,b.shop_id,b.id)=(m.workspace_id,m.shop_id,m.batch_id)
      LEFT JOIN supplier_outputs o ON (o.workspace_id,o.shop_id,o.id)=(m.workspace_id,m.shop_id,m.output_id)
      WHERE m.workspace_id=$1 AND m.shop_id=$2 ORDER BY m.transaction_id`, [workspaceId,shop]);
    const denied = async (sql: string) => {
      await client.query('SAVEPOINT forbidden');
      await assert.rejects(client.query(sql), { code: '42501' });
      await client.query('ROLLBACK TO forbidden; RELEASE forbidden');
    };
    const saved = (await history(w,'8')).rows;
    await client.query('BEGIN; SET LOCAL ROLE app_runtime');
    try {
      await denied('SELECT bytes FROM supplier_outputs');
      await denied('SELECT id FROM suppliers');
      await client.query('ROLLBACK');
      const report = await runMigrations(database,{expectedBefore:seven});
      assert.equal(report.database_outcome,'committed');
      assert.deepEqual(report.after,expectedMigrations);
      assert.deepEqual((await migrationStatus(database)).applied,expectedMigrations);
      assert.deepEqual((await client.query(`SELECT attname FROM pg_attribute
        WHERE attrelid='supplier_outputs'::regclass AND attnum>0 AND NOT attisdropped
          AND has_column_privilege('app_runtime',attrelid,attnum,'SELECT') ORDER BY attnum`)).rows.map(row => row.attname),
        ['workspace_id','id','shop_id','filename','content_type','bytes','sha256']);
      await client.query('BEGIN; SET LOCAL ROLE app_operator');
      await denied('INSERT INTO suppliers DEFAULT VALUES');
      await denied('SELECT bytes FROM supplier_outputs');
      await client.query('SET LOCAL ROLE app_runtime');
      assert.deepEqual((await history(w,'8')).rows,saved);
      const original = (text: string) => ({ bytes: Buffer.from(text), digest: createHash('sha256').update(text).digest() });
      assert.deepEqual(saved, [
        { transaction_id:'9007199254740993',batch_id:batch,output_id:null,quantity:null,...original('original'),filename:null,content_type:null },
        { transaction_id:max,batch_id:null,output_id:output,quantity:2,...original('Name\r\nĐơn\r\n'),filename:'saved.csv',content_type:'text/csv' },
      ]);
      assert.equal((await history(later,'8')).rowCount,0);
      assert.equal((await history(w,'9')).rowCount,0);
      for (const sql of ['SELECT final_rows FROM supplier_outputs','SELECT document FROM supplier_runs',
        'UPDATE suppliers SET active=false','INSERT INTO supplier_templates DEFAULT VALUES',
        'INSERT INTO supplier_versions DEFAULT VALUES','INSERT INTO supplier_runs DEFAULT VALUES',
        'INSERT INTO supplier_groups DEFAULT VALUES',"UPDATE supplier_operations SET state='closed'",
        'SELECT definition FROM supplier_versions','INSERT INTO suppliers DEFAULT VALUES',
        'INSERT INTO supplier_operations DEFAULT VALUES','INSERT INTO supplier_outputs DEFAULT VALUES',
        'UPDATE supplier_outputs SET bytes=decode(\'00\',\'hex\')','DELETE FROM supplier_outputs',
        'INSERT INTO bp_export_memberships(output_id) VALUES (NULL)',
        'INSERT INTO bp_export_memberships(quantity) VALUES (1)', 'DELETE FROM bp_export_memberships']) await denied(sql);
      for (const id of [42,43]) await client.query(`INSERT INTO bp_export_memberships(workspace_id,shop_id,transaction_id,receipt_id,batch_id)
        VALUES ('${w}',8,${id},1,'${batch}')`);
      assert.equal((await history(w,'8')).rowCount,4);
    } finally { await client.query('ROLLBACK'); }
    await t.test('rollback reader authenticates every original and never reclaims a saved line',async () => {
      const member = randomUUID(), session = randomUUID(), memberSession = randomUUID();
      await client.query(`CREATE SCHEMA auth;
        CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,not_after timestamptz);
        INSERT INTO auth.sessions VALUES ('${session}','${owner}',NULL),('${memberSession}','${member}',NULL);
        INSERT INTO profiles(user_id,display_name) VALUES ('${member}','Member');
        INSERT INTO memberships(workspace_id,user_id,role_code,status) VALUES ('${w}','${member}','member','active');
        INSERT INTO etsy_connections(id,workspace_id,app_ref,intended_shop_id,etsy_user_id,shop_id,state)
          VALUES (gen_random_uuid(),'${w}','synthetic',8,1,8,'active')`);
      const pool = new Pool({...database,user:'app_runtime',password});
      const db = new AppDatabase(pool), repo = new FulfillmentRepository(w,db);
      const reader = new FulfillmentHistory(repo), signal = new AbortController().signal;
      const identity = {userId:owner,sessionId:session,email:'owner@example.invalid'};
      const download = () => reader.original(identity,'output',output,signal);
      try {
        const bytes = Buffer.from('Name\r\nĐơn\r\n');
        assert.deepEqual(await download(),{bytes,filename:'saved.csv',contentType:'text/csv',
          size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
        const legacy = await reader.original(identity,'legacy',batch,signal);
        assert.deepEqual(legacy.bytes,Buffer.from('original'));
        assert.equal(legacy.sha256,createHash('sha256').update('original').digest('hex'));
        await assert.rejects(reader.detail(identity,batch,signal),{code:'forbidden'});
        await assert.rejects(reader.file(identity,batch,signal),{code:'forbidden'});
        await assert.rejects(reader.file(identity,output,signal),{code:'not_found'});
        await assert.rejects(reader.original(identity,'output',batch,signal),{code:'not_found'});
        await assert.rejects(repo.transaction(identity,signal,c => repo.scope(c,'8')),{code:'forbidden'});
        const claims = await repo.transaction(identity,signal,c => exportClaims(c,w,'8',[max,'9007199254740993']));
        assert.equal(claims.get(max),null);
        assert.equal(claims.get('9007199254740993'),batch);
        await assert.rejects(pool.query(`INSERT INTO app_private.bp_export_memberships
          (workspace_id,shop_id,transaction_id,receipt_id,batch_id) VALUES ($1,8,$2,1,$3)`,[w,max,batch]),{code:'23505'});
        await assert.rejects(reader.original({...identity,userId:member,sessionId:memberSession},'output',output,signal),{code:'forbidden'});
        await assert.rejects(new FulfillmentHistory(new FulfillmentRepository(later,db))
          .original(identity,'output',output,signal),{code:'forbidden'});
        const corrupt = randomUUID(), draft = randomUUID();
        await client.query(`UPDATE etsy_connections SET shop_id=9,intended_shop_id=9;
          INSERT INTO bp_drafts VALUES ('${w}','${draft}',9,1,'{}');
          INSERT INTO bp_batches(workspace_id,id,draft_id,shop_id,actor_id,confirmation_key,draft_revision,summary,rows,csv)
            VALUES ('${w}','${corrupt}','${draft}',9,'${owner}',gen_random_uuid(),1,
              jsonb_build_object('csvSha256',repeat('0',64)),'[]','damaged');
          INSERT INTO bp_export_memberships(workspace_id,shop_id,transaction_id,receipt_id,batch_id)
            VALUES ('${w}',9,77,1,'${corrupt}')`);
        await assert.rejects(reader.original(identity,'legacy',corrupt,signal),{code:'dependency_unavailable'});
        await assert.rejects(download(),{code:'not_found'});
        await assert.rejects(reader.original(identity,'legacy',batch,signal),{code:'not_found'});
        await client.query("UPDATE etsy_connections SET shop_id=8,intended_shop_id=8,state='disconnected'");
        await assert.rejects(download(),{code:'reconnect_required'});
        await client.query("UPDATE etsy_connections SET state='active'; DELETE FROM auth.sessions");
        await assert.rejects(download(),{code:'unauthenticated'});
      } finally { await pool.end(); }
    });
    await client.query('SET ROLE app_runtime');
    assert.deepEqual((await history(w,'8')).rows.map(row => row.bytes),[Buffer.from('original'),Buffer.from('Name\r\nĐơn\r\n')]);
    await assert.rejects(client.query('SELECT id FROM suppliers'), { code:'42501' });
    assert.deepEqual((await client.query(`SELECT transaction_id,output_id,quantity FROM bp_export_memberships ORDER BY transaction_id`)).rows,
      [{transaction_id:'77',output_id:null,quantity:null},{transaction_id:'9007199254740993',output_id:null,quantity:null},
        {transaction_id:max,output_id:output,quantity:2}]);
  });
}
