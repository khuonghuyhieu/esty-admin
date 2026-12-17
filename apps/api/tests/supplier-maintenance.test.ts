// Preload with the owned fulfillment runner, alongside supplier-access and supplier-writers.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { appendFile, copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runner } from 'node-pg-migrate';
import { Client } from 'pg';
import { migrationsDirectory, migrationStatus, runMigrations } from '../scripts/migrations.js';
import { verifySupplierPreflight, verifySupplierPostflight } from '../scripts/reader-roles.js';
import { expectedMigrations, migrationManifest } from '../src/generated/migrations.js';
import { strictDatabaseFixture, supplierNineDirectory } from './etsy-fixture.js';

const seven = expectedMigrations.slice(0,7), nine = expectedMigrations.slice(0,9);
const target = 'supabase:abcdefghijklmnopqrst'; // Report label only; the connection is always the owned loopback fixture.
if (process.env.BP_TEST_FIXTURE_DIRECTORY && process.env.NODE_TEST_CONTEXT) {
  for (const deferred of [false,true]) test(`supplier maintenance: ${deferred ? 'detect committed drift independently' : 'atomic populated seven to nine'}`,async t => {
    const { client:db,database,owned } = await strictDatabaseFixture(t);
    assert.equal(owned.port,55442);
    assert.match((await db.query('SHOW server_version')).rows[0].server_version,/^17\./);
    const control = new Client({ ...database,database:'etsy_fixture' });
    await control.connect();
    await control.query('CREATE ROLE app_runtime LOGIN NOINHERIT; CREATE ROLE app_operator LOGIN NOINHERIT');
    t.after(async () => {
      try { await control.query('DROP ROLE app_runtime,app_operator'); } finally { await control.end(); }
    });
    await runner({ dbClient:db,dir:migrationsDirectory,direction:'up',count:7,migrationsTable:'foundation_migrations',schema:'public',verbose:false });
    const w = randomUUID(), owner = randomUUID();
    await db.query(`SET search_path=app_private,public; BEGIN;
      INSERT INTO profiles(user_id,display_name) VALUES('${owner}','Owner');
      INSERT INTO workspaces(id,bootstrap_request_id,bootstrap_fingerprint,display_name) VALUES('${w}',gen_random_uuid(),repeat('b',64),'Gap');
      INSERT INTO memberships(workspace_id,user_id,role_code,status) VALUES('${w}','${owner}','owner','active');
      INSERT INTO bp_assignments VALUES('${w}',8,true,12);
      INSERT INTO bp_drafts VALUES('${w}',gen_random_uuid(),8,1,'{}');
      INSERT INTO bp_batches(workspace_id,id,draft_id,shop_id,actor_id,confirmation_key,draft_revision,summary,rows,csv)
        SELECT workspace_id,gen_random_uuid(),id,8,'${owner}',gen_random_uuid(),1,'{}','[]','original' FROM bp_drafts;
      INSERT INTO bp_export_memberships(workspace_id,shop_id,transaction_id,receipt_id,batch_id)
        SELECT workspace_id,8,9007199254740993,1,id FROM bp_batches; COMMIT`);
    const originals = async () => (await db.query(`SELECT b.id,b.csv,m.transaction_id,a.revision FROM bp_batches b
      JOIN bp_export_memberships m ON (b.workspace_id,b.id)=(m.workspace_id,m.batch_id)
      JOIN bp_assignments a ON (a.workspace_id,a.shop_id)=(b.workspace_id,b.shop_id)`)).rows;
    const before = await originals();
    assert.equal(before[0].csv.toString(),'original');
    const packaged = await supplierNineDirectory(t);
    const run = () => runMigrations(database,{ directory:packaged,target,expectedBefore:seven });
    // A history trigger runs after the pinned SQL, without changing any asset bytes.
    const inject = async (index: 7 | 8, sql: string) => db.query(`CREATE OR REPLACE FUNCTION public.inject_drift() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN IF NEW.name='${nine[index]}' THEN ${sql}; END IF; RETURN NEW; END $$;
      CREATE ${deferred ? 'CONSTRAINT' : ''} TRIGGER inject_drift AFTER INSERT ON public.foundation_migrations
      ${deferred ? 'DEFERRABLE INITIALLY DEFERRED' : ''} FOR EACH ROW EXECUTE FUNCTION public.inject_drift()`);
    if (deferred) {
      await inject(8,'GRANT SELECT(layout) ON app_private.supplier_outputs TO app_runtime');
      const report = await run();
      assert.equal(report.result,'failed');
      assert.equal(report.stage,'verification');
      assert.equal(report.database_outcome,'committed');
      assert.deepEqual(report.after,nine);
      assert.deepEqual(report.attempted.map(x => x.outcome),['applied_committed','applied_committed']);
      await assert.rejects(verifySupplierPostflight(db,9),/role contract differs/);
      return;
    }
    const directory = await mkdtemp(join(tmpdir(),'supplier-pins-'));
    t.after(() => rm(directory,{recursive:true}));
    const file = (i: number) => `${nine[i]}.mjs`;
    for (let i=0;i<8;i++) await copyFile(join(migrationsDirectory,file(i)),join(directory,file(i)));
    for (const options of [{directory,expectedBefore:seven},{},{expectedBefore:seven.slice(1)},
      {expectedBefore:[...seven].reverse()},{expectedBefore:nine.slice(0,8)}]) {
      const report = await runMigrations(database,{target,...options});
      assert.equal(report.stage,'assets');
      assert.equal(report.database_outcome,'not_started');
      assert.deepEqual(report.attempted,[]);
    }
    await copyFile(join(migrationsDirectory,file(8)),join(directory,file(8)));
    for (const index of [6,7,8]) {
      await appendFile(join(directory,file(index)),'\n');
      const report = await runMigrations(database,{target,directory,expectedBefore:seven});
      assert.equal(report.stage,'assets');
      assert.equal(report.database_outcome,'not_started');
      await copyFile(join(migrationsDirectory,file(index)),join(directory,file(index)));
    }
    await db.query('ALTER ROLE app_operator CREATEROLE');
    const unsafe = await run();
    assert.equal(unsafe.database_outcome,'not_started');
    assert.deepEqual(unsafe.attempted,[]);
    await db.query('ALTER ROLE app_operator NOCREATEROLE');
    for (const [index,sql] of [
      [7,'GRANT SELECT(final_rows) ON app_private.supplier_outputs TO app_runtime'], // Valid only at nine.
      [7,'REVOKE SELECT(bytes) ON app_private.supplier_outputs FROM app_runtime'],
      [8,'REVOKE INSERT(quantity) ON app_private.bp_export_memberships FROM app_runtime'],
      [8,'GRANT UPDATE(digest) ON app_private.supplier_versions TO app_operator'],
    ] as const) {
      await inject(index,sql);
      const report = await run();
      assert.equal(report.result,'failed',sql);
      assert.equal(report.database_outcome,'rolled_back',sql);
      assert.equal(report.failed_version,nine[index]);
      assert.deepEqual(report.attempted,migrationManifest.slice(7,index+1).map(entry => ({ ...entry,outcome:'rolled_back' })));
      assert.deepEqual(report.after,seven);
      assert.deepEqual((await migrationStatus(database)).applied,seven);
      assert.equal((await db.query('SELECT id FROM suppliers')).rowCount,0);
      assert.deepEqual(await originals(),before);
      await verifySupplierPreflight(db);
      await db.query('DROP TRIGGER inject_drift ON public.foundation_migrations');
    }
    const report = await run();
    assert.equal(report.result,'success');
    assert.equal(report.database_outcome,'committed');
    assert.deepEqual(report.before,seven);
    assert.deepEqual(report.after,nine);
    assert.deepEqual(report.attempted,migrationManifest.slice(7,9).map(entry => ({ ...entry,outcome:'applied_committed' })));
    assert.deepEqual(await originals(),before);
    assert.deepEqual((await db.query('SELECT workspace_id,code FROM suppliers WHERE builtin_bp')).rows,[{ workspace_id:w,code:'BP' }]);
    await verifySupplierPostflight(db,9);
    await assert.rejects(verifySupplierPostflight(db,8),/role contract differs/);
    for (const sql of ['ALTER ROLE app_runtime BYPASSRLS','ALTER ROLE app_operator NOLOGIN','GRANT app_operator TO app_runtime',
      'GRANT SELECT(bytes) ON supplier_outputs TO PUBLIC','GRANT SELECT ON suppliers TO app_runtime',
      'GRANT UPDATE(document) ON supplier_runs TO app_runtime WITH GRANT OPTION',
      'REVOKE SELECT(configuration_revision) ON suppliers FROM app_runtime','REVOKE SELECT ON bp_batches FROM app_runtime',
      'REVOKE SELECT ON etsy_connections FROM app_runtime','GRANT EXECUTE ON FUNCTION bootstrap_bp() TO app_runtime',
      'ALTER TABLE workspaces DISABLE TRIGGER bootstrap_bp']) {
      await db.query(`BEGIN; ${sql}`);
      try { await assert.rejects(verifySupplierPostflight(db,9),/role contract differs/,sql); }
      finally { await db.query('ROLLBACK'); }
    }
    const replay = await run();
    assert.equal(replay.database_outcome,'not_started');
    assert.deepEqual(replay.attempted,[]);
    assert.deepEqual(replay.before,nine);
  });
}
