import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { parseEtsyConfig } from '../src/config/config.js';
import { EtsyCredentials, EtsyFailure } from '../src/etsy/credentials.js';
import { etsyId, EtsyProvider } from '../src/etsy/provider.js';
import { etsyFixture, strictDatabaseFixture, orderItemFixture } from './etsy-fixture.js';
import { EtsyService } from '../src/etsy/service.js';
import { AppDatabase } from '../src/app-foundation/adapters/postgres.js';
import { AppError } from '../src/app-foundation/application/errors.js';
import { callbackInput } from '../src/etsy/ingress.js';
import { EtsyOwnerClient, loadEtsyOwnerApproval, ownerSettings } from '../scripts/etsy-owner.js';
import type { EtsyOwnerSettings } from '../scripts/etsy-owner.js';
import { createServer, request as httpRequest } from 'node:http';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication } from './helpers.js';
import { parseConfig } from '../src/config/config.js';
import { etsyReleaseManifest, etsyReleasePhases, runEtsyReleasePhase, continuationCandidate, heldContinuationPhases, validateEtsyContinuationApproval } from '../scripts/etsy-release.js';
import type { EtsyReleasePacket, EtsyReleaseOperations, EtsyReleasePhase } from '../scripts/etsy-release.js';
import { manifestDigest, migrationStatus, migrationsDirectory, runMigrations } from '../scripts/migrations.js';
import { expectedMigrations, migrationManifest } from '../src/generated/migrations.js';
import { assembleArtifact, canonical, sha256 } from '../scripts/artifact.js';
import { activationRuntimeKeys, runtimeConfigDigest } from '../src/config/activation-config.js';
import { artifactFixture, routineProviderFixture, strictReleaseFixture, replacementContinuationFixture } from './artifact-fixture.js';
import { readEvidence, writeReleaseEvidence } from '../scripts/release-journal.js';
import childProcess from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { syncBuiltinESMExports } from 'node:module';
import { tlsPostgres } from './tls.js';
import { authenticateRoutineDelivery, runRoutinePhase, validateReleaseResult } from '../scripts/ci-delivery.js';
import type { ReleaseResult } from '../scripts/ci-delivery.js';
import approvedTarget from '../config/hosted-target.example.json' with { type: 'json' };
import { Client } from 'pg';
import fs from 'node:fs';
import type { MigrationReport } from '../scripts/migrations.js';
import { checkHostedHttp } from '../scripts/hosted-acceptance.js';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { PoolClient } from 'pg';
import type { EtsyFetch } from '../src/etsy/provider.js';
import { EtsyController } from '../src/etsy/controller.js';
import { AuthVerifier } from '../src/app-foundation/adapters/auth-verifier.js';
import { AppErrorFilter } from '../src/app-foundation/transport/error-filter.js';
import { diagnoseOrders, OrdersDiagnostic, ordersDiagnostic } from '../src/etsy/orders-diagnostics.js';

test('foundation-enabled held phase rehearsal preserves strict pending HTTP through real suffix SQL and same-ID acceptance',
  { skip: !process.env.ETSY_TEST_FIXTURE_DIRECTORY, timeout: 120000 }, async t => {
  for (const scenario of ['exact', 'unsafe-readiness', 'failed-sql']) await t.test(scenario, async t => {
    let app: Awaited<ReturnType<typeof createApplication>> | undefined;
    let cleanupRole: (() => Promise<void>) | undefined;
    // Close runtime connections and revoke this owned role before the fixture
    // hook drops its database. A role collision is never adopted.
    t.after(async () => { await app?.close(); await cleanupRole?.(); });
    const fixture = await strictDatabaseFixture(t);
    const root = await realpath(await mkdtemp(join(tmpdir(), 'esty-health-phase-'))), beforeDirectory = join(root, 'before');
    t.after(() => rm(root, { recursive: true, force: true }));
    await mkdir(beforeDirectory);
    for (const entry of migrationManifest.slice(0, 3)) await cp(join(migrationsDirectory, `${entry.name}.mjs`), join(beforeDirectory, `${entry.name}.mjs`));
    const initial = await runMigrations(fixture.database, { directory: beforeDirectory });
    assert.equal(initial.result, 'success');
    assert.deepEqual(initial.after, expectedMigrations.slice(0, 3));
    const runtimePassword = randomBytes(24).toString('hex');
    await fixture.client.query(`CREATE ROLE app_runtime LOGIN PASSWORD '${runtimePassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    cleanupRole = async () => { await fixture.client.query('DROP OWNED BY app_runtime; DROP ROLE app_runtime'); };
    await fixture.client.query(`GRANT CONNECT ON DATABASE "${fixture.name}" TO app_runtime;
      GRANT USAGE ON SCHEMA public TO app_runtime;
      GRANT SELECT ON public.foundation_migrations TO app_runtime`);
    const f = replacementContinuationFixture(Date.now()), candidate = continuationCandidate(f.approval);
    const candidateOrigin = `https://${candidate.toLowerCase()}.invalid`;
    const values = {
      DATABASE_URL: `postgresql://app_runtime:${runtimePassword}@127.0.0.1:${fixture.owned.port}/${scenario === 'unsafe-readiness' ? `missing_${fixture.name}` : fixture.name}`,
      APP_SCHEMA_MODE: 'strict', APP_FOUNDATION_ENABLED: 'true', APP_WORKSPACE_ID: randomUUID(),
      APP_AUTH_URL: `http://127.0.0.1:${fixture.owned.port}`, APP_AUTH_API_KEY: 'synthetic-public-key',
      PREVIEW_ACCESS_KEY: 'c'.repeat(64), BROWSER_ORIGIN: f.packet.browserOrigin,
    };
    const digest = runtimeConfigDigest(values);
    app = await createApplication(parseConfig({ ...values, APP_ACTIVATION_CONFIG_DIGEST: digest }));
    await app.listen(0, '127.0.0.1');
    const local = await app.getUrl(), requests: string[] = [];
    const http = async (raw: string, init: RequestInit = {}) => {
      const target = new URL(raw);
      assert.ok([candidateOrigin, 'https://api.fizzyglobalco.com'].includes(target.origin));
      requests.push(target.origin + target.pathname);
      // Only the synthetic provider/domain mapping is replaced. Nest, bearer,
      // CORS, config attestation, pg readiness and migration SQL are real.
      const response = await fetch(local + target.pathname, { ...init, signal: AbortSignal.timeout(4500) });
      const authorized = init.method !== 'OPTIONS' && ['/health/live', '/health/ready'].includes(target.pathname)
        && new Headers(init.headers).get('authorization') === `Bearer ${values.PREVIEW_ACCESS_KEY}`;
      assert.equal(response.headers.get('x-activation-config-digest'), authorized ? digest : null);
      if (response.status === 503) assert.equal(response.headers.get('cache-control'), 'private, no-store');
      return response;
    };
    const pending = await http(candidateOrigin + '/health/ready', { headers: { Authorization: `Bearer ${values.PREVIEW_ACCESS_KEY}` } });
    assert.equal(pending.status, 503);
    assert.deepEqual(await pending.json(), { status: 'degraded',
      reason: scenario === 'unsafe-readiness' ? 'database_unavailable' : 'migrations_pending' });
    writeReleaseEvidence(join(root, 'claim.json'), { kind: 'synthetic-serialized-claim', request: sha256(canonical(f.request)) });
    const continuation = { approval: f.approval, origin: f.origin, stoppedReceipt: f.stoppedZip,
      claimDigest: readEvidence(join(root, 'claim.json')).identity.sha256 };
    let alias = f.packet.predecessor.id, sql = 0, promotions = 0, remote = continuation.claimDigest;
    const operations: Omit<EtsyReleaseOperations, 'create'> = {
      verify() { validateEtsyContinuationApproval(f.approval, f.digest); },
      async currentMain() { return { revision: f.approval.operator.revision, tree: f.approval.operator.tree }; },
      async history() { return (await migrationStatus(fixture.database)).applied; },
      async predecessor(afterSql) {
        assert.equal(alias, f.packet.predecessor.id);
        assert.deepEqual((await migrationStatus(fixture.database)).applied, expectedMigrations.slice(0, afterSql ? 4 : 3));
      },
      async candidate(id, pending, final) {
        assert.equal(id, candidate);
        if (final) assert.equal(alias, id);
        await checkHostedHttp(final ? 'https://api.fizzyglobalco.com' : candidateOrigin,
          f.packet.browserOrigin, values.PREVIEW_ACCESS_KEY, http, pending ? 'migrations_pending' : 'current');
      },
      async migrate() {
        sql++;
        const query = Client.prototype.query;
        const fault = scenario === 'failed-sql' ? t.mock.method(Client.prototype, 'query', function(this: Client, ...args: any[]) {
          const text = typeof args[0] === 'string' ? args[0] : args[0]?.text;
          return Reflect.apply(query, this, text?.includes('CREATE TABLE app_private.etsy_connections') ? ['SELECT 1 / 0'] : args);
        }) : undefined;
        try {
          return await runMigrations(fixture.database, { sourceRevision: f.packet.revision, target: f.packet.target,
            expectedBefore: expectedMigrations.slice(0, 3) });
        } finally { fault?.mock.restore(); }
      },
      async promote(id) { assert.equal(id, candidate); promotions++; alias = id; return { code: 0, aborted: false, stdout: '' }; },
      async alias(id) { assert.equal(alias, id); },
    };
    const durability = {
      directory: root,
      async intent(_phase: EtsyReleasePhase, intent: { previous: string | null }) { assert.equal(intent.previous, remote); },
      async acknowledged() { assert.fail('The held rehearsal must not CREATE'); },
      async confirmed(phase: EtsyReleasePhase, receipt: unknown) {
        const entry = readEvidence(join(root, f.approval.runId, `${phase}.receipt.json`));
        assert.deepEqual(entry.value, receipt); remote = entry.identity.sha256;
      },
    };
    const journey = async () => {
      for (const phase of heldContinuationPhases) await runEtsyReleasePhase({
        packet: f.packet, packetDigest: f.digest, phase, operations, durability, continuation, signal: AbortSignal.timeout(30000) });
    };
    if (scenario === 'exact') {
      await journey();
      assert.equal(sql, 1); assert.equal(promotions, 1); assert.equal(alias, candidate);
      assert.ok(requests.includes('https://api.fizzyglobalco.com/health/ready'));
      const receipt = readEvidence(join(root, f.approval.runId, 'final-domain-ack.receipt.json')).value as { deploymentId: string };
      assert.equal(receipt.deploymentId, candidate);
    } else {
      await assert.rejects(journey());
      assert.equal(sql, scenario === 'failed-sql' ? 1 : 0);
      assert.equal(promotions, 0); assert.equal(alias, f.packet.predecessor.id);
      assert.equal(fs.existsSync(join(root, f.approval.runId, 'promote-only.intent.json')), false);
      const stop = readEvidence(join(root, f.approval.runId, 'STOP.json')).value as { phase: string };
      assert.equal(stop.phase, scenario === 'unsafe-readiness' ? 'pre-sql-check' : 'sql-apply');
    }
    if (sql) {
      const report = readEvidence(join(root, f.approval.runId, 'migration-report.json')).value as MigrationReport;
      assert.equal(report.database_outcome, scenario === 'exact' ? 'committed' : 'rolled_back');
      assert.deepEqual(report.attempted, [{ ...migrationManifest[3]!, outcome: scenario === 'exact' ? 'applied_committed' : 'rolled_back' }]);
    }
    assert.deepEqual((await migrationStatus(fixture.database)).applied, expectedMigrations.slice(0, scenario === 'exact' ? 4 : 3));
    assert.equal((await fixture.client.query("SELECT to_regclass('app_private.etsy_connections') IS NOT NULL AS present")).rows[0].present, scenario === 'exact');
    t.diagnostic(JSON.stringify({ scenario, foundation: true, realSql: sql, syntheticPromotions: promotions,
      realProviderCalls: 0, create: 0, migrations: scenario === 'exact' ? 4 : 3, finalDomain: scenario === 'exact' }));
  });
});

test('L3 owned emitted strict journey changes only fourth migration and the same held deployment', {
  skip: !process.env.ETSY_TEST_FIXTURE_DIRECTORY, timeout: 60000,
}, async t => {
  for (const fault of ['exact', 'report-failure', 'lost-commit']) await t.test(fault, async scenario => {
  const db = await strictDatabaseFixture(scenario);
  const scratch = await realpath(await mkdtemp(join(tmpdir(), 'esty-l3-journey-')));
  scenario.after(() => rm(scratch, { recursive: true, force: true }));
  const before = join(scratch, 'before'); await mkdir(before);
  for (const row of migrationManifest.slice(0, 3)) await cp(join(migrationsDirectory, `${row.name}.mjs`), join(before, `${row.name}.mjs`));
  assert.equal((await runMigrations(db.database, { directory: before })).database_outcome, 'committed');
  await scenario.test('authenticated strict controller and isolated SQL workers', async child => {
    const peer = await tlsPostgres(child, approvedTarget.SUPABASE_SESSION_HOST, undefined, true);
    const target = Object.fromEntries(Object.entries(approvedTarget).filter(([key]) => key.startsWith('SUPABASE_')));
    const logicalUrl = `postgresql://${approvedTarget.SUPABASE_DATABASE_USER}:${db.owned.password}@${approvedTarget.SUPABASE_SESSION_HOST}:5432/postgres`;
    const runtime: Record<string, string> = { ...Object.fromEntries(activationRuntimeKeys.map(key => [key, ''])), ...target,
      API_RUNTIME: 'vercel', VERCEL: '1', APP_SCHEMA_MODE: 'strict', APP_FOUNDATION_ENABLED: 'false', ETSY_ENABLED: 'false',
      DATABASE_URL: logicalUrl, DATABASE_CA_PEM: peer.ca, BROWSER_ORIGIN: 'https://app.fizzyglobalco.com', PREVIEW_ACCESS_KEY: 'c'.repeat(64) };
    runtime.APP_ACTIVATION_CONFIG_DIGEST = runtimeConfigDigest(runtime);
    const oldRuntime: Record<string, string> = { ...runtime, ETSY_CLIENT_ID: 'independent-old-config' };
    oldRuntime.APP_ACTIVATION_CONFIG_DIGEST = runtimeConfigDigest(oldRuntime);
    const current = parseConfig(runtime), old = parseConfig(oldRuntime);
    assert.equal(current.appFoundation, undefined);
    const transport = { ...db.database, port: peer.port, ssl: current.database.ssl };
    const previousApp = await createApplication({ ...old, database: transport }, migrationManifest.slice(0, 3).map(row => row.name));
    const heldApp = await createApplication({ ...current, database: transport }, migrationManifest.map(row => row.name));
    child.after(async () => { await heldApp.close(); await previousApp.close(); });
    await previousApp.listen(0, '127.0.0.1'); await heldApp.listen(0, '127.0.0.1');
    const origins = [await previousApp.getUrl(), await heldApp.getUrl()];
    const forbidden = new Set([54322, 55432, 55433, 55440, 55441, 55442, 55443, 55444, 55532,
      55540, 55541, 55542, 55543, 55544, 55644, db.owned.port]);
    const ports = [peer.port, ...origins.map(origin => Number(new URL(origin).port))];
    assert.equal(new Set(ports).size, 3); for (const port of ports) assert.equal(forbidden.has(port), false);
    console.info(JSON.stringify({ event: 'l3_owned_resources', container: db.owned.id, owner: db.owned.name,
      postgres: db.owned.port, tls: peer.port, applications: ports.slice(1) }));
    const values = { ...target, MIGRATION_TARGET: 'supabase', MIGRATION_CONFIRM_PROJECT_REF: approvedTarget.SUPABASE_PROJECT_REF,
      MIGRATION_DATABASE_URL: logicalUrl, DATABASE_CA_PEM: peer.ca };
    const f = await strictReleaseFixture(runtimeConfigDigest(runtime), sha256(canonical(values)),
      `supabase:${approvedTarget.SUPABASE_PROJECT_REF}`, runtimeConfigDigest(oldRuntime));
    child.after(f.dispose);
    const authenticated = await authenticateRoutineDelivery({ bundle: f.bundle, transfer: f.transfer, env: f.env, read: f.read });
    assert.equal(authenticated.artifact.digest, f.artifact.digest);
    assert.deepEqual(authenticated.request, f.request);
    const nativeFetch = globalThis.fetch, nativeSpawn = childProcess.spawn.bind(childProcess);
    const responses: Array<{ predecessor: boolean; path: string; status: number; digest: string | null }> = [];
    const h = routineProviderFixture(f.artifact, '', undefined, { packet: f.packet, async http(url, init, predecessor) {
      const path = new URL(url).pathname;
      const response = await nativeFetch(origins[predecessor ? 0 : 1] + path, init);
      responses.push({ predecessor, path, status: response.status, digest: response.headers.get('x-activation-config-digest') });
      return response;
    } });
    child.mock.method(globalThis, 'fetch', h.transport);
    child.mock.method(childProcess, 'spawn', (binary: string, args: readonly string[]) => {
      assert.equal(binary, process.execPath); assert.equal(args[0], f.cli);
      const processStub = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
      queueMicrotask(async () => {
        try {
          const result = args[1] === 'deploy' ? await h.cli.create() : await h.cli.promote(args[2]!);
          processStub.stdout.end(result.stdout); processStub.stderr.end(); processStub.emit('close', result.code);
        } catch { processStub.emit('error', new Error('Synthetic provider CLI refused')); }
      });
      return processStub as unknown as ChildProcess;
    });
    syncBuiltinESMExports(); child.after(() => { child.mock.restoreAll(); syncBuiltinESMExports(); });
    const reports = join(scratch, 'reports'), script = join(scratch, 'sql-worker.mjs');
    await writeFile(script, `
      import assert from 'node:assert/strict'; import fs from 'node:fs'; import net from 'node:net';
      import {mock} from 'node:test';
      import {createRequire,syncBuiltinESMExports} from 'node:module';
      const input=JSON.parse(process.env.L3_WORKER_INPUT); delete process.env.L3_WORKER_INPUT;
      assert.equal(Object.keys(process.env).some(key=>/GITHUB_TOKEN|VERCEL_TOKEN|APP_AUTH_|APP_OPERATOR_|APP_ROLES_/.test(key)),false);
      const owned=JSON.parse(fs.readFileSync(input.marker,'utf8'));assert.equal(owned.id,input.owner);
      const config=await import(${JSON.stringify(new URL('../src/config/config.js', import.meta.url).href)});
      mock.module(${JSON.stringify(new URL('../src/config/config.js', import.meta.url).href)},{exports:{...config,
        parseMigrationConfig(env){const parsed=config.parseMigrationConfig(env);assert.equal(parsed.ssl.rejectUnauthorized,true);
          return {...parsed,host:'127.0.0.1',port:input.port,user:'postgres',password:owned.password,database:input.database};}}});
      const connect=net.Socket.prototype.connect;
      net.Socket.prototype.connect=function(...args){const value=typeof args[0]==='object'?args[0]:{port:args[0],host:args[1]};
        if(!value||value.host!=='127.0.0.1'||Number(value.port)!==input.port)throw Error('Unleased socket');
        return connect.apply(this,args);};
      if(input.fault==='report-failure'&&input.env.BE_ROUTINE_ACTION==='migrate'){
        const open=fs.openSync;fs.openSync=(path,...args)=>{
          if(String(path).includes('/migration-reports/'))throw Object.assign(Error('Synthetic EIO'),{code:'EIO'});
          return open(path,...args);};syncBuiltinESMExports();
      }
      if(input.fault==='lost-commit'&&input.env.BE_ROUTINE_ACTION==='migrate'){
        const {Client}=createRequire(${JSON.stringify(new URL('../../package.json', import.meta.url).href)})('pg');
        let applying=false;const query=Client.prototype.query;Client.prototype.query=async function(...args){
          const result=await query.apply(this,args),text=typeof args[0]==='string'?args[0]:args[0].text;
          if(text.includes('CREATE TABLE app_private.etsy_connections'))applying=true;
          if(applying&&text.trim().replace(/;$/,'').toUpperCase()==='COMMIT')throw Error('Synthetic lost COMMIT ACK');
          return result;};
      }
      globalThis.fetch=()=>{throw Error('SQL worker has no provider transport');};
      const {verifyArtifact}=await import(${JSON.stringify(new URL('../scripts/artifact.js', import.meta.url).href)});
      const {runRoutinePhase}=await import(${JSON.stringify(new URL('../scripts/ci-delivery.js', import.meta.url).href)});
      try{await runRoutinePhase({...input,artifact:verifyArtifact(input.artifactRoot,input.request.artifactDigest),signal:AbortSignal.timeout(15000)});}
      catch{process.exitCode=1;}
    `, { mode: 0o600 });
    const providerEnv = { GITHUB_TOKEN: h.credentials.github, VERCEL_TOKEN: h.credentials.vercel,
      BE_PREVIEW_ACCESS_KEY: h.credentials.bearer, VERCEL_AUTOMATION_BYPASS_SECRET: h.credentials.bypass };
    let stopped: ReleaseResult | undefined, accepted: ReleaseResult | undefined;
    for (const action of ['authorize', 'history', 'held', 'migrate', 'deliver']) {
      if (action === 'history' || action === 'migrate') {
        const input = { artifactRoot: f.artifact.root, request: f.request, cli: f.cli, reports, fault,
          env: { ...f.env, BE_ROUTINE_ACTION: action, BE_MIGRATION_INPUTS: JSON.stringify(values) },
          marker: join(process.env.ETSY_TEST_FIXTURE_DIRECTORY!, 'fixture.json'), owner: db.owned.id, port: peer.port, database: db.name };
        const worker = nativeSpawn(process.execPath, ['--experimental-test-module-mocks', script], {
          env: { PATH: '/usr/bin:/bin', HOME: scratch, L3_WORKER_INPUT: JSON.stringify(input) },
          stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000 });
        let output = ''; worker.stdout.on('data', chunk => { output += String(chunk); }); worker.stderr.on('data', chunk => { output += String(chunk); });
        const [code] = await once(worker, 'close');
        assert.equal(output.includes(db.owned.password), false, 'Worker output must not contain fixture credentials');
        if (fault !== 'exact' && action === 'migrate') {
          assert.equal(code, 1, output);
          const results = output.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line))
            .filter(row => typeof row.status === 'string');
          assert.equal(results.length, 1);
          stopped = validateReleaseResult(results[0]); break;
        }
        assert.equal(code, 0, output);
      } else accepted = await runRoutinePhase({ artifact: authenticated.artifact, request: authenticated.request, cli: f.cli, reports,
        env: { ...f.env, ...providerEnv, BE_ROUTINE_ACTION: action }, signal: AbortSignal.timeout(15000) });
    }
    if (stopped) {
      assert.equal(stopped.status, 'unknown', JSON.stringify(stopped)); assert.equal(stopped.deploymentId, 'dpl_candidate');
      assert.equal(stopped.effects.create, 'ACKed'); assert.equal(stopped.effects.promotion, 'not-started');
      assert.equal(stopped.effects.migration, fault === 'report-failure' ? 'ACKed' : 'unknown');
      assert.equal(stopped.migration?.database_outcome, fault === 'report-failure' ? 'committed' : 'unknown');
      assert.equal(stopped.migration?.reporting, fault === 'report-failure' ? 'failed' : 'written');
      assert.deepEqual(stopped.migration?.before, migrationManifest.slice(0, 3).map(row => row.name));
      assert.deepEqual(stopped.migration?.after, fault === 'report-failure' ? migrationManifest.map(row => row.name) : null);
      assert.deepEqual((await migrationStatus(db.database)).applied, migrationManifest.map(row => row.name));
      const events = [...h.events];
      await assert.rejects(runRoutinePhase({ artifact: authenticated.artifact, request: authenticated.request, cli: f.cli, reports,
        env: { ...f.env, ...providerEnv, BE_ROUTINE_ACTION: 'deliver' }, signal: AbortSignal.timeout(15000) }));
      assert.deepEqual(h.events, events); assert.deepEqual(h.counts(), { creates: 1, promotions: 0 });
      return;
    }
    assert.equal(accepted?.status, 'accepted');
    assert.equal(accepted.deploymentId, 'dpl_candidate'); assert.equal(accepted.migration?.database_outcome, 'committed');
    assert.deepEqual(h.counts(), { creates: 1, promotions: 1 });
    const report = readEvidence(join(reports, 'strict', f.packet.runId, 'migration-report.json')).value as {
      database_outcome: string; reporting: string; before: string[]; after: string[]; attempted: Array<{ name: string; outcome: string }> };
    assert.equal(report.database_outcome, 'committed'); assert.equal(report.reporting, 'written');
    assert.deepEqual(report.before, migrationManifest.slice(0, 3).map(row => row.name));
    assert.deepEqual(report.after, migrationManifest.map(row => row.name));
    assert.deepEqual(report.attempted.map(row => [row.name, row.outcome]), [[migrationManifest[3]!.name, 'applied_committed']]);
    const history = await migrationStatus(db.database); assert.deepEqual(history.applied, report.after);
    assert.equal((await db.client.query("SELECT to_regclass('auth.sessions') AS sessions")).rows[0].sessions, null);
    for (const [predecessor, status, digest] of [[true, 200, oldRuntime.APP_ACTIVATION_CONFIG_DIGEST],
      [true, 503, oldRuntime.APP_ACTIVATION_CONFIG_DIGEST], [false, 503, runtime.APP_ACTIVATION_CONFIG_DIGEST],
      [false, 200, runtime.APP_ACTIVATION_CONFIG_DIGEST]] as const) {
      assert.ok(responses.some(row => row.predecessor === predecessor && row.path === '/health/ready'
        && row.status === status && row.digest === digest));
    }
    assert.equal(h.statuses[0]!.state, 'success');
    assert.equal(JSON.stringify(responses).includes(db.owned.password), false);
  });
  });
});

