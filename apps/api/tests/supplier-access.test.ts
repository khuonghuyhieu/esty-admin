// From repo root after API build: NODE_OPTIONS="--import=$PWD/apps/api/build/tests/supplier-access.test.js" node apps/api/scripts/fulfillment-local-check.mjs
// Register only in the owned runner's test worker, not its parent or test dispatcher.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Client, Pool } from 'pg';
import { AppDatabase } from '../src/app-foundation/adapters/postgres.js';
import { FulfillmentRepository, exportClaims } from '../src/fulfillment/repository.js';
import { FulfillmentHistory } from '../src/fulfillment/history.js';
import { runner } from 'node-pg-migrate';
import { migrationStatus, migrationsDirectory, runMigrations } from '../scripts/migrations.js';
import { supplierBootstrap } from './supplier-bootstrap.js';
import { verifyReaderRoles } from '../scripts/reader-roles.js';
import { bpReaderTransition } from '../src/config/fulfillment-transition.mjs';
import { expectedMigrations } from '../src/generated/migrations.js';
import { strictDatabaseFixture } from './etsy-fixture.js';

if (process.env.BP_TEST_FIXTURE_DIRECTORY && process.env.NODE_TEST_CONTEXT) {
  test('seven to eight: durable download-only reader without supplier writes', async t => {
    const { client, database, owned } = await strictDatabaseFixture(t);
    assert.equal(owned.port, 55442);
    const control = new Client({ ...database, database: 'etsy_fixture' });
    await control.connect();
    const password = randomUUID();
    await control.query(`CREATE ROLE app_runtime LOGIN NOINHERIT PASSWORD '${password}';
      CREATE ROLE app_operator LOGIN NOINHERIT PASSWORD '${randomUUID()}'`);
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
    const seven = expectedMigrations.slice(0,7), eight = expectedMigrations.slice(0,8);
    const directory = await mkdtemp(join(tmpdir(),'bp-reader-eight-'));
    t.after(() => rm(directory,{ recursive:true }));
    for (const name of eight) await copyFile(join(migrationsDirectory,`${name}.mjs`),join(directory,`${name}.mjs`));
    assert.deepEqual((await migrationStatus(database,directory)).applied,seven);
    await t.test('bootstrap and rollback',child => supplierBootstrap(child,directory));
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
      for (const options of [{ target:'supabase:abcdefghijklmnopqrst' }, { expectedBefore:seven.slice(0,6) },
        { expectedBefore:[...seven].reverse() }]) {
        const refused = await runMigrations(database,{directory,...options});
        assert.equal(refused.stage,'assets');
        assert.equal(refused.database_outcome,'not_started');
        assert.deepEqual(refused.attempted,[]);
      }
      for (const [change,restore] of [
        ['GRANT SELECT(bytes) ON supplier_outputs TO PUBLIC','REVOKE SELECT(bytes) ON supplier_outputs FROM PUBLIC'],
        ['REVOKE SELECT ON etsy_connections FROM app_runtime','GRANT SELECT ON etsy_connections TO app_runtime'],
        ['GRANT INSERT(output_id) ON bp_export_memberships TO app_runtime','REVOKE INSERT(output_id) ON bp_export_memberships FROM app_runtime'],
        ['GRANT SELECT ON bp_batches TO app_runtime WITH GRANT OPTION','REVOKE GRANT OPTION FOR SELECT ON bp_batches FROM app_runtime'],
        ['GRANT EXECUTE ON FUNCTION supplier_guard() TO app_operator','REVOKE EXECUTE ON FUNCTION supplier_guard() FROM app_operator'],
        ['CREATE FUNCTION public.reader_escape() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$',
          'DROP FUNCTION public.reader_escape()'],
        ['ALTER ROLE app_runtime INHERIT','ALTER ROLE app_runtime NOINHERIT'],
        ['GRANT app_operator TO app_runtime','REVOKE app_operator FROM app_runtime'],
      ] as const) {
        await client.query(change);
        const refused = await runMigrations(database,{directory,expectedBefore:seven});
        assert.equal(refused.database_outcome,'not_started',change);
        assert.deepEqual(refused.attempted,[]);
        assert.deepEqual(refused.after,seven);
        await client.query(restore);
      }
      const report = await runMigrations(database,{directory,expectedBefore:seven});
      assert.equal(report.result,'success');
      assert.equal(report.database_outcome,'committed');
      assert.equal(report.manifest_digest,bpReaderTransition.targetDigest);
      assert.deepEqual(report.before,seven);
      assert.deepEqual(report.attempted,[{...bpReaderTransition.migration,outcome:'applied_committed'}]);
      assert.deepEqual(report.after,eight);
      await verifyReaderRoles(client,true);
      await t.test('database access accepts PUBLIC defaults or restricted CONNECT without delegation', async () => {
        const db = `"${database.database}"`;
        const { seed } = (await client.query(`SELECT quote_ident('bp_seed_' || oid) AS seed
          FROM pg_database WHERE datname=current_database()`)).rows[0];
        const restricted = `REVOKE CONNECT, TEMP ON DATABASE ${db} FROM PUBLIC`;
        const explicit = `GRANT CONNECT ON DATABASE ${db} TO app_runtime, app_operator`;
        for (const change of [explicit, `${restricted}; ${explicit}`]) {
          await client.query(`BEGIN; ${change}`);
          try { await verifyReaderRoles(client,true); } finally { await client.query('ROLLBACK'); }
        }
        for (const change of [
          `${restricted}; GRANT CONNECT ON DATABASE ${db} TO app_operator`,
          `${restricted}; GRANT CONNECT ON DATABASE ${db} TO app_runtime`,
          `GRANT CONNECT ON DATABASE ${db} TO app_runtime WITH GRANT OPTION`,
          `GRANT TEMP ON DATABASE ${db} TO app_operator WITH GRANT OPTION`,
          `GRANT TEMP ON DATABASE ${db} TO app_runtime`,
          `GRANT CONNECT ON DATABASE ${db} TO ${seed}`,
          `GRANT TEMP ON DATABASE ${db} TO ${seed}`,
          `ALTER DATABASE ${db} OWNER TO app_operator`,
          'ALTER DATABASE etsy_fixture OWNER TO app_runtime',
        ]) {
          await client.query(`BEGIN; ${change}`);
          try { await assert.rejects(verifyReaderRoles(client,true), /role contract differs/, change); }
          finally { await client.query('ROLLBACK'); }
        }
      });
      for (const change of ['GRANT SELECT(final_rows) ON supplier_outputs TO app_runtime',
        'REVOKE SELECT(bytes) ON supplier_outputs FROM app_runtime',
        'ALTER TABLE workspaces DISABLE TRIGGER bootstrap_bp',
        'GRANT EXECUTE ON FUNCTION bootstrap_bp() TO PUBLIC']) {
        await client.query(`BEGIN; ${change}`);
        await assert.rejects(verifyReaderRoles(client,true), /role contract differs/);
        await client.query('ROLLBACK');
      }
      assert.deepEqual((await migrationStatus(database,directory)).applied,eight);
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
