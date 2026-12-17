// Run only through fulfillment-local-check.mjs --supplier-managed on a fresh owned cluster.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { runner } from 'node-pg-migrate';
import { Client } from 'pg';
import { migrationsDirectory, runMigrations } from '../scripts/migrations.js';
import { verifySupplierPreflight, verifySupplierPostflight } from '../scripts/reader-roles.js';
import { expectedMigrations } from '../src/generated/migrations.js';
import { readOwnedEtsyFixture, supplierNineDirectory } from './etsy-fixture.js';

test('PG17 managed postgres: exact creator administration and transactional seed ownership', async t => {
  const owned = await readOwnedEtsyFixture();
  assert.equal(owned.port, 55442);
  const base = { host: '127.0.0.1', port: owned.port, database: 'etsy_fixture' };
  const admin = new Client({ ...base, user: 'supabase_admin', password: owned.password });
  await admin.connect();
  t.after(() => admin.end());
  assert.match((await admin.query('SHOW server_version')).rows[0].server_version, /^17\./);
  assert.equal((await admin.query('SELECT current_user::regrole::oid AS id')).rows[0].id, 10);
  const database = { ...base, user: 'postgres', password: randomUUID() };
  await admin.query(`CREATE ROLE postgres LOGIN CREATEROLE NOSUPERUSER PASSWORD '${database.password}';
    CREATE ROLE outsider NOLOGIN; ALTER DATABASE etsy_fixture OWNER TO postgres`);
  const db = new Client(database);
  await db.connect();
  t.after(() => db.end());
  const operator = { ...base, user: 'app_operator', password: randomUUID() };
  await db.query(`CREATE ROLE app_runtime LOGIN NOINHERIT; CREATE ROLE app_operator LOGIN NOINHERIT PASSWORD '${operator.password}'`);
  await runner({ dbClient: db, dir: migrationsDirectory, direction: 'up', count: 7,
    migrationsTable: 'foundation_migrations', schema: 'public', verbose: false });
  const seven = expectedMigrations.slice(0, 7);
  const directory = await supplierNineDirectory(t);
  const run = () => runMigrations(database, { directory, target: 'supabase:abcdefghijklmnopqrst', expectedBefore: seven });
  const seed = (await db.query("SELECT 'bp_seed_' || oid AS name FROM pg_database WHERE datname=current_database()")).rows[0].name;
  assert.equal(await verifySupplierPreflight(db), seed);
  const drift = async (sql: string, installed = false) => {
    await admin.query('BEGIN');
    try {
      await admin.query(sql);
      await admin.query('SET LOCAL SESSION AUTHORIZATION postgres');
      await assert.rejects(installed ? verifySupplierPostflight(admin, 9) : verifySupplierPreflight(admin), /role contract differs/, sql);
    } finally { await admin.query('ROLLBACK'); }
  };
  for (const sql of [
    'GRANT app_runtime TO postgres WITH SET TRUE',
    'GRANT app_operator TO postgres WITH INHERIT TRUE',
    'REVOKE ADMIN OPTION FOR app_runtime FROM postgres',
    'GRANT app_operator TO outsider WITH ADMIN TRUE, INHERIT FALSE, SET FALSE',
    'GRANT outsider TO app_runtime WITH INHERIT FALSE, SET FALSE',
    `GRANT app_runtime TO outsider WITH ADMIN TRUE, INHERIT FALSE, SET FALSE;
     GRANT app_runtime TO postgres WITH ADMIN TRUE, INHERIT FALSE, SET FALSE GRANTED BY outsider`,
    'ALTER SCHEMA app_private OWNER TO outsider',
    'ALTER TABLE public.foundation_migrations OWNER TO outsider',
    'GRANT SELECT ON public.foundation_migrations TO outsider',
    'SET LOCAL createrole_self_grant = inherit',
    `CREATE ROLE ${seed} NOLOGIN NOINHERIT`,
  ]) await t.test(sql, () => drift(sql));

  // With no temporary SET, PG17 refuses the real transfer despite ADMIN.
  await db.query('BEGIN');
  try {
    await db.query(`CREATE ROLE ${seed} NOLOGIN NOINHERIT; GRANT CREATE ON SCHEMA app_private TO ${seed};
      CREATE FUNCTION app_private.owner_probe() RETURNS int LANGUAGE sql AS 'SELECT 1'`);
    await assert.rejects(db.query(`ALTER FUNCTION app_private.owner_probe() OWNER TO ${seed}`), /must be able to SET ROLE/);
  } finally { await db.query('ROLLBACK'); }

  await db.query(`CREATE FUNCTION public.check_seed() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF current_setting('createrole_self_grant')<>'' OR pg_has_role(current_user,'${seed}','SET') THEN
        RAISE EXCEPTION 'temporary SET survived migration eight';
      END IF;
      IF NEW.name='${expectedMigrations[8]}' THEN GRANT SELECT ON public.foundation_migrations TO outsider; END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER check_seed AFTER INSERT ON public.foundation_migrations FOR EACH ROW EXECUTE FUNCTION public.check_seed()`);
  const failure = await run();
  assert.equal(failure.database_outcome, 'rolled_back');
  assert.equal(failure.failed_version, expectedMigrations[8]);
  assert.deepEqual(failure.after, seven);
  assert.equal((await db.query('SELECT to_regrole($1) AS role', [seed])).rows[0].role, null);
  await db.query('DROP TRIGGER check_seed ON public.foundation_migrations; DROP FUNCTION public.check_seed()');
  const result = await run();
  assert.equal(result.result, 'success');
  assert.deepEqual(result.after, expectedMigrations.slice(0, 9));
  await verifySupplierPostflight(db, 9);
  assert.deepEqual((await db.query(`SELECT pg_get_userbyid(proowner) AS owner,
    pg_has_role(current_user,proowner,'SET') AS can_set, has_schema_privilege(proowner,'app_private','CREATE') AS can_create
    FROM pg_proc WHERE oid='app_private.bootstrap_bp()'::regprocedure`)).rows, [{ owner: seed, can_set: false, can_create: false }]);
  const login = new Client(operator);
  await login.connect();
  try {
    const workspace = randomUUID(), owner = randomUUID();
    await login.query('BEGIN');
    await login.query(`INSERT INTO app_private.profiles(user_id,display_name) VALUES ($1,'Owner')`, [owner]);
    await login.query(`INSERT INTO app_private.workspaces(id,bootstrap_request_id,bootstrap_fingerprint,display_name)
      VALUES ($1,gen_random_uuid(),repeat('b',64),'Managed')`, [workspace]);
    await login.query(`INSERT INTO app_private.memberships(workspace_id,user_id,role_code,status) VALUES ($1,$2,'owner','active')`, [workspace,owner]);
    await login.query('COMMIT');
    assert.equal((await db.query('SELECT code FROM app_private.suppliers WHERE workspace_id=$1 AND builtin_bp', [workspace])).rows[0].code, 'BP');
  } finally { await login.end(); }
  await drift(`GRANT ${seed} TO postgres WITH SET TRUE`, true);
  await drift('GRANT app_operator TO postgres WITH INHERIT TRUE', true);
  await drift('GRANT UPDATE ON public.foundation_migrations TO app_runtime', true);
});