const config = parseEtsyConfig({ ETSY_ENABLED: 'true', APP_FOUNDATION_ENABLED: 'true', ETSY_CLIENT_ID: 'synthetic_app',
  ETSY_SHARED_SECRET: randomBytes(24).toString('hex'), ETSY_CALLBACK_URL: 'https://api.fizzyglobalco.com/integrations/etsy/callback',
  ETSY_RETURN_ORIGIN: 'https://website.example', ETSY_INVITATION_ORIGIN: 'https://invite.example',
  ETSY_INVITATION_TTL_SECONDS: '600', ETSY_RETENTION_SECONDS: '900', ETSY_TOKEN_ACTIVE_KEY_ID: 'test',
  ETSY_TOKEN_KEYRING: JSON.stringify({ test: randomBytes(32).toString('base64url') }) })!;
const signal = (): AbortSignal => AbortSignal.timeout(8000);
const tokenResponse = { access_token: '9223372036854775807.synthetic', refresh_token: 'synthetic-refresh', token_type: 'Bearer', expires_in: 3600, scope: 'shops_r listings_r transactions_r' };

test('callback envelope requires the exact decoded Etsy issuer and rejects ambiguous or secret-reflecting inputs', () => {
  const stateValue = 'a'.repeat(43), issuer = 'https%3A%2F%2Fopenapi.etsy.com';
  for (const iss of ['https://openapi.etsy.com', issuer]) {
    assert.deepEqual(callbackInput(`state=${stateValue}&code=code&iss=${iss}`), { state: stateValue, code: 'code' });
    assert.deepEqual(callbackInput(`state=${stateValue}&error=access_denied&iss=${iss}&error_description=private-synthetic&error_uri=https%3A%2F%2Fevil.example`),
      { state: stateValue, code: null });
    assert.deepEqual(callbackInput(`state=${stateValue}&error=access_denied&iss=${iss}`), { state: stateValue, code: null });
  }
  for (const outcome of ['code=code', 'error=access_denied']) {
    for (const suffix of ['', '&iss=', '&iss=https://api.etsy.com', '&iss=https://openapi.etsy.com/',
      '&iss=https://OPENAPI.etsy.com', '&iss=https://openapi.etsy.com:443', '&iss=http://openapi.etsy.com',
      '&iss=https://openapi.etsy.com.evil.example', '&iss=https://openapi.etsy.com%00',
      `&iss=${issuer}&iss=${issuer}`, `&iss=${issuer}&%69ss=${issuer}`, `&iss=${issuer}&unknown=x`]) {
      assert.throws(() => callbackInput(`state=${stateValue}&${outcome}${suffix}`), { code: 'invalid_request' });
    }
  }
  for (const value of ['', `state=${stateValue}`, `state=${stateValue}&code=`, `state=${stateValue}&code=code&error=denied`,
    `state=${stateValue}&state=${stateValue}&code=code`, `state=${stateValue}&code=code&workspace=x`,
    `state=${stateValue}&code=has+space`, `state=${stateValue}&code=%ZZ`, `state=${stateValue}&error=${'x'.repeat(4096)}`,
    `state=${'a'.repeat(42)}&code=code`, `state=${stateValue}&error=`, `state=${stateValue}&error=x&error=x`]) {
    assert.throws(() => callbackInput(`${value}&iss=${issuer}`), { code: 'invalid_request' });
  }
});

test('credential envelopes reject tampering, row/purpose substitution and missing keys', () => {
  const cipher = new EtsyCredentials(config);
  const envelope = cipher.seal('private-token', 'workspace/connection/1/credential');
  assert.equal(cipher.open(envelope, 'workspace/connection/1/credential'), 'private-token');
  assert.throws(() => cipher.open(envelope, 'workspace/connection/2/credential'), EtsyFailure);
  assert.throws(() => cipher.open(envelope, 'workspace/connection/1/verifier'), EtsyFailure);
  for (const changed of [{ ...envelope, keyId: 'missing' }, { ...envelope, tag: randomBytes(16).toString('base64url') },
    { ...envelope, nonce: randomBytes(12).toString('base64url') }, { ...envelope, ciphertext: '' }]) {
    assert.throws(() => cipher.open(changed, 'workspace/connection/1/credential'), EtsyFailure);
  }
});

test('selected protocol sends exact form/header boundaries and preserves full int64 identity', async () => {
  const requests: Array<{ url: string; init: RequestInit }> = [];
  const provider = new EtsyProvider(config, async (url, init) => {
    requests.push({ url, init });
    if (url.endsWith('/oauth/token')) return Response.json(tokenResponse);
    if (url.endsWith('/users/me')) return new Response('{"user_id":9223372036854775807,"shop_id":9007199254740993}');
    return new Response('{"shop_id":9007199254740993,"user_id":9223372036854775807,"shop_name":"Synthetic Shop","currency_code":"USD","private_field":"discard"}');
  });
  const auth = provider.authorization();
  const url = new URL(auth.url);
  assert.equal(url.origin, 'https://www.etsy.com');
  assert.equal(url.searchParams.get('scope'), 'shops_r listings_r transactions_r');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.has('code_verifier'), false);
  const tokens = await provider.exchange('synthetic-code', auth.verifier, signal());
  const data = await provider.metadata(tokens, '9007199254740993', null, signal());
  assert.deepEqual(data, { etsyUserId: '9223372036854775807', shopId: '9007199254740993', shopName: 'Synthetic Shop', currencyCode: 'USD' });
  assert.deepEqual(Object.fromEntries(new URLSearchParams(requests[0]!.init.body as string)), {
    grant_type: 'authorization_code', client_id: config.clientId, redirect_uri: config.callbackUrl,
    code: 'synthetic-code', code_verifier: auth.verifier,
  });
  for (const request of requests) {
    assert.equal(new URL(request.url).origin, 'https://api.etsy.com');
    assert.equal(new URL(request.url).search, '');
    assert.equal(request.init.redirect, 'error');
    assert.equal(new Headers(request.init.headers).get('x-api-key'), `${config.clientId}:${config.sharedSecret}`);
  }
  assert.equal(new Headers(requests[1]!.init.headers).get('authorization'), `Bearer ${tokens.accessToken}`);
  await provider.refresh(tokens.refreshToken, tokens.scope, signal());
  assert.equal(new URLSearchParams(requests[3]!.init.body as string).get('grant_type'), 'refresh_token');
});

test('new consent requires the exact unordered read set while refresh preserves the stored grant', async () => {
  for (const scope of ['shops_r listings_r transactions_r', 'transactions_r shops_r listings_r']) {
    const provider = new EtsyProvider(config, async () => Response.json({ ...tokenResponse, scope }));
    const tokens = await provider.exchange('code', 'a'.repeat(43), signal());
    assert.equal(tokens.scope, 'shops_r listings_r transactions_r');
    await assert.rejects(provider.refresh('legacy-refresh', 'shops_r', signal()), { code: 'outcome_unknown' });
  }
  const legacy = new EtsyProvider(config, async (_url, init) => {
    assert.equal(new URLSearchParams(init.body as string).has('scope'), false, 'Refresh must never request elevation.');
    return Response.json({ ...tokenResponse, scope: 'shops_r' });
  });
  assert.equal((await legacy.refresh('legacy-refresh', 'shops_r', signal())).scope, 'shops_r');
  await assert.rejects(legacy.exchange('code', 'a'.repeat(43), signal()), { code: 'outcome_unknown' });
  await assert.rejects(legacy.refresh('refresh', 'shops_r listings_r transactions_r', signal()), { code: 'outcome_unknown' });
  for (const scope of ['', 'shops_r', 'shops_r listings_r', 'shops_r listings_r transactions_r email_r', 'shops_r shops_r transactions_r']) {
    const provider = new EtsyProvider(config, async () => Response.json({ ...tokenResponse, scope }));
    await assert.rejects(provider.exchange('code', 'a'.repeat(43), signal()), { code: 'outcome_unknown' });
  }
});

test('malformed tokens, identities, scopes and oversized responses cannot authorize a connection', async () => {
  for (const response of [{ ...tokenResponse, scope: undefined }, { ...tokenResponse, scope: 'shops_r email_r' },
    { ...tokenResponse, refresh_token: '' }, { ...tokenResponse, token_type: 'bearer' }, { ...tokenResponse, expires_in: 3601 }]) {
    const provider = new EtsyProvider(config, async () => Response.json(response));
    await assert.rejects(provider.exchange('code', 'a'.repeat(43), signal()), EtsyFailure);
  }
  for (const id of [0, -1, 9007199254740992, '01', '9223372036854775808', '1e3']) assert.throws(() => etsyId(id));
  const oversized = new EtsyProvider(config, async () => new Response('x'.repeat(65537)));
  await assert.rejects(oversized.exchange('code', 'a'.repeat(43), signal()), { code: 'upstream_unavailable' });
  const wrong = new EtsyProvider(config, async () => Response.json({ user_id: 2, shop_id: 1 }));
  await assert.rejects(wrong.metadata({ accessToken: '2.token', refreshToken: 'refresh', tokenType: 'Bearer', scope: 'shops_r', expiresAt: Date.now() + 60000 }, '3', null, signal()), { code: 'reconnect_required' });
});

test('rate limits and body cancellation are bounded and never retried', async () => {
  for (const [header, expected] of [['9999999999', 86400], ['bad', 60], ['2', 2]] as const) {
    let calls = 0;
    const provider = new EtsyProvider(config, async () => { calls++; return new Response(null, { status: 429, headers: { 'Retry-After': header } }); });
    await assert.rejects(provider.exchange('code', 'a'.repeat(43), signal()), { code: 'upstream_rate_limited', retryAfterSeconds: expected });
    assert.equal(calls, 1);
  }
  let cancelled = false;
  const reading = Promise.withResolvers<void>();
  const provider = new EtsyProvider(config, async () => new Response(new ReadableStream({
    pull() { reading.resolve(); }, cancel() { cancelled = true; },
  })));
  const controller = new AbortController();
  const pending = provider.exchange('code', 'a'.repeat(43), controller.signal);
  await reading.promise;
  controller.abort();
  await assert.rejects(pending, { code: 'upstream_unavailable' });
  assert.equal(cancelled, true);
});

test('read verification distinguishes empty access, denial, throttling and unconfirmed bounded responses without payloads', async () => {
  const tokens = { accessToken: '7.synthetic', refreshToken: 'synthetic-refresh', tokenType: 'Bearer' as const,
    scope: 'shops_r listings_r transactions_r' as const, expiresAt: Date.now() + 60000 };
  for (const operation of ['listings', 'receipts'] as const) {
    for (const scenario of [
      { status: 200, body: '{"count":0,"results":[]}', outcome: 'success' },
      { status: 200, body: '{"count":1,"results":[{"buyer_email":"private@example.invalid","receipt_id":123}]}', outcome: 'success' },
      { status: 401, body: '7.synthetic', outcome: 'provider_denied' },
      { status: 403, body: 'synthetic-refresh', outcome: 'provider_denied' },
      { status: 429, body: 'private', outcome: 'rate_limited' },
      { status: 503, body: 'private', outcome: 'unconfirmed' },
      { status: 200, body: '{"count":1,"results":[]}', outcome: 'unconfirmed' },
      { status: 200, body: '{"count":0,"results":[{}]}', outcome: 'unconfirmed' },
      { status: 200, body: '{"count":2,"results":[{},{}]}', outcome: 'unconfirmed' },
      { status: 200, body: '{"count":1,"results":[null]}', outcome: 'unconfirmed' },
      { status: 200, body: '{', outcome: 'unconfirmed' },
      { status: 200, body: 'x'.repeat(65537), outcome: 'unconfirmed' },
    ]) {
      let calls = 0;
      const provider = new EtsyProvider(config, async (url, init) => {
        calls++;
        assert.equal(url, `https://api.etsy.com/v3/application/shops/8/${operation}?limit=1`);
        assert.equal(init.method, 'GET'); assert.equal(init.redirect, 'error');
        assert.equal(new Headers(init.headers).get('authorization'), 'Bearer 7.synthetic');
        return new Response(scenario.body, { status: scenario.status, headers: { 'retry-after': '9999999999' } });
      });
      assert.deepEqual(await provider.verifyRead(tokens, '8', operation, signal()),
        { outcome: scenario.outcome, providerStatus: scenario.status, ...(scenario.status === 429 ? { retryAfterSeconds: 86400 } : {}) });
      assert.equal(calls, 1);
    }
    const unavailable = new EtsyProvider(config, async () => { throw new Error('synthetic-refresh'); });
    assert.deepEqual(await unavailable.verifyRead(tokens, '8', operation, signal()), { outcome: 'unconfirmed', providerStatus: null });
    let cancelled = false;
    const pending = new EtsyProvider(config, async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode('{"count":')); },
      cancel() { cancelled = true; },
    })));
    assert.deepEqual(await pending.verifyRead(tokens, '8', operation, AbortSignal.timeout(30)), { outcome: 'unconfirmed', providerStatus: 200 });
    assert.equal(cancelled, true);
  }
});

test('Etsy samples use fixed read paths and project lossless IDs without buyer data', async () => {
  const tokens = { accessToken: '7.synthetic', refreshToken: 'synthetic-refresh', tokenType: 'Bearer' as const,
    scope: 'shops_r listings_r transactions_r' as const, expiresAt: Date.now() + 60000 };
  const calls: string[] = [];
  const provider = new EtsyProvider(config, async (url, init) => {
    assert.equal(init.method, 'GET');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer 7.synthetic');
    calls.push(url);
    return new Response(url.endsWith('/listings?limit=1')
      ? '{"count":1,"results":[{"listing_id":9007199254740993,"title":"Paper","state":"active","quantity":2}]}'
      : '{"count":1,"results":[{"receipt_id":9007199254740993,"status":"paid","is_paid":true,"is_shipped":false,"buyer_email":"private@example.invalid","formatted_address":"Private"}]}');
  });
  assert.deepEqual(await provider.readSample(tokens, '8', 'listings', 1, signal()), {
    count: 1, results: [{ listing_id: '9007199254740993', title: 'Paper', state: 'active', quantity: 2 }],
  });
  assert.deepEqual(await provider.readSample(tokens, '8', 'orders', 2, signal()), {
    count: 1, results: [{ receipt_id: '9007199254740993', status: 'paid', is_paid: true, is_shipped: false }],
  });
  await assert.rejects(provider.readSample(tokens, '8', 'orders', 6, signal()), { code: 'invalid_request' });
  await assert.rejects(provider.readSample({ ...tokens, scope: 'shops_r' }, '8', 'orders', 1, signal()), { code: 'reconnect_required' });
  assert.deepEqual(calls, ['https://api.etsy.com/v3/application/shops/8/listings?limit=1', 'https://api.etsy.com/v3/application/shops/8/receipts?limit=2']);
});

test('order items preserve full nested data and exact signed int64 values without forwarding contact fields', async () => {
  const tokens = { accessToken: '7.synthetic', refreshToken: 'synthetic-refresh', tokenType: 'Bearer' as const,
    scope: 'shops_r listings_r transactions_r' as const, expiresAt: Date.now() + 60000 };
  const provider = new EtsyProvider(config, async (url, init) => {
    assert.equal(url, 'https://api.etsy.com/v3/application/shops/8/receipts/20/transactions');
    assert.equal(init.method, 'GET'); assert.equal(init.redirect, 'error');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer 7.synthetic');
    const body = JSON.stringify({ count: 2, results: [
      { ...orderItemFixture, buyer_email: 'must-not-forward', price: { amount: '-9223372036854775808', divisor: 100, currency_code: 'USD', email: 'must-not-forward' } },
      { transaction_id: '9007199254740993', receipt_id: 20, listing_id: null },
    ] }).replaceAll('"9007199254740993"', '9007199254740993').replace('"-9223372036854775808"', '-9223372036854775808');
    return new Response(body);
  });
  const result = await provider.orderItems(tokens, '8', '20', signal());
  assert.equal(result.count, '2');
  assert.equal(result.results[0]!.listing_id, '0');
  assert.equal(result.results[0]!.quantity, '0');
  assert.equal(result.results[0]!.is_digital, false);
  assert.equal(result.results[0]!.price!.amount, '-9223372036854775808');
  assert.equal(result.results[0]!.shipping_cost!.divisor, '0');
  assert.equal(result.results[0]!.paid_timestamp, null);
  assert.equal(result.results[0]!.created_timestamp, '1700000000');
  assert.equal(result.results[0]!.buyer_user_id, '777');
  assert.equal(result.results[0]!.buyer_coupon, 0);
  assert.equal(result.results[0]!.shop_coupon, 1.25);
  assert.deepEqual(result.results[0]!.product_data![0]!.value_ids, ['9007199254740993']);
  assert.deepEqual(result.results[0]!.variations, [
    { property_id: '54', value_id: null, formatted_name: 'Your text', formatted_value: 'Tên riêng', question_id: '42', mime_type: null },
    { property_id: '54', value_id: null, formatted_name: 'Your image', formatted_value: 'https://assets.example.invalid/personalization.png', question_id: '43', mime_type: 'image/png' },
  ]);
  assert.deepEqual(result.results[1], { transaction_id: '9007199254740993', receipt_id: '20', listing_id: null });
  assert.deepEqual(Object.keys(result.results[0]!).sort(), [
    'transaction_id', 'title', 'description', 'seller_user_id', 'buyer_user_id', 'create_timestamp', 'created_timestamp',
    'paid_timestamp', 'shipped_timestamp', 'quantity', 'listing_image_id', 'receipt_id', 'is_digital', 'file_data', 'listing_id',
    'transaction_type', 'product_id', 'sku', 'price', 'shipping_cost', 'variations', 'product_data', 'shipping_profile_id',
    'min_processing_days', 'max_processing_days', 'shipping_method', 'shipping_upgrade', 'expected_ship_date', 'buyer_coupon', 'shop_coupon',
  ].sort());
  assert.equal(JSON.stringify(result).includes('must-not-forward'), false);
  for (const product_data of [null, []]) {
    const nullableProvider = new EtsyProvider(config, async () => Response.json({
      count: 1, results: [{ transaction_id: 24, receipt_id: 20, product_data }],
    }));
    assert.deepEqual(await nullableProvider.orderItems(tokens, '8', '20', signal()), {
      count: '1', results: [{ transaction_id: '24', receipt_id: '20', product_data }],
    });
  }
});

