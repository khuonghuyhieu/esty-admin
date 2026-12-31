import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { request } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { Client } from 'pg';
import { parseConfig } from '../src/config/config.js';
import { PostgresProbe } from '../src/connectivity/adapters/postgres.js';
import { expectedMigrations, migrationManifest } from '../src/generated/migrations.js';
import { migrate, migrationsDirectory } from '../scripts/migrations.js';
import { migrationFiles } from '../scripts/migration-files.mjs';
import { migrationStatus, runMigrations } from '../scripts/migrations.js';
import { saveMigrationReport } from '../scripts/migration-report.js';
import { manifestDigest } from '../scripts/migrations.js';
import { runRelease, reconcileRelease, assertSourceApproval } from '../scripts/release-core.js';
import type { Deployment, ReleaseInput } from '../scripts/release-core.js';
import { describeRetainedRun, readEvidence, readReleaseJournal, writeReleaseEvidence } from '../scripts/release-journal.js';
import type { ReleaseBinding, SupersessionApproval } from '../scripts/release-journal.js';
import type { DeploymentDiagnostics } from '../scripts/release-core.js';
import { parseDeployConfig, vercelDeployment } from '../scripts/vercel-deploy.js';
import { artifactFixture, fileTree, routineMigrationFixture } from './artifact-fixture.js';
import { assertContract, createApplication, get, startApi } from './helpers.js';
import { tlsPostgres } from './tls.js';
import { canonical, sha256, snapshotArtifact, verifyArtifact } from '../scripts/artifact.js';
import { authorizeRoutineMigration, continueRoutineMigration, executeRoutineMigration } from '../scripts/ci-migrations.js';
import type { RoutineMigrationPacket } from '../scripts/ci-migrations.js';
import { deliver } from '../scripts/ci-delivery.js';
import type { RoutineDeliveryApproval, RoutineProvider } from '../scripts/ci-provider.js';
import { strictDatabaseFixture } from './etsy-fixture.js';
import { historicalActivationChild } from './historical-activation-fixture.js';

const nextMigrationVersion = String(Number(expectedMigrations.at(-1)!.slice(0, 13)) + 1);

// Destructive operations are limited to newly created, randomly named databases
// on the exact synthetic Compose fixture. Never accept an arbitrary database URL.
function fixtureConfig() {
  const raw = process.env.TEST_DATABASE_URL;
  const profile = process.env.TEST_FIXTURE_PROFILE;
  assert.ok(profile === undefined || profile === 'activation001', 'Unknown synthetic fixture profile.');
  const port = profile === 'activation001' ? 55532 : 55432;
  assert.equal(raw, `postgresql://foundation_local:local_fixture_only@127.0.0.1:${port}/foundation_local`,
    'Set TEST_DATABASE_URL to the documented synthetic local fixture; integration tests refuse all other targets.');
  return parseConfig({ DATABASE_URL: raw });
}

async function waitForHttp(child: ChildProcess, origin: string, expectedStatus: number): Promise<void> {
  const deadline = AbortSignal.timeout(5000);
  while (!deadline.aborted) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error('Packaged API exited before accepting HTTP.');
    let response: Response | undefined;
    try {
      response = await fetch(origin + '/health/live', { redirect: 'error',
        signal: AbortSignal.any([deadline, AbortSignal.timeout(500)]) });
    } catch { /* Connection refusal is expected only while the child starts. */ }
    if (response) {
      await response.body?.cancel();
      assert.equal(response.status, expectedStatus);
      return;
    }
    await delay(25);
  }
  throw new Error('Packaged API did not accept HTTP within the startup bound.');
}

async function databaseFixture(t: TestContext) {
  const config = fixtureConfig();
  const admin = new Client(config.database);
  const name = `foundation_test_${randomUUID().replaceAll('-', '')}`;
  try {
    await admin.connect();
    // Serialize cluster-wide role ownership on the shared fixture database.
    // The session ends after cleanup; migration locks use the per-test database.
    await admin.query("SELECT pg_advisory_lock(hashtext('esty.integration'), hashtext('app_runtime'))");
    await admin.query(`CREATE DATABASE "${name}"`);
  } catch (error) { await admin.end(); throw error; }
  const database = { ...config.database, database: name };
  const client = new Client({ ...database, application_name: 'esty-admin-fixture-control' });
  let ownsRuntime = false;
  t.after(async () => {
    try {
      await client.end();
      await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      if (ownsRuntime) await admin.query('DROP ROLE app_runtime');
    } finally { await admin.end(); }
  });
  // Migration nine requires a pre-existing grantee. Never adopt or alter a cluster role.
  await admin.query('CREATE ROLE app_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS');
  ownsRuntime = true;
  await client.connect();
  const url = `postgresql://foundation_local:local_fixture_only@127.0.0.1:${config.database.port}/${name}`;
  return { admin, client, name, database, url };
}

test('L3 owned strict suffix keeps exact history and truthful rollback lost-COMMIT and cancellation outcomes',
  { skip: !process.env.ETSY_TEST_FIXTURE_DIRECTORY, timeout: 120000 }, async t => {
  for (const fault of ['exact', 'under-lock-drift', 'rollback', 'lost-commit', 'cancel']) await t.test(fault, async t => {
    const fixture = await strictDatabaseFixture(t);
    const directory = await realpath(await mkdtemp(join(tmpdir(), 'esty-l3-runner-'))), beforeDirectory = join(directory, 'before');
    t.after(() => rm(directory, { recursive: true, force: true }));
    await mkdir(beforeDirectory);
    for (const entry of migrationManifest.slice(0, 3)) await cp(join(migrationsDirectory, `${entry.name}.mjs`), join(beforeDirectory, `${entry.name}.mjs`));
    const initial = await runMigrations(fixture.database, { directory: beforeDirectory });
    assert.equal(initial.result, 'success'); assert.deepEqual(initial.after, expectedMigrations.slice(0, 3));
    // L3 is the historical Etsy 3→4 suffix, not the current supplier packet.
    const etsyFile = `${migrationManifest[3].name}.mjs`;
    await cp(join(migrationsDirectory, etsyFile), join(beforeDirectory, etsyFile));
    const script = join(directory, 'runner.mjs');
    await writeFile(script, `
      import fs from 'node:fs'; import {createRequire} from 'node:module';
      const {Client}=createRequire(${JSON.stringify(new URL('../../package.json', import.meta.url).pathname)})('pg');
      const owned=JSON.parse(fs.readFileSync(process.env.ETSY_TEST_FIXTURE_DIRECTORY+'/fixture.json','utf8'));
      if(owned.id!==${JSON.stringify(fixture.owned.id)} || owned.port!==${fixture.owned.port})throw Error('Owned fixture changed');
      const database={host:'127.0.0.1',port:owned.port,user:'postgres',password:owned.password,database:process.argv[2]};
      const fault=process.argv[3], controller=new AbortController(), query=Client.prototype.query;
      let locks=0;
      Client.prototype.query=async function(...args){
        const text=typeof args[0]==='string'?args[0]:args[0].text;
        if(fault==='rollback' && text.includes('CREATE TABLE app_private.etsy_connections'))return query.call(this,'SELECT 1/0');
        const result=await query.apply(this,args);
        if(text.startsWith('SELECT pg_try_advisory_lock(') && result.rows[0]?.lockObtained===true){
          locks++;
          if(fault==='under-lock-drift')await query.call(this,'DELETE FROM public.foundation_migrations WHERE name=$1',[${JSON.stringify(expectedMigrations[2])}]);
        }
        if(fault==='lost-commit' && text.trim().replace(/;$/,'').toUpperCase()==='COMMIT')throw Error('Synthetic lost COMMIT ACK');
        if(fault==='cancel' && text.includes('CREATE TABLE app_private.etsy_connections'))controller.abort();
        return result;
      };
      const {runMigrations}=await import(${JSON.stringify(new URL('../scripts/migrations.js', import.meta.url).href)});
      const report=await runMigrations(database,{directory:${JSON.stringify(beforeDirectory)},sourceRevision:${JSON.stringify('a'.repeat(40))},target:'local',
        expectedBefore:${JSON.stringify(expectedMigrations.slice(0, 3))},signal:controller.signal});
      console.log(JSON.stringify({report,locks}));
    `, { mode: 0o600 });
    const result = spawnSync(process.execPath, [script, fixture.name, fault], { encoding: 'utf8', timeout: 20000,
      env: { PATH: process.env.PATH, ETSY_TEST_FIXTURE_DIRECTORY: process.env.ETSY_TEST_FIXTURE_DIRECTORY } });
    assert.equal(result.status, 0, result.stderr);
    const { report, locks } = JSON.parse(result.stdout) as { report: import('../scripts/migrations.js').MigrationReport; locks: number };
    assert.equal(locks, 1, 'The real runner must not retry');
    assert.equal(report.database_outcome, fault === 'exact' ? 'committed' : fault === 'under-lock-drift' ? 'not_started'
      : fault === 'rollback' ? 'rolled_back' : 'unknown');
    assert.equal(report.result, fault === 'exact' ? 'success' : 'failed');
    assert.deepEqual(report.attempted, fault === 'under-lock-drift' ? [] : [{ ...migrationManifest[3]!,
      outcome: fault === 'exact' ? 'applied_committed' : fault === 'rollback' ? 'rolled_back' : 'unknown' }]);
    const status = await migrationStatus(fixture.database);
    const committed = fault === 'exact' || fault === 'lost-commit';
    assert.deepEqual(status.applied, expectedMigrations.slice(0, committed ? 4 : fault === 'under-lock-drift' ? 2 : 3));
    assert.equal((await fixture.client.query("SELECT to_regclass('app_private.etsy_connections') IS NOT NULL AS present")).rows[0].present, committed);
    assert.equal((await fixture.client.query("SELECT to_regclass('auth.sessions') IS NOT NULL AS present")).rows[0].present, false);
  });
});

test('fresh database, migrations twice, real HTTP readiness and dependency recovery', async t => {
  const fixture = await databaseFixture(t);
  const { app, origin } = await startApi(fixture.url);
  try {
    const pending = await get(origin, '/health/ready');
    assert.equal(pending.status, 503);
    assertContract(pending.body, 'Degraded');
    assert.equal(pending.body.reason, 'migrations_pending');
    assert.equal(await migrate(fixture.database), expectedMigrations.length);
    assert.equal(await migrate(fixture.database), 0);
    const history = await fixture.client.query('SELECT name FROM public.foundation_migrations');
    assert.deepEqual(history.rows, expectedMigrations.map(name => ({ name })));
    const ready = await get(origin, '/health/ready');
    assert.equal(ready.status, 200);
    assertContract(ready.body, 'Ready');

    await fixture.admin.query(`ALTER DATABASE "${fixture.name}" ALLOW_CONNECTIONS false`);
    try {
      await fixture.admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND application_name = $2', [fixture.name, 'esty-admin-foundation']);
      const began = performance.now();
      const down = await get(origin, '/health/ready');
      assert.equal(down.status, 503);
      assertContract(down.body, 'Degraded');
      assert.ok(performance.now() - began < 4000);
      assert.equal((await get(origin, '/health/live')).status, 200);
    } finally {
      await fixture.admin.query(`ALTER DATABASE "${fixture.name}" ALLOW_CONNECTIONS true`);
    }
    const recovered = await get(origin, '/health/ready');
    assert.equal(recovered.status, 200);
    assertContract(recovered.body, 'Ready');
  } finally { await app.close(); }
});