test('order items reject incomplete, misbound, malformed and oversized responses without truncation', async () => {
  const tokens = { accessToken: '7.synthetic', refreshToken: 'synthetic-refresh', tokenType: 'Bearer' as const,
    scope: 'shops_r listings_r transactions_r' as const, expiresAt: Date.now() + 60000 };
  for (const bad of [
    { receipt_id: 21 }, { transaction_id: 0 }, { transaction_id: '9223372036854775808' },
    { listing_id: -1 }, { listing_id: false }, { quantity: null }, { quantity: 0.5 }, { create_timestamp: 946684799 },
    { is_digital: 0 }, { title: 1 }, { buyer_user_id: null }, { price: null }, { price: { amount: '-9223372036854775809' } },
    { shipping_cost: { divisor: -1 } }, { product_data: [{ value_ids: [0] }] }, { product_data: [{ values: [null] }] },
    { product_data: {} }, { product_data: '' }, { product_data: 0 }, { product_data: false }, { product_data: [null] },
    { variations: [{ mime_type: 'text/html' }] }, { variations: [{ question_id: false }] }, { variations: null },
    { buyer_coupon: '0' }, { shop_coupon: 3.5e38 }, { description: 'x'.repeat(65536) },
  ]) {
    const provider = new EtsyProvider(config, async () => Response.json({ count: 1, results: [{ ...orderItemFixture, ...bad }] }));
    await assert.rejects(provider.orderItems(tokens, '8', '20', signal()), { code: 'upstream_unavailable' });
  }
  for (const body of [{ count: 2, results: [orderItemFixture] }, { count: 0, results: [orderItemFixture] },
    { count: 1, results: [] }, { count: 2, results: [orderItemFixture, orderItemFixture] }]) {
    const provider = new EtsyProvider(config, async () => Response.json(body));
    await assert.rejects(provider.orderItems(tokens, '8', '20', signal()), { code: 'upstream_unavailable' });
  }
  const empty = new EtsyProvider(config, async () => Response.json({ count: 0, results: [] }));
  assert.deepEqual(await empty.orderItems(tokens, '8', '20', signal()), { count: '0', results: [] });
  const noTransport = new EtsyProvider(config, async () => assert.fail('Invalid request reached provider'));
  await assert.rejects(noTransport.orderItems(tokens, '8', '../20', signal()), { code: 'invalid_request' });
  await assert.rejects(noTransport.orderItems({ ...tokens, scope: 'shops_r' }, '8', '20', signal()), { code: 'reconnect_required' });
  const limited = new EtsyProvider(config, async () => new Response(null, { status: 429, headers: { 'retry-after': '3' } }));
  await assert.rejects(limited.orderItems(tokens, '8', '20', signal()), { code: 'upstream_rate_limited', retryAfterSeconds: 3 });
  let cancelled = false;
  const partial = new EtsyProvider(config, async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"count":')); }, cancel() { cancelled = true; },
  })));
  await assert.rejects(partial.orderItems(tokens, '8', '20', AbortSignal.timeout(30)), { code: 'upstream_unavailable' });
  assert.equal(cancelled, true);
});

test('picker image batch preserves exact purchased pairs, bounds requests and refuses ambiguous or unsafe images', async () => {
  const tokens = { accessToken: '7.synthetic', refreshToken: 'synthetic', tokenType: 'Bearer' as const,
    scope: 'shops_r listings_r transactions_r' as const, expiresAt: Date.now() + 60000 };
  const listingId = '9007199254742001', first = '9007199254742002', second = '9007199254742003';
  const pairs = [{ listingId, imageId: first }, { listingId, imageId: second }, { listingId: '42', imageId: first }];
  const calls: URL[] = [];
  const provider = new EtsyProvider(config, async (url, init) => {
    calls.push(new URL(url));
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer 7.synthetic');
    return new Response(JSON.stringify({ results: [
      { listing_id: listingId, images: [
        { listing_image_id: '1', url_170x135: 'https://assets.example.invalid/primary.png' },
        { listing_id: listingId, listing_image_id: first, url_170x135: 'https://assets.example.invalid/purchased-a.png' },
        { listing_id: listingId, listing_image_id: second, url_fullxfull: 'https://assets.example.invalid/purchased-b.png' },
      ] },
      { listing_id: '42', images: [{ listing_id: '42', listing_image_id: first, url_170x135: 'https://assets.example.invalid/other-listing.png' }] },
      { listing_id: '43', images: [{ listing_image_id: first, url_fullxfull: 'https://assets.example.invalid/wrong-listing.png' }] },
    ] }).replaceAll(`"${listingId}"`, listingId).replaceAll(`"${first}"`, first));
  });
  assert.deepEqual(await provider.fulfillmentPickerImages(tokens, [...pairs, pairs[0]!], AbortSignal.timeout(5000)), {
    [`${listingId}/${first}`]: 'https://assets.example.invalid/purchased-a.png',
    [`${listingId}/${second}`]: 'https://assets.example.invalid/purchased-b.png',
    [`42/${first}`]: 'https://assets.example.invalid/other-listing.png',
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.pathname, '/v3/application/listings/batch');
  assert.equal(calls[0]!.searchParams.get('listing_ids'), `${listingId},42`);
  assert.equal(calls[0]!.searchParams.get('includes'), 'Images');
  assert.deepEqual(await provider.fulfillmentPickerImages(tokens, [], AbortSignal.timeout(5000)), {});
  assert.deepEqual(await provider.fulfillmentPickerImages(tokens,
    Array.from({ length: 101 }, (_, index) => ({ listingId: String(index + 1), imageId: first })), AbortSignal.timeout(5000)), {});
  assert.equal(calls.length, 1);
  assert.deepEqual(await provider.fulfillmentPickerImages(tokens,
    Array.from({ length: 100 }, (_, index) => ({ listingId: index === 0 ? '42' : String(index + 100), imageId: first })), AbortSignal.timeout(5000)),
    { [`42/${first}`]: 'https://assets.example.invalid/other-listing.png' });
  assert.equal(calls.length, 2);
  assert.equal(calls[1]!.searchParams.get('listing_ids')!.split(',').length, 100);
  for (const images of [
    [{ listing_id: '42', listing_image_id: first, url_fullxfull: 'https://assets.example.invalid/wrong.png' }],
    [{ listing_image_id: second, url_fullxfull: 'https://assets.example.invalid/not-purchased.png' }],
    ...['http://assets.example.invalid/a.png', 'https://user:password@assets.example.invalid/a.png',
      'https://assets.example.invalid/a.png#fragment', 'javascript:alert(1)', 'https://assets.example.invalid/' + 'a'.repeat(2048)]
      .map(url => [{ listing_image_id: first, url_fullxfull: url }]),
    [{ listing_image_id: first, url_fullxfull: 'https://assets.example.invalid/a.png' },
      { listing_image_id: first, url_fullxfull: 'https://assets.example.invalid/b.png' }],
  ]) {
    const invalid = new EtsyProvider(config, async () => Response.json({ results: [{ listing_id: listingId, images }] }));
    assert.equal((await invalid.fulfillmentPickerImages(tokens, [pairs[0]!], AbortSignal.timeout(5000)))[`${listingId}/${first}`] ?? null, null);
  }
  const partial = new EtsyProvider(config, async () => Response.json({ results: [{ listing_id: listingId,
    images: [{ listing_image_id: first, url_fullxfull: 'https://assets.example.invalid/a.png' }] }] }));
  const found = await partial.fulfillmentPickerImages(tokens, pairs, AbortSignal.timeout(5000));
  assert.equal(found[`${listingId}/${first}`], 'https://assets.example.invalid/a.png');
  assert.equal(found[`${listingId}/${second}`], undefined);
  const oversized = new EtsyProvider(config, async () => Response.json({ results: [], padding: 'a'.repeat(1024 * 1024) }));
  await assert.rejects(oversized.fulfillmentPickerImages(tokens, pairs, AbortSignal.timeout(5000)), { code: 'upstream_unavailable' });
  let cancelled = false;
  const pending = new EtsyProvider(config, async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"results":')); }, cancel() { cancelled = true; },
  })));
  await assert.rejects(pending.fulfillmentPickerImages(tokens, pairs, AbortSignal.timeout(20)), { code: 'upstream_unavailable' });
  assert.equal(cancelled, true);
});

test('orders with items paginate once per page without N+1 and preserve exact nested items', async () => {
  const tokens = { accessToken: '7.synthetic', refreshToken: 'synthetic', tokenType: 'Bearer' as const,
    scope: 'shops_r listings_r transactions_r' as const, expiresAt: Date.now() + 60000 };
  const calls: string[] = [];
  const provider = new EtsyProvider(config, async (url, init) => {
    calls.push(url);
    assert.equal(init.method, 'GET');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer 7.synthetic');
    const offset = new URL(url).searchParams.get('offset');
    return new Response(JSON.stringify({ count: 3, results: offset === '0' ? [
      { receipt_id: 20, create_timestamp: 1700000000, transactions: [orderItemFixture, { transaction_id: '9007199254740993', receipt_id: 20, product_data: null }], buyer_email: 'must-not-forward' },
      { receipt_id: 21, created_timestamp: 1700000001, transactions: [] },
    ] : [{ receipt_id: 22, create_timestamp: 1700000002, created_timestamp: 1700000002,
      transactions: [{ transaction_id: 25, receipt_id: 22, product_data: [] }] }] }).replaceAll('"9007199254740993"', '9007199254740993'));
  });
  const input = { limit: 2, offset: '0', maxCreated: '1750000000' };
  const first = await provider.ordersWithItems(tokens, '8', input, signal());
  assert.equal(first.count, '3'); assert.equal(first.nextOffset, '2');
  assert.equal(first.results[0]!.transactions[1]!.transaction_id, '9007199254740993');
  assert.equal(first.results[0]!.transactions[1]!.product_data, null);
  assert.deepEqual(first.results[0]!.transactions[0]!.product_data![0]!.value_ids, ['9007199254740993']);
  assert.deepEqual(first.results[1]!.transactions, []);
  assert.equal(first.results[1]!.create_timestamp, '1700000001');
  assert.equal(JSON.stringify(first).includes('must-not-forward'), false);
  const last = await provider.ordersWithItems(tokens, '8', { ...input, offset: first.nextOffset! }, signal());
  assert.equal(last.nextOffset, null); assert.equal(last.results[0]!.receipt_id, '22');
  assert.deepEqual(last.results[0]!.transactions[0]!.product_data, []);
  assert.deepEqual(calls, ['0', '2'].map(offset => `https://api.etsy.com/v3/application/shops/8/receipts?limit=2&offset=${offset}&max_created=1750000000&sort_on=receipt_id&sort_order=asc`));
  const statusCases: Array<[unknown, string | undefined]> = [
    ['paid', 'paid'], ['completed', 'completed'], ['open', 'open'], ['payment processing', 'payment processing'],
    ['canceled', 'canceled'], ['fully refunded', 'fully refunded'], ['partially refunded', 'partially refunded'],
    [undefined, undefined], ['unsupported-status', undefined], ['', undefined], ['PAID', undefined], [' paid ', undefined],
    [null, undefined], [0, undefined], [false, undefined], [[], undefined], [['paid'], undefined], [{ status: 'paid' }, undefined],
  ];
  for (const [status, expectedStatus] of statusCases) {
    const statusProvider = new EtsyProvider(config, async () => Response.json({ count: 1, results: [
      { receipt_id: 20, create_timestamp: 1700000000, status, transactions: [orderItemFixture] },
    ] }));
    const result = await statusProvider.ordersWithItems(tokens, '8', input, signal());
    assert.deepEqual(result, { ...input, count: '1', nextOffset: null, results: [{
      receipt_id: '20', create_timestamp: '1700000000', transactions: [first.results[0]!.transactions[0]],
      ...(expectedStatus === undefined ? {} : { status: expectedStatus }),
    }] });
  }
});

test('orders with items refuse incomplete pages, invalid items, cutoff violations and bounded transport failures', async () => {
  const tokens = { accessToken: '7.synthetic', refreshToken: 'synthetic', tokenType: 'Bearer' as const,
    scope: 'shops_r listings_r transactions_r' as const, expiresAt: Date.now() + 60000 };
  const input = { limit: 2, offset: '0', maxCreated: '1750000000' };
  const row = { receipt_id: 20, create_timestamp: 1700000000, transactions: [orderItemFixture] };
  const invalidRows = [
    { transactions: undefined }, { transactions: null }, { transactions: {} }, { create_timestamp: undefined },
    { created_timestamp: 1700000001 }, { create_timestamp: 1800000001 }, { create_timestamp: null },
    { receipt_id: 0 }, { is_paid: 'true' },
    { transactions: [orderItemFixture, orderItemFixture] },
    { transactions: [{ ...orderItemFixture, receipt_id: 21 }] },
    { transactions: [{ ...orderItemFixture, product_data: [null] }] },
    { transactions: [{ ...orderItemFixture, description: 'x'.repeat(65536) }] },
  ];
  for (const body of [
    ...invalidRows.map(patch => ({ count: 1, results: [{ ...row, ...patch }] })),
    { count: 3, results: [row] }, { count: 1, results: [] }, { count: 0, results: [row] },
    { count: '9223372036854775808', results: [row] },
    { count: 2, results: [row, row] },
    { count: 2, results: [{ ...row, receipt_id: 21, transactions: [] }, row] },
    { count: 2, results: [row, { ...row, receipt_id: 21, transactions: [{ ...orderItemFixture, receipt_id: 21 }] }] },
  ]) {
    const provider = new EtsyProvider(config, async () => Response.json(body));
    await assert.rejects(provider.ordersWithItems(tokens, '8', input, signal()), { code: 'upstream_unavailable' });
  }
  const empty = new EtsyProvider(config, async () => Response.json({ count: 0, results: [] }));
  assert.deepEqual(await empty.ordersWithItems(tokens, '8', input, signal()), { ...input, count: '0', nextOffset: null, results: [] });
  await assert.rejects(empty.ordersWithItems(tokens, '8', { ...input, offset: '1' }, signal()), { code: 'upstream_unavailable' });
  const before = Math.floor(Date.now() / 1000);
  let sentCutoff: string | null = null;
  const serverCutoff = new EtsyProvider(config, async url => {
    sentCutoff = new URL(url).searchParams.get('max_created');
    return Response.json({ count: 0, results: [] });
  });
  const initial = await serverCutoff.ordersWithItems(tokens, '8', { ...input, maxCreated: null }, signal());
  assert.equal(initial.maxCreated, sentCutoff);
  assert.ok(Number(initial.maxCreated) >= before && Number(initial.maxCreated) <= Math.floor(Date.now() / 1000));
  const noTransport = new EtsyProvider(config, async () => assert.fail('Invalid request reached provider'));
  for (const patch of [{ offset: '01' }, { offset: -1 }, { offset: '9223372036854775808' }, { offset: '1', maxCreated: null }, { maxCreated: '946684799' }, { maxCreated: '9223372036854775807' }, { limit: 6 }, { limit: 0 }]) {
    await assert.rejects(noTransport.ordersWithItems(tokens, '8', { ...input, ...patch }, signal()), { code: 'invalid_request' });
  }
  await assert.rejects(noTransport.ordersWithItems({ ...tokens, scope: 'shops_r' }, '8', input, signal()), { code: 'reconnect_required' });
  let requests = 0;
  const limited = new EtsyProvider(config, async () => { requests++; return new Response(null, { status: 429, headers: { 'retry-after': '17' } }); });
  await assert.rejects(limited.ordersWithItems(tokens, '8', input, signal()), { code: 'upstream_rate_limited', retryAfterSeconds: 17 });
  assert.equal(requests, 1);
  let cancelled = false;
  const partial = new EtsyProvider(config, async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"count":')); }, cancel() { cancelled = true; },
  })));
  await assert.rejects(partial.ordersWithItems(tokens, '8', input, AbortSignal.timeout(30)), { code: 'upstream_unavailable' });
  assert.equal(cancelled, true);
});

test('newest picker sorts across the shop before pagination, accepts timestamp ties and refreshes only a fresh cutoff', async t => {
  let now = 1750000000;
  t.mock.method(Date, 'now', () => now * 1000);
  const tokens = { accessToken: '7.synthetic', refreshToken: 'synthetic', tokenType: 'Bearer' as const,
    scope: 'shops_r listings_r transactions_r' as const, expiresAt: Date.now() + 60000 };
  const rows = [
    { receipt_id: '9007199254740995', create_timestamp: now - 86400, status: 'canceled', transactions: [] },
    { receipt_id: '9007199254740999', create_timestamp: now, status: 'open', transactions: [] },
    { receipt_id: '9007199254740993', create_timestamp: now, status: 'paid', transactions: [] },
  ];
  const calls: string[] = [];
  const provider = new EtsyProvider(config, async url => {
    calls.push(url);
    const query = new URL(url).searchParams;
    assert.deepEqual([...query.keys()].sort(), ['limit', 'max_created', 'offset', 'sort_on', 'sort_order']);
    assert.equal(query.get('sort_on'), 'created'); assert.equal(query.get('sort_order'), 'desc');
    const eligible = rows.filter(row => row.create_timestamp <= Number(query.get('max_created')))
      .sort((a, b) => b.create_timestamp - a.create_timestamp);
    const offset = Number(query.get('offset')), limit = Number(query.get('limit'));
    return new Response(JSON.stringify({ count: eligible.length, results: eligible.slice(offset, offset + limit) })
      .replaceAll('"9007199254740999"', '9007199254740999'));
  });
  const first = await provider.ordersWithItems(tokens, '8', { limit: 2, offset: '0', maxCreated: null }, signal(), false, true);
  assert.deepEqual(first.results.map(row => row.receipt_id), ['9007199254740999', '9007199254740993']);
  assert.deepEqual(first.results.map(row => row.create_timestamp), ['1750000000', '1750000000']);
  assert.equal(first.nextOffset, '2'); assert.equal(first.count, '3');
  now++;
  rows.push({ receipt_id: '9007199254741000', create_timestamp: now, status: 'open', transactions: [] });
  const next = await provider.ordersWithItems(tokens, '8', { limit: 2, offset: first.nextOffset, maxCreated: first.maxCreated }, signal(), false, true);
  assert.deepEqual(next.results.map(row => row.receipt_id), ['9007199254740995']);
  assert.equal(next.results[0]!.status, 'canceled'); assert.equal(next.nextOffset, null);
  assert.equal(next.count, '3'); assert.equal(next.maxCreated, first.maxCreated);
  const fresh = await provider.ordersWithItems(tokens, '8', { limit: 2, offset: '0', maxCreated: null }, signal(), false, true);
  assert.deepEqual(fresh.results.map(row => row.receipt_id), ['9007199254741000', '9007199254740999']);
  assert.equal(fresh.count, '4'); assert.equal(fresh.maxCreated, '1750000001');
  assert.equal(calls.length, 3);
  rows.reverse();
  const reversedTie = await provider.ordersWithItems(tokens, '8', { limit: 2, offset: '0', maxCreated: first.maxCreated }, signal(), false, true);
  assert.deepEqual(reversedTie.results.map(row => row.receipt_id), ['9007199254740993', '9007199254740999']);
});

test('newest picker refuses nonmonotonic timestamps, duplicate receipts and invalid creation bounds', async () => {
  const tokens = { accessToken: '7.synthetic', refreshToken: 'synthetic', tokenType: 'Bearer' as const,
    scope: 'shops_r listings_r transactions_r' as const, expiresAt: Date.now() + 60000 };
  const row = { receipt_id: '9007199254740993', create_timestamp: 1700000000, transactions: [] };
  for (const results of [
    [row, { ...row, receipt_id: '9007199254740994', create_timestamp: 1700000001 }],
    [row, row],
    [{ ...row, create_timestamp: null }],
    [{ ...row, create_timestamp: '01700000000' }],
    [{ ...row, create_timestamp: 946684799 }],
    [{ ...row, create_timestamp: 1750000001 }],
  ]) {
    const provider = new EtsyProvider(config, async () => Response.json({ count: results.length, results }));
    await assert.rejects(provider.ordersWithItems(tokens, '8', { limit: 2, offset: '0', maxCreated: '1750000000' }, signal(), false, true),
      { code: 'upstream_unavailable' });
  }
});

test('orders diagnostics correlate native HTTP failures with bounded private structure and preserve public behavior', async t => {
  const sentinel = 'SECRET_PII_SENTINEL_diagnostic_no_echo', workspaceId = randomUUID(), connectionId = randomUUID();
  const tokens = { accessToken: `7.${sentinel}`, refreshToken: sentinel, tokenType: 'Bearer' as const,
    scope: 'shops_r listings_r transactions_r' as const, expiresAt: Date.now() + 600000 };
  const connection = { id: connectionId, app_ref: config.clientId, intended_shop_id: '987654321', shop_id: '987654321',
    etsy_user_id: '7', revision: 1, link_epoch: 1, active_version: 1, state: 'active' };
  const credential = { version: 1, expires_at: new Date(tokens.expiresAt),
    envelope: new EtsyCredentials(config).seal(JSON.stringify(tokens), `${workspaceId}/${connectionId}/1/credential`) };
  const logs: string[] = [];
  t.mock.method(console, 'info', (message: string) => { logs.push(message); });
  let transaction = 0, failAt = 0, demote = false, providerCalls = 0, cooldownWrites = 0;
  const client = { async query(sql: string) {
    let rows: unknown[];
    if (sql.includes('FROM app_private.workspaces')) rows = [{ id: workspaceId }];
    else if (sql.includes('has_current_session')) rows = [{ active: true }];
    else if (sql.includes('FROM app_private.memberships')) rows = [{ role_code: demote && transaction === 3 ? 'member' : 'owner', status: 'active', revision: 1 }];
    else if (sql.includes('FROM app_private.etsy_connections')) rows = [connection];
    else if (sql.includes('FROM app_private.etsy_credentials')) rows = [credential];
    else if (sql.includes('FROM app_private.etsy_cooldowns') || sql.includes('FROM app_private.etsy_authorization_attempts')
      || sql.includes('FROM app_private.etsy_refresh_attempts')) rows = [];
    else if (sql.includes('INSERT INTO app_private.etsy_cooldowns')) { cooldownWrites++; rows = []; }
    else assert.fail('Unexpected synthetic database query');
    return { rows, rowCount: rows.length };
  } } as unknown as PoolClient;
  const database = { async transaction(_signal: AbortSignal, work: (client: PoolClient) => Promise<unknown>) {
    transaction++;
    if (transaction === failAt) throw new Error(sentinel, { cause: { secret: sentinel } });
    return work(client);
  } } as unknown as AppDatabase;
  const row = { receipt_id: 20, create_timestamp: 1700000000, transactions: [{ transaction_id: 30, receipt_id: 20, product_data: null }] };
  let transport: EtsyFetch = async () => Response.json({ count: 1, results: [row] });
  const service = new EtsyService(workspaceId, config, database, new EtsyProvider(config, async (url, init) => {
    providerCalls++;
    assert.equal(init.method, 'GET');
    assert.equal(new URL(url).pathname, '/v3/application/shops/987654321/receipts');
    return transport(url, init);
  }));
  @Module({ controllers: [EtsyController], providers: [
    { provide: EtsyService, useValue: service },
    { provide: AuthVerifier, useValue: { verify: async () => ({ userId: randomUUID(), sessionId: randomUUID() }) } },
  ] })
  class DiagnosticTestModule {}
  const app = await NestFactory.create(DiagnosticTestModule, { logger: false, abortOnError: false });
  t.after(() => app.close());
  app.useGlobalFilters(new AppErrorFilter());
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();
  const request = () => fetch(`${origin}/v1/app/integrations/etsy/orders-with-items`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-App-Access-Token': sentinel, 'X-Request-ID': sentinel },
    body: JSON.stringify({ expectedRevision: 1, limit: 1, offset: '0', maxCreated: '1750000000' }), signal: signal() });
  type Case = { name: string; fetch: EtsyFetch; stage: string; reason: string; field?: string; providerStatus?: number;
    status?: number; code?: string; failAt?: number; demote?: boolean };
  const bodyCase = (name: string, body: unknown, stage: string, reason: string, field: string): Case =>
    ({ name, fetch: async () => Response.json(body), stage, reason, field, providerStatus: 200 });
  const cases: Case[] = [
    { name: 'HTTP 502', fetch: async () => new Response(sentinel, { status: 502 }), stage: 'provider', reason: 'http_status', providerStatus: 502 },
    { name: 'HTTP 429 cooldown preserved', fetch: async () => new Response(sentinel, { status: 429, headers: { 'retry-after': '17' } }),
      stage: 'provider', reason: 'http_status', providerStatus: 429, status: 429, code: 'upstream_rate_limited' },
    { name: 'HTTP denied', fetch: async () => new Response(sentinel, { status: 403 }), stage: 'provider', reason: 'http_status',
      providerStatus: 403, status: 409, code: 'reconnect_required' },
    { name: 'transport exception', fetch: async () => { throw new Error(sentinel, { cause: sentinel }); }, stage: 'provider', reason: 'transport' },
    { name: 'provider deadline', fetch: async (_url, init) => {
      const { promise, reject } = Promise.withResolvers<Response>();
      init.signal!.addEventListener('abort', () => reject(new Error(sentinel)), { once: true });
      return promise;
    }, stage: 'provider', reason: 'timeout' },
    { name: 'oversize', fetch: async () => new Response(sentinel + 'x'.repeat(65536)), stage: 'provider', reason: 'body_oversize', providerStatus: 200 },
    { name: 'missing body', fetch: async () => new Response(null), stage: 'provider', reason: 'body_missing', providerStatus: 200 },
    { name: 'read failure', fetch: async () => new Response(new ReadableStream({ start(controller) { controller.error(new Error(sentinel)); } })),
      stage: 'provider', reason: 'body_read', providerStatus: 200 },
    { name: 'invalid JSON', fetch: async () => new Response(sentinel), stage: 'provider', reason: 'json_decode', providerStatus: 200 },
    { name: 'JSON root array', fetch: async () => Response.json([sentinel]), stage: 'provider', reason: 'json_shape', providerStatus: 200 },
    bodyCase('invalid count', { count: sentinel, results: [row] }, 'pagination', 'invalid_value', 'count'),
    bodyCase('count mismatch', { count: 1, results: [] }, 'pagination', 'count_mismatch', 'results'),
    bodyCase('results missing', { count: 1, [sentinel]: sentinel }, 'pagination', 'array_required', 'results'),
    bodyCase('null receipt', { count: 1, results: [null] }, 'receipt', 'object_required', 'results'),
    bodyCase('null transactions', { count: 1, results: [{ ...row, transactions: null }] }, 'receipt', 'array_required', 'transactions'),
    bodyCase('missing transactions', { count: 1, results: [{ receipt_id: 20, create_timestamp: 1700000000 }] }, 'receipt', 'array_required', 'transactions'),
    bodyCase('invalid receipt ID', { count: 1, results: [{ ...row, receipt_id: sentinel }] }, 'receipt', 'invalid_value', 'receipt_id'),
    bodyCase('invalid paid flag with malformed optional status', { count: 1, results: [{ ...row, status: { raw: sentinel }, is_paid: sentinel }] }, 'receipt', 'invalid_value', 'is_paid'),
    bodyCase('timestamp conflict', { count: 1, results: [{ ...row, created_timestamp: 1700000001 }] }, 'receipt', 'timestamp_conflict', 'created_timestamp'),
    bodyCase('after cutoff', { count: 1, results: [{ ...row, create_timestamp: 1800000000 }] }, 'receipt', 'after_cutoff', 'create_timestamp'),
    bodyCase('missing item ID', { count: 1, results: [{ ...row, transactions: [{ receipt_id: 20, [sentinel]: sentinel }] }] }, 'transaction', 'missing_field', 'transaction_id'),
    bodyCase('item receipt mismatch', { count: 1, results: [{ ...row, transactions: [{ transaction_id: 30, receipt_id: 21 }] }] }, 'transaction', 'receipt_mismatch', 'receipt_id'),
    bodyCase('duplicate item', { count: 1, results: [{ ...row, transactions: [row.transactions[0], row.transactions[0]] }] }, 'transaction', 'duplicate_transaction', 'transaction_id'),
    bodyCase('nested field', { count: 1, results: [{ ...row, transactions: [{ ...row.transactions[0], price: { currency_code: { [sentinel]: sentinel } } }] }] },
      'transaction', 'invalid_value', 'currency_code'),
    bodyCase('second nested object', { count: 1, results: [{ ...row, transactions: [{ ...row.transactions[0], variations: [{ formatted_value: sentinel }, null] }] }] },
      'transaction', 'object_required', 'variations'),
    { name: 'grant database failure', fetch: async () => assert.fail('Grant failure must not call Etsy'), stage: 'read_grant', reason: 'unexpected', failAt: 1, code: 'dependency_unavailable' },
    { name: 'final database failure', fetch: async () => Response.json({ count: 1, results: [row] }), stage: 'final_authority', reason: 'unexpected', providerStatus: 200, failAt: 3, code: 'dependency_unavailable' },
    { name: 'final Owner demotion', fetch: async () => Response.json({ count: 1, results: [row] }), stage: 'final_authority', reason: 'unexpected', providerStatus: 200, demote: true, status: 403, code: 'forbidden' },
    { name: 'cooldown database failure', fetch: async () => new Response(null, { status: 429 }), stage: 'cooldown', reason: 'unexpected', providerStatus: 429, failAt: 3, code: 'dependency_unavailable' },
  ];
  for (const scenario of cases) await t.test(scenario.name, async () => {
    logs.length = 0; transaction = 0; providerCalls = 0; cooldownWrites = 0;
    failAt = scenario.failAt ?? 0; demote = scenario.demote ?? false; transport = scenario.fetch;
    const response = await request(), body = await response.json() as { code: string; requestId: string; retryAfterSeconds?: number };
    assert.equal(response.status, scenario.status ?? 503);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.match(body.requestId, /^[0-9a-f-]{36}$/);
    assert.deepEqual(body, { code: scenario.code ?? 'upstream_unavailable', requestId: body.requestId,
      ...(scenario.status === 429 ? { retryAfterSeconds: 17 } : {}) });
    assert.equal(logs.length, 1);
    assert.deepEqual(JSON.parse(logs[0]!), { event: 'etsy_orders_with_items_failure', requestId: body.requestId,
      stage: scenario.stage, reason: scenario.reason, ...(scenario.field ? { field: scenario.field } : {}),
      ...(scenario.providerStatus ? { providerStatus: scenario.providerStatus } : {}) });
    for (const secret of [sentinel, workspaceId, connectionId, connection.shop_id, config.clientId, config.sharedSecret, config.callbackUrl]) {
      assert.equal(logs[0]!.includes(secret), false);
    }
    assert.ok(Buffer.byteLength(logs[0]!) < 320);
    assert.equal(providerCalls, scenario.failAt === 1 ? 0 : 1);
    if (scenario.status === 429) { assert.equal(response.headers.get('retry-after'), '17'); assert.equal(cooldownWrites, 1); }
  });
  failAt = 0; demote = false;
  for (const transactions of [[], row.transactions, [{ ...orderItemFixture, product_data: null }]]) {
    for (const status of [undefined, 'paid', sentinel, null, 0, false, [], { raw: sentinel }]) {
      logs.length = 0; transaction = 0;
      transport = async () => Response.json({ count: 1, results: [{ ...row, transactions, status, buyer_email: sentinel }] });
      const response = await request(), body = await response.json() as { count: string; nextOffset: null; results: Array<{ receipt_id: string; status?: string; transactions: Array<{ transaction_id: string; receipt_id: string; product_data: null }> }> };
      assert.equal(response.status, 200); assert.equal(body.count, '1'); assert.equal(body.nextOffset, null);
      assert.equal(body.results[0]!.receipt_id, '20');
      assert.equal(Object.hasOwn(body.results[0]!, 'status'), status === 'paid');
      assert.equal(body.results[0]!.status, status === 'paid' ? 'paid' : undefined);
      assert.deepEqual(body.results[0]!.transactions.map(item => ({ transaction_id: item.transaction_id, receipt_id: item.receipt_id, product_data: item.product_data })),
        transactions.map(item => ({ transaction_id: String(item.transaction_id), receipt_id: String(item.receipt_id), product_data: null })));
      assert.equal(JSON.stringify(body).includes(sentinel), false); assert.deepEqual(logs, []);
    }
  }
});

test('orders diagnostics isolate concurrent failures, cancellation, field allowlist and logging failures', async t => {
  const logs: string[] = [], sentinel = 'SECRET_SENTINEL_untrusted_field';
  t.mock.method(console, 'info', (message: string) => { logs.push(message); });
  const tokens = { accessToken: `7.${sentinel}`, refreshToken: sentinel, tokenType: 'Bearer' as const,
    scope: 'shops_r listings_r transactions_r' as const, expiresAt: Date.now() + 60000 };
  const input = { limit: 1, offset: '0', maxCreated: '1750000000' };
  const ids = [randomUUID(), randomUUID()];
  const pending = new EtsyProvider(config, async () => new Response(new ReadableStream({ start(controller) {
    controller.enqueue(new TextEncoder().encode('{"count":'));
  } })));
  const invalid = new EtsyProvider(config, async () => Response.json({ count: 1, results: [{ receipt_id: sentinel }] }));
  await Promise.all([
    assert.rejects(diagnoseOrders(ids[0]!, () => pending.ordersWithItems(tokens, '8', input, AbortSignal.timeout(20))), { code: 'upstream_unavailable' }),
    assert.rejects(diagnoseOrders(ids[1]!, () => invalid.ordersWithItems(tokens, '8', input, signal())), { code: 'upstream_unavailable' }),
  ]);
  assert.equal(logs.length, 2);
  const byId = new Map(logs.map(log => { const entry = JSON.parse(log); return [entry.requestId, entry]; }));
  assert.equal(byId.get(ids[0])?.reason, 'cancelled'); assert.equal(byId.get(ids[0])?.stage, 'provider');
  assert.equal(byId.get(ids[1])?.field, 'receipt_id'); assert.equal(byId.get(ids[1])?.stage, 'receipt');
  assert.equal(logs.join('').includes(sentinel), false);
  for (const status of [NaN, Infinity, -1, 600, 200.5]) {
    logs.length = 0;
    const diagnostic = new OrdersDiagnostic(randomUUID());
    diagnostic.enter('transaction', 'invalid_value', sentinel);
    diagnostic.status(status);
    diagnostic.finish(); diagnostic.finish();
    assert.equal(logs.length, 1); assert.equal(JSON.parse(logs[0]!).field, undefined); assert.equal(JSON.parse(logs[0]!).providerStatus, undefined);
    assert.equal(logs[0]!.includes(sentinel), false);
  }
  t.mock.method(console, 'info', () => { throw new Error(sentinel); });
  await assert.rejects(diagnoseOrders(randomUUID(), () => invalid.ordersWithItems(tokens, '8', input, signal())), { code: 'upstream_unavailable' });
  assert.equal(ordersDiagnostic.getStore(), undefined);
});