test('pool saturation and blocked SQL have bounded failures and recover without leaked clients', async t => {
  const fixture = await databaseFixture(t);
  await migrate(fixture.database);
  const { app, origin } = await startApi(fixture.url);
  const probe = app.get(PostgresProbe);
  try {
    const held = await Promise.all(Array.from({ length: 4 }, () => probe.pool.connect()));
    try {
      const began = performance.now();
      const responses = await Promise.all(Array.from({ length: 8 }, () => get(origin, '/health/ready')));
      assert.ok(performance.now() - began < 4000);
      for (const response of responses) {
        assert.equal(response.status, 503);
        assertContract(response.body, 'Degraded');
        assert.equal(response.body.reason, 'database_unavailable');
      }
      assert.equal(probe.pool.waitingCount, 0);
    } finally { for (const client of held) client.release(); }
    assert.equal((await get(origin, '/health/ready')).status, 200);
    await fixture.client.query('BEGIN');
    await fixture.client.query('LOCK TABLE public.foundation_migrations IN ACCESS EXCLUSIVE MODE');
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const began = performance.now();
        const blocked = await get(origin, '/health/ready');
        assert.equal(blocked.status, 503);
        assertContract(blocked.body, 'Degraded');
        assert.equal(blocked.body.reason, 'database_timeout');
        assert.ok(performance.now() - began < 4000);
      }
    } finally { await fixture.client.query('ROLLBACK'); }
    assert.equal((await get(origin, '/health/ready')).status, 200);
    assert.equal(probe.pool.waitingCount, 0);
  } finally { await app.close(); }
  assert.equal(probe.pool.totalCount, 0);
});

test('overall readiness deadline destroys a blocked query when driver timeouts cannot finish it', async t => {
  const fixture = await databaseFixture(t);
  await migrate(fixture.database);
  const config = parseConfig({ DATABASE_URL: fixture.url });
  // Raise driver limits only in this test to independently exercise the outer deadline.
  const app = await createApplication({
    ...config, database: { ...config.database, statement_timeout: 10000, query_timeout: 10000 },
  });
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();
  const probe = app.get(PostgresProbe);
  try {
    await fixture.client.query('BEGIN');
    await fixture.client.query('LOCK TABLE public.foundation_migrations IN ACCESS EXCLUSIVE MODE');
    try {
      const began = performance.now();
      const expired = await get(origin, '/health/ready');
      assert.equal(expired.status, 503);
      assertContract(expired.body, 'Degraded');
      assert.equal(expired.body.reason, 'database_timeout');
      assert.ok(performance.now() - began < 4000);
      assert.equal(probe.pool.totalCount, 0);
      assert.equal(probe.pool.waitingCount, 0);
    } finally { await fixture.client.query('ROLLBACK'); }
    assert.equal((await get(origin, '/health/ready')).status, 200);
  } finally { await app.close(); }
});