test('owned PostgreSQL and actual Nest HTTP enforce Etsy invitation, callback and lifecycle boundaries',
  { skip: !process.env.ETSY_TEST_FIXTURE_DIRECTORY, timeout: 120000 }, async t => {
  const fixture = await etsyFixture(t, config);
  const { api, admin, state, calls } = fixture;
  const service = fixture.app.get(EtsyService);
  const db = fixture.app.get(AppDatabase);
  const originalTransaction = db.transaction.bind(db);
  let loseAck: ((sql: string) => boolean) | undefined;
  db.transaction = async (signalValue, work) => {
    let matched = false;
    const result = await originalTransaction(signalValue, async client => {
      const originalQuery = client.query.bind(client);
      client.query = new Proxy(client.query, {
        apply(target, _receiver, args: unknown[]) {
          if (typeof args[0] === 'string' && loseAck?.(args[0])) matched = true;
          return Reflect.apply(target, client, args);
        },
      });
      try { return await work(client); } finally { client.query = originalQuery; }
    });
    if (matched) { loseAck = undefined; throw new AppError('dependency_unavailable'); }
    return result;
  };
  async function current() {
    const result = await api('');
    assert.equal(result.status, 200);
    return result.body;
  }
  async function invite() {
    const status = await current();
    const result = await api('/invitations', 'owner', { expectedShopId: '8', expectedRevision: status.revision, idempotencyKey: randomUUID() });
    assert.equal(result.status, 200);
    assert.ok(typeof result.body.shareUrl === 'string');
    assert.equal(typeof result.body.invitationId, 'string');
    return { ...result.body, invitationId: result.body.invitationId as string, secret: new URL(result.body.shareUrl).hash.slice(1) };
  }
  async function start() {
    const offer = await invite();
    const response = await fixture.start(offer.secret);
    assert.equal(response.status, 303);
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    const authorization = new URL(response.headers.get('location')!);
    assert.equal(authorization.origin, 'https://www.etsy.com');
    return { ...offer, oauthState: authorization.searchParams.get('state')! };
  }
  async function connect() {
    const offer = await start();
    const response = await fixture.callback(offer.oauthState);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), 'https://website.example/');
    assert.equal((await current()).state, 'active');
    return offer;
  }
  async function disconnect() {
    const status = await current();
    assert.equal((await api('/disconnect', 'owner', { expectedRevision: status.revision, idempotencyKey: randomUUID() })).status, 200);
  }

  await t.test('Owner/Member/foreign scope, exact ingress and preview safety', async () => {
    for (const authorization of [undefined, `Bearer ${'0'.repeat(64)}`,
      [`Bearer ${fixture.technical}`, `Bearer ${fixture.technical}`]]) {
      const status = await new Promise<number>((resolve, reject) => {
        const request = httpRequest(fixture.origin + '/integrations/etsy/invite/start', {
          method: 'POST', timeout: 2500, headers: { Host: 'api.fizzyglobalco.com', Origin: config.invitationOrigin,
            'Content-Type': 'application/json', 'Content-Length': '8192',
            ...(authorization ? { Authorization: authorization } : {}) },
        }, response => {
          response.resume();
          response.once('end', () => { request.destroy(); resolve(response.statusCode!); });
        });
        request.once('timeout', () => request.destroy(new Error('Bearer refusal waited for the withheld body.')));
        request.once('error', reject);
        request.flushHeaders(); // Deliberately never send the declared body.
      });
      assert.equal(status, 401, 'Missing, wrong or duplicate bearer must reject before body consumption.');
    }
    assert.equal((await api('', 'member')).status, 403);
    assert.equal((await api('', 'foreign')).status, 403);
    assert.equal((await api('/invitations', 'member', { expectedShopId: '8', expectedRevision: 0, idempotencyKey: randomUUID() })).status, 403);
    for (const path of ['/integrations/etsy/invite', '/integrations/etsy/callback/', '/integrations/etsy/Callback?state=x',
      '/integrations/etsy/%63allback?state=x', '/integrations/etsy/invite/start/']) {
      const response = await fetch(fixture.origin + path, { headers: { Host: 'api.fizzyglobalco.com' }, redirect: 'manual' });
      assert.equal(response.status, 401, path);
    }
    for (const method of ['HEAD', 'POST']) {
      assert.equal((await fetch(fixture.origin + '/integrations/etsy/callback?state=x', { method, headers: { Host: 'api.fizzyglobalco.com' } })).status, 401);
    }
    const offer = await invite();
    const badOrigin = await fetch(fixture.origin + '/integrations/etsy/invite/start', { method: 'POST', headers: {
      Host: 'api.fizzyglobalco.com', Authorization: `Bearer ${fixture.technical}`,
      Origin: 'https://other.example', 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: offer.secret }) });
    assert.equal(badOrigin.status, 400);
    assert.equal((await badOrigin.text()).includes(offer.secret), false);
    for (const body of ['[]', '{"secret":1}', JSON.stringify({ secret: offer.secret, extra: true }), '{',
      JSON.stringify({ secret: 'invalid' })]) {
      const response = await fetch(fixture.origin + '/integrations/etsy/invite/start', {
        method: 'POST', headers: { Host: 'api.fizzyglobalco.com', Authorization: `Bearer ${fixture.technical}`,
          Origin: config.invitationOrigin, 'Content-Type': 'application/json' }, body });
      assert.equal(response.status, 400);
      assert.equal(await response.text(), 'Connection request unavailable.');
    }
    for (const host of ['invite.example', 'wrong.example']) {
      const response = await fetch(fixture.origin + '/integrations/etsy/invite/start', {
        method: 'POST', headers: { Host: host, 'X-Forwarded-Host': 'api.fizzyglobalco.com',
          Authorization: `Bearer ${fixture.technical}`, Origin: config.invitationOrigin,
          'Content-Type': 'application/json' }, body: JSON.stringify({ secret: offer.secret }) });
      assert.equal(response.status, 404, 'Forwarded Host must not authorize a start on the wrong actual Host.');
    }
    const emptyCallback = await fetch(fixture.origin + '/integrations/etsy/callback', { headers: { Host: 'api.fizzyglobalco.com' } });
    assert.equal(emptyCallback.status, 400);
    const oversized = await fixture.start('x'.repeat(9000));
    assert.equal(oversized.status, 400);
    assert.equal((await api('/invitations?limit=101')).status, 400);
    assert.equal((await api(`/invitations?cursor=${randomUUID()}`)).status, 400);
    assert.equal(JSON.stringify((await api('/invitations')).body).includes(offer.secret), false);
    assert.equal((await admin.query("SELECT count(*)::integer AS count FROM app_private.etsy_authorization_attempts")).rows[0].count, 0);
    const starts = await Promise.all([fixture.start(offer.secret), fixture.start(offer.secret)]);
    assert.deepEqual(starts.map(response => response.status).sort(), [303, 400]);
    const consent = new URL(starts.find(response => response.status === 303)!.headers.get('location')!);
    assert.deepEqual(consent.searchParams.getAll('redirect_uri'), ['https://api.fizzyglobalco.com/integrations/etsy/callback']);
    const oauthState = consent.searchParams.get('state')!;
    const before = state.tokenCalls;
    for (const outcome of ['code=private-synthetic-code', 'error=access_denied']) {
      for (const suffix of ['', '&iss=', '&iss=https://wrong.example', '&iss=https://openapi.etsy.com&iss=https://openapi.etsy.com',
        '&iss=https://openapi.etsy.com&unknown=x', '&iss=https://openapi.etsy.com&' + (outcome.startsWith('code=') ? 'error=denied' : 'code=code')]) {
        const refused = await fetch(`${fixture.origin}/integrations/etsy/callback?state=${oauthState}&${outcome}${suffix}`,
          { headers: { Host: 'api.fizzyglobalco.com' }, redirect: 'manual' });
        assert.equal(refused.status, 400);
        assert.equal(refused.headers.get('location'), null);
        assert.match(refused.headers.get('cache-control') ?? '', /no-store/);
        assert.doesNotMatch(await refused.text(), new RegExp(`${oauthState}|private-synthetic-code|wrong\\.example`));
        assert.equal(state.tokenCalls, before);
      }
    }
    const duplicate = await fetch(`${fixture.origin}/integrations/etsy/callback?state=${oauthState}&state=${oauthState}&code=code&iss=https://openapi.etsy.com`,
      { headers: { Host: 'api.fizzyglobalco.com' } });
    assert.equal(duplicate.status, 400);
    assert.equal(state.tokenCalls, before);
    assert.equal((await admin.query("SELECT count(*)::integer AS count FROM app_private.etsy_authorization_attempts WHERE state='pending'")).rows[0].count, 1);
    state.handler = (request, _response, body) => {
      if (request.url === '/v3/public/oauth/token') {
        assert.equal(body.get('grant_type'), 'authorization_code');
        assert.equal(body.get('redirect_uri'), config.callbackUrl);
        assert.equal(createHash('sha256').update(body.get('code_verifier') ?? '').digest('base64url'), consent.searchParams.get('code_challenge'));
      }
      return false;
    };
    const callbacks = await Promise.all([fixture.callback(oauthState), fixture.callback(oauthState)]);
    assert.deepEqual(callbacks.map(response => response.status).sort(), [303, 400]);
    assert.equal(state.tokenCalls - before, 1);
    state.handler = undefined;
    const count = calls.length;
    assert.equal((await current()).state, 'active');
    assert.equal((await api('/invitations')).status, 200);
    assert.equal(calls.length, count, 'Check status/list make zero provider requests');
    assert.equal((await api('?expectedRevision=1')).status, 400);
    const synced = await api('/read', 'owner', { expectedRevision: (await current()).revision });
    assert.equal(synced.status, 200);
    assert.deepEqual(Object.keys(synced.body).sort(), ['connectionId', 'currencyCode', 'etsyUserId', 'observedAt', 'revision', 'shopId', 'shopName']);
    assert.equal(synced.body.etsyUserId, '7');
    assert.equal(synced.body.shopId, '8');
    const ciphertext = await admin.query('SELECT envelope::text FROM app_private.etsy_credentials');
    assert.doesNotMatch(JSON.stringify(ciphertext.rows), /7\.synthetic|synthetic-refresh/);
  });

  await t.test('idempotent creation acknowledgement loss never reprints a link', async () => {
    await disconnect();
    const revision = (await current()).revision, idempotencyKey = randomUUID();
    loseAck = sql => sql.includes('INSERT INTO app_private.etsy_operation_receipts');
    const input = { expectedShopId: '8', expectedRevision: revision, idempotencyKey };
    const result = await api('/invitations', 'owner', input);
    assert.equal(result.status, 200);
    assert.equal(result.body.shareUrl, undefined);
    const replay = await api('/invitations', 'owner', input);
    assert.deepEqual(replay.body, result.body);
    assert.equal((await api(`/invitations/${result.body.invitationId}/cancel`, 'owner', {
      expectedRevision: result.body.revision, idempotencyKey: randomUUID() })).status, 200);
  });

  await t.test('candidate and activation lost acknowledgements reconcile exact receipts without exchanging twice', async () => {
    for (const match of ["SET state='verification_pending',candidate_version", "SET state='completed'"]) {
      const offer = await start(), before = state.tokenCalls;
      loseAck = sql => sql.includes(match);
      assert.equal((await fixture.callback(offer.oauthState)).status, 303);
      assert.equal((await current()).state, 'active');
      assert.equal(state.tokenCalls - before, 1);
      await disconnect();
    }
  });

  await t.test('metadata failure retains candidate for explicit verification without code replay', async () => {
    const offer = await start(), before = state.tokenCalls;
    state.handler = (request, response) => {
      if (request.url?.endsWith('/users/me')) { response.statusCode = 503; response.end('{}'); return true; }
      return false;
    };
    assert.equal((await fixture.callback(offer.oauthState)).status, 303);
    assert.equal((await current()).state, 'verification_pending');
    state.handler = undefined;
    const result = await api('/read', 'owner', { expectedRevision: (await current()).revision });
    assert.equal(result.status, 200);
    assert.equal((await current()).state, 'active');
    assert.equal(state.tokenCalls - before, 1);
  });

  await t.test('durable competing refresh and lost commit acknowledgement submit once and replace both tokens', async () => {
    await admin.query("UPDATE app_private.etsy_credentials SET expires_at=clock_timestamp()-interval '1 second'");
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    state.handler = async (_request, response, body) => {
      if (body.get('grant_type') !== 'refresh_token') return false;
      entered.resolve(); await release.promise;
      response.end(JSON.stringify({ access_token: '7.rotated', refresh_token: 'rotated-refresh', token_type: 'Bearer', expires_in: 3600, scope: 'shops_r listings_r transactions_r' }));
      return true;
    };
    const revision = (await current()).revision, before = state.refreshCalls;
    loseAck = sql => sql.includes("SET state='committed',result_version");
    const first = api('/read', 'owner', { expectedRevision: revision });
    await Promise.race([entered.promise, first.then(() => { throw new Error('Refresh ended before provider submission.'); })]);
    const second = await api('/read', 'owner', { expectedRevision: revision }, fixture.secondOrigin);
    assert.equal(second.status, 409);
    release.resolve();
    assert.equal((await first).status, 200);
    assert.equal(state.refreshCalls - before, 1);
    assert.equal((await admin.query("SELECT count(*)::integer AS count FROM app_private.etsy_credentials WHERE state='active'")).rows[0].count, 1);
    state.handler = undefined;
  });

  await t.test('disconnect fences in-flight reads and removes every usable secret', async () => {
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    state.handler = async request => {
      if (request.url?.endsWith('/users/me')) { entered.resolve(); await release.promise; }
      return false;
    };
    const pending = api('/read', 'owner', { expectedRevision: (await current()).revision });
    await Promise.race([entered.promise, pending.then(() => { throw new Error('Read ended before provider observation.'); })]);
    await disconnect();
    release.resolve();
    assert.equal((await pending).status, 409);
    assert.equal((await current()).state, 'disconnected');
    assert.equal((await admin.query('SELECT count(*)::integer AS count FROM app_private.etsy_credentials')).rows[0].count, 0);
    state.handler = undefined;
  });

  await t.test('same-shop reconnect, creator demotion and wrong identity cannot silently relink', async () => {
    assert.equal((await api('/invitations', 'owner', { expectedShopId: '9', expectedRevision: (await current()).revision, idempotencyKey: randomUUID() })).status, 409);
    const offer = await start();
    // A second synthetic Owner permits demoting the creator without violating005's last-owner invariant.
    await admin.query("UPDATE app_private.memberships SET role_code='owner',revision=revision+1 WHERE user_id=$1", [fixture.member]);
    await admin.query("UPDATE app_private.memberships SET role_code='member',revision=revision+1 WHERE user_id=$1", [fixture.owner]);
    const before = state.tokenCalls;
    assert.equal((await fixture.callback(offer.oauthState)).status, 400);
    assert.equal(state.tokenCalls, before);
    await admin.query("UPDATE app_private.memberships SET role_code='owner',revision=revision+1 WHERE user_id=$1", [fixture.owner]);
    await disconnect();
    const wrong = await start();
    state.handler = (request, response) => {
      if (request.url?.endsWith('/users/me')) { response.end('{"user_id":9,"shop_id":8}'); return true; }
      return false;
    };
    assert.equal((await fixture.callback(wrong.oauthState)).status, 303);
    assert.equal((await current()).state, 'reconnect_required');
    state.handler = undefined;
  });

  await t.test('unknown refresh cannot replay after deadline; cooldown is durable and local status stays passive', async () => {
    await connect();
    await admin.query("UPDATE app_private.etsy_credentials SET expires_at=clock_timestamp()-interval '1 second'");
    state.handler = (_request, response, body) => {
      if (body.get('grant_type') === 'refresh_token') { response.statusCode = 429; response.setHeader('Retry-After', '3'); response.end('{}'); return true; }
      return false;
    };
    const before = state.refreshCalls;
    assert.equal((await api('/read', 'owner', { expectedRevision: (await current()).revision })).status, 429);
    assert.equal((await current()).state, 'refresh_unknown');
    await admin.query("UPDATE app_private.etsy_refresh_attempts SET deadline=clock_timestamp()-interval '1 second'");
    assert.equal((await api('/read', 'owner', { expectedRevision: (await current()).revision })).status, 429);
    assert.equal(state.refreshCalls - before, 1);
    assert.equal((await admin.query('SELECT count(*)::integer AS count FROM app_private.etsy_cooldowns WHERE retry_not_before>clock_timestamp()')).rows[0].count, 1);
    state.handler = undefined;
    await admin.query("UPDATE app_private.etsy_cooldowns SET retry_not_before=clock_timestamp()-interval '1 second'");
    assert.equal((await api('/read', 'owner', { expectedRevision: (await current()).revision })).status, 409);
  });

  await t.test('denial, expiry, cancellation, scope denial and credential corruption never activate', async () => {
    const denied = await start();
    const before = state.tokenCalls;
    const denialUrl = `${fixture.origin}/integrations/etsy/callback?${new URLSearchParams({
      state: denied.oauthState, error: 'access_denied', iss: 'https://openapi.etsy.com',
      error_description: 'private-synthetic', error_uri: 'https://wrong.example/private-synthetic',
    })}`;
    const response = await fetch(denialUrl, { headers: { Host: 'api.fizzyglobalco.com' }, redirect: 'manual' });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), 'https://website.example/');
    assert.equal((await current()).state, 'reconnect_required');
    const denial = await admin.query(`SELECT a.state AS attempt,i.state AS invitation FROM app_private.etsy_authorization_attempts a
      JOIN app_private.etsy_connection_invitations i ON i.id=a.invitation_id WHERE a.state_hash=$1`,
    [createHash('sha256').update(denied.oauthState).digest('hex')]);
    assert.deepEqual(denial.rows, [{ attempt: 'denied', invitation: 'declined' }]);
    assert.equal((await fetch(denialUrl, { headers: { Host: 'api.fizzyglobalco.com' }, redirect: 'manual' })).status, 400);
    assert.equal(state.tokenCalls, before);
    const expired = await start();
    await admin.query("UPDATE app_private.etsy_authorization_attempts SET created_at=created_at-interval '301 seconds',expires_at=expires_at-interval '301 seconds' WHERE state='pending'");
    assert.equal((await fixture.callback(expired.oauthState)).status, 400);
    assert.equal(state.tokenCalls, before);
    await disconnect();
    const cancelled = await start();
    await disconnect();
    assert.equal((await fixture.callback(cancelled.oauthState)).status, 400);
    assert.equal(state.tokenCalls, before);
    const missing = await start();
    state.handler = (request, response) => {
      if (request.url?.endsWith('/oauth/token')) { response.end('{"access_token":"7.synthetic","refresh_token":"synthetic-refresh","token_type":"Bearer","expires_in":3600}'); return true; }
      return false;
    };
    assert.equal((await fixture.callback(missing.oauthState)).status, 303);
    assert.notEqual((await current()).state, 'active');
    state.handler = undefined;
    await connect();
    await admin.query("UPDATE app_private.etsy_credentials SET envelope=jsonb_set(envelope,'{tag}','\"tampered\"')");
    assert.equal((await api('/read', 'owner', { expectedRevision: (await current()).revision })).status, 503);
    await disconnect();
  });

  await t.test('independent Nest workers serialize competing creates and fence a callback during exchange', async () => {
    const revision = (await current()).revision;
    const results = await Promise.all([api('/invitations', 'owner', { expectedShopId: '8', expectedRevision: revision, idempotencyKey: randomUUID() }),
      api('/invitations', 'owner', { expectedShopId: '8', expectedRevision: revision, idempotencyKey: randomUUID() }, fixture.secondOrigin)]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
    await disconnect();
    const offer = await start(), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    state.handler = async request => {
      if (request.url?.endsWith('/oauth/token')) { entered.resolve(); await release.promise; }
      return false;
    };
    const callback = fixture.callback(offer.oauthState), before = state.tokenCalls;
    await Promise.race([entered.promise, callback.then(() => { throw new Error('Callback ended before exchange.'); })]);
    await disconnect();
    release.resolve();
    assert.equal((await callback).status, 400);
    assert.equal(state.tokenCalls - before, 1);
    assert.equal((await current()).state, 'disconnected');
    assert.equal((await admin.query('SELECT count(*)::integer AS count FROM app_private.etsy_credentials')).rows[0].count, 0);
    state.handler = undefined;
  });

  await t.test('refresh deadline and lost provider response never allow token resubmission', async () => {
    for (const fault of ['deadline', 'lost_response']) {
      await connect();
      await admin.query("UPDATE app_private.etsy_credentials SET expires_at=clock_timestamp()-interval '1 second'");
      const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
      state.handler = async (_request, response, body) => {
        if (body.get('grant_type') !== 'refresh_token') return false;
        entered.resolve(); await release.promise;
        if (fault === 'lost_response') { response.destroy(); return true; }
        return false;
      };
      const before = state.refreshCalls;
      const pending = api('/read', 'owner', { expectedRevision: (await current()).revision });
      await Promise.race([entered.promise, pending.then(() => { throw new Error('Refresh ended before fault boundary.'); })]);
      if (fault === 'deadline') {
        await admin.query("UPDATE app_private.etsy_refresh_attempts SET deadline=clock_timestamp()-interval '1 second' WHERE state='submitted'");
        const beforeStatus = calls.length;
        const local = await current();
        assert.equal(local.state, 'refresh_unknown');
        assert.equal(local.attemptPhase, 'refresh_unknown');
        assert.equal(calls.length, beforeStatus);
        assert.equal((await admin.query('SELECT state FROM app_private.etsy_connections')).rows[0].state, 'active',
          'Check status classifies saved deadline without reconciliation writes');
      }
      release.resolve();
      assert.notEqual((await pending).status, 200);
      assert.equal((await current()).state, 'refresh_unknown');
      assert.equal((await api('/read', 'owner', { expectedRevision: (await current()).revision })).status, 409);
      assert.equal(state.refreshCalls - before, 1);
      state.handler = undefined;
      await disconnect();
    }
  });

  await t.test('invitation expiry and creator authority loss during exchange fence late tokens', async () => {
    for (const fault of ['expiry', 'demotion']) {
      const offer = await start(), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
      state.handler = async request => {
        if (request.url?.endsWith('/oauth/token')) { entered.resolve(); await release.promise; }
        return false;
      };
      const pending = fixture.callback(offer.oauthState);
      await Promise.race([entered.promise, pending.then(() => { throw new Error('Callback ended before fault boundary.'); })]);
      if (fault === 'expiry') await admin.query("UPDATE app_private.etsy_connection_invitations SET created_at=created_at-interval '2 seconds',expires_at=clock_timestamp()-interval '1 second' WHERE state='in_progress'");
      else await admin.query("UPDATE app_private.memberships SET role_code='member',revision=revision+1 WHERE user_id=$1", [fixture.owner]);
      release.resolve();
      assert.equal((await pending).status, 400);
      if (fault === 'demotion') await admin.query("UPDATE app_private.memberships SET role_code='owner',revision=revision+1 WHERE user_id=$1", [fixture.owner]);
      assert.notEqual((await current()).state, 'active');
      assert.equal((await admin.query('SELECT count(*)::integer AS count FROM app_private.etsy_credentials')).rows[0].count, 0);
      state.handler = undefined;
      await disconnect();
    }
  });

  await t.test('real TLS token timeout and real SQL lock failure stay bounded without provider replay', async () => {
    const offer = await start(), before = state.tokenCalls;
    state.handler = request => Boolean(request.url?.endsWith('/oauth/token'));
    // Exercise the actual transport's3s timer and socket cancellation, not a guessed sleep.
    const began = performance.now();
    assert.equal((await fixture.callback(offer.oauthState)).status, 303);
    assert.ok(performance.now() - began < 7000);
    assert.equal((await current()).state, 'refresh_unknown');
    assert.equal(state.tokenCalls - before, 1);
    state.handler = undefined;
    await disconnect();
    await admin.query('BEGIN; LOCK TABLE app_private.workspaces IN ACCESS EXCLUSIVE MODE');
    try {
      const callsBefore = calls.length, started = performance.now();
      const unavailable = await api('');
      assert.equal(unavailable.status, 503);
      assert.equal(unavailable.body.code, 'dependency_unavailable');
      assert.ok(performance.now() - started < 4000);
      assert.equal(calls.length, callsBefore);
    } finally { await admin.query('ROLLBACK'); }
  });

  async function activeCredential() {
    return (await admin.query("SELECT version,envelope,expires_at,refresh_expires_at FROM app_private.etsy_credentials WHERE state='active'")).rows[0];
  }

  await t.test('legacy grant remains readable and refresh cannot elevate it; prior-policy invitations cannot start', async () => {
    await connect();
    const connection = (await admin.query('SELECT * FROM app_private.etsy_connections')).rows[0];
    const saved = await activeCredential(), cipher = new EtsyCredentials(config);
    const aad = `${fixture.workspace}/${connection.id}/${saved.version}/credential`;
    const tokens = JSON.parse(cipher.open(saved.envelope, aad));
    const envelope = cipher.seal(JSON.stringify({ ...tokens, scope: 'shops_r' }), aad);
    await admin.query('UPDATE app_private.etsy_credentials SET envelope=$1', [envelope]);
    assert.equal((await api('/read', 'owner', { expectedRevision: (await current()).revision })).status, 200);
    await admin.query("UPDATE app_private.etsy_credentials SET expires_at=clock_timestamp()-interval '1 second'");
    state.handler = (_request, response, body) => {
      if (body.get('grant_type') !== 'refresh_token') return false;
      assert.equal(body.has('scope'), false);
      response.end(JSON.stringify({ ...tokenResponse, access_token: '7.legacy', scope: 'shops_r' })); return true;
    };
    assert.equal((await api('/read', 'owner', { expectedRevision: (await current()).revision })).status, 200);
    state.handler = undefined;
    const refreshed = await activeCredential();
    assert.equal(JSON.parse(cipher.open(refreshed.envelope, `${fixture.workspace}/${connection.id}/${refreshed.version}/credential`)).scope, 'shops_r');
    const offer = await invite(), before = state.tokenCalls;
    await admin.query('UPDATE app_private.etsy_connection_invitations SET config_fingerprint=$1 WHERE id=$2',
      [createHash('sha256').update(JSON.stringify([config.clientId, config.callbackUrl, config.returnOrigin, config.invitationOrigin, 'shops_r'])).digest('hex'), offer.invitationId]);
    assert.equal((await fixture.start(offer.secret)).status, 400);
    assert.equal(state.tokenCalls, before);
    assert.deepEqual(await activeCredential(), refreshed);
    await disconnect();
  });

  await t.test('active same-shop decline, cancel, expiry and wrong account/shop discard only the replacement', async () => {
    await connect();
    for (const fault of ['decline', 'cancel', 'expiry', 'wrong_user', 'wrong_shop', 'candidate_cancel', 'candidate_expiry']) {
      const saved = await activeCredential(), oldStatus = await current(), before = state.tokenCalls;
      const offer = await start();
      assert.equal((await current()).state, 'active');
      assert.deepEqual(await activeCredential(), saved);
      assert.equal((await current()).verifiedAt, oldStatus.verifiedAt);
      if (fault === 'decline') {
        await service.callback(offer.oauthState, null, signal());
      } else if (fault === 'cancel') {
        assert.equal((await api(`/invitations/${offer.invitationId}/cancel`, 'owner', { expectedRevision: (await current()).revision, idempotencyKey: randomUUID() })).status, 200);
      } else if (fault === 'expiry') {
        await admin.query("UPDATE app_private.etsy_authorization_attempts SET created_at=created_at-interval '301 seconds',expires_at=expires_at-interval '301 seconds' WHERE state='pending'");
        assert.equal((await fixture.callback(offer.oauthState)).status, 400);
        assert.equal((await current()).attemptPhase, 'expired');
      } else {
        const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
        state.handler = async (request, response) => {
          if (!request.url?.endsWith('/users/me')) return false;
          if (fault.startsWith('candidate_')) { entered.resolve(); await release.promise; return false; }
          response.end(JSON.stringify({ user_id: fault === 'wrong_user' ? 9 : 7, shop_id: fault === 'wrong_shop' ? 9 : 8 }));
          return true;
        };
        const callback = fixture.callback(offer.oauthState);
        if (fault.startsWith('candidate_')) {
          await Promise.race([entered.promise, callback.then(() => { throw new Error('Candidate did not reach verification.'); })]);
          assert.equal((await admin.query("SELECT count(*)::int AS n FROM app_private.etsy_credentials WHERE state='candidate'")).rows[0].n, 1);
          if (fault === 'candidate_cancel') {
            assert.equal((await api(`/invitations/${offer.invitationId}/cancel`, 'owner', { expectedRevision: (await current()).revision, idempotencyKey: randomUUID() })).status, 200);
          } else {
            await admin.query("UPDATE app_private.etsy_authorization_attempts SET created_at=created_at-interval '301 seconds',expires_at=expires_at-interval '301 seconds' WHERE state='verification_pending'");
          }
          release.resolve();
        }
        await callback;
        state.handler = undefined;
      }
      assert.equal((await current()).state, 'active', fault);
      assert.deepEqual(await activeCredential(), saved, fault);
      assert.equal((await admin.query("SELECT count(*)::int AS n FROM app_private.etsy_credentials WHERE state='candidate'")).rows[0].n, 0, fault);
      assert.equal((await fixture.callback(offer.oauthState)).status, 400);
      assert.equal(state.tokenCalls - before, ['decline', 'cancel', 'expiry'].includes(fault) ? 0 : 1);
      assert.equal((await api('/read', 'owner', { expectedRevision: (await current()).revision })).status, 200);
    }
    await disconnect();
  });

  await t.test('reauthorization missing/extra scopes and unknown exchanges retain the old token without claiming active access', async () => {
    for (const scope of [undefined, 'shops_r', 'shops_r listings_r transactions_r email_r']) {
      await connect();
      const saved = await activeCredential(), offer = await start();
      state.handler = (request, response) => {
        if (!request.url?.endsWith('/oauth/token')) return false;
        response.end(JSON.stringify({ ...tokenResponse, access_token: '7.candidate', scope })); return true;
      };
      assert.equal((await fixture.callback(offer.oauthState)).status, 303);
      state.handler = undefined;
      assert.deepEqual(await activeCredential(), saved);
      assert.equal((await current()).state, 'reconnect_required');
      assert.equal((await current()).outcome, 'outcome_unknown');
      const before = state.tokenCalls;
      assert.equal((await api('/read', 'owner', { expectedRevision: (await current()).revision })).status, 409);
      assert.equal((await fixture.callback(offer.oauthState)).status, 400);
      assert.equal(state.tokenCalls, before);
      await disconnect();
    }
  });

  await t.test('refresh and replacement allocate distinct versions and only a fenced winner remains usable', async () => {
    for (const winner of ['refresh_first', 'callback_first', 'cancel', 'disconnect']) {
      await connect();
      const offer = await start(), candidateEntered = Promise.withResolvers<void>(), candidateRelease = Promise.withResolvers<void>();
      const refreshEntered = Promise.withResolvers<void>(), refreshRelease = Promise.withResolvers<void>();
      const refreshObserved = Promise.withResolvers<void>();
      let metadataCalls = 0;
      state.handler = async (request, _response, body) => {
        if (request.url?.endsWith('/users/me')) {
          if (++metadataCalls === 2) refreshObserved.resolve();
          candidateEntered.resolve(); await candidateRelease.promise;
        }
        if (body.get('grant_type') === 'refresh_token') { refreshEntered.resolve(); await refreshRelease.promise; }
        return false;
      };
      const callback = fixture.callback(offer.oauthState);
      await Promise.race([candidateEntered.promise, callback.then(() => { throw new Error('Candidate did not reach verification.'); })]);
      await admin.query("UPDATE app_private.etsy_credentials SET expires_at=clock_timestamp()-interval '1 second' WHERE state='active'");
      const read = api('/read', 'owner', { expectedRevision: (await current()).revision });
      await Promise.race([refreshEntered.promise, read.then(() => { throw new Error('Refresh did not submit.'); })]);
      if (winner === 'cancel') {
        assert.equal((await api(`/invitations/${offer.invitationId}/cancel`, 'owner', { expectedRevision: (await current()).revision, idempotencyKey: randomUUID() })).status, 200);
      } else if (winner === 'disconnect') await disconnect();
      if (winner === 'refresh_first' || winner === 'cancel') {
        refreshRelease.resolve();
        await Promise.race([refreshObserved.promise, read.then(() => { throw new Error('Refresh did not commit before metadata.'); })]);
        assert.equal((await admin.query("SELECT count(*)::int AS n FROM app_private.etsy_refresh_attempts WHERE state='committed' AND epoch=(SELECT link_epoch FROM app_private.etsy_connections)")).rows[0].n, 1);
        assert.equal((await admin.query("SELECT count(*)::int AS n FROM app_private.etsy_credentials WHERE state='candidate'")).rows[0].n, winner === 'cancel' ? 0 : 1);
        candidateRelease.resolve();
      } else {
        candidateRelease.resolve();
        await callback;
        refreshRelease.resolve();
      }
      await callback;
      const readResult = await read;
      if (winner === 'cancel') assert.equal(readResult.status, 200);
      if (winner === 'callback_first' || winner === 'disconnect') assert.equal(readResult.status, 409);
      state.handler = undefined;
      const saved = await current();
      assert.equal(saved.state, winner === 'disconnect' ? 'disconnected' : 'active');
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM app_private.etsy_credentials')).rows[0].n, winner === 'disconnect' ? 0 : 1);
      assert.equal((await fixture.callback(offer.oauthState)).status, 400);
      if (winner !== 'disconnect') assert.equal((await api('/read', 'owner', { expectedRevision: saved.revision })).status, 200);
      await disconnect();
    }
  });

  await t.test('submitted refresh blocks new invitation; cancelled in-flight exchange discloses uncertainty and cannot resurrect', async () => {
    await connect();
    await admin.query("UPDATE app_private.etsy_credentials SET expires_at=clock_timestamp()-interval '1 second'");
    let entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    state.handler = async (_request, _response, body) => {
      if (body.get('grant_type') === 'refresh_token') { entered.resolve(); await release.promise; } return false;
    };
    const read = api('/read', 'owner', { expectedRevision: (await current()).revision });
    await Promise.race([entered.promise, read.then(() => { throw new Error('Refresh did not submit.'); })]);
    assert.equal((await api('/invitations', 'owner', { expectedShopId: '8', expectedRevision: (await current()).revision, idempotencyKey: randomUUID() })).status, 409);
    release.resolve(); assert.equal((await read).status, 200);
    state.handler = undefined;
    const saved = await activeCredential(), offer = await start();
    entered = Promise.withResolvers<void>(); release = Promise.withResolvers<void>();
    state.handler = async request => { if (request.url?.endsWith('/oauth/token')) { entered.resolve(); await release.promise; } return false; };
    const callback = fixture.callback(offer.oauthState);
    await Promise.race([entered.promise, callback.then(() => { throw new Error('Exchange did not submit.'); })]);
    assert.equal((await api(`/invitations/${offer.invitationId}/cancel`, 'owner', { expectedRevision: (await current()).revision, idempotencyKey: randomUUID() })).status, 200);
    release.resolve(); assert.equal((await callback).status, 400);
    state.handler = undefined;
    assert.deepEqual(await activeCredential(), saved);
    assert.equal((await current()).state, 'reconnect_required');
    assert.equal((await current()).outcome, 'outcome_unknown');
    await disconnect();
  });

  await t.test('expired refresh and unverifiable replacement recover only through fresh consent without erasing the saved token', async () => {
    await connect();
    const saved = await activeCredential(), connection = (await admin.query('SELECT * FROM app_private.etsy_connections')).rows[0];
    await admin.query(`INSERT INTO app_private.etsy_refresh_attempts(id,workspace_id,connection_id,epoch,credential_version,state,deadline)
      VALUES($1,$2,$3,$4,$5,'submitted',clock_timestamp()-interval '1 second')`,
    [randomUUID(), fixture.workspace, connection.id, connection.link_epoch, saved.version]);
    const recovery = await start();
    assert.deepEqual(await activeCredential(), saved);
    assert.equal((await current()).state, 'refresh_unknown');
    assert.equal((await api('/read', 'owner', { expectedRevision: (await current()).revision })).status, 409);
    assert.equal((await fixture.callback(recovery.oauthState)).status, 303);
    assert.equal((await current()).state, 'active');
    const recovered = await activeCredential(), uncertain = await start();
    state.handler = (request, response) => {
      if (!request.url?.endsWith('/users/me')) return false;
      response.statusCode = 503; response.end('{}'); return true;
    };
    assert.equal((await fixture.callback(uncertain.oauthState)).status, 303);
    state.handler = undefined;
    assert.equal((await current()).state, 'reconnect_required');
    assert.equal((await current()).outcome, 'outcome_unknown');
    assert.deepEqual(await activeCredential(), recovered);
    assert.equal((await admin.query("SELECT count(*)::int AS n FROM app_private.etsy_credentials WHERE state='candidate'")).rows[0].n, 0);
    await disconnect();
  });

  await t.test('old-grant rejection during replacement verification cannot delete or cancel the new candidate', async () => {
    for (const operation of ['read', 'refresh']) {
      await connect();
      const offer = await start(), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
      let observations = 0;
      state.handler = async (request, response, body) => {
        if (request.url?.endsWith('/users/me') && ++observations === 1) { entered.resolve(); await release.promise; return false; }
        if (request.url?.endsWith('/users/me') || body.get('grant_type') === 'refresh_token') {
          response.statusCode = 401; response.end('{}'); return true;
        }
        return false;
      };
      const callback = fixture.callback(offer.oauthState);
      await Promise.race([entered.promise, callback.then(() => { throw new Error('Candidate did not reach verification.'); })]);
      if (operation === 'refresh') await admin.query("UPDATE app_private.etsy_credentials SET expires_at=clock_timestamp()-interval '1 second' WHERE state='active'");
      assert.equal((await api('/read', 'owner', { expectedRevision: (await current()).revision })).status, 409);
      assert.equal((await admin.query("SELECT count(*)::int AS n FROM app_private.etsy_credentials WHERE state='candidate'")).rows[0].n, 1);
      assert.equal((await current()).state, operation === 'refresh' ? 'refresh_unknown' : 'reconnect_required');
      release.resolve();
      assert.equal((await callback).status, 303);
      state.handler = undefined;
      assert.equal((await current()).state, 'active');
      assert.equal((await api('/read', 'owner', { expectedRevision: (await current()).revision })).status, 200);
      await disconnect();
    }
  });


  await t.test('read access requires exact current Owner input and preserves zero-provider legacy grants', async () => {
    const before = calls.length;
    assert.equal((await api('/verify-read-access', 'owner', { expectedRevision: (await current()).revision })).status, 409);
    await admin.query("UPDATE app_private.memberships SET role_code='member',revision=revision+1 WHERE user_id=$1", [fixture.member]);
    for (const actor of ['member', 'foreign'] as const) {
      assert.equal((await api('/verify-read-access', actor, { expectedRevision: 0 })).status, 403);
    }
    await admin.query("UPDATE app_private.memberships SET role_code='owner',revision=revision+1 WHERE user_id=$1", [fixture.member]);
    for (const body of [{}, { expectedRevision: -1 }, { expectedRevision: 2147483647 },
      { expectedRevision: 0, shopId: '9' }, { expectedRevision: 0, url: 'https://evil.invalid' },
      { expectedRevision: 0, accessToken: '7.synthetic' }]) {
      assert.equal((await api('/verify-read-access', 'owner', body)).status, 400);
    }
    assert.equal((await api('/verify-read-access?shopId=9', 'owner', { expectedRevision: 0 })).status, 400);
    const denied = await fetch(fixture.origin + '/v1/app/integrations/etsy/verify-read-access', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App-Access-Token': fixture.tokens.owner }, body: '{"expectedRevision":0}' });
    assert.equal(denied.status, 401);
    const sessionDenied = await fetch(fixture.origin + '/v1/app/integrations/etsy/verify-read-access', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fixture.technical}` }, body: '{"expectedRevision":0}' });
    assert.equal(sessionDenied.status, 401);
    assert.equal(calls.length, before);
    await connect();
    const row = (await admin.query('SELECT id,active_version FROM app_private.etsy_connections')).rows[0];
    const saved = await activeCredential(), crypto = new EtsyCredentials(config);
    const binding = `${fixture.workspace}/${row.id}/${row.active_version}/credential`;
    const tokens = JSON.parse(crypto.open(saved.envelope, binding));
    for (const scope of ['shops_r', 'shops_r listings_r', 'shops_r listings_r transactions_r extra']) {
      await admin.query("UPDATE app_private.etsy_credentials SET envelope=$1,expires_at=clock_timestamp()-interval '1 second'",
        [crypto.seal(JSON.stringify({ ...tokens, scope }), binding)]);
      const before = calls.length;
      const result = await api('/verify-read-access', 'owner', { expectedRevision: (await current()).revision });
      assert.equal(result.status, 409); assert.equal(result.body.code, 'reconnect_required');
      assert.equal(calls.length, before, 'Insufficient stored scope must not even submit refresh.');
      assert.equal((await current()).state, 'active');
      assert.equal((await activeCredential()).version, saved.version);
    }
    await admin.query('UPDATE app_private.etsy_credentials SET envelope=$1,expires_at=$2', [saved.envelope, saved.expires_at]);
    assert.equal((await api('/read', 'owner', { expectedRevision: (await current()).revision })).status, 200);
    await disconnect();
  });

  await t.test('sample endpoint uses current Owner, bound shop and exact limit', async () => {
    await connect();
    const revision = (await current()).revision;
    assert.ok(typeof revision === 'number' && revision > 0);
    const input = { expectedRevision: revision, resource: 'orders', limit: 1 };
    const before = calls.length;
    await admin.query("UPDATE app_private.memberships SET role_code='member',revision=revision+1 WHERE user_id=$1", [fixture.member]);
    assert.equal((await api('/read-sample', 'member', input)).status, 403);
    await admin.query("UPDATE app_private.memberships SET role_code='owner',revision=revision+1 WHERE user_id=$1", [fixture.member]);
    assert.equal((await api('/read-sample', 'owner', { ...input, shopId: '9' })).status, 400);
    assert.equal((await api('/read-sample', 'owner', { ...input, limit: 6 })).status, 400);
    assert.equal((await api('/read-sample', 'owner', { ...input, expectedRevision: revision - 1 })).status, 409);
    assert.equal(calls.length, before);
    state.handler = (request, response) => {
      if (request.url !== '/v3/application/shops/8/receipts?limit=1') return false;
      response.end('{"count":1,"results":[{"receipt_id":42,"status":"paid","is_paid":true,"is_shipped":false,"buyer_email":"buyer@example.invalid"}]}');
      return true;
    };
    try {
      const result = await api('/read-sample', 'owner', input);
      assert.equal(result.status, 200);
      assert.match(result.headers.get('cache-control') ?? '', /no-store/);
      assert.deepEqual(result.body, { resource: 'orders', shopId: '8', revision, count: 1,
        results: [{ receipt_id: '42', status: 'paid', is_paid: true, is_shipped: false }] });
      assert.deepEqual(calls.slice(before), ['/v3/application/shops/8/receipts?limit=1']);
    } finally { state.handler = undefined; }
    await disconnect();
  });

  await t.test('order items endpoint enforces current Owner and receipt binding with complete multi-item output', async () => {
    await connect();
    const revision = (await current()).revision;
    assert.ok(typeof revision === 'number' && revision > 0);
    const input = { expectedRevision: revision, receiptId: '20' };
    const before = calls.length;
    await admin.query("UPDATE app_private.memberships SET role_code='member',revision=revision+1 WHERE user_id=$1", [fixture.member]);
    assert.equal((await api('/order-items', 'member', input)).status, 403);
    await admin.query("UPDATE app_private.memberships SET role_code='owner',revision=revision+1 WHERE user_id=$1", [fixture.member]);
    for (const invalid of [{ shopId: '9' }, { limit: 1 }, { receiptId: 20 }, { receiptId: '0' }, { receiptId: '9223372036854775808' }]) {
      assert.equal((await api('/order-items', 'owner', { ...input, ...invalid })).status, 400);
    }
    assert.equal((await api('/order-items', 'owner', { ...input, expectedRevision: revision - 1 })).status, 409);
    assert.equal(calls.length, before);
    let body: unknown = { count: 2, results: [{ ...orderItemFixture, buyer_email: 'private-contact' }, { transaction_id: 24, receipt_id: 20, listing_id: null }] };
    state.handler = (request, response) => {
      if (request.url !== '/v3/application/shops/8/receipts/20/transactions') return false;
      response.end(JSON.stringify(body)); return true;
    };
    try {
      const result = await api('/order-items', 'owner', input);
      assert.equal(result.status, 200);
      assert.match(result.headers.get('cache-control') ?? '', /no-store/);
      assert.equal(result.body.shopId, '8'); assert.equal(result.body.receiptId, '20'); assert.equal(result.body.count, '2');
      const items = result.body.results as Array<Record<string, unknown>>;
      assert.equal(items[0]!.listing_id, '0'); assert.equal(items[0]!.buyer_user_id, '777');
      assert.deepEqual(items[1], { transaction_id: '24', receipt_id: '20', listing_id: null });
      assert.equal(JSON.stringify(result.body).includes('private-contact'), false);
      assert.deepEqual(calls.slice(before), ['/v3/application/shops/8/receipts/20/transactions']);
      for (const rejected of [
        { count: 1, results: [{ transaction_id: 25, receipt_id: 21 }] },
        { count: 2, results: [orderItemFixture] },
      ]) {
        body = rejected;
        assert.equal((await api('/order-items', 'owner', input)).status, 503);
      }
      body = { count: 1, results: [orderItemFixture] };
      state.handler = async (request, response) => {
        if (request.url !== '/v3/application/shops/8/receipts/20/transactions') return false;
        await admin.query("UPDATE app_private.memberships SET role_code='member',revision=revision+1 WHERE user_id=$1", [fixture.owner]);
        response.end(JSON.stringify(body)); return true;
      };
      assert.equal((await api('/order-items', 'owner', input)).status, 403);
      await admin.query("UPDATE app_private.memberships SET role_code='owner',revision=revision+1 WHERE user_id=$1", [fixture.owner]);
    } finally { state.handler = undefined; }
    await disconnect();
  });

  await t.test('read access returns independent fixed-shop outcomes and never stores or returns provider data', async () => {
    await connect();
    const revision = (await current()).revision;
    const before = calls.length, saved = await activeCredential(), prior = await current();
    const empty = await api('/verify-read-access', 'owner', { expectedRevision: revision });
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.body.listings, { outcome: 'success', providerStatus: 200 });
    assert.deepEqual(empty.body.receipts, { outcome: 'success', providerStatus: 200 });
    assert.equal(empty.body.shopId, '8'); assert.equal(empty.body.revision, revision);
    assert.deepEqual(Object.keys(empty.body).sort(), ['connectionId', 'listings', 'observedAt', 'receipts', 'revision', 'shopId']);
    assert.deepEqual(calls.slice(before), ['/v3/application/shops/8/listings?limit=1', '/v3/application/shops/8/receipts?limit=1']);
    assert.match(empty.headers.get('cache-control') ?? '', /no-store/);
    for (const failed of ['listings', 'receipts']) {
      for (const status of [401, 403, 503]) {
        state.handler = (request, response) => {
          if (!request.url?.includes('?limit=1')) return false;
          if (request.url.includes(`/${failed}?`)) { response.statusCode = status; response.end('private-buyer-data'); }
          else response.end('{"count":1,"results":[{"email":"private-buyer-data","address":"never persist"}]}');
          return true;
        };
        const result = await api('/verify-read-access', 'owner', { expectedRevision: revision });
        assert.equal(result.status, 200);
        assert.deepEqual(result.body[failed], { outcome: status === 503 ? 'unconfirmed' : 'provider_denied', providerStatus: status });
        assert.deepEqual(result.body[failed === 'listings' ? 'receipts' : 'listings'], { outcome: 'success', providerStatus: 200 });
        assert.doesNotMatch(JSON.stringify(result.body), /private-buyer-data|never persist|synthetic|email|address/);
      }
    }
    state.handler = undefined;
    assert.deepEqual(await current(), prior, 'Verification does not masquerade as shop metadata Sync.');
    assert.deepEqual(await activeCredential(), saved, 'A read permission denial does not erase the existing shop grant.');
    const stored = await admin.query(`SELECT result::text AS value FROM app_private.etsy_operation_receipts
      UNION ALL SELECT row_to_json(a)::text FROM app_private.audit_events a`);
    assert.doesNotMatch(JSON.stringify(stored.rows), /private-buyer-data|never persist|synthetic-refresh|7\.synthetic/);
    for (const failed of ['listings', 'receipts']) {
      const before = calls.length;
      state.handler = (request, response) => {
        if (!request.url?.includes(`/${failed}?`)) return false;
        response.statusCode = 429; response.setHeader('retry-after', '2'); response.end('private'); return true;
      };
      const result = await api('/verify-read-access', 'owner', { expectedRevision: revision });
      assert.equal(result.status, 200);
      assert.deepEqual(result.body[failed], { outcome: 'rate_limited', providerStatus: 429, retryAfterSeconds: 2 });
      assert.deepEqual(result.body[failed === 'listings' ? 'receipts' : 'listings'],
        failed === 'listings' ? { outcome: 'not_attempted', providerStatus: null } : { outcome: 'success', providerStatus: 200 });
      assert.equal(calls.length - before, failed === 'listings' ? 1 : 2);
      const cooldownCalls = calls.length;
      assert.equal((await api('/verify-read-access', 'owner', { expectedRevision: revision })).status, 429);
      assert.equal(calls.length, cooldownCalls);
      await admin.query('DELETE FROM app_private.etsy_cooldowns');
    }
    state.handler = undefined;
    await disconnect();
  });

  await t.test('read access fences stale revision, mismatched binding, replacement, disconnect and current-session loss', async () => {
    await connect();
    const revision = (await current()).revision, before = calls.length;
    assert.equal((await api('/verify-read-access', 'owner', { expectedRevision: Number(revision) - 1 })).body.code, 'connection_changed');
    await assert.rejects(admin.query("UPDATE app_private.etsy_connections SET shop_id='9'"), { code: '23514' });
    await admin.query("UPDATE app_private.etsy_connections SET etsy_user_id='9'");
    assert.equal((await api('/verify-read-access', 'owner', { expectedRevision: revision })).body.code, 'reconnect_required');
    await admin.query("UPDATE app_private.etsy_connections SET etsy_user_id='7'");
    assert.equal(calls.length, before);
    await disconnect();
    for (const fault of ['revision', 'replacement', 'disconnect', 'demotion', 'session']) {
      await connect();
      const offer = fault === 'replacement' ? await start() : undefined;
      const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
      state.handler = async request => {
        if (request.url?.includes(fault === 'disconnect' ? '/listings?' : '/receipts?')) { entered.resolve(); await release.promise; }
        return false;
      };
      const before = calls.length;
      const pending = api('/verify-read-access', 'owner', { expectedRevision: (await current()).revision });
      await Promise.race([entered.promise, pending.then(() => { throw new Error('Read did not reach fence boundary.'); })]);
      if (fault === 'revision') await invite();
      if (fault === 'replacement') assert.equal((await fixture.callback(offer!.oauthState)).status, 303);
      if (fault === 'disconnect') await disconnect();
      if (fault === 'demotion') await admin.query("UPDATE app_private.memberships SET role_code='member',revision=revision+1 WHERE user_id=$1", [fixture.owner]);
      if (fault === 'session') await admin.query("UPDATE auth.sessions SET not_after=clock_timestamp()-interval '1 second' WHERE id=$1", [fixture.sessions.owner]);
      release.resolve();
      const result = await pending;
      assert.equal(result.status, fault === 'demotion' ? 403 : fault === 'session' ? 401 : 409);
      assert.equal(result.body.listings, undefined); assert.equal(result.body.receipts, undefined);
      if (fault === 'disconnect') assert.deepEqual(calls.slice(before), ['/v3/application/shops/8/listings?limit=1']);
      state.handler = undefined;
      if (fault === 'demotion') await admin.query("UPDATE app_private.memberships SET role_code='owner',revision=revision+1 WHERE user_id=$1", [fixture.owner]);
      if (fault === 'session') await admin.query('UPDATE auth.sessions SET not_after=NULL WHERE id=$1', [fixture.sessions.owner]);
      if (fault !== 'disconnect') await disconnect();
    }
  });

  await t.test('read access reuses the fenced refresh, rejects competing workers and reconciles exact commit acknowledgement loss', async () => {
    await connect();
    const before = state.refreshCalls, revision = (await current()).revision;
    await admin.query("UPDATE app_private.etsy_credentials SET expires_at=clock_timestamp()-interval '1 second'");
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    state.handler = async (_request, _response, body) => {
      if (body.get('grant_type') === 'refresh_token') { entered.resolve(); await release.promise; }
      return false;
    };
    const pending = api('/verify-read-access', 'owner', { expectedRevision: revision });
    await Promise.race([entered.promise, pending.then(() => { throw new Error('Refresh did not submit.'); })]);
    const competitor = await api('/verify-read-access', 'owner', { expectedRevision: revision }, fixture.secondOrigin);
    assert.equal(competitor.status, 409); assert.equal(competitor.body.code, 'connection_busy');
    loseAck = sql => sql.includes("SET state='committed',result_version");
    release.resolve();
    const result = await pending;
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.listings, { outcome: 'success', providerStatus: 200 });
    assert.deepEqual(result.body.receipts, { outcome: 'success', providerStatus: 200 });
    assert.equal(result.body.revision, Number(revision) + 1);
    assert.equal(result.body.revision, (await current()).revision);
    assert.equal(state.refreshCalls - before, 1);
    assert.equal((await admin.query('SELECT count(*)::int AS n FROM app_private.etsy_credentials')).rows[0].n, 1);
    state.handler = undefined;
    await admin.query("UPDATE app_private.etsy_credentials SET expires_at=clock_timestamp()-interval '1 second'");
    state.handler = (_request, response, body) => {
      if (body.get('grant_type') !== 'refresh_token') return false;
      response.destroy(); return true;
    };
    const beforeUnknown = calls.length, beforeRefresh = state.refreshCalls;
    assert.notEqual((await api('/verify-read-access', 'owner', { expectedRevision: (await current()).revision })).status, 200);
    const blocked = await api('/verify-read-access', 'owner', { expectedRevision: (await current()).revision });
    assert.equal(blocked.status, 409);
    assert.equal(state.refreshCalls - beforeRefresh, 1);
    assert.deepEqual(calls.slice(beforeUnknown), ['/v3/public/oauth/token']);
    assert.equal((await current()).state, 'refresh_unknown');
    state.handler = undefined;
    await disconnect();
  });

  await t.test('runtime direct managed data access and foreign-workspace service admission are denied', async () => {
    const foreignService = new EtsyService(randomUUID(), config, db, new EtsyProvider(config));
    await assert.rejects(foreignService.status(fixture.identity, signal()), { code: 'forbidden' });
    await assert.rejects(db.transaction(signal(), client => client.query('SELECT * FROM auth.sessions')), { code: 'dependency_unavailable' });
    assert.equal((await admin.query("SELECT has_table_privilege('public','app_private.etsy_credentials','SELECT') AS permitted")).rows[0].permitted, false);
    const audit = await admin.query("SELECT action,outcome FROM app_private.audit_events WHERE action LIKE 'etsy.%'");
    assert.ok(audit.rows.some(row => row.action === 'etsy.disconnect'));
    assert.doesNotMatch(JSON.stringify(audit.rows), /synthetic-refresh|7\.synthetic|code_verifier|shareUrl/);
  });
});

test('prune authority fails closed for operator and runtime despite known Owner identity',
  { skip: !process.env.ETSY_TEST_FIXTURE_DIRECTORY, timeout: 30000 }, async t => {
  const fixture = await etsyFixture(t, config);
  const { admin, api, workspace, owner, member, foreign } = fixture;
  const status = await api('');
  assert.equal(status.status, 200);
  const offer = await api('/invitations', 'owner', {
    expectedShopId: '8', expectedRevision: status.body.revision, idempotencyKey: randomUUID(),
  });
  assert.equal(offer.status, 200);
  await admin.query(`UPDATE app_private.etsy_connection_invitations SET state='cancelled',token_hash=NULL,
    created_at=created_at-interval '2 days',expires_at=expires_at-interval '2 days' WHERE id=$1`, [offer.body.invitationId]);
  assert.equal((await admin.query(`SELECT EXISTS(SELECT 1 FROM app_private.etsy_connection_invitations
    WHERE id=$1 AND state='cancelled' AND expires_at<clock_timestamp()-interval '900 seconds') AS eligible`,
  [offer.body.invitationId])).rows[0].eligible, true);
  const tables = ['etsy_connections', 'etsy_connection_invitations', 'etsy_authorization_attempts',
    'etsy_credentials', 'etsy_operation_receipts', 'etsy_refresh_attempts', 'audit_events'];
  const before: unknown[][] = [];
  for (const table of tables) {
    before.push((await admin.query(
      `SELECT to_jsonb(row_value) AS value FROM app_private.${table} row_value ORDER BY to_jsonb(row_value)::text`)).rows);
  }
  for (const role of ['public', 'app_runtime', 'app_operator']) {
    assert.equal((await admin.query(
      "SELECT has_function_privilege($1,'app_private.prune_etsy(uuid,uuid,uuid,integer,integer)','EXECUTE') AS permitted",
      [role])).rows[0].permitted, false, role);
  }
  const receipt = randomUUID();
  const attempts: Array<[string, string | null, string, number | null, number | null]> = [
    [workspace, owner, receipt, 900, 2],
    [workspace, owner, receipt, 900, 2], // Reusing a receipt cannot confer authority.
    [workspace, member, randomUUID(), 300, 1],
    [workspace, foreign, randomUUID(), 2592000, 100],
    [randomUUID(), owner, randomUUID(), 900, 2],
    [workspace, owner, randomUUID(), 0, 101],
    [workspace, null, randomUUID(), null, null],
  ];
  for (const role of ['app_operator', 'app_runtime']) {
    await admin.query(`SET ROLE ${role}`);
    try {
      for (const args of attempts) {
        await assert.rejects(admin.query('SELECT app_private.prune_etsy($1,$2,$3,$4,$5)', args), { code: '42501' });
      }
    } finally { await admin.query('RESET ROLE'); }
  }
  for (const [index, table] of tables.entries()) {
    const after = await admin.query(
      `SELECT to_jsonb(row_value) AS value FROM app_private.${table} row_value ORDER BY to_jsonb(row_value)::text`);
    assert.deepEqual(after.rows, before[index], table);
  }
  assert.equal((await admin.query("SELECT EXISTS(SELECT 1 FROM app_private.audit_events WHERE action='etsy.prune') AS spoofed")).rows[0].spoofed, false);
  assert.equal(fixture.calls.length, 0);
});

async function ownerApprovalFixture(t: TestContext, settings: EtsyOwnerSettings) {
  // Independently pinned synthetic approval, never a native/published artifact.
  const base = await artifactFixture(); t.after(base.dispose);
  const files = base.artifact.manifest.source.files.filter(file => !file.path.startsWith('apps/api/migrations/'));
  for (const entry of etsyReleaseManifest) {
    const path = `apps/api/migrations/${entry.name}.mjs`;
    const bytes = await readFile(new URL(`../../migrations/${entry.name}.mjs`, import.meta.url));
    await writeFile(join(base.operator, path), bytes);
    files.push({ path, size: bytes.length, mode: 0o644, sha256: sha256(bytes), sha1: createHash('sha1').update(bytes).digest('hex') });
  }
  const artifact = await assembleArtifact({ raw: base.raw, operator: base.operator, destination: join(base.root, 'owner-artifact'),
    config: base.config, source: { ...base.artifact.manifest.source, repository: 'https://github.com/khuonghuyhieu/esty-admin',
      files, digest: sha256(canonical(files)) }, migrations: [...etsyReleaseManifest], build: base.artifact.manifest.build });
  const packet: EtsyReleasePacket = { version: 1, runId: randomUUID(), ledgerRoot: base.root,
    revision: artifact.manifest.source.revision, tree: artifact.manifest.source.tree, sourceDigest: artifact.manifest.source.digest,
    artifactDigest: artifact.digest, runtimeDigest: 'e'.repeat(64), configBundleDigest: 'f'.repeat(64),
    migrationInputDigest: '1'.repeat(64), previousDigest: manifestDigest(etsyReleaseManifest.slice(0, 3)), targetDigest: manifestDigest(etsyReleaseManifest),
    target: 'supabase:abcdefghijklmnopqrst', driverDigest: '2'.repeat(64), nodeDigest: '3'.repeat(64), cliDigest: '4'.repeat(64), cliOwnFilesDigest: '5'.repeat(64),
    browserOrigin: 'https://app.fizzyglobalco.com', runtimeKeys: [...activationRuntimeKeys, 'APP_ACTIVATION_CONFIG_DIGEST'].sort(), metadataDigest: '6'.repeat(64),
    predecessor: { id: 'dpl_old', revision: '7'.repeat(40), tree: '8'.repeat(40), sourceDigest: '9'.repeat(64), artifactDigest: 'a'.repeat(64), configDigest: 'b'.repeat(64) },
    window: { start: Date.now() - 1000, end: Date.now() + 600000 },
    grants: { exclusiveOwnerLease: 'synthetic-owner-only', automatedDelivery: 'disabled', maintenance: 'approved-readiness-interruption',
      recovery: 'approved-roll-forward-only', phases: [...etsyReleasePhases] } };
  const binding = { version: 1, packet, packetDigest: sha256(canonical(packet)), authUrl: settings.authUrl,
    authApiKeySha256: sha256(settings.authApiKey) };
  const path = join(base.root, 'owner-binding.json'); writeReleaseEvidence(path, binding);
  const digest = readEvidence(path).identity.sha256;
  return { artifact, path, digest, binding, approval: loadEtsyOwnerApproval(path, digest, artifact.root) };
}

test('Etsy setup Owner approval rejects credential redirection and stale provenance before password submission', async t => {
  const settings = { authUrl: 'https://abcdefghijklmnopqrst.supabase.co/auth/v1', authApiKey: 'sb_publishable_fixture',
    technicalKey: 'a'.repeat(64), invitationOrigin: config.invitationOrigin, clientId: config.clientId };
  const fixture = await ownerApprovalFixture(t, settings);
  let transports = 0, passwordReads = 0;
  const transport: typeof fetch = async () => { transports++; throw new Error('password must never reach transport'); };
  const credentials = { get password() { passwordReads++; return 'owner-password-canary'; } };
  for (const malicious of [
    { ...settings, authUrl: 'https://zyxwvutsrqponmlkjihgf.supabase.co/auth/v1', authApiKey: 'sb_publishable_attacker' },
    { ...settings, authApiKey: 'sb_publishable_wrong_same_project' },
  ]) {
    assert.throws(() => ownerSettings(malicious, fixture.approval), { outcome: 'refused' });
    await assert.rejects(async () => {
      const client = new EtsyOwnerClient(malicious, fixture.approval, transport);
      await client.login('owner@example.invalid', credentials.password);
    }, error => {
      assert.ok(error instanceof Error && 'outcome' in error);
      assert.equal(error.outcome, 'refused');
      assert.doesNotMatch(error.message, /owner-password-canary|supabase\.co|sb_publishable_/);
      return true;
    });
  }
  assert.throws(() => new EtsyOwnerClient(settings, { approved: true }, transport), { outcome: 'refused' });
  assert.equal(passwordReads, 0); assert.equal(transports, 0);

  const original = await readFile(fixture.path);
  for (const change of [
    { revision: '0'.repeat(40) }, { tree: '0'.repeat(40) }, { sourceDigest: '0'.repeat(64) },
    { artifactDigest: '0'.repeat(64) }, { runtimeDigest: '0'.repeat(64) }, { configBundleDigest: '0'.repeat(64) },
  ]) {
    const packet = { ...fixture.binding.packet, ...change };
    await writeFile(fixture.path, JSON.stringify({ ...fixture.binding, packet, packetDigest: sha256(canonical(packet)) }));
    assert.throws(() => loadEtsyOwnerApproval(fixture.path, fixture.digest, fixture.artifact.root), { outcome: 'refused' });
    assert.throws(() => new EtsyOwnerClient(settings, fixture.approval, transport), { outcome: 'refused' });
  }
  for (const value of [
    { ...fixture.binding, unexpected: true },
    { ...fixture.binding, authUrl: 'https://zyxwvutsrqponmlkjihgf.supabase.co/auth/v1' },
    ...[
      { revision: '0'.repeat(40) }, { tree: '0'.repeat(40) }, { sourceDigest: '0'.repeat(64) }, { artifactDigest: '0'.repeat(64) },
      { window: { start: Date.now() - 2000, end: Date.now() - 1000 } },
    ].map(change => { const packet = { ...fixture.binding.packet, ...change }; return { ...fixture.binding, packet, packetDigest: sha256(canonical(packet)) }; }),
  ]) {
    await writeFile(fixture.path, JSON.stringify(value));
    // Even an independently pinned receipt must satisfy schema/expiry/artifact provenance.
    assert.throws(() => loadEtsyOwnerApproval(fixture.path, readEvidence(fixture.path).identity.sha256, fixture.artifact.root), { outcome: 'refused' });
  }
  await writeFile(fixture.path, original);
  const client = new EtsyOwnerClient(settings, fixture.approval, transport);
  t.mock.method(Date, 'now', () => fixture.binding.packet.window.end + 1);
  await assert.rejects(client.login('owner@example.invalid', 'owner-password-canary'), { outcome: 'refused' });
  assert.equal(passwordReads, 0); assert.equal(transports, 0);
});

test('Etsy setup Owner client completes explicit authenticated HTTP lifecycle and refuses stale authority',
  { skip: !process.env.ETSY_TEST_FIXTURE_DIRECTORY, timeout: 120000 }, async t => {
  const nativeFetch = globalThis.fetch;
  const fixture = await etsyFixture(t, config);
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'esty-owner-client-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let signins = 0, logouts = 0;
  const peer = createServer((request, response) => {
    void (async () => {
      const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(Buffer.from(chunk));
      if (request.method === 'POST' && request.url === '/auth/v1/token?grant_type=password') {
        signins++;
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { email: string; password: string };
        assert.equal(request.headers.apikey, 'sb_publishable_fixture');
        if (body.password !== 'synthetic-password' || !['owner@example.invalid', 'member@example.invalid', 'foreign@example.invalid'].includes(body.email)) {
          response.writeHead(400, { 'Content-Type': 'application/json' }); response.end('{"error":"invalid_grant"}'); return;
        }
        const actor = body.email.split('@')[0] as 'owner' | 'member' | 'foreign';
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ access_token: fixture.tokens[actor], refresh_token: 'discarded-synthetic-refresh', token_type: 'bearer' }));
      } else if (request.method === 'POST' && request.url === '/auth/v1/logout?scope=local') {
        assert.equal(request.headers.authorization, `Bearer ${fixture.tokens.owner}`);
        logouts++; await fixture.admin.query('DELETE FROM auth.sessions WHERE id=$1', [fixture.sessions.owner]);
        response.writeHead(204); response.end();
      } else { response.writeHead(404); response.end(); }
    })().catch(() => response.destroy());
  });
  peer.listen(0, '127.0.0.1'); await once(peer, 'listening');
  t.after(async () => { const closed = once(peer, 'close'); peer.close(); peer.closeAllConnections(); await closed; });
  const address = peer.address(); assert.ok(address && typeof address !== 'string');
  const settings = { authUrl: 'https://abcdefghijklmnopqrst.supabase.co/auth/v1', authApiKey: 'sb_publishable_fixture',
    technicalKey: fixture.technical, invitationOrigin: config.invitationOrigin, clientId: config.clientId };
  const { approval } = await ownerApprovalFixture(t, settings);
  let lostWrite = false;
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(init?.redirect, 'manual');
    if (url.origin === 'https://abcdefghijklmnopqrst.supabase.co') {
      return nativeFetch(`http://127.0.0.1:${address.port}${url.pathname}${url.search}`, init);
    }
    assert.equal(url.origin, 'https://api.fizzyglobalco.com');
    if (url.pathname === '/integrations/etsy/invite/start') {
      assert.deepEqual(Object.fromEntries(new Headers(init?.headers)), {
        authorization: `Bearer ${fixture.technical}`, 'content-type': 'application/json', origin: config.invitationOrigin });
      const body: unknown = JSON.parse(String(init?.body));
      assert.ok(body && typeof body === 'object' && 'secret' in body && typeof body.secret === 'string');
      return fixture.start(body.secret);
    }
    const response = await fetch(fixture.origin + url.pathname + url.search, init);
    if (lostWrite && init?.method === 'POST') { lostWrite = false; await response.body?.cancel(); throw new Error('synthetic lost acknowledgement'); }
    return response;
  };
  for (const actor of ['member', 'foreign']) {
    const denied = new EtsyOwnerClient(settings, approval, transport);
    await assert.rejects(denied.login(`${actor}@example.invalid`, 'synthetic-password'));
    await assert.rejects(denied.status());
  }
  const client = new EtsyOwnerClient(settings, approval, transport);
  await client.login('owner@example.invalid', 'synthetic-password');
  const count = fixture.calls.length;
  const initial = await client.status();
  await client.list(10);
  assert.equal(fixture.calls.length, count);
  const sharePath = join(directory, 'share.json');
  const receipt = await client.create({ expectedShopId: '8', expectedRevision: Number(initial.revision), idempotencyKey: randomUUID() }, sharePath, 'connect');
  assert.equal('shareUrl' in receipt, false);
  const share = JSON.parse(await readFile(sharePath, 'utf8')) as { shareUrl: string };
  const consentPath = join(directory, 'consent.json');
  await client.start(share.shareUrl, consentPath);
  const savedConsent: unknown = JSON.parse(await readFile(consentPath, 'utf8'));
  assert.ok(savedConsent && typeof savedConsent === 'object' && 'consentUrl' in savedConsent && typeof savedConsent.consentUrl === 'string');
  const consent = new URL(savedConsent.consentUrl);
  assert.equal((await fixture.callback(consent.searchParams.get('state')!)).status, 303);
  const connected = await client.status(); assert.equal(connected.state, 'active');
  const data = await client.read(Number(connected.revision));
  assert.equal(data.shopId, '8'); assert.equal(data.etsyUserId, '7');
  assert.equal(data.shopName, 'Synthetic Shop'); assert.equal(data.currencyCode, 'USD');
  const reconnect = await client.create({ expectedShopId: '8', expectedRevision: Number((await client.status()).revision),
    idempotencyKey: randomUUID() }, join(directory, 'reconnect.json'), 'reconnect');
  assert.equal((await fixture.admin.query('SELECT count(*)::integer AS n FROM app_private.etsy_credentials')).rows[0].n, 0);
  await client.cancel(String(reconnect.invitationId), { expectedRevision: Number(reconnect.revision), idempotencyKey: randomUUID() });
  await client.disconnect({ expectedRevision: Number((await client.status()).revision), idempotencyKey: randomUUID() });
  assert.equal((await client.status()).state, 'disconnected');
  await fixture.admin.query("UPDATE app_private.memberships SET role_code='owner' WHERE user_id=$1", [fixture.member]);
  await fixture.admin.query("UPDATE app_private.memberships SET role_code='member' WHERE user_id=$1", [fixture.owner]);
  await assert.rejects(client.status());
  await fixture.admin.query("UPDATE app_private.memberships SET role_code='owner' WHERE user_id=$1", [fixture.owner]);
  await fixture.admin.query("UPDATE app_private.memberships SET role_code='member' WHERE user_id=$1", [fixture.member]);
  const lost = new EtsyOwnerClient(settings, approval, transport); await lost.login('owner@example.invalid', 'synthetic-password');
  lostWrite = true;
  await assert.rejects(lost.create({ expectedShopId: '8', expectedRevision: Number((await lost.status()).revision), idempotencyKey: randomUUID() },
    join(directory, 'lost.json'), 'reconnect'), { outcome: 'unknown' });
  const before = fixture.calls.length;
  await assert.rejects(lost.status()); assert.equal(fixture.calls.length, before);
  assert.equal(await client.logout(), 'confirmed'); assert.equal(logouts, 1);
  const revoked = new EtsyOwnerClient(settings, approval, transport);
  await assert.rejects(revoked.login('owner@example.invalid', 'synthetic-password'));
  await assert.rejects(revoked.status());
  assert.equal(signins, 5);
});

test('Etsy setup exact three-to-four migration switches actual old and target strict HTTP readiness',
  { skip: !process.env.ETSY_TEST_FIXTURE_DIRECTORY, timeout: 120000 }, async t => {
  const nativeFetch = globalThis.fetch;
  const fixture = await etsyFixture(t, config);
  await t.test('owned strict history cutover', async t => {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'esty-setup-sql-'));
  const databaseName = `setup_${randomBytes(12).toString('hex')}`;
  await fixture.admin.query(`CREATE DATABASE "${databaseName}"`);
  const database = { ...fixture.database, database: databaseName }, beforeDirectory = join(directory, 'before');
  await mkdir(beforeDirectory);
  for (const entry of migrationManifest.slice(0, 3)) await cp(join(migrationsDirectory, `${entry.name}.mjs`), join(beforeDirectory, `${entry.name}.mjs`));
  const initial = await runMigrations(database, { directory: beforeDirectory });
  assert.equal(initial.result, 'success');
  assert.deepEqual(initial.after, migrationManifest.slice(0, 3).map(entry => entry.name));
  const baseConfig = parseConfig({ DATABASE_URL: `postgresql://postgres:${database.password}@127.0.0.1:${database.port}/${databaseName}` });
  const old = await createApplication(baseConfig, migrationManifest.slice(0, 3).map(entry => entry.name));
  const target = await createApplication(baseConfig, migrationManifest.map(entry => entry.name));
  await old.listen(0, '127.0.0.1'); await target.listen(0, '127.0.0.1');
  const oldOrigin = await old.getUrl(), targetOrigin = await target.getUrl();
  t.after(async () => { await old.close(); await target.close(); await fixture.admin.query(`DROP DATABASE "${databaseName}"`); await rm(directory, { recursive: true, force: true }); });
  const packet: EtsyReleasePacket = { version: 1, runId: randomUUID(), ledgerRoot: directory,
    revision: 'a'.repeat(40), tree: 'b'.repeat(40), sourceDigest: 'c'.repeat(64), artifactDigest: 'd'.repeat(64),
    runtimeDigest: 'e'.repeat(64), configBundleDigest: 'f'.repeat(64), migrationInputDigest: '1'.repeat(64),
    previousDigest: manifestDigest(migrationManifest.slice(0, 3)), targetDigest: manifestDigest(migrationManifest),
    target: 'local', driverDigest: '2'.repeat(64), nodeDigest: '3'.repeat(64), cliDigest: '4'.repeat(64), cliOwnFilesDigest: '5'.repeat(64),
    metadataDigest: '6'.repeat(64), browserOrigin: 'https://app.fizzyglobalco.com', runtimeKeys: [...activationRuntimeKeys, 'APP_ACTIVATION_CONFIG_DIGEST'].sort(),
    predecessor: { id: 'dpl_old', revision: '7'.repeat(40), tree: '8'.repeat(40), sourceDigest: '9'.repeat(64), artifactDigest: 'a'.repeat(64), configDigest: 'b'.repeat(64) },
    window: { start: Date.now() - 1000, end: Date.now() + 600000 },
    grants: { exclusiveOwnerLease: 'owned-local-fixture', automatedDelivery: 'disabled', maintenance: 'approved-readiness-interruption',
      recovery: 'approved-roll-forward-only', phases: [...etsyReleasePhases] } };
  const observed: Array<{ origin: string; status: number; body: unknown }> = [];
  async function readiness(origin: string, pending: boolean) {
    const response = await nativeFetch(origin + '/health/ready', { signal: AbortSignal.timeout(5000) });
    const body: unknown = await response.json(); observed.push({ origin, status: response.status, body });
    assert.equal(response.status, pending ? 503 : 200);
    assert.deepEqual(body, pending ? { status: 'degraded', reason: 'migrations_pending' } : { status: 'ready', database: 'up', migrations: 'current' });
  }
  let creates = 0, promotes = 0, alias = 'dpl_old';
  const operations: EtsyReleaseOperations = {
    verify() { assert.equal(manifestDigest(migrationManifest), packet.targetDigest); },
    async currentMain() { return { revision: packet.revision, tree: packet.tree }; },
    async history() { const status = await migrationStatus(database); assert.equal(status.ordered, true); assert.deepEqual(status.unexpected, []); return status.applied; },
    async predecessor(pending) { assert.equal(alias, 'dpl_old'); await readiness(oldOrigin, pending); },
    async create() { creates++; return { code: 0, aborted: false, stdout: '{"deployment":{"id":"dpl_target"}}' }; },
    async candidate(id, pending) { assert.equal(id, 'dpl_target'); await readiness(targetOrigin, pending); },
    migrate: () => runMigrations(database, { sourceRevision: packet.revision, target: 'local', expectedBefore: migrationManifest.slice(0, 3).map(entry => entry.name) }),
    async promote(id) { assert.equal(id, 'dpl_target'); promotes++; alias = id; return { code: 0, aborted: false, stdout: '' }; },
    async alias(id) { assert.equal(alias, id); },
  };
  const packetDigest = sha256(canonical(packet));
  for (const phase of etsyReleasePhases) await runEtsyReleasePhase({ packet, packetDigest, phase, operations, signal: AbortSignal.timeout(30000) });
  assert.equal(creates, 1); assert.equal(promotes, 1);
  assert.ok(observed.some(row => row.origin === oldOrigin && row.status === 200));
  assert.ok(observed.some(row => row.origin === oldOrigin && row.status === 503));
  assert.ok(observed.some(row => row.origin === targetOrigin && row.status === 503));
  assert.ok(observed.some(row => row.origin === targetOrigin && row.status === 200));
  const after = await migrationStatus(database);
  assert.deepEqual(after.applied, migrationManifest.map(entry => entry.name)); assert.deepEqual(after.pending, []);
  });
});