test('a failed migration rolls back schema and history, stays unready and can recover', async t => {
  const fixture = await databaseFixture(t);
  const directory = await mkdtemp(join(tmpdir(), 'esty-foundation-migrations-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await cp(migrationsDirectory, directory, { recursive: true });
  await writeFile(join(directory, `${nextMigrationVersion}-failure.mjs`),
    "export function up(pgm) { pgm.createSchema('rollback_probe'); pgm.sql('SELECT 1 / 0'); }\n");
  await assert.rejects(migrate(fixture.database, directory), /Migration failed/);
  const schemas = await fixture.client.query("SELECT nspname FROM pg_namespace WHERE nspname IN ('foundation', 'rollback_probe')");
  assert.deepEqual(schemas.rows, []);
  const history = await fixture.client.query("SELECT to_regclass('public.foundation_migrations') AS history");
  if (history.rows[0].history) {
    assert.deepEqual((await fixture.client.query('SELECT name FROM public.foundation_migrations')).rows, []);
  }
  const { app, origin } = await startApi(fixture.url);
  try {
    const pending = await get(origin, '/health/ready');
    assert.equal(pending.status, 503);
    assertContract(pending.body, 'Degraded');
    assert.equal(pending.body.reason, 'migrations_pending');
    assert.equal(await migrate(fixture.database), expectedMigrations.length);
    assert.equal((await get(origin, '/health/ready')).status, 200);
  } finally { await app.close(); }
});

test('an already applied initial migration cannot hide a pending or failed later migration', async t => {
  const fixture = await databaseFixture(t);
  await migrate(fixture.database);
  const directory = await mkdtemp(join(tmpdir(), 'esty-foundation-pending-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await cp(migrationsDirectory, directory, { recursive: true });
  // A two-file batch never ends at the forbidden ten-entry checkpoint on schema nine.
  const laterMigration = `${nextMigrationVersion}-later.mjs`;
  const finalMigration = `${Number(nextMigrationVersion) + 1}-final.mjs`;
  await writeFile(join(directory, laterMigration), "export function up(pgm) { pgm.sql('SELECT 1 / 0'); }\n");
  await writeFile(join(directory, finalMigration), "export function up(pgm) { pgm.sql('SELECT 2'); }\n");
  const app = await createApplication(parseConfig({ DATABASE_URL: fixture.url }), migrationFiles(directory).map(entry => entry.name));
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();
  try {
    const pending = await get(origin, '/health/ready');
    assert.equal(pending.status, 503);
    assertContract(pending.body, 'Degraded');
    assert.equal(pending.body.reason, 'migrations_pending');
    await assert.rejects(migrate(fixture.database, directory), /Migration failed/);
    const failed = await get(origin, '/health/ready');
    assert.equal(failed.status, 503);
    assertContract(failed.body, 'Degraded');
    assert.equal(failed.body.reason, 'migrations_pending');
    assert.deepEqual((await fixture.client.query('SELECT name FROM public.foundation_migrations')).rows,
      expectedMigrations.map(name => ({ name })));
    // A corrected release uses a new path; the v9 loader caches modules per process.
    const corrected = await mkdtemp(join(tmpdir(), 'esty-foundation-corrected-'));
    t.after(() => rm(corrected, { recursive: true, force: true }));
    await cp(directory, corrected, { recursive: true });
    await writeFile(join(corrected, laterMigration), "export function up(pgm) { pgm.sql('SELECT 1'); }\n");
    assert.equal(await migrate(fixture.database, corrected), 2);
    assert.equal((await get(origin, '/health/ready')).status, 200);
  } finally { await app.close(); }
});

test('real connection ignores conflicting ambient PG configuration', async t => {
  const fixture = await databaseFixture(t);
  const configModule = new URL('../operator/apps/api/build/src/config/config.js', import.meta.url).href;
  const program = `
    import { Client } from 'pg';
    import { loadConfig } from ${JSON.stringify(configModule)};
    const client = new Client(loadConfig().database);
    try {
      await client.connect();
      const result = await client.query('SELECT current_database() AS database, current_user AS username');
      console.log(JSON.stringify(result.rows));
    } finally { await client.end(); }
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', program], {
    cwd: new URL('../../', import.meta.url),
    env: {
      PATH: process.env.PATH, API_RUNTIME: 'local', DATABASE_URL: fixture.url,
      PGHOST: 'unexpected.invalid', PGPORT: '1', PGUSER: 'wrong',
      PGPASSWORD: 'wrong', PGDATABASE: 'wrong', PGSSLMODE: 'require',
      PGOPTIONS: '-c default_transaction_read_only=on -c search_path=missing',
    },
    encoding: 'utf8', timeout: 5000,
  });
  assert.equal(result.status, 0, 'Explicit application configuration must win over ambient pg defaults.');
  assert.deepEqual(JSON.parse(result.stdout), [{ database: fixture.name, username: 'foundation_local' }]);
});

test('hosted TLS verifies trust and hostname; warm pool pressure, timeout, abort and recovery stay bounded', { timeout: 20000 }, async t => {
  const fixture = await databaseFixture(t);
  await migrate(fixture.database);
  const hostname = 'aws-0-ap-northeast-2.pooler.supabase.com';
  const peer = await tlsPostgres(t, hostname);
  const wrongHost = await tlsPostgres(t, 'wrong-host.example');
  const env = {
    API_RUNTIME: 'vercel', VERCEL: '1', BROWSER_ORIGIN: 'https://test.example', PREVIEW_ACCESS_KEY: 'a'.repeat(64),
    SUPABASE_PROJECT_REF: 'eotmpaliqcxxcotrcols', SUPABASE_SESSION_HOST: hostname,
    SUPABASE_DATABASE_NAME: 'postgres', SUPABASE_DATABASE_USER: 'postgres.eotmpaliqcxxcotrcols',
    DATABASE_URL: `postgresql://postgres.eotmpaliqcxxcotrcols:synthetic-secret@${hostname}:5432/postgres`,
  };
  const headers = { Authorization: `Bearer ${env.PREVIEW_ACCESS_KEY}` };
  for (const [label, server, ca, expected] of [
    ['trusted', peer, peer.ca, 200],
    ['untrusted', peer, undefined, 503],
    ['wrong hostname', wrongHost, wrongHost.ca, 503],
  ] as const) {
    await t.test(label, async () => {
      const config = parseConfig({ ...env, DATABASE_CA_PEM: ca });
      // Only the test redirects transport and DB identity to the local fixture;
      // production TLS identity/trust settings remain intact.
      const app = await createApplication({
        ...config, database: { ...fixture.database, port: server.port, ssl: config.database.ssl },
      });
      await app.listen(0, '127.0.0.1');
      const origin = await app.getUrl();
      const probe = app.get(PostgresProbe);
      try {
        const began = performance.now();
        const result = await get(origin, '/health/ready', headers);
        assert.equal(result.status, expected);
        assert.ok(performance.now() - began < 4000);
        assert.equal((await get(origin, '/health/live', headers)).status, 200);
        assert.doesNotMatch(JSON.stringify(result.body), /synthetic-secret|pooler|certificate|SELECT/);
        if (expected === 503) {
          assertContract(result.body, 'Degraded');
          assert.equal(result.body.reason, 'database_unavailable');
          assert.equal(probe.pool.totalCount, 0);
          return;
        }
        assertContract(result.body, 'Ready');
        const initialConnections = server.connections;
        assert.equal((await get(origin, '/health/ready', headers)).status, 200);
        assert.equal(server.connections, initialConnections, 'warm requests reuse the same TLS connection');
        const held = await Promise.all([probe.pool.connect(), probe.pool.connect()]);
        try {
          const saturated = await get(origin, '/health/ready', headers);
          assert.equal(saturated.status, 503);
          assertContract(saturated.body, 'Degraded');
          assert.equal(saturated.body.reason, 'database_unavailable');
          assert.equal(probe.pool.totalCount, 2);
          assert.equal(probe.pool.waitingCount, 0);
        } finally { held.forEach(client => client.release()); }
        await fixture.client.query('BEGIN');
        await fixture.client.query('LOCK TABLE public.foundation_migrations IN ACCESS EXCLUSIVE MODE');
        try {
          const began = performance.now();
          const blocked = await get(origin, '/health/ready', headers);
          assert.equal(blocked.status, 503);
          assertContract(blocked.body, 'Degraded');
          assert.equal(blocked.body.reason, 'database_timeout');
          assert.ok(performance.now() - began < 4000);
          const acquired = once(probe.pool, 'acquire');
          const pending = request(origin + '/health/ready', { headers });
          pending.on('error', () => {});
          pending.end();
          await acquired;
          const removed = once(probe.pool, 'remove');
          pending.destroy();
          await removed;
          assert.equal(probe.pool.totalCount - probe.pool.idleCount, 0);
          assert.equal(probe.pool.waitingCount, 0);
        } finally { await fixture.client.query('ROLLBACK'); }
        assert.equal((await get(origin, '/health/ready', headers)).status, 200);
        // Exercise the real pg idle timer with live sockets; await removal, not a guessed sleep.
        while (probe.pool.totalCount > 0) await once(probe.pool, 'remove');
        assert.equal(probe.pool.totalCount, 0, 'idle hosted sessions drain without process shutdown');
        assert.equal((await get(origin, '/health/ready', headers)).status, 200);
      } finally { await app.close(); }
      assert.equal(probe.pool.totalCount, 0);
    });
  }
});

test('portable operator and compiled HTTP entrypoint work outside the repository; asset drift prevents DDL', { timeout: 30000 }, async t => {
  const fixture = await databaseFixture(t);
  const directory = await mkdtemp(join(tmpdir(), 'esty-operator-artifact-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await cp(new URL('../operator/', import.meta.url), directory, { recursive: true });
  const appRoot = join(directory, 'apps/api');
  const cli = join(appRoot, 'build/scripts/migrate.js');
  const env = { PATH: process.env.PATH, HOME: directory, DATABASE_URL: fixture.url, API_RUNTIME: 'local' };
  const run = () => spawnSync(process.execPath, [cli], { cwd: tmpdir(), env, encoding: 'utf8', timeout: 15000 });
  const statusCli = join(appRoot, 'build/scripts/migration-status.js');
  const statusBefore = spawnSync(process.execPath, [statusCli], { cwd: tmpdir(), env, encoding: 'utf8', timeout: 15000 });
  assert.equal(statusBefore.status, 0, statusBefore.stderr);
  assert.equal(JSON.parse(statusBefore.stdout).initialized, false);
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const second = run();
  assert.equal(second.status, 0, second.stderr);
  const statusAfter = spawnSync(process.execPath, [statusCli], { cwd: tmpdir(), env, encoding: 'utf8', timeout: 15000 });
  assert.equal(statusAfter.status, 0, statusAfter.stderr);
  assert.deepEqual(JSON.parse(statusAfter.stdout).applied, expectedMigrations);
  const migrationPath = join(appRoot, 'migrations', `${migrationManifest[0].name}.mjs`);
  await writeFile(migrationPath, (await readFile(migrationPath, 'utf8')) + '\nexport const changed = true;\n');
  const drift = run();
  assert.equal(drift.status, 1);
  assert.doesNotMatch(drift.stderr, /postgresql|local_fixture_only| at /);
  assert.deepEqual((await fixture.client.query('SELECT name FROM public.foundation_migrations')).rows,
    expectedMigrations.map(name => ({ name })));

  // Reserve an OS-selected local port, then launch the real staged entrypoint.
  const reservation = createServer();
  await new Promise<void>(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const address = reservation.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  const child = spawn(process.execPath, [join(appRoot, 'build/src/main.js')], {
    cwd: tmpdir(), env: { ...env, API_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  try {
    const origin = `http://127.0.0.1:${port}`;
    await waitForHttp(child, origin, 200);
    assert.equal((await get(origin, '/health/live')).status, 200);
    assert.equal((await get(origin, '/health/ready')).status, 200);
    assert.equal((await get(origin, '/unknown')).status, 404);
    // The web artifact reads its static manifest, not modified operator files.
    assert.doesNotMatch(output, /local_fixture_only|postgresql:\/\//);
  } finally {
    child.kill('SIGTERM');
    await new Promise<void>((resolve, reject) => {
      if (child.exitCode !== null) { resolve(); return; }
      const deadline = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Staged API failed to shut down.')); }, 4000);
      child.once('exit', () => { clearTimeout(deadline); resolve(); });
    });
  }
});

test('read-only status never initializes history; action and SQL failures identify the exact rolled-back version', async t => {
  for (const failure of ['action', 'sql']) {
    await t.test(failure, async t => {
      const fixture = await databaseFixture(t);
      const directory = await mkdtemp(join(tmpdir(), 'esty-report-fixture-'));
      t.after(() => rm(directory, { recursive: true, force: true }));
      await cp(migrationsDirectory, directory, { recursive: true });
      const version = `${nextMigrationVersion}-failed-version`;
      await writeFile(join(directory, `${version}.mjs`), failure === 'action'
        ? "export function up() { throw new Error('synthetic-password-do-not-log'); }\n"
        : "export function up(pgm) { pgm.sql(\"SELECT 'synthetic-password-do-not-log'::integer\"); }\n");
      const status = await migrationStatus(fixture.database, directory);
      assert.equal(status.initialized, false);
      assert.deepEqual(status.pending, [...expectedMigrations, version]);
      assert.equal((await fixture.client.query("SELECT to_regclass('public.foundation_migrations') AS name")).rows[0].name, null);
      const report = await runMigrations(fixture.database, { directory });
      assert.equal(report.result, 'failed');
      assert.equal(report.stage, 'migration');
      assert.equal(report.failed_version, version);
      assert.equal(report.database_outcome, 'rolled_back');
      assert.deepEqual(report.before, []);
      assert.deepEqual(report.after, []);
      assert.deepEqual(report.attempted.map(item => [item.name, item.outcome]),
        [...expectedMigrations, version].map(name => [name, 'rolled_back']));
      assert.doesNotMatch(JSON.stringify(report), /synthetic-password|SELECT|postgresql| at /);
      assert.equal((await fixture.client.query("SELECT to_regnamespace('foundation') AS name")).rows[0].name, null);
    });
  }
});

test('report-write failure preserves committed outcome and unexpected history blocks subsequent DDL', async t => {
  const fixture = await databaseFixture(t);
  const report = await runMigrations(fixture.database);
  assert.equal(report.database_outcome, 'committed');
  const directory = await mkdtemp(join(tmpdir(), 'esty-report-output-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const occupied = join(directory, 'file');
  await writeFile(occupied, 'keep');
  assert.equal(saveMigrationReport(report, occupied), false);
  assert.equal(report.reporting, 'failed');
  assert.equal(report.database_outcome, 'committed');
  assert.deepEqual((await migrationStatus(fixture.database)).applied, expectedMigrations);
  await fixture.client.query("INSERT INTO public.foundation_migrations(name, run_on) VALUES ('1792972800002-unexpected', now())");
  const failed = await runMigrations(fixture.database);
  assert.equal(failed.result, 'failed');
  assert.equal(failed.stage, 'lock/order');
  assert.equal(failed.database_outcome, 'not_started');
  assert.deepEqual(failed.attempted, []);
});

test('release serialization, failure boundaries and exact deployment identity use only disposable fixture databases', { timeout: 30000 }, async t => {
  for (const mode of ['migration-failure', 'deploy-failure', 'queued', 'wrong-commit', 'wrong-project', 'changed-id', 'domain-failure', 'provider-canceled', 'cancelled', 'timeout', 'success', 'locked']) {
    await t.test(mode, async t => {
      const fixture = await databaseFixture(t);
      const directory = await realpath(await mkdtemp(join(tmpdir(), 'esty-release-fixture-')));
      t.after(() => rm(directory, { recursive: true, force: true }));
      const migrations = join(directory, 'migrations');
      await cp(migrationsDirectory, migrations, { recursive: true });
      if (mode === 'migration-failure') await writeFile(join(migrations, `${nextMigrationVersion}-failure.mjs`),
        "export function up() { throw new Error('synthetic-provider-secret'); }\n");
      const revision = 'a'.repeat(40);
      const artifactDigest = 'c'.repeat(64);
      const controller = new AbortController();
      let deployCalls = 0;
      let smokeCalls = 0;
      let unlock!: () => void;
      let entered!: () => void;
      const enteredPromise = new Promise<void>(resolve => { entered = resolve; });
      const blocked = new Promise<void>(resolve => { unlock = resolve; });
      const identity = { provider: 'vercel', project: 'prj_synthetic', owner: 'team_synthetic', target: 'production' };
      let operation: DeploymentDiagnostics['operation'] = 'preflight';
      const deployment: Deployment = {
        identity,
        artifact: { revision, digest: artifactDigest, manifestDigest: manifestDigest(migrationFiles(migrations)) },
        diagnostics: () => ({ operation, request_state: 'not_started', category: 'unclassified', http_status: null, deploy_id: null }),
        async preflight() {},
        async trigger(_revision, _signal, checkpoints) {
          operation = 'create';
          const beforeUpload = await migrationStatus(fixture.database, migrations);
          assert.equal(beforeUpload.ordered, true);
          assert.deepEqual(beforeUpload.pending, []);
          assert.deepEqual(beforeUpload.unexpected, []);
          await checkpoints.beforeCreate();
          deployCalls++;
          if (mode === 'cancelled') { controller.abort(); return new Promise(() => {}); }
          if (mode === 'locked') { entered(); await blocked; }
          await checkpoints.acknowledged('dpl_synthetic');
          return { ...identity, id: 'dpl_synthetic', revision: mode === 'wrong-commit' ? 'b'.repeat(40) : revision,
            artifactDigest,
            project: mode === 'wrong-project' ? 'prj_other' : identity.project,
            status: mode === 'deploy-failure' ? 'failed' : mode === 'provider-canceled' ? 'canceled' : 'building' };
        },
        async inspect() { operation = 'inspect'; return { ...identity, id: mode === 'changed-id' ? 'dpl_other' : 'dpl_synthetic', revision, artifactDigest,
          status: ['timeout', 'queued'].includes(mode) ? 'building' : 'ready' }; },
        async smoke() { operation = 'smoke'; smokeCalls++; if (mode === 'domain-failure') throw new Error('synthetic-provider-secret'); },
      };
      const input = { revision, digest: manifestDigest(migrationFiles(migrations)), artifactDigest, target: 'local', database: fixture.database,
        mode: 'migrate' as const,
        reportDirectory: join(directory, 'reports'), pollMs: 1, timeoutMs: ['timeout', 'queued'].includes(mode) ? 1000 : 5000,
        signal: controller.signal, verifySource: async () => {},
        prepare: async () => ({ directory: migrations, deployment, dispose: async () => {} }) };
      const pending = runRelease(input);
      if (mode === 'locked') {
        await enteredPromise;
        const concurrent = await runRelease(input);
        assert.equal(concurrent.result, 'failed');
        assert.equal(concurrent.deployment, 'not_started');
        assert.equal(deployCalls, 1);
        unlock();
      }
      const completed = await pending;
      const result = JSON.parse(await readFile(join(input.reportDirectory, `${completed.run_id}.json`), 'utf8')) as typeof completed;
      const lockPresent = await readFile(join(input.reportDirectory, 'operator.lock')).then(() => true, error => {
        assert.equal(error.code, 'ENOENT');
        return false;
      });
      assert.equal(lockPresent, result.lock_retained);
      assert.doesNotMatch(JSON.stringify(result), /synthetic-provider-secret|postgresql|SELECT|local_fixture_only/);
      if (mode === 'migration-failure') {
        assert.equal(deployCalls, 0);
        assert.equal(result.migration?.database_outcome, 'rolled_back');
      } else {
        assert.equal(result.migration?.database_outcome, 'committed');
        assert.deepEqual((await migrationStatus(fixture.database)).applied, expectedMigrations);
      }
      assert.equal(result.result, ['success', 'locked'].includes(mode) ? 'success' : 'failed');
      assert.equal(smokeCalls, ['success', 'locked', 'domain-failure'].includes(mode) ? 1 : 0);
      assert.equal(result.lock_retained, ['queued', 'wrong-commit', 'wrong-project', 'changed-id', 'domain-failure', 'provider-canceled', 'cancelled', 'timeout'].includes(mode));
      assert.equal(result.reporting, 'written');
    });
  }
});

test('release failure retains acknowledged deployment and blocks duplicate execution after inspection transport failure', async t => {
  const fixture = await databaseFixture(t);
  const packaged = await artifactFixture();
  t.after(packaged.dispose);
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'esty-release-diagnostic-')));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const artifact = packaged.artifact;
  const config = parseDeployConfig({ VERCEL_TOKEN: 'synthetic-provider-token', VERCEL_PROJECT_ID: artifact.manifest.target.project,
    VERCEL_SCOPE: artifact.manifest.target.scope, VERCEL_TEAM_ID: artifact.manifest.target.owner, REPOSITORY: artifact.manifest.source.repository,
    DEPLOYMENT_TARGET: 'production', PREVIEW_ACCESS_KEY: 'c'.repeat(64), API_ORIGIN: 'https://api.fizzyglobalco.com', BROWSER_ORIGIN: 'https://app.fizzyglobalco.com' });
  let creates = 0;
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://api.vercel.com');
    if (url.pathname === `/v9/projects/${config.VERCEL_PROJECT_ID}`) return Response.json({
      id: config.VERCEL_PROJECT_ID, name: 'esty-admin-api', accountId: config.VERCEL_TEAM_ID, rootDirectory: 'apps/api', framework: 'nestjs',
      nodeVersion: '24.x', buildCommand: null, installCommand: null, outputDirectory: null,
      link: { type: 'github', org: 'synthetic', repo: 'repository', repoId: 123, productionBranch: 'main', deployHooks: [] },
    });
    if (url.pathname.endsWith('/domains/api.fizzyglobalco.com')) return Response.json({ name: 'api.fizzyglobalco.com', projectId: config.VERCEL_PROJECT_ID, verified: true });
    if (url.pathname === '/v2/files' && init?.method === 'POST') return new Response(null, { status: 200 });
    if (url.pathname === '/v13/deployments' && init?.method === 'POST') { creates++; return Response.json({ id: 'dpl_acknowledged' }); }
    if (url.pathname === '/v13/deployments/dpl_acknowledged') throw new TypeError('synthetic-private-message', {
      cause: Object.assign(new Error('synthetic-private-cause'), { code: 'ECONNRESET' }),
    });
    throw new Error('Unexpected synthetic route; no network fallback.');
  };
  const deployment = vercelDeployment(config, artifact, transport);
  const input = { revision: artifact.manifest.source.revision, digest: artifact.manifest.migrationDigest, artifactDigest: artifact.digest,
    mode: 'migrate' as const,
    target: 'local', database: fixture.database, reportDirectory: join(directory, 'reports'), verifySource: async () => {},
    prepare: async () => ({ directory: join(artifact.root, 'operator/apps/api/migrations'), deployment, dispose: async () => {} }) };
  const completed = await runRelease(input);
  const persisted = JSON.parse(await readFile(join(input.reportDirectory, completed.run_id + '.json'), 'utf8')) as typeof completed;
  assert.equal(persisted.result, 'failed'); assert.equal(persisted.deployment, 'unknown'); assert.equal(persisted.lock_retained, true);
  assert.equal(persisted.migration?.database_outcome, 'committed'); assert.equal(persisted.deploy_id, 'dpl_acknowledged');
  assert.deepEqual(persisted.deployment_diagnostics, {
    operation: 'inspect', request_state: 'in_flight', category: 'tcp', http_status: null, deploy_id: 'dpl_acknowledged',
  });
  assert.doesNotMatch(JSON.stringify(persisted), /synthetic-private|synthetic-provider-token|postgresql|local_fixture_only|ECONNRESET/);
  const blocked = await runRelease(input);
  assert.equal(blocked.result, 'failed'); assert.equal(blocked.migration, null); assert.equal(creates, 1);
  const lock = JSON.parse(await readFile(join(input.reportDirectory, 'operator.lock'), 'utf8'));
  assert.equal(lock.binding.run_id, completed.run_id);
});

test('packaged HTTP entrypoint protects routes and verifies loopback TLS outside repository cwd', { timeout: 20000 }, async t => {
  const fixture = await databaseFixture(t);
  await migrate(fixture.database);
  const hostname = 'aws-0-ap-northeast-2.pooler.supabase.com';
  const peer = await tlsPostgres(t, hostname);
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'esty-vercel-mode-')));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await cp(new URL('../operator/', import.meta.url), directory, { recursive: true });
  let runtime = directory, entry = join(directory, 'apps/api/build/src/main.js');
  if (process.env.NATIVE_ARTIFACT) {
    const artifact = await snapshotArtifact(verifyArtifact(process.env.NATIVE_ARTIFACT, process.env.NATIVE_ARTIFACT_SHA256!));
    t.after(artifact.dispose);
    runtime = join(artifact.root, '.vercel/output/functions/index.func');
    entry = join(runtime, 'apps/api/src/main.js');
    t.diagnostic(`Exercising sealed native handler: ${artifact.digest}`);
  }
  // Test-only transport/DB identity remapping. The copied main/config/guard/TLS
  // code remains unchanged; no DNS or connection can reach the cloud tuple.
  const preload = join(directory, 'synthetic-transport.mjs');
  await writeFile(preload, `import {createRequire} from 'node:module';
const {Client}=createRequire(${JSON.stringify(join(runtime, 'apps/api/package.json'))})('pg');
import net from 'node:net';
import http from 'node:http';
const listen = http.Server.prototype.listen;
http.Server.prototype.listen = function(port, ...args) {
  if (typeof port !== 'number') throw new Error('Only loopback TCP listeners are permitted in this test');
  return listen.call(this, port, '127.0.0.1', ...args.filter(value => typeof value === 'function'));
};
const socketConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function(...args) {
  const host = typeof args[0] === 'number' ? args[1] : args[0]?.host;
  if (host !== '127.0.0.1') throw new Error('Non-loopback test connection blocked');
  return socketConnect.apply(this, args);
};
const original=Client.prototype.connect;
Client.prototype.connect=function(...args) {
  if(this.connectionParameters.host!==${JSON.stringify(hostname)} || this.connectionParameters.port!==5432) throw new Error('Unapproved test transport');
  const transport = ${JSON.stringify({ host: '127.0.0.1', port: peer.port, user: fixture.database.user, password: fixture.database.password, database: fixture.name })};
  Object.assign(this.connectionParameters, transport);
  Object.assign(this, transport);
  return original.apply(this,args);
};\n`);
  const reservation = createServer();
  await new Promise<void>(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const address = reservation.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  const key = 'a'.repeat(64);
  const nodeArgs = ['--import', preload, entry];
  const executable = process.platform === 'darwin' ? '/usr/bin/sandbox-exec' : process.execPath;
  const childArgs = process.platform === 'darwin' ? ['-p', '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip \"localhost:*\"))', process.execPath, ...nodeArgs] : nodeArgs;
  const child = spawn(executable, childArgs, {
    cwd: tmpdir(), env: { PATH: process.env.PATH, API_RUNTIME: 'vercel', VERCEL: '1', PORT: String(port),
      BROWSER_ORIGIN: 'https://app.fizzyglobalco.com', PREVIEW_ACCESS_KEY: key, DATABASE_CA_PEM: peer.ca,
      SUPABASE_PROJECT_REF: 'eotmpaliqcxxcotrcols', SUPABASE_SESSION_HOST: hostname,
      SUPABASE_DATABASE_NAME: 'postgres', SUPABASE_DATABASE_USER: 'postgres.eotmpaliqcxxcotrcols',
      DATABASE_URL: `postgresql://postgres.eotmpaliqcxxcotrcols:synthetic-only@${hostname}:5432/postgres`,
    }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  try {
    const origin = `http://127.0.0.1:${port}`;
    await waitForHttp(child, origin, 401);
    assert.equal((await get(origin, '/health/ready')).status, 401);
    for (const token of ['malformed', 'b'.repeat(64)]) {
      assert.equal((await get(origin, '/health/ready', { Authorization: `Bearer ${token}` })).status, 401);
    }
    for (const [browserOrigin, status] of [['https://app.fizzyglobalco.com', 204], ['https://untrusted.example', 401]] as const) {
      const response = await fetch(origin + '/health/ready', { method: 'OPTIONS',
        headers: { Origin: browserOrigin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' } });
      assert.equal(response.status, status);
      if (status === 204) assert.equal(response.headers.get('access-control-allow-origin'), browserOrigin);
      await response.arrayBuffer();
    }
    assert.equal(peer.connections, 0);
    const headers = { Authorization: `Bearer ${key}` };
    for (const [path, status] of [['/health/live', 200], ['/health/ready', 200], ['/unknown', 404]] as const) {
      const response = await fetch(origin + path, { headers, signal: AbortSignal.timeout(4500) });
      assert.equal(response.status, status);
      await response.arrayBuffer();
    }
    assert.ok(peer.connections > 0);
    await fixture.admin.query(`ALTER DATABASE "${fixture.name}" ALLOW_CONNECTIONS false`);
    await fixture.admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND application_name=$2', [fixture.name, 'esty-admin-foundation']);
    try {
      assert.equal((await fetch(origin + '/health/live', { headers })).status, 200);
      assert.equal((await fetch(origin + '/health/ready', { headers })).status, 503);
    } finally { await fixture.admin.query(`ALTER DATABASE "${fixture.name}" ALLOW_CONNECTIONS true`); }
    assert.equal((await fetch(origin + '/health/ready', { headers })).status, 200);
    await fixture.client.query('BEGIN; LOCK TABLE public.foundation_migrations IN ACCESS EXCLUSIVE MODE');
    // Observe from autocommit: the lock-holding transaction caches pg_stat_activity snapshots.
    try {
      const controller = new AbortController();
      const pending = fetch(origin + '/health/ready', { headers, signal: controller.signal }).catch(() => undefined);
      const deadline = Date.now() + 3000;
      let waiting = false;
      while (Date.now() < deadline) {
        const active = await fixture.admin.query("SELECT 1 FROM pg_stat_activity WHERE datname=$1 AND application_name='esty-admin-foundation' AND wait_event_type='Lock'", [fixture.name]);
        if (active.rowCount) { waiting = true; break; }
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      assert.equal(waiting, true);
      controller.abort(); await pending;
      let active = 1;
      while (Date.now() < deadline) {
        const result = await fixture.admin.query("SELECT 1 FROM pg_stat_activity WHERE datname=$1 AND application_name='esty-admin-foundation' AND state='active'", [fixture.name]);
        active = result.rowCount ?? 0;
        if (!active) break;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      assert.equal(active, 0);
    } finally { await fixture.client.query('ROLLBACK'); }
    assert.equal((await fetch(origin + '/health/ready', { headers })).status, 200);
    assert.doesNotMatch(output, /synthetic-only|postgresql|BEGIN CERTIFICATE/);
  } finally {
    child.kill('SIGTERM');
    await new Promise<void>((resolve, reject) => {
      if (child.exitCode !== null) { resolve(); return; }
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Vercel-mode process shutdown timed out.')); }, 4000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
    });
  }
});

test('cancelled migration reports unknown safely; CLI report-write failure does not relabel a committed database', async t => {
  const fixture = await databaseFixture(t);
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'esty-cancel-report-')));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const migrations = join(directory, 'migrations');
  await cp(migrationsDirectory, migrations, { recursive: true });
  const event = `esty-migration-${randomUUID()}`;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once(event, cancel);
  t.after(() => process.removeListener(event, cancel));
  await writeFile(join(migrations, `${nextMigrationVersion}-cancelled.mjs`),
    `export async function up() { process.emit(${JSON.stringify(event)}); await new Promise(() => {}); }\n`);
  const report = await runMigrations(fixture.database, { directory: migrations, signal: controller.signal });
  assert.equal(report.result, 'failed');
  assert.equal(report.stage, 'migration');
  assert.equal(report.failed_version, `${nextMigrationVersion}-cancelled`);
  assert.equal(report.database_outcome, 'unknown');
  assert.ok(report.attempted.every(item => item.outcome === 'unknown'));
  const occupied = join(directory, 'not-a-directory');
  await writeFile(occupied, 'preserve');
  const cli = new URL('../scripts/migrate.js', import.meta.url);
  const result = spawnSync(process.execPath, [cli.pathname, '--report-dir', occupied], {
    cwd: tmpdir(), env: { PATH: process.env.PATH, DATABASE_URL: fixture.url }, encoding: 'utf8', timeout: 15000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /database=committed; report=failed/);
  assert.doesNotMatch(result.stdout + result.stderr, /postgresql|local_fixture_only|SELECT/);
  assert.deepEqual((await migrationStatus(fixture.database)).applied, expectedMigrations);
});

async function currentReleaseFixture(t: TestContext, initialize = true) {
  const db = await databaseFixture(t);
  const previousId = randomUUID(), previousRevision = 'd'.repeat(40);
  const packaged = await artifactFixture('release', await readFile(join(migrationsDirectory, `${expectedMigrations[0]}.mjs`), 'utf8'));
  t.after(packaged.dispose);
  const artifact = packaged.artifact;
  if (initialize) assert.equal((await runMigrations(db.database, { sourceRevision: previousRevision, target: 'local',
    directory: join(artifact.root, 'operator/apps/api/migrations') })).result, 'success');
  const directory = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'esty-current-release-')));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const reportDirectory = join(directory, 'reports'); fs.mkdirSync(reportDirectory, { mode: 0o700 });
  writeReleaseEvidence(join(reportDirectory, 'operator.lock'), { run_id: previousId, revision: previousRevision });
  writeReleaseEvidence(join(reportDirectory, `${previousId}.json`), {
    run_id: previousId, revision: previousRevision, artifact_digest: 'e'.repeat(64), manifest_digest: artifact.manifest.migrationDigest,
    target: 'local', result: 'failed', stage: 'deploy', deployment: 'unknown', deploy_id: null, lock_retained: true, reporting: 'written',
    migration: { result: 'success', database_outcome: 'committed', manifest_digest: artifact.manifest.migrationDigest, source_revision: previousRevision },
  });
  const binding: ReleaseBinding = { run_id: randomUUID(), revision: artifact.manifest.source.revision, artifact_digest: artifact.digest,
    manifest_digest: artifact.manifest.migrationDigest, target: 'local', schema_mode: 'current-schema-only' };
  const previous = describeRetainedRun(reportDirectory, previousId);
  const approval: SupersessionApproval = { version: 1, decision: 'accept-late-create-alias-risk-and-unresolved-https', previous, next: binding };
  const config = parseDeployConfig({ VERCEL_TOKEN: 'synthetic-provider-token', VERCEL_PROJECT_ID: artifact.manifest.target.project,
    VERCEL_SCOPE: artifact.manifest.target.scope, VERCEL_TEAM_ID: artifact.manifest.target.owner, REPOSITORY: artifact.manifest.source.repository,
    DEPLOYMENT_TARGET: 'production', PREVIEW_ACCESS_KEY: 'c'.repeat(64), API_ORIGIN: 'https://api.fizzyglobalco.com', BROWSER_ORIGIN: 'https://app.fizzyglobalco.com' });
  const counts = { creates: 0, inspections: 0 };
  const behavior: { create?: () => Promise<Response>; inspectFailure?: boolean; beforeInspect?: () => void } = {};
  const transport: typeof fetch = async (value, init) => {
    const url = new URL(String(value)), headers = new Headers(init?.headers);
    assert.equal(init?.redirect, 'error');
    if (url.origin === 'https://api.vercel.com') {
      assert.equal(headers.get('authorization'), `Bearer ${config.VERCEL_TOKEN}`);
      if (url.pathname === `/v9/projects/${config.VERCEL_PROJECT_ID}`) return Response.json({
        id: config.VERCEL_PROJECT_ID, name: 'esty-admin-api', accountId: config.VERCEL_TEAM_ID, rootDirectory: 'apps/api', framework: 'nestjs',
        nodeVersion: '24.x', buildCommand: null, installCommand: null, outputDirectory: null,
        link: { type: 'github', org: 'synthetic', repo: 'repository', repoId: 123, productionBranch: 'main', deployHooks: [] },
      });
      if (url.pathname.endsWith('/domains/api.fizzyglobalco.com')) return Response.json({ name: 'api.fizzyglobalco.com', projectId: config.VERCEL_PROJECT_ID, verified: true });
      if (url.pathname === '/v2/files' && init?.method === 'POST') return new Response(null, { status: 200 });
      if (url.pathname === '/v13/deployments' && init?.method === 'POST') {
        counts.creates++;
        assert.equal(readReleaseJournal(reportDirectory, binding).create_intent, true);
        return behavior.create ? behavior.create() : Response.json({ id: 'dpl_synthetic' });
      }
      if (url.pathname === '/v13/deployments/dpl_synthetic') {
        counts.inspections++; behavior.beforeInspect?.();
        if (behavior.inspectFailure) throw new TypeError('synthetic-private-error', { cause: { code: 'ECONNRESET' } });
        return Response.json({ id: 'dpl_synthetic', projectId: config.VERCEL_PROJECT_ID, ownerId: config.VERCEL_TEAM_ID, target: 'production', readyState: 'READY' });
      }
      if (url.pathname === '/v6/deployments/dpl_synthetic/files') return Response.json(fileTree(artifact));
      if (url.pathname === '/v4/aliases/api.fizzyglobalco.com') return Response.json({
        alias: 'api.fizzyglobalco.com', projectId: config.VERCEL_PROJECT_ID, deploymentId: 'dpl_synthetic', deployment: { id: 'dpl_synthetic' },
      });
      throw new Error('Unexpected synthetic provider request; no network fallback.');
    }
    assert.equal(url.origin, config.API_ORIGIN);
    if (init?.method === 'OPTIONS') return headers.get('origin') === config.BROWSER_ORIGIN
      ? new Response(null, { status: 204, headers: { 'access-control-allow-origin': config.BROWSER_ORIGIN } }) : new Response(null, { status: 401 });
    if (headers.get('authorization') !== `Bearer ${config.PREVIEW_ACCESS_KEY}`) return Response.json({ status: 'unauthorized' }, { status: 401 });
    if (url.pathname === '/health/live') return Response.json({ status: 'ok' });
    if (url.pathname === '/health/ready') return Response.json({ status: 'ready', database: 'up', migrations: 'current' });
    if (url.pathname === '/__release_unknown_route') return new Response(null, { status: 404 });
    throw new Error('Unexpected synthetic API request; no network fallback.');
  };
  const input: ReleaseInput = {
    revision: binding.revision, digest: binding.manifest_digest, artifactDigest: binding.artifact_digest, target: 'local',
    mode: 'current-schema-only', supersession: approval, database: db.database, reportDirectory,
    async verifySource() {
      assertSourceApproval({ revision: artifact.manifest.source.revision, dirty: false, digest: artifact.manifest.migrationDigest }, input.revision, input.digest);
      verifyArtifact(artifact.root, input.artifactDigest);
    },
    prepare: async () => ({ directory: join(artifact.root, 'operator/apps/api/migrations'),
      deployment: vercelDeployment(config, artifact, transport), dispose: async () => {} }),
  };
  return { db, directory, reportDirectory, artifact, binding, approval, input, counts, behavior,
    unchanged: () => assert.deepEqual(describeRetainedRun(reportDirectory, previousId), previous) };
}
function reportBytes(directory: string): Record<string, string> {
  const result: Record<string, string> = {};
  function visit(path: string) {
    for (const entry of fs.readdirSync(path, { withFileTypes: true })) {
      const file = join(path, entry.name);
      if (entry.isDirectory()) visit(file);
      else result[file.slice(directory.length)] = fs.readFileSync(file).toString('base64');
    }
  }
  visit(directory); return result;
}
function observeQueries(t: TestContext) {
  const query = Client.prototype.query;
  const statements: string[] = [];
  t.mock.method(Client.prototype, 'query', function (this: Client, ...args: any[]) {
    statements.push(typeof args[0] === 'string' ? args[0] : args[0]?.text ?? '');
    return (query as any).apply(this, args);
  });
  return statements;
}

test('current-schema-only release performs read-only SQL and reconciles the exact durable ID without another create', async t => {
  const fixture = await currentReleaseFixture(t);
  const before = (await fixture.db.client.query('SELECT name, run_on FROM public.foundation_migrations ORDER BY id')).rows;
  fixture.behavior.beforeInspect = () => assert.equal(readReleaseJournal(fixture.reportDirectory, fixture.binding).deploy_id, 'dpl_synthetic');
  const statements = observeQueries(t);
  const report = await runRelease(fixture.input);
  assert.equal(report.result, 'success'); assert.equal(report.migration, null); assert.equal(report.schema_status, 'current');
  assert.equal(report.lock_retained, true); assert.equal(report.deploy_id, 'dpl_synthetic'); assert.equal(fixture.counts.creates, 1);
  const evidence = reportBytes(fixture.reportDirectory);
  const reconciled = await reconcileRelease(fixture.input, report.run_id);
  assert.equal(reconciled.deploy_id, report.deploy_id); assert.equal(reconciled.http, 'verified');
  assert.equal(reconciled.operation, 'read-only-reconciliation');
  assert.deepEqual(reportBytes(fixture.reportDirectory), evidence);
  const blocked = await runRelease(fixture.input);
  assert.equal(blocked.result, 'failed'); assert.equal(fixture.counts.creates, 1);
  assert.deepEqual(reportBytes(fixture.reportDirectory), evidence);
  assert.deepEqual((await fixture.db.client.query('SELECT name, run_on FROM public.foundation_migrations ORDER BY id')).rows, before);
  assert.ok(statements.includes('BEGIN READ ONLY'));
  assert.deepEqual(statements.filter(sql => !/^(SELECT\b|BEGIN READ ONLY$|COMMIT$)/i.test(sql)), []);
  fixture.unchanged();
});

test('current-schema-only refuses noncurrent history and checksum manifest revision artifact drift before create', async t => {
  for (const mode of ['uninitialized', 'pending', 'unexpected', 'unordered', 'checksum', 'manifest', 'revision', 'artifact']) {
    await t.test(mode, async t => {
      const fixture = await currentReleaseFixture(t, mode !== 'uninitialized');
      if (mode === 'pending') await fixture.db.client.query('DELETE FROM public.foundation_migrations');
      if (mode === 'unexpected') await fixture.db.client.query("INSERT INTO public.foundation_migrations(name, run_on) VALUES ('1792972800001-unexpected', now())");
      if (mode === 'unordered') await fixture.db.client.query('INSERT INTO public.foundation_migrations(name, run_on) VALUES ($1, now())', [expectedMigrations[0]]);
      if (mode === 'checksum') {
        const directory = join(fixture.directory, 'altered-migrations');
        await cp(migrationsDirectory, directory, { recursive: true });
        await writeFile(join(directory, `${expectedMigrations[0]}.mjs`), 'export function up() {}\n');
        const prepare = fixture.input.prepare;
        fixture.input.prepare = async () => ({ ...await prepare(), directory });
      }
      if (mode === 'manifest') fixture.input.digest = '0'.repeat(64);
      if (mode === 'revision') fixture.input.revision = '0'.repeat(40);
      if (mode === 'artifact') fixture.input.artifactDigest = '0'.repeat(64);
      const statements = observeQueries(t);
      const result = await runRelease(fixture.input);
      assert.equal(result.result, 'failed'); assert.equal(result.migration, null); assert.equal(fixture.counts.creates, 0);
      assert.deepEqual(statements.filter(sql => !/^(SELECT\b|BEGIN READ ONLY$|COMMIT$)/i.test(sql)), []);
      fixture.unchanged();
    });
  }
});

test('current-schema-only unknown and acknowledged failures retain evidence and never create during reconciliation', async t => {
  for (const mode of ['lost-create-response', 'inspect-failure']) await t.test(mode, async t => {
    const fixture = await currentReleaseFixture(t);
    if (mode === 'lost-create-response') fixture.behavior.create = async () => { throw new TypeError('synthetic-private-error', { cause: { code: 'ECONNRESET' } }); };
    else fixture.behavior.inspectFailure = true;
    const failed = await runRelease(fixture.input);
    assert.equal(failed.result, 'failed'); assert.equal(failed.migration, null); assert.equal(failed.deployment, 'unknown');
    assert.equal(failed.lock_retained, true); assert.equal(fixture.counts.creates, 1);
    assert.equal(failed.deploy_id, mode === 'inspect-failure' ? 'dpl_synthetic' : null);
    const evidence = reportBytes(fixture.reportDirectory);
    fixture.behavior.inspectFailure = false;
    const reconciled = await reconcileRelease(fixture.input, failed.run_id);
    assert.equal(reconciled.deploy_id, failed.deploy_id);
    assert.equal(reconciled.http, mode === 'inspect-failure' ? 'verified' : 'not_checked');
    assert.deepEqual(reportBytes(fixture.reportDirectory), evidence);
    assert.equal((await runRelease(fixture.input)).result, 'failed');
    assert.equal(fixture.counts.creates, 1);
    assert.deepEqual(reportBytes(fixture.reportDirectory), evidence);
    assert.doesNotMatch(JSON.stringify(failed), /synthetic-private|postgresql|local_fixture_only|ECONNRESET/);
    fixture.unchanged();
  });
});

test('current-schema-only late acknowledgement after cancellation is durable without rewriting the failed report', async t => {
  const fixture = await currentReleaseFixture(t), controller = new AbortController();
  fixture.input.signal = controller.signal;
  let accepted!: () => void, respond!: (value: Response) => void, persisted!: () => void;
  const entered = new Promise<void>(resolve => { accepted = resolve; });
  const response = new Promise<Response>(resolve => { respond = resolve; });
  const durable = new Promise<void>(resolve => { persisted = resolve; });
  fixture.behavior.create = () => { accepted(); return response; };
  const open = fs.openSync, sync = fs.fsyncSync, close = fs.closeSync, descriptors = new Map<number, string>();
  t.mock.method(fs, 'openSync', (...args: Parameters<typeof fs.openSync>) => { const fd = open(...args); descriptors.set(fd, String(args[0])); return fd; });
  t.mock.method(fs, 'closeSync', (fd: number) => { descriptors.delete(fd); return close(fd); });
  t.mock.method(fs, 'fsyncSync', (fd: number) => { sync(fd); if (descriptors.get(fd)?.endsWith('/acknowledged.json')) persisted(); });
  const pending = runRelease(fixture.input);
  await entered; controller.abort();
  const failed = await pending;
  const reportPath = join(fixture.reportDirectory, `${failed.run_id}.json`), original = fs.readFileSync(reportPath);
  assert.equal(failed.deploy_id, null); assert.equal(failed.lock_retained, true);
  respond(Response.json({ id: 'dpl_synthetic' }));
  await Promise.race([durable, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('Late acknowledgement was not persisted')), 3000); timer.unref(); })]);
  assert.equal(readReleaseJournal(fixture.reportDirectory, fixture.binding).deploy_id, 'dpl_synthetic');
  assert.deepEqual(fs.readFileSync(reportPath), original);
  assert.equal(fixture.counts.inspections, 0);
  const reconciled = await reconcileRelease({ ...fixture.input, signal: undefined }, failed.run_id);
  assert.equal(reconciled.deploy_id, 'dpl_synthetic'); assert.equal(reconciled.http, 'verified');
  assert.equal(fixture.counts.creates, 1); assert.deepEqual(fs.readFileSync(reportPath), original);
  fixture.unchanged();
});

test('current-schema-only runner spy observes zero calls and DDL while ordinary mode still invokes the real runner', async t => {
  const fixture = await currentReleaseFixture(t);
  for (const mode of ['current-schema-only', 'migrate']) {
    const reports = join(fixture.directory, `spy-${mode}`);
    const script = `
import assert from 'node:assert/strict';
import {mock} from 'node:test';
import {createRequire} from 'node:module';
const migrationsURL=${JSON.stringify(new URL('../scripts/migrations.js', import.meta.url).href)};
const {Client}=createRequire(migrationsURL)('pg');
const real=await import(migrationsURL);
let runnerCalls=0, ddl=0, creates=0;
mock.module(migrationsURL,{namedExports:{...real,runMigrations(...args){runnerCalls++;return real.runMigrations(...args);}}});
const {runRelease}=await import(${JSON.stringify(new URL('../scripts/release-core.js', import.meta.url).href)});
const query=Client.prototype.query;
Client.prototype.query=function(...args){const sql=typeof args[0]==='string'?args[0]:args[0]?.text??'';if(/^(CREATE|ALTER|DROP|TRUNCATE|INSERT|UPDATE|DELETE|GRANT|REVOKE)\\b/i.test(sql.trim()))ddl++;return query.apply(this,args);};
const identity={provider:'vercel',project:'prj_synthetic',owner:'team_synthetic',target:'production'};
const revision=${JSON.stringify(fixture.input.revision)}, artifactDigest=${JSON.stringify(fixture.input.artifactDigest)}, digest=${JSON.stringify(fixture.input.digest)};
const state={...identity,id:'dpl_synthetic',revision,artifactDigest,status:'ready'};
const deployment={identity,artifact:{revision,digest:artifactDigest,manifestDigest:digest},async preflight(){},async trigger(_r,_s,checkpoints){await checkpoints.beforeCreate();creates++;await checkpoints.acknowledged(state.id);return state;},async inspect(){return state;},async smoke(){},diagnostics(){return {operation:'create',request_state:'not_started',category:'unclassified',http_status:null,deploy_id:null};}};
const result=await runRelease({revision,digest,artifactDigest,target:'local',mode:${JSON.stringify(mode)},database:${JSON.stringify(fixture.db.database)},reportDirectory:${JSON.stringify(reports)},async verifySource(){},async prepare(){return {directory:${JSON.stringify(join(fixture.artifact.root, 'operator/apps/api/migrations'))},deployment,async dispose(){}};}});
assert.equal(result.result,'success',JSON.stringify(result));
assert.equal(runnerCalls,${mode === 'migrate' ? 1 : 0});
${mode === 'current-schema-only' ? "assert.equal(ddl,0);assert.equal(result.migration,null);" : "assert.equal(result.migration.database_outcome,'committed');"}
assert.equal(creates,1);
console.log(JSON.stringify({mode:${JSON.stringify(mode)},runnerCalls,ddl,creates,result:result.result}));
`;
    const child = spawnSync(process.execPath, ['--experimental-test-module-mocks', '--input-type=module', '--eval', script], {
      encoding: 'utf8', timeout: 15000, env: { PATH: process.env.PATH, HOME: fixture.directory },
    });
    assert.equal(child.status, 0, child.stderr + child.stdout);
    const observed = JSON.parse(child.stdout.trim());
    assert.equal(observed.runnerCalls, mode === 'migrate' ? 1 : 0);
    if (mode === 'current-schema-only') assert.equal(observed.ddl, 0);
    t.diagnostic(child.stdout.trim());
  }
  fixture.unchanged();
});

test('current-schema-only actual driver crash after durable ack reconciles the same ID without a second create', async t => {
  const fixture = await currentReleaseFixture(t);
  const script = `
import {runRelease} from ${JSON.stringify(new URL('../scripts/release-core.js', import.meta.url).href)};
import {writeReleaseEvidence,readReleaseJournal} from ${JSON.stringify(new URL('../scripts/release-journal.js', import.meta.url).href)};
const binding=${JSON.stringify(fixture.binding)}, approval=${JSON.stringify(fixture.approval)};
const identity={provider:'vercel',project:${JSON.stringify(fixture.artifact.manifest.target.project)},owner:${JSON.stringify(fixture.artifact.manifest.target.owner)},target:'production'};
const deployment={identity,artifact:{revision:binding.revision,digest:binding.artifact_digest,manifestDigest:binding.manifest_digest},async preflight(){},
async trigger(_r,_s,checkpoints){await checkpoints.beforeCreate();writeReleaseEvidence(${JSON.stringify(join(fixture.directory, 'child-create.json'))},{count:1});await checkpoints.acknowledged('dpl_synthetic');process.exit(73);},
async inspect(){throw new Error('Inspection must not precede durable acknowledgement');},async smoke(){},diagnostics(){return {operation:'create',request_state:'not_started',category:'unclassified',http_status:null,deploy_id:null};}};
await runRelease({revision:binding.revision,digest:binding.manifest_digest,artifactDigest:binding.artifact_digest,target:'local',mode:'current-schema-only',supersession:approval,database:${JSON.stringify(fixture.db.database)},reportDirectory:${JSON.stringify(fixture.reportDirectory)},async verifySource(){},async prepare(){return {directory:${JSON.stringify(join(fixture.artifact.root, 'operator/apps/api/migrations'))},deployment,async dispose(){}};}});
process.exit(74);
`;
  const child = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
    encoding: 'utf8', timeout: 15000, env: { PATH: process.env.PATH, HOME: fixture.directory },
  });
  assert.equal(child.status, 73, child.stderr + child.stdout);
  assert.equal(readReleaseJournal(fixture.reportDirectory, fixture.binding).deploy_id, 'dpl_synthetic');
  assert.equal(fs.existsSync(join(fixture.reportDirectory, `${fixture.binding.run_id}.json`)), false);
  const evidence = reportBytes(fixture.reportDirectory);
  const observed = await reconcileRelease(fixture.input, fixture.binding.run_id);
  assert.equal(observed.deploy_id, 'dpl_synthetic'); assert.equal(observed.http, 'verified');
  assert.deepEqual(reportBytes(fixture.reportDirectory), evidence);
  assert.equal((await runRelease(fixture.input)).result, 'failed');
  assert.equal(fixture.counts.creates, 0);
  assert.equal(JSON.parse(fs.readFileSync(join(fixture.directory, 'child-create.json'), 'utf8')).count, 1);
  fixture.unchanged();
});

test('current-schema-only concurrent attempts cannot publish a losing report over the reserved run', async t => {
  const fixture = await currentReleaseFixture(t);
  const verify = fixture.input.verifySource;
  let arrivals = 0, release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  fixture.input.verifySource = async () => {
    await verify();
    if (++arrivals <= 2) {
      if (arrivals === 2) release();
      await gate;
    }
  };
  const results = await Promise.all([runRelease(fixture.input), runRelease(fixture.input)]);
  assert.deepEqual(results.map(result => result.result).sort(), ['failed', 'success']);
  assert.equal(fixture.counts.creates, 1);
  const persisted = JSON.parse(fs.readFileSync(join(fixture.reportDirectory, `${fixture.binding.run_id}.json`), 'utf8'));
  assert.equal(persisted.result, 'success'); assert.equal(persisted.deploy_id, 'dpl_synthetic');
  assert.equal(readReleaseJournal(fixture.reportDirectory, fixture.binding).outcome?.result, 'success');
  fixture.unchanged();
});

test('current-schema-only elapsed deadlines during synchronous persistence stop create or inspect', async t => {
  for (const phase of ['create-intent', 'acknowledged']) {
    await t.test(phase, async t => {
      const fixture = await currentReleaseFixture(t);
      let clock = 0;
      fixture.input.timeoutMs = 60000;
      t.mock.method(performance, 'now', () => clock);
      const open = fs.openSync, close = fs.closeSync, sync = fs.fsyncSync, descriptors = new Map<number, string>();
      t.mock.method(fs, 'openSync', (...args: Parameters<typeof fs.openSync>) => {
        const fd = open(...args); descriptors.set(fd, String(args[0])); return fd;
      });
      t.mock.method(fs, 'closeSync', (fd: number) => { descriptors.delete(fd); return close(fd); });
      t.mock.method(fs, 'fsyncSync', (fd: number) => {
        sync(fd);
        if (descriptors.get(fd)?.endsWith(`/${phase}.json`)) clock = 60001;
      });
      const report = await runRelease(fixture.input);
      assert.equal(report.result, 'failed'); assert.equal(report.lock_retained, true);
      assert.equal(fixture.counts.creates, phase === 'create-intent' ? 0 : 1);
      assert.equal(fixture.counts.inspections, 0);
      assert.equal(readReleaseJournal(fixture.reportDirectory, fixture.binding).deploy_id, phase === 'create-intent' ? null : 'dpl_synthetic');
      fixture.unchanged();
    });
  }
});

test('current-schema-only persistence failures retain locks identity and immutable predecessor evidence', async t => {
  for (const phase of ['create-intent', 'acknowledged', 'outcome', 'report']) {
    await t.test(phase, async t => {
      const fixture = await currentReleaseFixture(t);
      fixture.behavior.inspectFailure = true;
      const failedPath = phase === 'report'
        ? join(fixture.reportDirectory, `${fixture.binding.run_id}.json`)
        : join(fixture.reportDirectory, 'runs', fixture.binding.run_id, `${phase}.json`);
      const open = fs.openSync, close = fs.closeSync, sync = fs.fsyncSync, descriptors = new Map<number, string>();
      t.mock.method(fs, 'openSync', (...args: Parameters<typeof fs.openSync>) => {
        const fd = open(...args); descriptors.set(fd, String(args[0])); return fd;
      });
      t.mock.method(fs, 'closeSync', (fd: number) => { descriptors.delete(fd); return close(fd); });
      t.mock.method(fs, 'fsyncSync', (fd: number) => {
        if (descriptors.get(fd) === failedPath) throw Object.assign(new Error('Synthetic persistence failure'), { code: 'EIO' });
        return sync(fd);
      });
      const report = await runRelease(fixture.input);
      assert.equal(report.result, 'failed'); assert.equal(report.reporting, 'failed'); assert.equal(report.lock_retained, true);
      assert.equal(report.deploy_id, phase === 'create-intent' ? null : 'dpl_synthetic');
      assert.equal(fixture.counts.creates, phase === 'create-intent' ? 0 : 1);
      assert.equal(fixture.counts.inspections, ['create-intent', 'acknowledged'].includes(phase) ? 0 : 1);
      const before = reportBytes(fixture.reportDirectory);
      assert.equal((await runRelease(fixture.input)).result, 'failed');
      assert.deepEqual(reportBytes(fixture.reportDirectory), before);
      fixture.unchanged();
    });
  }
});

test('activation bridge spans exact OLD and TARGET while strict readiness rejects every non-TARGET history', async t => {
  if (historicalActivationChild(t.name)) return;
  const fixture = await databaseFixture(t);
  const old = await realpath(await mkdtemp(join(tmpdir(), 'esty-old-history-')));
  t.after(() => rm(old, { recursive: true, force: true }));
  const target = await realpath(await mkdtemp(join(tmpdir(), 'esty-target-history-')));
  t.after(() => rm(target, { recursive: true, force: true }));
  for (const name of expectedMigrations) await cp(join(migrationsDirectory, `${name}.mjs`), join(target, `${name}.mjs`));
  await cp(join(migrationsDirectory, `${expectedMigrations[0]}.mjs`), join(old, `${expectedMigrations[0]}.mjs`));
  assert.equal(await migrate(fixture.database, old), 1);
  const key = 'a'.repeat(64), headers = { authorization: `Bearer ${key}` };
  const bridge = await createApplication(parseConfig({ DATABASE_URL: fixture.url, APP_SCHEMA_MODE: 'activation-bridge',
    APP_FOUNDATION_ENABLED: 'false', PREVIEW_ACCESS_KEY: key }));
  const strict = await createApplication(parseConfig({ DATABASE_URL: fixture.url }));
  await bridge.listen(0, '127.0.0.1'); await strict.listen(0, '127.0.0.1');
  t.after(async () => { await bridge.close(); await strict.close(); });
  const origin = await bridge.getUrl(), strictOrigin = await strict.getUrl();
  const probe = bridge.get(PostgresProbe);
  assert.equal((await get(origin, '/health/ready')).status, 401);
  assert.equal(probe.pool.totalCount, 0);
  assert.equal((await get(origin, '/v1/app/me', headers)).status, 404);
  assert.equal((await get(origin, '/health/ready', headers)).status, 200);
  assert.equal((await get(strictOrigin, '/health/ready')).status, 503);
  const batch = await runMigrations(fixture.database, { directory: target });
  assert.equal(batch.database_outcome, 'committed'); assert.equal(batch.result, 'success');
  assert.deepEqual(batch.before, [expectedMigrations[0]]);
  assert.deepEqual(batch.attempted.map(item => [item.name, item.outcome]),
    expectedMigrations.slice(1).map(name => [name, 'applied_committed']));
  assert.deepEqual(batch.after, expectedMigrations);
  assert.equal((await runMigrations(fixture.database, { directory: target })).attempted.length, 0);
  assert.equal((await get(origin, '/health/ready', headers)).status, 200);
  assert.equal((await get(strictOrigin, '/health/ready')).status, 200);
  const histories = [[], [expectedMigrations[1]], [expectedMigrations[0], expectedMigrations[2]],
    [expectedMigrations[0], expectedMigrations[0]], [...expectedMigrations].reverse(),
    [...expectedMigrations, `${nextMigrationVersion}-future`]];
  for (const history of histories) {
    await fixture.client.query('TRUNCATE public.foundation_migrations RESTART IDENTITY');
    for (const name of history) await fixture.client.query('INSERT INTO public.foundation_migrations(name,run_on) VALUES ($1,now())', [name]);
    assert.equal((await get(origin, '/health/ready', headers)).status, 503);
    assert.equal((await get(strictOrigin, '/health/ready')).status, 503);
    if (history.length) {
      const refused = await runMigrations(fixture.database, { directory: target });
      assert.equal(refused.result, 'failed'); assert.deepEqual(refused.attempted, []);
      assert.equal(refused.database_outcome, 'not_started');
    }
  }
});

test('lost COMMIT acknowledgement preserves unknown outcome despite actual TARGET and permits read-only inspection', async t => {
  const fixture = await databaseFixture(t);
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'esty-commit-ack-')));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const script = join(directory, 'lost-commit.mjs');
  await writeFile(script, `
import {createRequire} from 'node:module';
const {Client}=createRequire(${JSON.stringify(new URL('../../package.json', import.meta.url).pathname)})('pg');
const query=Client.prototype.query;
Client.prototype.query=async function(...args) {
  const result=await query.apply(this,args);
  const text=typeof args[0]==='string'?args[0]:args[0].text;
  if(text.trim().replace(/;$/,'').toUpperCase()==='COMMIT') throw new Error('synthetic lost acknowledgement after real COMMIT');
  return result;
};
const {runMigrations}=await import(${JSON.stringify(new URL('../scripts/migrations.js', import.meta.url).href)});
console.log(JSON.stringify(await runMigrations(${JSON.stringify(fixture.database)})));
`);
  const result = spawnSync(process.execPath, [script], { cwd: directory, encoding: 'utf8', timeout: 15000,
    env: { PATH: process.env.PATH } });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.result, 'failed'); assert.equal(report.database_outcome, 'unknown');
  assert.equal(report.attempted.length, expectedMigrations.length);
  assert.ok(report.attempted.every((item: { outcome: string }) => item.outcome === 'unknown'));
  const inspected = await migrationStatus(fixture.database);
  assert.deepEqual(inspected.applied, expectedMigrations); assert.deepEqual(inspected.pending, []);
});