test('Etsy lookup projects lossless candidates and never infers absence or exactness from a partial window', async () => {
  const requests: Array<{ url: string; init: RequestInit }> = [];
  let payload = '{"count":2,"results":[{"shop_id":9007199254740993,"shop_name":"MyShop","url":"https://evil.invalid","private":"discard"},{"shop_id":9223372036854775807,"shop_name":"OtherShop"}]}';
  const provider = new EtsyProvider(config, async (url, init) => { requests.push({ url, init }); return new Response(payload); });
  const { observedAt, ...first } = await provider.lookup('myshop', 0, signal());
  assert.equal(new Date(observedAt).toISOString(), observedAt);
  assert.deepEqual(first, { query: 'myshop', outcome: 'exact', ownershipVerified: false,
    items: [{ shopId: '9007199254740993', shopName: 'MyShop', shopUrl: 'https://www.etsy.com/shop/MyShop', match: 'exact' },
      { shopId: '9223372036854775807', shopName: 'OtherShop', shopUrl: 'https://www.etsy.com/shop/OtherShop', match: 'candidate' }],
    page: { offset: 0, limit: 20, providerCount: '2', complete: true, hasMore: false, nextOffset: null, truncated: false } });
  assert.equal(requests.length, 1);
  assert.equal(requests[0]!.url, 'https://api.etsy.com/v3/application/shops?shop_name=myshop&limit=20&offset=0');
  assert.equal(requests[0]!.init.method, 'GET');
  assert.equal(requests[0]!.init.redirect, 'error');
  assert.equal(new Headers(requests[0]!.init.headers).get('authorization'), null);
  assert.equal(new Headers(requests[0]!.init.headers).get('x-api-key'), `${config.clientId}:${config.sharedSecret}`);
  const row = { shop_id: 8, shop_name: 'MyShop' };
  for (const sample of [
    { count: 0, results: [], offset: 0, outcome: 'not_found', complete: true, more: false, next: null, truncated: false },
    { count: 0, results: [], offset: 20, outcome: 'incomplete', complete: false, more: false, next: null, truncated: false },
    { count: 40, results: [], offset: 20, outcome: 'incomplete', complete: false, more: true, next: 40, truncated: false },
    { count: 2, results: [row], offset: 0, outcome: 'choose', complete: false, more: true, next: 20, truncated: false },
    { count: 1, results: [{ ...row, shop_name: 'Other' }], offset: 0, outcome: 'choose', complete: true, more: false, next: null, truncated: false },
    { count: 2, results: [row, { ...row, shop_id: 9, shop_name: 'myshop' }], offset: 0, outcome: 'choose', complete: true, more: false, next: null, truncated: false },
    { count: 22, results: [row, row], offset: 20, outcome: 'choose', complete: false, more: false, next: null, truncated: false },
    { count: '9223372036854775807', results: [row], offset: 80, outcome: 'choose', complete: false, more: true, next: null, truncated: true },
  ]) {
    payload = JSON.stringify({ count: sample.count, results: sample.results });
    const result = await provider.lookup('myshop', sample.offset, signal());
    assert.equal(result.outcome, sample.outcome);
    assert.deepEqual(result.page, { offset: sample.offset, limit: 20, providerCount: String(sample.count), complete: sample.complete,
      hasMore: sample.more, nextOffset: sample.next, truncated: sample.truncated });
    assert.equal(result.ownershipVerified, false);
  }
  payload = '{"count":9007199254740993,"results":[]}';
  assert.equal((await provider.lookup('myshop', 0, signal())).page.providerCount, '9007199254740993');
  payload = JSON.stringify({ count: 2, results: [row, row] });
  const deduplicated = await provider.lookup('myshop', 0, signal());
  assert.equal(deduplicated.outcome, 'exact');
  assert.deepEqual(deduplicated.items, [{ shopId: '8', shopName: 'MyShop', shopUrl: 'https://www.etsy.com/shop/MyShop', match: 'exact' }]);
});

test('Etsy lookup rejects malformed upstream windows, conflicting identities and precision loss', async () => {
  const row = { shop_id: 8, shop_name: 'MyShop' };
  const malformed: unknown[] = [null, [], {}, { count: 0, results: {} }, { count: 0, results: [row] },
    { count: 21, results: Array.from({ length: 21 }, (_, i) => ({ ...row, shop_id: i + 1 })) },
    { count: 2, results: [row, { ...row, shop_name: 'Different' }] }];
  for (const count of [-1, 1.5, '01', '1e3', '9223372036854775808', null, true]) malformed.push({ count, results: [] });
  for (const shop_id of [0, -1, 1.5, '01', '9223372036854775808', null]) malformed.push({ count: 1, results: [{ ...row, shop_id }] });
  for (const shop_name of ['', 'Has Space', 'https://etsy.com/shop/MyShop', 'é', 'a'.repeat(65), null]) malformed.push({ count: 1, results: [{ ...row, shop_name }] });
  for (const raw of [...malformed.map(value => JSON.stringify(value)),
    '{"count":9007199254740993.0,"results":[]}',
    '{"count":1,"results":[{"shop_id":9007199254740993.0,"shop_name":"MyShop"}]}', '{"count":']) {
    let calls = 0;
    const provider = new EtsyProvider(config, async () => { calls++; return new Response(raw); });
    await assert.rejects(provider.lookup('myshop', 0, signal()), { code: 'upstream_unavailable' });
    assert.equal(calls, 1);
  }
});

test('Etsy lookup classifies app-only failures and cancels bounded bodies without retries', async () => {
  for (const status of [400, 401, 403, 302, 500]) {
    let calls = 0;
    const provider = new EtsyProvider(config, async () => { calls++; return new Response('secret-provider-error', { status, headers: { Location: 'https://evil.invalid' } }); });
    await assert.rejects(provider.lookup('myshop', 0, signal()), { code: status === 401 || status === 403 ? 'configuration_unavailable' : 'upstream_unavailable' });
    assert.equal(calls, 1);
  }
  for (const [raw, retryAfterSeconds] of [['0', 1], ['9999999999', 86400], ['bad', 60], ['2', 2]] as const) {
    let calls = 0;
    const provider = new EtsyProvider(config, async () => { calls++; return new Response(null, { status: 429, headers: { 'Retry-After': raw } }); });
    await assert.rejects(provider.lookup('myshop', 0, signal()), { code: 'upstream_rate_limited', retryAfterSeconds });
    assert.equal(calls, 1);
  }
  let calls = 0;
  for (const invalid of [{ ...config, clientId: '' }, { ...config, sharedSecret: 'bad:secret' }]) {
    const provider = new EtsyProvider(invalid, async () => { calls++; throw new Error('must not request'); });
    await assert.rejects(provider.lookup('myshop', 0, signal()), { code: 'configuration_unavailable' });
  }
  assert.equal(calls, 0);
  for (const kind of ['oversize', 'parent', 'deadline']) {
    let cancelled = false;
    const entered = Promise.withResolvers<void>(), controller = new AbortController();
    const provider = new EtsyProvider(config, async () => new Response(new ReadableStream<Uint8Array>({
      start(stream) { if (kind === 'oversize') stream.enqueue(new Uint8Array(65537)); entered.resolve(); },
      cancel() { cancelled = true; },
    })));
    const started = Date.now(), pending = provider.lookup('myshop', 0, controller.signal);
    const rejected = assert.rejects(pending, { code: 'upstream_unavailable' });
    await entered.promise;
    if (kind === 'parent') controller.abort();
    // Keep the loop alive while the production AbortSignal deadline (unref'ed) expires.
    const keepAlive = setTimeout(() => {}, 4000);
    try { await rejected; } finally { clearTimeout(keepAlive); }
    assert.equal(cancelled, true);
    if (kind === 'deadline') assert.ok(Date.now() - started >= 1200 && Date.now() - started < 3500);
  }
});

test('Etsy lookup owned HTTP journey enforces current Owner, strict input, cooldown and unchanged selected-ID consent',
  { skip: !process.env.ETSY_TEST_FIXTURE_DIRECTORY, timeout: 120000 }, async t => {
  const fixture = await etsyFixture(t, config), { api, admin, state, calls } = fixture;
  const path = '/shops/lookup?shopName=MyShop', shopId = '9007199254740993';
  const lookupBody = `{"count":1,"results":[{"shop_id":${shopId},"shop_name":"MyShop","url":"https://evil.invalid","email":"private@example.invalid"}]}`;
  const lookupHandler = state.handler = (request, response) => {
    if (!request.url?.startsWith('/v3/application/shops?')) return false;
    assert.equal(request.method, 'GET'); assert.equal(request.headers.authorization, undefined);
    response.end(lookupBody); return true;
  };
  const lifecycleTables = ['etsy_connections', 'etsy_connection_invitations', 'etsy_authorization_attempts', 'etsy_credentials',
    'etsy_refresh_attempts', 'etsy_operation_receipts', 'audit_events'];
  async function snapshot() {
    const rows = [];
    for (const table of lifecycleTables) rows.push((await admin.query(`SELECT to_jsonb(t) AS row FROM app_private.${table} t ORDER BY to_jsonb(t)::text`)).rows);
    return rows;
  }
  const before = await snapshot();
  let selectedId: unknown;
  await t.test('one app-key page, normalized input and a safe unverified projection', async () => {
    const result = await api('/shops/lookup?shopName=%09+MyShop%0D%0A');
    assert.equal(result.status, 200); assert.equal(result.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(result.body.items, [{ shopId, shopName: 'MyShop', shopUrl: 'https://www.etsy.com/shop/MyShop', match: 'exact' }]);
    assert.equal(result.body.outcome, 'exact'); assert.equal(result.body.query, 'myshop'); assert.equal(result.body.ownershipVerified, false);
    assert.deepEqual(calls, ['/v3/application/shops?shop_name=myshop&limit=20&offset=0']);
    const items = result.body.items;
    assert.ok(Array.isArray(items));
    const item: unknown = items[0];
    assert.ok(item && typeof item === 'object' && 'shopId' in item);
    selectedId = item.shopId;
    assert.deepEqual(await snapshot(), before);
  });
  await t.test('invalid query, URL, duplicate, array, offset and path aliases never reach Etsy', async () => {
    const count = calls.length;
    for (const query of ['', 'shopName=', 'shopName=MyShop&shopName=Other', 'shopName=MyShop&%73hopName=Other',
      'shopName[]=MyShop', 'shopName=MyShop&extra=x', 'shopId=8', 'shopName=https%3A%2F%2Fwww.etsy.com%2Fshop%2FMyShop',
      'shopName=My%2520Shop', 'shopName=%ZZ', 'shopName=%C2%A0MyShop', `shopName=${'a'.repeat(65)}`,
      `shopName=${'%20'.repeat(340)}MyShop`, ...['00', '-1', '1', '100', '20.0', '020', '20&offset=20'].map(offset => `shopName=MyShop&offset=${offset}`)]) {
      const result = await api('/shops/lookup?' + query);
      assert.equal(result.status, 400, query); assert.equal(result.body.code, 'invalid_request');
    }
    for (const route of ['/shops/lookup/?shopName=MyShop', '/shops/LOOKUP?shopName=MyShop']) assert.equal((await api(route)).status, 400);
    const bodyResult = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const request = httpRequest(fixture.origin + '/v1/app/integrations/etsy' + path, { method: 'GET',
        headers: { Authorization: `Bearer ${fixture.technical}`, 'X-App-Access-Token': fixture.tokens.owner,
          'Content-Type': 'application/json', 'Content-Length': '2' } }, response => {
        let body = ''; response.setEncoding('utf8'); response.on('data', chunk => { body += chunk; });
        response.on('end', () => resolve({ status: response.statusCode!, body }));
      });
      request.on('error', reject); request.end('{}');
    });
    assert.equal(bodyResult.status, 400); assert.equal(JSON.parse(bodyResult.body).code, 'invalid_request');
    assert.equal(calls.length, count);
  });
  await t.test('technical/user authentication and current capability deny before provider work', async () => {
    const count = calls.length;
    for (const actor of ['member', 'foreign'] as const) {
      const result = await api(path, actor); assert.equal(result.status, 403); assert.equal(result.body.code, 'forbidden');
    }
    for (const headers of [{}, { Authorization: `Bearer ${fixture.technical}` }]) {
      const response = await fetch(fixture.origin + '/v1/app/integrations/etsy' + path, { headers });
      assert.equal(response.status, 401); await response.arrayBuffer();
    }
    await admin.query("UPDATE app_private.memberships SET role_code='owner',revision=revision+1 WHERE user_id=$1", [fixture.member]);
    await admin.query("UPDATE app_private.memberships SET status='disabled',disabled_at=clock_timestamp(),revision=revision+1 WHERE user_id=$1", [fixture.owner]);
    try { assert.equal((await api(path)).status, 403); }
    finally { await admin.query("UPDATE app_private.memberships SET status='active',disabled_at=NULL,revision=revision+1 WHERE user_id=$1", [fixture.owner]); }
    assert.equal(calls.length, count);
  });
  await t.test('database admission failure is internal503 without a provider request', async () => {
    const count = calls.length;
    await admin.query('BEGIN');
    await admin.query('SELECT id FROM app_private.workspaces WHERE id=$1 FOR UPDATE', [fixture.workspace]);
    try {
      const result = await api(path); assert.equal(result.status, 503); assert.equal(result.body.code, 'dependency_unavailable');
    } finally { await admin.query('ROLLBACK'); }
    assert.equal(calls.length, count);
  });
  await t.test('demotion and session revocation during provider I/O discard data without holding DB locks', async () => {
    for (const change of ['demotion', 'session']) {
      const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
      state.handler = async (_request, response) => { entered.resolve(); await release.promise; response.end(lookupBody); return true; };
      const pending = api(path);
      await entered.promise;
      try {
        await admin.query("SET lock_timeout='300ms'");
        if (change === 'demotion') await admin.query("UPDATE app_private.memberships SET role_code='member',revision=revision+1 WHERE user_id=$1", [fixture.owner]);
        else await admin.query('DELETE FROM auth.sessions WHERE id=$1', [fixture.sessions.owner]);
        release.resolve();
        const result = await pending;
        assert.equal(result.status, change === 'demotion' ? 403 : 401);
        assert.equal(result.body.code, change === 'demotion' ? 'forbidden' : 'unauthenticated');
        assert.equal('items' in result.body, false);
      } finally {
        release.resolve(); await pending;
        if (change === 'demotion') await admin.query("UPDATE app_private.memberships SET role_code='owner',revision=revision+1 WHERE user_id=$1", [fixture.owner]);
        else await admin.query('INSERT INTO auth.sessions(id,user_id) VALUES($1,$2)', [fixture.sessions.owner, fixture.owner]);
        await admin.query("SET lock_timeout='0'");
        state.handler = lookupHandler;
      }
    }
  });
  await t.test('HTTP app-key failure is sanitized and429 persists only the existing shared cooldown', async () => {
    for (const status of [401, 429]) {
      const count = calls.length;
      state.handler = (_request, response) => { response.statusCode = status; response.setHeader('Retry-After', 'bad'); response.end('private-provider-error'); return true; };
      const result = await api(path);
      assert.equal(result.status, status === 401 ? 503 : 429);
      assert.equal(result.body.code, status === 401 ? 'configuration_unavailable' : 'upstream_rate_limited');
      assert.equal(JSON.stringify(result.body).includes('private-provider-error'), false);
      assert.equal(calls.length, count + 1);
      if (status === 429) {
        assert.equal(result.headers.get('retry-after'), '60'); assert.equal(result.body.retryAfterSeconds, 60);
        const held = await api(path, 'owner', undefined, fixture.secondOrigin);
        assert.equal(held.status, 429); assert.equal(held.body.code, 'upstream_rate_limited');
        assert.ok(Number(held.headers.get('retry-after')) >= 1 && Number(held.headers.get('retry-after')) <= 60);
        assert.equal(calls.length, count + 1);
        await admin.query('DELETE FROM app_private.etsy_cooldowns WHERE app_ref=$1', [config.clientId]);
      }
    }
    state.handler = lookupHandler;
    assert.deepEqual(await snapshot(), before);
  });
  await t.test('actual TLS stalled bodies and client cancellation close provider work', async () => {
    for (const mode of ['deadline', 'client']) {
      const entered = Promise.withResolvers<void>(), closed = Promise.withResolvers<void>();
      state.handler = (_request, response) => {
        response.once('close', () => closed.resolve()); response.write('{"count":1,"results":['); entered.resolve(); return true;
      };
      const controller = new AbortController(), started = Date.now();
      const pending = fetch(fixture.origin + '/v1/app/integrations/etsy' + path, {
        headers: { Authorization: `Bearer ${fixture.technical}`, 'X-App-Access-Token': fixture.tokens.owner }, signal: controller.signal });
      await entered.promise;
      if (mode === 'client') { controller.abort(); await assert.rejects(pending, { name: 'AbortError' }); }
      else {
        const response = await pending; assert.equal(response.status, 503);
        const failure: unknown = await response.json();
        assert.ok(failure && typeof failure === 'object' && 'code' in failure);
        assert.equal(failure.code, 'upstream_unavailable');
        assert.ok(Date.now() - started >= 1200 && Date.now() - started < 3500);
      }
      await closed.promise;
    }
    state.handler = lookupHandler;
    assert.equal((await api(path)).status, 200);
  });
  await t.test('selected lossless ID retains revision/idempotency and callback ownership enforcement', async () => {
    assert.equal(selectedId, shopId);
    assert.equal(state.tokenCalls, 0); assert.equal(state.refreshCalls, 0);
    assert.deepEqual(await snapshot(), before);
    const intent = { expectedShopId: selectedId, expectedRevision: 0, idempotencyKey: randomUUID() };
    const created = await api('/invitations', 'owner', intent);
    assert.equal(created.status, 200);
    const replay = await api('/invitations', 'owner', intent);
    assert.equal(replay.status, 200); assert.equal(replay.body.invitationId, created.body.invitationId); assert.equal('shareUrl' in replay.body, false);
    assert.equal((await api('/invitations', 'owner', { ...intent, expectedShopId: '8' })).status, 409);
    assert.equal((await api('/invitations', 'owner', { ...intent, idempotencyKey: randomUUID() })).status, 409);
    assert.ok(typeof created.body.shareUrl === 'string');
    const started = await fixture.start(new URL(created.body.shareUrl).hash.slice(1));
    assert.equal(started.status, 303);
    const consent = new URL(started.headers.get('location')!);
    await started.arrayBuffer();
    state.handler = (request, response) => {
      if (request.url === '/v3/application/users/me') { response.end(`{"user_id":7,"shop_id":${shopId}}`); return true; }
      if (request.url === `/v3/application/shops/${shopId}`) { response.end(`{"user_id":7,"shop_id":${shopId},"shop_name":"MyShop","currency_code":"USD"}`); return true; }
      return lookupHandler(request, response);
    };
    const callback = await fixture.callback(consent.searchParams.get('state')!);
    assert.equal(callback.status, 303); await callback.arrayBuffer();
    const connection = await api('');
    assert.equal(connection.body.state, 'active'); assert.equal(connection.body.shopId, shopId);
    const connected = await snapshot();
    const observed = await api(path);
    assert.equal(observed.status, 200); assert.equal(observed.body.ownershipVerified, false);
    assert.deepEqual(await snapshot(), connected);
    assert.equal(state.tokenCalls, 1); assert.equal(state.refreshCalls, 0);
  });
});

test('Etsy lookup canonical int64 string bounds reject overflow without numeric coercion', async () => {
  interface LookupContract {
    components: { schemas: Record<string, { properties: Record<string, { type: string; pattern: string }> }> };
  }
  const contract: LookupContract = JSON.parse(await readFile(new URL('../../../../specs/001-connectivity-foundation/contracts/openapi.json', import.meta.url), 'utf8'));
  const maximum = 9223372036854775807n;
  const decimals = new Set(['0', '1', '9007199254740993', '8999999999999999999', '9223372036854775806',
    '9223372036854775807', '9223372036854775808', '9999999999999999999', '10000000000000000000']);
  // Exercise each decimal-prefix boundary independently of the schema's regexp.
  for (let place = 1n; place <= 10n ** 19n; place *= 10n) {
    const floor = maximum / place * place;
    for (const boundary of [place, floor, floor + place]) {
      for (const delta of [-1n, 0n, 1n]) decimals.add(String(boundary + delta));
    }
  }
  for (const [component, property, minimum] of [
    ['EtsyShopLookupItem', 'shopId', 1n], ['EtsyShopLookupPage', 'providerCount', 0n],
  ] as const) {
    const schema = contract.components.schemas[component]!.properties[property]!;
    const pattern = new RegExp(schema.pattern);
    const accepts = (value: unknown) => schema.type === 'string' && typeof value === 'string' && pattern.test(value);
    for (const value of decimals) {
      const integer = BigInt(value);
      assert.equal(accepts(value), integer >= minimum && integer <= maximum, `${property}: ${value}`);
    }
    for (const value of ['', '00', '01', '09223372036854775807', '-1', '-0', '+1', '1.0', '1e3',
      '9.223372036854776e18', ' 1', '1 ', '1\n', '9223372036854775807\n', '1\r\n', '1\u2028', '١',
      0, 1, Number.MAX_SAFE_INTEGER + 1, null, false, {}, []]) {
      assert.equal(accepts(value), false, `${property}: ${JSON.stringify(value)}`);
    }
  }
});