// Exercise generic versioned delivery from the activation prefix. A synthetic
// tenth migration would be refused before SQL by the supplier 7→9 contract.
const routinePrevious = migrationManifest.slice(0, 3);
async function routineDatabase(t: TestContext) {
  const db = await databaseFixture(t);
  const directory = await mkdtemp(join(tmpdir(), 'esty-routine-prefix-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const { name } of routinePrevious) {
    await cp(join(migrationsDirectory, `${name}.mjs`), join(directory, `${name}.mjs`));
  }
  assert.equal(await migrate(db.database, directory), routinePrevious.length);
  return db;
}

test('routine versioned delivery commits one exact batch before create and fences rollback, unknown ACK and replay', async t => {
  for (const scenario of ['success', 'rollback', 'unknown-commit', 'create-failure']) await t.test(scenario, async t => {
    const db = await routineDatabase(t);
    const f = await routineMigrationFixture(scenario === 'rollback'
      ? 'export function up(pgm) { pgm.sql("CREATE TABLE public.routine_delivery_probe (id integer); SELECT 1/0"); }\n' : undefined, routinePrevious);
    t.after(f.dispose);
    const directory = await realpath(await mkdtemp(join(tmpdir(), 'esty-routine-integration-')));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const run = { revision: f.artifact.manifest.source.revision, tree: f.artifact.manifest.source.tree, run: '123' };
    const values = { MIGRATION_TARGET: 'local', DATABASE_URL: db.url };
    const packet: RoutineMigrationPacket = { version: 1, revision: run.revision, tree: run.tree, target: 'local',
      previous: routinePrevious, migrations: f.artifact.manifest.migrations, migrationInputDigest: sha256(canonical(values)),
      predecessor: { id: 'dpl_previous', revision: 'e'.repeat(40), artifact: sha256('prior'), configDigest: sha256('config') },
      compatibilityApproval: sha256('synthetic-reviewed-compatibility'), recoveryApproval: sha256('synthetic-recovery') };
    const schema: RoutineDeliveryApproval = { digest: f.artifact.manifest.migrationDigest, configDigest: sha256('synthetic-approved-runtime'),
      requestDigest: sha256('independently-approved-synthetic-request'), migration: { packet, digest: sha256(canonical(packet)) } };
    const events: string[] = []; let alias = 'dpl_previous', status = '', creates = 0, promotions = 0;
    const provider: RoutineProvider = {
      async currentMain() {}, async preflight() { return alias; }, async compatiblePredecessor() { events.push('compatible'); },
      async reserve() { events.push('reserve'); return 44; },
      async record(_id, state, description) { status = description; events.push(`${state}:${description}`); },
      async confirmRoutineJournal(_id, description) { assert.equal(status, description); },
      async reconcileRoutineJournal() { throw new Error('Unexpected reconciliation.'); },
      async binding(id) { assert.equal(alias, id); },
      async inspect(id) { return { id, ready: true, origin: 'https://synthetic.vercel.app' }; },
      async attest() {}, async http() {
        const actual = await migrationStatus(db.database, join(f.artifact.root, 'operator/apps/api/migrations'));
        assert.deepEqual(actual.applied, packet.migrations.map(item => item.name)); assert.deepEqual(actual.pending, []);
      },
    };
    const input = { artifact: f.artifact, run, schema, provider, directory };
    await authorizeRoutineMigration(input);
    if (scenario === 'unknown-commit') {
      const script = join(directory, 'unknown-worker.mjs');
      await writeFile(script, `
import {createRequire} from 'node:module';
const {Client}=createRequire(${JSON.stringify(new URL('../../package.json', import.meta.url).pathname)})('pg');
const original=Client.prototype.query; let changed=false;
Client.prototype.query=async function(...args) {
  const result=await original.apply(this,args);
  const sql=typeof args[0]==='string'?args[0]:args[0].text;
  if(sql.includes('CREATE TABLE public.routine_delivery_probe')) changed=true;
  if(changed && sql.trim().replace(/;$/,'').toUpperCase()==='COMMIT') throw new Error('Synthetic lost commit acknowledgement');
  return result;
};
const {executeRoutineMigration}=await import(${JSON.stringify(new URL('../scripts/ci-migrations.js', import.meta.url).href)});
try { await executeRoutineMigration({...${JSON.stringify({ artifact: f.artifact, run, schema, directory, values })},signal:AbortSignal.timeout(15000)}); process.exitCode=2; }
catch { console.log('EXPECTED_UNKNOWN_FENCE'); }
`);
      const child = spawnSync(process.execPath, [script], { encoding: 'utf8', timeout: 20000,
        env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR } });
      assert.equal(child.status, 0, child.stderr); assert.equal(child.stdout.trim(), 'EXPECTED_UNKNOWN_FENCE');
    } else if (scenario === 'rollback') {
      await assert.rejects(executeRoutineMigration({ ...input, values, signal: AbortSignal.timeout(15000) }));
    } else {
      await executeRoutineMigration({ ...input, values, signal: AbortSignal.timeout(15000) });
    }
    const result = readEvidence(join(directory, 'migration-outcome.json')).value as { report: { database_outcome: string; attempted: unknown[] } };
    assert.equal(result.report.database_outcome, scenario === 'rollback' ? 'rolled_back' : scenario === 'unknown-commit' ? 'unknown' : 'committed');
    assert.equal(result.report.attempted.length, 1);
    assert.equal((await db.client.query("SELECT to_regclass('public.routine_delivery_probe') AS name")).rows[0].name !== null, scenario !== 'rollback');
    await assert.rejects(executeRoutineMigration({ ...input, values, signal: AbortSignal.timeout(15000) }));
    if (scenario === 'rollback' || scenario === 'unknown-commit') {
      await assert.rejects(continueRoutineMigration(input));
      assert.equal(fs.existsSync(join(directory, 'migration-confirmed.json')), false);
    } else {
      const reservation = await continueRoutineMigration(input);
      const delivery = deliver({ artifact: f.artifact, run, schema, provider, reservation, signal: AbortSignal.timeout(15000),
        receipt(event) { events.push(`receipt:${event.phase}`); }, cli: {
          async create() {
            creates++;
            assert.equal(result.report.database_outcome, 'committed');
            assert.equal((await db.client.query('SELECT count(*)::integer AS n FROM public.foundation_migrations')).rows[0].n, packet.migrations.length);
            return { code: scenario === 'create-failure' ? 1 : 0, stdout: '{"deployment":{"id":"dpl_candidate"}}', aborted: false };
          },
          async promote() { promotions++; alias = 'dpl_candidate'; return { code: 0, stdout: '', aborted: false }; },
        } });
      if (scenario === 'create-failure') await assert.rejects(delivery);
      else assert.equal(await delivery, 'dpl_candidate');
      await assert.rejects(continueRoutineMigration(input));
      assert.equal(events.filter(event => event === 'reserve').length, 1);
    }
    assert.equal(creates, scenario === 'success' || scenario === 'create-failure' ? 1 : 0);
    assert.equal(promotions, scenario === 'success' ? 1 : 0);
    if (scenario !== 'success') assert.equal(events.some(event => event.startsWith('success:')), false);
  });
});

test('routine expected history is checked under the migration advisory lock before any new action', async t => {
  const db = await routineDatabase(t);
  const f = await routineMigrationFixture(undefined, routinePrevious); t.after(f.dispose);
  const directory = join(f.artifact.root, 'operator/apps/api/migrations');
  const refused = await runMigrations(db.database, { directory, expectedBefore: [expectedMigrations[0]!] });
  assert.equal(refused.result, 'failed'); assert.equal(refused.stage, 'lock/order');
  assert.deepEqual(refused.attempted, []);
  assert.equal((await db.client.query("SELECT to_regclass('public.routine_delivery_probe') AS name")).rows[0].name, null);
  assert.deepEqual((await migrationStatus(db.database, directory)).applied, routinePrevious.map(entry => entry.name));
});
