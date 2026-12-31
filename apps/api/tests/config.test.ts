import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, mkdir, rm, writeFile, readFile, stat, symlink, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { ConfigurationError, parseConfig, parseEtsyConfig, parseMigrationConfig } from '../src/config/config.js';
import { migrationFiles, verifyMigrationFiles } from '../scripts/migration-files.mjs';
import { fixtureProfile } from '../scripts/app-fixture-profile.mjs';
import { activationBaseKeys, activationAppKeys, etsyRuntimeKeys, runtimeConfigDigest } from '../src/config/activation-config.js';
import { prepareEtsyConfiguration, saveEtsyConfiguration, saveEtsyKeyring } from '../scripts/etsy-setup.js';
import { prepareTeamProvisioningConfiguration, saveTeamProvisioningConfiguration, TeamProvisioningSetupError } from '../scripts/team-provisioning-setup.js';
import { assertAppManifest, assertTeamTransitionManifest, assertProvisioningManifest, readyHistory } from '../src/config/schema-transition.js';
import { bpReaderTransition, catalog911Transition, extraUrlsTransition, fulfillmentTransition, supplier79Transition, supplierTransition } from '../src/config/fulfillment-transition.mjs';
import { exactApplicationGrants, expectedGrants } from '../src/config/application-grants.js';
import { migrationManifest } from '../src/generated/migrations.js';
import { createHash } from 'node:crypto';
import { historicalTeamRuntime } from './historical-team-fixture.js';

const valid = { DATABASE_URL: 'postgresql://fixture:secret%40value@127.0.0.1:55432/foundation_local' };

test('Etsy configuration is opt-in and enabled settings fail closed without leaking values', () => {
  assert.equal(parseEtsyConfig({}), undefined);
  assert.equal(parseEtsyConfig({ ETSY_ENABLED: 'false', ETSY_TOKEN_KEYRING: 'unused-secret' }), undefined);
  const enabled = {
    ETSY_ENABLED: 'true', APP_FOUNDATION_ENABLED: 'true',
    ETSY_CLIENT_ID: 'synthetic_app', ETSY_SHARED_SECRET: 'synthetic_secret',
    ETSY_CALLBACK_URL: 'https://api.fizzyglobalco.com/integrations/etsy/callback',
    ETSY_RETURN_ORIGIN: 'https://website.example', ETSY_INVITATION_ORIGIN: 'https://invite.example',
    ETSY_INVITATION_TTL_SECONDS: '600', ETSY_RETENTION_SECONDS: '900',
    ETSY_TOKEN_ACTIVE_KEY_ID: 'test_key',
    ETSY_TOKEN_KEYRING: JSON.stringify({ test_key: Buffer.alloc(32, 7).toString('base64url') }),
  };
  const parsed = parseEtsyConfig(enabled)!;
  assert.equal(parsed.callbackUrl, 'https://api.fizzyglobalco.com/integrations/etsy/callback');
  assert.equal(parsed.invitationTtlSeconds, 600);
  assert.equal(parsed.retentionSeconds, 900);
  assert.deepEqual(parsed.keyring.get('test_key'), Buffer.alloc(32, 7));
  for (const field of Object.keys(enabled).filter(key => key !== 'ETSY_ENABLED')) {
    assert.throws(() => parseEtsyConfig({ ...enabled, [field]: undefined }), ConfigurationError);
  }
  const invalid: Record<string, string[]> = {
    ETSY_ENABLED: ['yes', 'TRUE', ''],
    APP_FOUNDATION_ENABLED: ['false'],
    ETSY_SHARED_SECRET: ['private:value', 'private value', 'private\nvalue'],
    ETSY_CALLBACK_URL: ['https://evil.example/callback', 'https://api.lovora.us/integrations/etsy/callback',
      'https://api.fizzyglobalco.com.evil.example/integrations/etsy/callback', 'https://api.fizzyglobalco.com:443/integrations/etsy/callback',
      'http://api.fizzyglobalco.com/integrations/etsy/callback', 'https://api.fizzyglobalco.com/integrations/etsy/other',
      `${enabled.ETSY_CALLBACK_URL}/`, `${enabled.ETSY_CALLBACK_URL}?private=value`, `${enabled.ETSY_CALLBACK_URL}#fragment`],
    ETSY_RETURN_ORIGIN: ['http://website.example', 'https://website.example/', 'https://private:value@website.example', 'https://website.example#private'],
    ETSY_INVITATION_ORIGIN: ['null', 'https://invite.example/path', 'https://invite.example?private=value'],
    ETSY_INVITATION_TTL_SECONDS: ['299', '604801', '600.0', ' 600'],
    ETSY_RETENTION_SECONDS: ['0', '2592001', '1e3'],
    ETSY_TOKEN_ACTIVE_KEY_ID: ['missing', '../private'],
    ETSY_TOKEN_KEYRING: ['private-value', 'null', '[]', '{}', '{"test_key":"private-value"}',
      JSON.stringify({ test_key: Buffer.alloc(31).toString('base64url') })],
  };
  for (const [field, values] of Object.entries(invalid)) for (const value of values) {
    assert.throws(() => parseEtsyConfig({ ...enabled, [field]: value }), (error: Error) => {
      assert.ok(error instanceof ConfigurationError);
      assert.doesNotMatch(error.stack ?? '', /private-value|private:value|synthetic_secret/);
      return true;
    });
  }
});

test('strict application supports later versions only above the immutable activated prefix and still requires complete history', () => {
  const registered = migrationManifest;
  const next = { name: `${Number(registered.at(-1)!.name.slice(0, 13)) + 1}-routine-extension`,
    sha256: createHash('sha256').update('reviewed fixture').digest('hex') };
  const target = [...registered, next], names = target.map(item => item.name);
  assertAppManifest(target);
  assert.equal(readyHistory(target, names, 'strict'), true);
  assert.equal(readyHistory(migrationManifest, names, 'strict'), false);
  assert.throws(() => readyHistory(target, names, 'activation-bridge'));
  for (const invalid of [migrationManifest.slice(0, 1), [migrationManifest[1]!, migrationManifest[0]!, migrationManifest[2]!],
    [...registered, migrationManifest[2]!], [...registered, { ...next, sha256: 'invalid' }],
    migrationManifest.map((entry, index) => index ? entry : { ...entry, sha256: next.sha256 })]) {
    assert.throws(() => assertAppManifest(invalid));
  }
});

test('PostgreSQL URL decoding preserves credentials and database identity', () => {
  const config = parseConfig({ DATABASE_URL: 'postgresql://fixture%40local:secret%40value@127.0.0.1:55432/foundation%20local' });
  assert.equal(config.database.user, 'fixture@local');
  assert.equal(config.database.password, 'secret@value');
  assert.equal(config.database.database, 'foundation local');
});

test('malformed database URLs fail safely without exposing supplied credentials', () => {
  for (const value of [undefined, '', 'secret-value', 'http://fixture:secret-value@127.0.0.1:55432/db',
    'postgres://fixture:secret-value@remote.example:55432/db',
    'postgres://fixture:secret-value@127.0.0.1:55432/db?sslmode=disable',
    'postgres://fixture:secret-value@127.0.0.1:55432/db#secret-value',
    'postgres://fixture:secret-value@127.0.0.1:55432/',
    'postgres://fixture:secret-value@127.0.0.1/db',
    'postgres://fixture:secret-value@127.0.0.1:65536/db',
    'postgres://fixture:secret-value@127.0.0.1:55432/%00',
    'postgres://fixture:secret-value@127.0.0.1:55432/%ZZ']) {
    assert.throws(() => parseConfig({ DATABASE_URL: value }), (error: Error) => {
      assert.match(error.message, /^DATABASE_URL:/);
      assert.doesNotMatch(error.stack ?? '', /secret-value|remote\.example/);
      return true;
    });
  }
});

test('HTTP binding and origin boundaries reject unsafe or ambiguous input', () => {
  for (const port of ['0', '65536', '-1', '3e3', ' 3001', '3001 ', '3001.0', '']) {
    assert.throws(() => parseConfig({ ...valid, API_PORT: port }), /^ConfigurationError: API_PORT:/);
  }
  for (const host of ['0.0.0.0', '::', 'remote.example', '']) {
    assert.throws(() => parseConfig({ ...valid, API_HOST: host }), /API_HOST:/);
  }
  for (const origin of ['*', 'http://user:password@localhost:3000', 'http://localhost:3000/', 'null', 'https://example.com?x=1']) {
    assert.throws(() => parseConfig({ ...valid, BROWSER_ORIGIN: origin }), /BROWSER_ORIGIN:/);
  }
  assert.equal(parseConfig({ ...valid, API_PORT: '65535', BROWSER_ORIGIN: 'https://example.com' }).port, 65535);
});

test('invalid startup exits before accepting work and prints only safe diagnostics', () => {
  const result = spawnSync(process.execPath, [new URL('../src/main.js', import.meta.url).pathname], {
    env: { ...hosted,
      DATABASE_URL: 'private-password-with-secret' }, encoding: 'utf8', timeout: 5000,
  });
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stderr + result.stdout, /private-password-with-secret| at |postgresql:\/\//);
});

const hosted = {
  API_RUNTIME: 'vercel', VERCEL: '1', PORT: '3000',
  SUPABASE_PROJECT_REF: 'eotmpaliqcxxcotrcols',
  SUPABASE_SESSION_HOST: 'aws-0-ap-northeast-2.pooler.supabase.com',
  SUPABASE_DATABASE_NAME: 'postgres',
  SUPABASE_DATABASE_USER: 'postgres.eotmpaliqcxxcotrcols',
  DATABASE_URL: 'postgresql://postgres.eotmpaliqcxxcotrcols:synthetic-only@aws-0-ap-northeast-2.pooler.supabase.com:5432/postgres',
  BROWSER_ORIGIN: 'https://preview.example',
  PREVIEW_ACCESS_KEY: 'a'.repeat(64),
};

test('hosted startup requires explicit mode, platform binding and exact approved session target', () => {
  const config = parseConfig(hosted);
  assert.equal(config.host, '0.0.0.0');
  assert.equal(config.port, 3000);
  for (const field of ['VERCEL', 'SUPABASE_PROJECT_REF', 'SUPABASE_SESSION_HOST',
    'SUPABASE_DATABASE_NAME', 'SUPABASE_DATABASE_USER', 'DATABASE_URL', 'BROWSER_ORIGIN']) {
    assert.throws(() => parseConfig({ ...hosted, [field]: undefined }));
  }
  for (const changes of [
    { API_RUNTIME: 'unknown' }, { API_RUNTIME: 'local' }, { PORT: '3e3' },
    { API_HOST: 'localhost' }, { API_PORT: '3001' },
    { SUPABASE_SESSION_HOST: 'attacker.example' },
    { SUPABASE_SESSION_HOST: 'aws-0-ap-northeast-2.pooler.supabase.com.evil.example' },
    { SUPABASE_SESSION_HOST: 'aws-0-ap-northeast-2.pooler.supabase.com.' },
    { SUPABASE_SESSION_HOST: 'aws-1-ap-northeast-2.pooler.supabase.com' },
    { SUPABASE_PROJECT_REF: 'zyxwvutsrqponmlkjihgf' },
    { SUPABASE_DATABASE_USER: 'postgres.zyxwvutsrqponmlkjihgf' },
    { SUPABASE_DATABASE_NAME: 'different_database' },
    { DATABASE_URL: hosted.DATABASE_URL.replace(':5432', ':6543') },
    { DATABASE_URL: `${hosted.DATABASE_URL}?sslmode=disable` },
    { DATABASE_URL: `${hosted.DATABASE_URL}#synthetic-only` },
    { DATABASE_CA_PEM: 'not-a-certificate-private-value' },
    { BROWSER_ORIGIN: 'http://preview.example' },
  ]) {
    assert.throws(() => parseConfig({ ...hosted, ...changes }), (error: Error) => {
      assert.doesNotMatch(error.stack ?? '', /synthetic-only|private-value|postgresql:\/\//);
      return true;
    });
  }
  assert.throws(() => parseConfig({ DATABASE_URL: hosted.DATABASE_URL }), /DATABASE_URL:/);
});

test('hosted migrations require separate URL and exact project confirmation without platform login', () => {
  const operator = {
    ...hosted, API_RUNTIME: undefined, VERCEL: undefined, DATABASE_URL: undefined,
    MIGRATION_TARGET: 'supabase', MIGRATION_DATABASE_URL: hosted.DATABASE_URL,
    MIGRATION_CONFIRM_PROJECT_REF: hosted.SUPABASE_PROJECT_REF,
  };
  assert.equal(parseMigrationConfig(operator).user, hosted.SUPABASE_DATABASE_USER);
  for (const changes of [
    { MIGRATION_DATABASE_URL: undefined },
    { MIGRATION_CONFIRM_PROJECT_REF: undefined },
    { MIGRATION_CONFIRM_PROJECT_REF: 'different' },
    { MIGRATION_TARGET: 'other' },
    { MIGRATION_DATABASE_URL: hosted.DATABASE_URL.replace(':5432', ':6543') },
  ]) assert.throws(() => parseMigrationConfig({ ...operator, ...changes }));
  assert.throws(() => parseMigrationConfig({ ...hosted, MIGRATION_TARGET: 'local' }));
  assert.equal(parseMigrationConfig(valid).database, 'foundation_local');
});

test('migration manifest rejects ambiguous files and detects missing, added or changed release assets', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'esty-manifest-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  assert.throws(() => migrationFiles(directory), /empty/);
  const initial = join(directory, '1792972800000-initial.mjs');
  await writeFile(initial, 'export function up() {}\n');
  const expected = migrationFiles(directory);
  await writeFile(initial, 'export function up() { throw new Error(); }\n');
  assert.throws(() => verifyMigrationFiles(directory, expected), /differ/);
  await writeFile(join(directory, '1792972800000-duplicate.mjs'), 'export function up() {}\n');
  assert.throws(() => migrationFiles(directory), /unique/);
  await rm(join(directory, '1792972800000-duplicate.mjs'));
  await writeFile(join(directory, 'unsupported.sql'), 'SELECT 1;');
  assert.throws(() => migrationFiles(directory), /timestamp-name/);
  await rm(join(directory, 'unsupported.sql'));
  await writeFile(join(directory, '1792972800001-later.mjs'), 'export function up() {}\n');
  assert.throws(() => verifyMigrationFiles(directory, expected), /differ/);
  await rm(initial);
  assert.throws(() => verifyMigrationFiles(directory, expected), /differ/);
});

test('hosted loading ignores local env files and local package loading is cwd-independent', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'esty-config-package-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'build/src/config'), { recursive: true });
  await writeFile(join(directory, 'package.json'), '{"name":"@esty-admin/api","type":"module"}');
  await cp(new URL('../src/config/', import.meta.url), join(directory, 'build/src/config'), { recursive: true });
  await mkdir(join(directory, 'build/src/generated'), { recursive: true });
  await cp(new URL('../src/generated/migrations.js', import.meta.url), join(directory, 'build/src/generated/migrations.js'));
  await cp(new URL('../config/', import.meta.url), join(directory, 'build/config'), { recursive: true });
  await writeFile(join(directory, '.env'), `DATABASE_URL=${valid.DATABASE_URL}\nAPI_PORT=3210\nSUPABASE_SESSION_HOST=${hosted.SUPABASE_SESSION_HOST}\n`);
  const moduleUrl = pathToFileURL(join(directory, 'build/src/config/config.js')).href;
  const program = `import {loadConfig} from ${JSON.stringify(moduleUrl)}; try {console.log(loadConfig().port)} catch(e) {console.error(e.message); process.exitCode=1}`;
  const local = spawnSync(process.execPath, ['--input-type=module', '-e', program], {
    cwd: tmpdir(), env: { API_PORT: '3211' }, encoding: 'utf8', timeout: 5000,
  });
  assert.equal(local.status, 0);
  assert.equal(local.stdout.trim(), '3211');
  const remote = spawnSync(process.execPath, ['--input-type=module', '-e', program], {
    cwd: tmpdir(), env: { ...hosted, SUPABASE_SESSION_HOST: undefined }, encoding: 'utf8', timeout: 5000,
  });
  assert.equal(remote.status, 1);
  assert.match(remote.stderr, /^SUPABASE_SESSION_HOST:/);
  assert.doesNotMatch(remote.stderr, /synthetic-only|secret%40value/);
});

test('Vercel rejects retired modes and runtime/operator credential confusion', () => {
  assert.deepEqual(parseConfig(hosted).database.ssl, { rejectUnauthorized: true, servername: hosted.SUPABASE_SESSION_HOST });
  for (const changes of [
    { API_RUNTIME: 'render' }, { RENDER: 'true' }, { RENDER: 'false' }, { RENDER_SERVICE_ID: 'synthetic' },
    { PREVIEW_ACCESS_KEY: undefined }, { PREVIEW_ACCESS_KEY: 'wrong' },
    { MIGRATION_DATABASE_URL: 'synthetic-secret' }, { RENDER_API_KEY: 'synthetic-secret' },
    { VERCEL_TOKEN: 'synthetic-secret' }, { VERCEL_API_TOKEN: 'synthetic-secret' },
  ]) assert.throws(() => parseConfig({ ...hosted, ...changes }), (error: Error) => {
    assert.doesNotMatch(error.message, /synthetic-secret|synthetic-only|postgresql:\/\//);
    return true;
  });
  assert.throws(() => parseMigrationConfig({ ...valid, VERCEL: '1' }), /separately/);
  assert.throws(() => parseConfig({ ...valid, PREVIEW_ACCESS_KEY: 'a'.repeat(64) }), /Vercel/);
});

const appLocal = {
  API_RUNTIME: 'local', DATABASE_URL: 'postgresql://app_runtime:synthetic-only@127.0.0.1:55440/f005_fixture',
  PREVIEW_ACCESS_KEY: 'a'.repeat(64), APP_FOUNDATION_ENABLED: 'true',
  APP_WORKSPACE_ID: '00000000-0000-4000-8000-000000000005',
  APP_AUTH_URL: 'http://127.0.0.1:55441', APP_AUTH_API_KEY: 'synthetic-api-key',
};

test('app opt-in requires independent technical protection, fixed Auth origin and least-privilege DB identity', () => {
  const enabled = parseConfig(appLocal);
  assert.equal(enabled.appFoundation?.workspaceId, appLocal.APP_WORKSPACE_ID);
  assert.equal(enabled.appFoundation?.emailEnabled, false);
  assert.equal(enabled.previewAccessKey, appLocal.PREVIEW_ACCESS_KEY);
  for (const changes of [
    { PREVIEW_ACCESS_KEY: undefined }, { PREVIEW_ACCESS_KEY: 'private-invalid' },
    { APP_FOUNDATION_ENABLED: 'yes' }, { APP_WORKSPACE_ID: 'private-invalid' },
    { APP_AUTH_URL: 'https://remote.example/auth/v1' }, { APP_AUTH_URL: 'http://127.0.0.1:0' },
    { APP_AUTH_URL: 'http://127.0.0.1:55441/unsafe' }, { APP_AUTH_URL: 'http://user:private-invalid@127.0.0.1:55441' },
    { APP_AUTH_API_KEY: undefined }, { APP_EMAIL_ENABLED: 'yes' },
    { APP_EMAIL_ENABLED: 'true' }, { APP_AUTH_ADMIN_KEY: 'private-invalid' },
    { DATABASE_URL: appLocal.DATABASE_URL.replace('app_runtime:', 'postgres:') },
  ]) assert.throws(() => parseConfig({ ...appLocal, ...changes }), (error: Error) => {
    assert.doesNotMatch(error.message, /private-invalid|synthetic-only|remote\.example/);
    return true;
  });
  assert.equal(parseConfig({ ...appLocal, APP_EMAIL_ENABLED: 'true', APP_AUTH_ADMIN_KEY: 'synthetic-admin' }).appFoundation?.emailEnabled, true);
  assert.equal(parseConfig(valid).appFoundation, undefined);
});

test('account provisioning credentials are separate from email and historical activation authority', () => {
  const config = parseConfig({ ...appLocal, APP_ACCOUNT_PROVISIONING_KEY: 'synthetic007-provisioning' }).appFoundation!;
  assert.equal(config.provisioningKey, 'synthetic007-provisioning');
  assert.equal(config.emailEnabled, false);
  assert.equal(config.adminKey, undefined);
  assert.equal(parseConfig(appLocal).appFoundation?.provisioningKey, undefined);
  for (const key of ['', 'private-invalid key', 'private-invalid\nkey', 'x'.repeat(8193)]) {
    assert.throws(() => parseConfig({ ...appLocal, APP_ACCOUNT_PROVISIONING_KEY: key }), error => {
      assert.ok(error instanceof ConfigurationError);
      assert.doesNotMatch(error.message, /private-invalid/);
      return true;
    });
  }
});

test('hosted app activation binds reviewed project, verified Session TLS and explicit retention policy', () => {
  const appHosted = { ...hosted, APP_FOUNDATION_ENABLED: 'true', APP_WORKSPACE_ID: appLocal.APP_WORKSPACE_ID,
    SUPABASE_DATABASE_USER: 'app_runtime.eotmpaliqcxxcotrcols',
    DATABASE_URL: hosted.DATABASE_URL.replace('postgres.eotmpaliqcxxcotrcols:', 'app_runtime.eotmpaliqcxxcotrcols:'),
    APP_AUTH_URL: 'https://eotmpaliqcxxcotrcols.supabase.co/auth/v1', APP_AUTH_API_KEY: 'sb_publishable_synthetic-only',
    APP_RETENTION_POLICY_ID: 'synthetic-approved-policy' };
  const enabled = parseConfig(appHosted);
  assert.deepEqual(enabled.database.ssl, { rejectUnauthorized: true, servername: hosted.SUPABASE_SESSION_HOST });
  assert.equal(enabled.appFoundation?.retentionPolicyId, appHosted.APP_RETENTION_POLICY_ID);
  for (const changes of [
    { APP_RETENTION_POLICY_ID: undefined }, { APP_RETENTION_POLICY_ID: '' },
    { APP_AUTH_URL: 'http://127.0.0.1:55441' },
    { APP_AUTH_URL: 'https://zyxwvutsrqponmlkjihgf.supabase.co/auth/v1' },
    { APP_AUTH_URL: `${appHosted.APP_AUTH_URL}?override=1` },
    { DATABASE_URL: hosted.DATABASE_URL, SUPABASE_DATABASE_USER: hosted.SUPABASE_DATABASE_USER },
    { APP_OPERATOR_AUTH_KEY: 'private-operator-key' }, { APP_OPERATOR_TARGET: 'supabase' },
    { APP_ROLES_RUNTIME_DATABASE_URL: 'private-role-key' }, { ACTIVATION_PACKET: 'private-activation-input' },
  ]) assert.throws(() => parseConfig({ ...appHosted, ...changes }));
  const jwt = (header: unknown, payload: unknown) => [header, payload]
    .map(value => Buffer.from(JSON.stringify(value)).toString('base64url')).concat(Buffer.alloc(32, 1).toString('base64url')).join('.');
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = { role: 'anon', iss: 'supabase', ref: hosted.SUPABASE_PROJECT_REF };
  assert.equal(parseConfig({ ...appHosted, APP_AUTH_API_KEY: jwt(header, payload) }).appFoundation?.apiKey, jwt(header, payload));
  for (const key of ['sb_secret_private-key-canary', 'synthetic-api-key', 'sb_publishable_', 'sb_publishable_bad/key',
    jwt(header, { ...payload, role: 'service_role' }), jwt(header, { ...payload, role: 'authenticated' }),
    jwt({ ...header, alg: 'none' }, payload), jwt({ alg: 'HS256' }, payload), jwt(header, null),
    jwt(header, { ...payload, ref: 'zyxwvutsrqponmlkjihgf' }), jwt(header, { ...payload, iss: 'other' }),
    `${jwt(header, payload)}=`, `${jwt(header, payload)}.extra`]) {
    assert.throws(() => parseConfig({ ...appHosted, APP_AUTH_API_KEY: key }), (error: Error) => {
      assert.match(error.message, /^APP_AUTH_API_KEY:/);
      assert.ok(!error.message.includes(key));
      return true;
    });
  }
});

test('retired activation bridge refuses the additive application manifest', () => {
  const bridge = { ...valid, APP_SCHEMA_MODE: 'activation-bridge', APP_FOUNDATION_ENABLED: 'false', PREVIEW_ACCESS_KEY: 'a'.repeat(64) };
  assert.throws(() => parseConfig(bridge));
  for (const changes of [{ APP_FOUNDATION_ENABLED: undefined }, { APP_FOUNDATION_ENABLED: 'true' },
    { APP_SCHEMA_MODE: 'arbitrary-history' }, { PREVIEW_ACCESS_KEY: undefined }]) {
    assert.throws(() => parseConfig({ ...bridge, ...changes }));
  }
  assert.equal(parseConfig(appLocal).schemaMode, 'strict');
});

test('Team schema bridge accepts only exact four/five histories without activating provisioning', async t => {
  const {parseConfig,ConfigurationError,readyHistory,names}=await historicalTeamRuntime(t);
  const values = { ...appLocal, APP_SCHEMA_MODE: 'team-schema-bridge' };
  const bridge = parseConfig(values);
  assert.equal(bridge.schemaMode, 'team-schema-bridge');
  assert.equal(bridge.appFoundation?.provisioningKey, undefined);
  const rows = (history: readonly string[]) => history.map(name => ({ name }));
  for (const history of [names.slice(0, 4), names]) {
    assert.equal(readyHistory(rows(history), names, bridge.schemaMode), true);
  }
  for (const history of [[], names.slice(0, 3), names.slice(1), [...names, '1796137200001-unexpected'],
    [names[1]!, names[0]!, ...names.slice(2)], [...names.slice(0, 3), names[4]!],
    [...names.slice(0, 4), names[3]!]]) {
    assert.equal(readyHistory(rows(history), names, bridge.schemaMode), false);
  }
  assert.equal(readyHistory(rows(names), names.slice(0, 4), bridge.schemaMode), false);
  assert.equal(readyHistory(rows(names.slice(0, 4)), names, 'strict'), false);
  assert.equal(readyHistory(rows(names), names, 'strict'), true);
  assert.equal(readyHistory(rows(names), names.slice(0, 4), 'strict'), false);
  for (const change of [{ APP_FOUNDATION_ENABLED: 'false' }, { APP_FOUNDATION_ENABLED: undefined },
    { APP_ACCOUNT_PROVISIONING_KEY: 'synthetic-provisioning' }, { PREVIEW_ACCESS_KEY: undefined }]) {
    assert.throws(() => parseConfig({ ...values, ...change }), ConfigurationError);
  }
  const digest = runtimeConfigDigest(values);
  assert.equal(parseConfig({ ...values, APP_ACTIVATION_CONFIG_DIGEST: digest }).activationConfigDigest, digest);
  assert.throws(() => parseConfig({ ...values, APP_SCHEMA_MODE: 'strict', APP_ACTIVATION_CONFIG_DIGEST: digest }));
});

test('Team transition manifest refuses checksum, order, missing and additional migration drift', () => {
  const historical=migrationManifest.slice(0,5);
  assertTeamTransitionManifest(historical);
  for (const manifest of [
    historical.slice(0, 4),
    [...historical, { name: '1796137200001-future', sha256: 'f'.repeat(64) }],
    [historical[1]!, historical[0]!, ...historical.slice(2)],
    ...historical.map((_, changed) => historical.map((entry, index) =>
      index === changed ? { ...entry, sha256: 'f'.repeat(64) } : entry)),
  ]) assert.throws(() => assertTeamTransitionManifest(manifest));
});

test('catalog bridge binds protected nine to exact nine or eleven, never partial or drifted history', async t => {
  const nine = await historicalTeamRuntime(t, false, 9);
  const before = migrationManifest.slice(0, 9), target = [...before, ...catalog911Transition.migrations];
  const mode = catalog911Transition.mode;
  const values = { ...setupInput().runtime, VERCEL: '1', VERCEL_ENV: 'production', APP_SCHEMA_MODE: mode,
    APP_ACCOUNT_PROVISIONING_MODE: 'hosted-v1', APP_ACCOUNT_PROVISIONING_KEY: 'sb_secret_catalog_fixture' };
  const bound = { ...values, APP_ACTIVATION_CONFIG_DIGEST: runtimeConfigDigest(values) };
  assert.equal(nine.parseConfig(bound).schemaMode, mode);
  for (const patch of [{ APP_SCHEMA_MODE: 'strict' }, { APP_ACCOUNT_PROVISIONING_MODE: undefined },
    { APP_ACCOUNT_PROVISIONING_KEY: undefined }, { APP_ACTIVATION_CONFIG_DIGEST: undefined },
    { VERCEL_ENV: 'preview' }, { API_RUNTIME: 'local' }, { APP_FOUNDATION_ENABLED: 'false' }]) {
    assert.throws(() => nine.parseConfig({ ...bound, ...patch }));
  }
  const seven = await historicalTeamRuntime(t, false, 7);
  assert.throws(() => seven.parseConfig(bound), /exact nine-entry/);
  assert.throws(() => parseConfig(bound), /exact nine-entry/);
  assertProvisioningManifest(target);
  assert.equal(nine.readyHistory(before, nine.names, mode), true);
  assert.equal(nine.readyHistory(target, nine.names, mode), true);
  assert.equal(nine.readyHistory(target, nine.names, 'strict'), false);
  const ten = target.slice(0, 10);
  assert.equal(readyHistory(ten, ten.map(row => row.name), 'strict'), false);
  assert.throws(() => assertAppManifest(ten), /intermediate/);
  assert.throws(() => assertAppManifest([...before.slice(0, 8), { ...before[8]!, sha256: 'f'.repeat(64) }]), /prefix/);
  assert.throws(() => assertAppManifest([...ten, { ...target[10]!, sha256: 'a'.repeat(64) }]), /prefix/);
  assertAppManifest(target);
  assert.equal(nine.readyHistory(target, target.map(row => row.name), mode), false);
  for (const invalid of [target.slice(0, 10), [...before, target[10]!, target[9]!], [...target, target[10]!],
    [...before, target[9]!, target[9]!], target.map((item, i) => i === 8 ? { ...item, name: 'drift' } : item)]) {
    assert.equal(nine.readyHistory(invalid, nine.names, mode), false);
    assert.throws(() => assertProvisioningManifest(invalid));
  }
  assert.throws(() => assertProvisioningManifest([...target.slice(0, 10), { ...target[10]!, sha256: 'a'.repeat(64) }]));
});

test('extra URL bridge accepts only exact eleven and twelve; strict requires its packaged history', async t => {
  const eleven = await historicalTeamRuntime(t, false, 11);
  const mode = extraUrlsTransition.mode;
  const values = { ...setupInput().runtime, VERCEL: '1', VERCEL_ENV: 'production', APP_SCHEMA_MODE: mode,
    APP_ACCOUNT_PROVISIONING_MODE: 'hosted-v1', APP_ACCOUNT_PROVISIONING_KEY: 'sb_secret_extra_fixture' };
  const bound = { ...values, APP_ACTIVATION_CONFIG_DIGEST: runtimeConfigDigest(values) };
  assert.equal(eleven.parseConfig(bound).schemaMode, mode);
  assert.throws(() => parseConfig(bound), /exact eleven-entry/);
  const before = migrationManifest.slice(0, 11), names = migrationManifest.map(row => row.name);
  assertProvisioningManifest(migrationManifest);
  assert.equal(eleven.readyHistory(before, eleven.names, mode), true);
  assert.equal(eleven.readyHistory(migrationManifest, eleven.names, mode), true);
  assert.equal(eleven.readyHistory(migrationManifest, eleven.names, 'strict'), false);
  assert.equal(readyHistory(before, names, 'strict'), false);
  assert.equal(readyHistory(migrationManifest, names, 'strict'), true);
  assert.equal(eleven.readyHistory(migrationManifest, names, mode), false);
  for (const invalid of [before.slice(0, 9), before.slice(0, 10), [...before, before[10]!],
    [...migrationManifest, extraUrlsTransition.migration], [...before, { name: 'unknown' }]]) {
    assert.equal(eleven.readyHistory(invalid, eleven.names, mode), false);
  }
  const drift = [...before, { ...extraUrlsTransition.migration, sha256: 'f'.repeat(64) }];
  assert.throws(() => assertAppManifest(drift));
  assert.throws(() => assertProvisioningManifest(drift));
});

test('catalog readiness requires complete nondelegable ACLs and denies new writes on immutable records', () => {
  const seed = 'bp_seed_123';
  for (const version of [9, 11, 12] as const) {
    const rows = [...expectedGrants(version, seed)].map(value => {
      const [role, object, privilege_type, col] = JSON.parse(value);
      return { seed, role, object, privilege_type, col, is_grantable: false };
    });
    assert.equal(rows.length, version === 9 ? 309 : version === 11 ? 375 : 378);
    assert.equal(exactApplicationGrants(rows, version), true);
    assert.equal(exactApplicationGrants(rows, version === 11 ? 12 : 11), false);
    assert.equal(exactApplicationGrants(rows.slice(1), version), false);
    assert.equal(exactApplicationGrants([{ ...rows[0]!, is_grantable: true }, ...rows.slice(1)], version), false);
    for (const [object, privilege_type, col] of [['supplier_groups', 'UPDATE', 'catalog_revision'],
      ['designs', 'UPDATE', 'catalog_id'], ['product_types', 'DELETE', ''], ['supplier_outputs', 'UPDATE', 'bytes']]) {
      assert.equal(exactApplicationGrants([...rows, { seed, role: 'app_runtime', object, privilege_type, col, is_grantable: false }], version), false);
    }
  }
});

test('current strict nine provisioning requires exact registered authority without reviving historical bridges', () => {
  const nine = migrationManifest.slice(0, 9);
  assertProvisioningManifest(nine);
  const historical=nine.slice(0,5), names=nine.map(row=>row.name);
  assertProvisioningManifest(historical);
  for(const manifest of [historical.slice(0,4),[...historical,historical[4]!],
    [...historical,{name:'1796860800000-invalid',sha256:'invalid'}],
    migrationManifest.map((row,index)=>index===4?{...row,sha256:'f'.repeat(64)}:row),
    [...historical,{name:'invalid',sha256:'f'.repeat(64)}],
    [...migrationManifest,{name:'1796860800001-extra',sha256:'f'.repeat(64)}]])assert.throws(()=>assertProvisioningManifest(manifest));
  assert.throws(()=>parseConfig({...appLocal,APP_SCHEMA_MODE:'team-schema-bridge'}));
  assert.equal(readyHistory(nine,names,'strict'),true);
  assert.equal(readyHistory(historical,names,'strict'),false);
  assert.equal(readyHistory([...nine,{name:'1796860800001-unknown'}],names,'strict'),false);
  assert.equal(readyHistory([...nine].reverse(),names,'strict'),false);
  assert.equal(readyHistory(historical,historical.map(row=>row.name),'team-schema-bridge'),false);
  assert.equal(readyHistory(migrationManifest,names,fulfillmentTransition.mode),false);
  assert.equal(readyHistory(historical,historical.map(row=>row.name),fulfillmentTransition.mode),false);
});

test('owned fixture profiles reject cross-lane ports and normal-session timeboxing', () => {
  const selected = fixtureProfile({ APP_SESSION_E2E_PROFILE: 'activation001' });
  assert.equal(selected.authPort, 55541);
  assert.equal(selected.webPort, 55544);
  for (const env of [
    { APP_SESSION_E2E_PROFILE: 'unknown' },
    { APP_SESSION_E2E_PROFILE: 'activation001', F005_AUTH_PORT: '55441' },
    { APP_SESSION_E2E_PROFILE: 'activation001', F005_WEB_PORT: '3000' },
    { APP_SESSION_E2E_PROFILE: '006', F001_AUTH_TIMEBOX: 'true' },
    { APP_SESSION_E2E_PROFILE: 'activation001', F001_AUTH_TIMEBOX: '30' },
  ]) assert.throws(() => fixtureProfile(env));
  assert.equal(fixtureProfile({ APP_SESSION_E2E_PROFILE: 'activation001', F001_AUTH_TIMEBOX: 'true' }).timebox, true);
  const owned011 = { APP_SESSION_E2E_PROFILE: '011', F011_RUN_NONCE: 'a'.repeat(32),
    F005_DB_PORT: '51001', F005_AUTH_PORT: '51002', F005_MAIL_PORT: '51003', F005_API_PORT: '51004' };
  assert.notEqual(fixtureProfile(owned011).project, fixtureProfile({ ...owned011, F011_RUN_NONCE: 'b'.repeat(32) }).project);
  for (const changes of [{ F011_RUN_NONCE: undefined }, { F005_AUTH_PORT: '55441' },
    { F005_AUTH_PORT: owned011.F005_DB_PORT }, { F005_API_PORT: '55644' }, { F005_DB_PORT: '65536' },
    { F005_WEB_PORT: '3000' }, { F001_AUTH_TIMEBOX: 'true' }, { APP_SESSION_E2E_PROFILE: '006' }]) {
    assert.throws(() => fixtureProfile({ ...owned011, ...changes }));
  }
  const owned007 = { APP_SESSION_E2E_PROFILE: '007', F007_RUN_NONCE: 'c'.repeat(32),
    F005_DB_PORT: '52001', F005_AUTH_PORT: '52002', F005_MAIL_PORT: '52003', F005_API_PORT: '52004', F005_WEB_PORT: '52005' };
  assert.notEqual(fixtureProfile(owned007).project, fixtureProfile({ ...owned007, F007_RUN_NONCE: 'd'.repeat(32) }).project);
  for (const changes of [{ F007_RUN_NONCE: undefined }, { F005_AUTH_PORT: '55441' },
    { F005_WEB_PORT: '55644' }, { F005_WEB_PORT: owned007.F005_DB_PORT }, { F001_AUTH_TIMEBOX: 'true' }]) {
    assert.throws(() => fixtureProfile({ ...owned007, ...changes }));
  }
});

test('runtime attestation rejects changed private configuration and unprotected disclosure', () => {
  const values = { ...appLocal, APP_SCHEMA_MODE: 'strict' };
  const digest = runtimeConfigDigest(values);
  const bound = { ...values, APP_ACTIVATION_CONFIG_DIGEST: digest };
  assert.equal(parseConfig(bound).activationConfigDigest, digest);
  assert.equal(runtimeConfigDigest({ ...values, VERCEL_REGION: 'icn1', PORT: '4199' }), digest);
  for (const changes of [
    { DATABASE_URL: valid.DATABASE_URL.replace('secret%40value', 'changed-secret-canary') },
    { PREVIEW_ACCESS_KEY: 'b'.repeat(64) }, { BROWSER_ORIGIN: 'http://127.0.0.1:55544' },
    { APP_AUTH_API_KEY: 'unexpected-public-key' }, { APP_AUTH_ADMIN_KEY: 'private-admin-canary' },
    { APP_ACCOUNT_PROVISIONING_KEY: 'private-admin-canary' },
    { APP_ACTIVATION_CONFIG_DIGEST: 'not-a-digest' },
  ]) assert.throws(() => parseConfig({ ...bound, ...changes }), error => {
    assert.ok(error instanceof ConfigurationError);
    assert.doesNotMatch(error.message, /changed-secret-canary|private-admin-canary|unexpected-public-key/);
    return true;
  });
  assert.throws(() => parseConfig({ ...valid, APP_ACTIVATION_CONFIG_DIGEST: runtimeConfigDigest(valid) }),
    ConfigurationError);
});

const setupRuntime = () => ({
  ...hosted, VERCEL: undefined, PORT: undefined, APP_SCHEMA_MODE: 'strict', APP_FOUNDATION_ENABLED: 'true',
  SUPABASE_DATABASE_USER: `app_runtime.${hosted.SUPABASE_PROJECT_REF}`,
  DATABASE_URL: hosted.DATABASE_URL.replace('postgres.eotmpaliqcxxcotrcols:', 'app_runtime.eotmpaliqcxxcotrcols:'),
  APP_WORKSPACE_ID: '11111111-1111-4111-8111-111111111111',
  APP_AUTH_URL: `https://${hosted.SUPABASE_PROJECT_REF}.supabase.co/auth/v1`,
  APP_AUTH_API_KEY: 'sb_publishable_synthetic', APP_EMAIL_ENABLED: 'false',
  APP_RETENTION_POLICY_ID: 'synthetic-explicit-retention',
  ETSY_ENABLED: 'false', ETSY_CLIENT_ID: 'fixture_app', ETSY_SHARED_SECRET: 'secret_canary',
  ETSY_CALLBACK_URL: 'https://api.fizzyglobalco.com/integrations/etsy/callback',
  ETSY_RETURN_ORIGIN: 'https://return.example', ETSY_INVITATION_ORIGIN: 'https://invite.example',
  ETSY_INVITATION_TTL_SECONDS: '600', ETSY_RETENTION_SECONDS: '900',
  ETSY_TOKEN_ACTIVE_KEY_ID: 'fixture', ETSY_TOKEN_KEYRING: JSON.stringify({ fixture: Buffer.alloc(32, 9).toString('base64url') }),
});
function setupInput() {
  return { backupPolicy: 'synthetic-backup-policy', runtime: Object.fromEntries(
    Object.entries(setupRuntime()).filter(([, value]) => value !== undefined)) };
}

test('hosted Team authority binds the raw secret and explicit strict-current production opt-in', () => {
  const runtime = setupInput().runtime, legacy = runtimeConfigDigest(runtime);
  const values = { ...runtime, VERCEL: '1', VERCEL_ENV: 'production',
    APP_ACCOUNT_PROVISIONING_MODE: 'hosted-v1', APP_ACCOUNT_PROVISIONING_KEY: 'sb_secret_provisioning_canary' };
  const digest = runtimeConfigDigest(values), bound = { ...values, APP_ACTIVATION_CONFIG_DIGEST: digest };
  const config = parseConfig(bound);
  assert.equal(config.accountProvisioning, 'hosted-v1');
  assert.equal(config.appFoundation?.provisioningKey, values.APP_ACCOUNT_PROVISIONING_KEY);
  assert.equal(config.appFoundation?.adminKey, undefined);
  assert.equal(config.appFoundation?.emailEnabled, false);
  assert.notEqual(digest, legacy);
  assert.notEqual(runtimeConfigDigest({ ...values, APP_ACCOUNT_PROVISIONING_KEY: 'sb_secret_changed_canary' }), digest);
  assert.equal(parseConfig({ ...runtime, VERCEL: '1', APP_ACTIVATION_CONFIG_DIGEST: legacy }).accountProvisioning, undefined);
  for (const changes of [
    { APP_ACCOUNT_PROVISIONING_MODE: undefined }, { APP_ACCOUNT_PROVISIONING_MODE: '' },
    { APP_ACCOUNT_PROVISIONING_MODE: 'false' }, { APP_ACCOUNT_PROVISIONING_MODE: 'hosted-v2' },
    { APP_ACCOUNT_PROVISIONING_KEY: undefined }, { APP_ACCOUNT_PROVISIONING_KEY: '' },
    { APP_ACCOUNT_PROVISIONING_KEY: 'sb_publishable_public_canary' }, { APP_ACCOUNT_PROVISIONING_KEY: 'legacy.jwt.canary' },
    { APP_ACCOUNT_PROVISIONING_KEY: 'sb_secret_invalid canary' }, { APP_ACCOUNT_PROVISIONING_KEY: 'sb_secret_' },
    { APP_ACCOUNT_PROVISIONING_KEY: 'sb_secret_changed_canary' },
    { APP_ACTIVATION_CONFIG_DIGEST: undefined }, { APP_ACTIVATION_CONFIG_DIGEST: legacy },
    { APP_ACTIVATION_CONFIG_DIGEST: 'malformed' }, { VERCEL_ENV: undefined }, { VERCEL_ENV: 'preview' },
    { API_RUNTIME: 'local' }, { APP_SCHEMA_MODE: 'team-schema-bridge' }, { APP_SCHEMA_MODE: 'activation-bridge' },
    { APP_FOUNDATION_ENABLED: 'false' }, { APP_EMAIL_ENABLED: 'true' },
    { APP_AUTH_ADMIN_KEY: 'sb_secret_invitation_canary' }, { APP_OPERATOR_AUTH_KEY: 'sb_secret_operator_canary' },
  ]) assert.throws(() => parseConfig({ ...bound, ...changes }), error => {
    assert.ok(error instanceof ConfigurationError);
    assert.doesNotMatch(error.message, /canary|sb_secret_|sb_publishable_|legacy\.jwt/);
    return true;
  });
  assert.throws(() => parseConfig({ ...runtime, VERCEL: '1',
    APP_ACCOUNT_PROVISIONING_KEY: values.APP_ACCOUNT_PROVISIONING_KEY }), ConfigurationError);
  assert.throws(() => parseConfig({ ...appLocal, APP_ACCOUNT_PROVISIONING_MODE: 'hosted-v1' }), ConfigurationError);
});
for (const transition of [bpReaderTransition, supplier79Transition]) test(`${transition.mode} requires attested hosted-v1 on seven`, async t => {
  const values = { ...setupInput().runtime, VERCEL: '1', VERCEL_ENV: 'production',
    APP_SCHEMA_MODE: transition.mode, APP_ACCOUNT_PROVISIONING_MODE: 'hosted-v1',
    APP_ACCOUNT_PROVISIONING_KEY: 'sb_secret_reader_canary' };
  const bound = { ...values, APP_ACTIVATION_CONFIG_DIGEST: runtimeConfigDigest(values) };
  const seven = await historicalTeamRuntime(t, false, 7);
  assert.equal(seven.parseConfig(bound).schemaMode, transition.mode);
  assert.throws(() => parseConfig(bound), /exact seven-entry/);
  const six = await historicalTeamRuntime(t, false, 6);
  assert.throws(() => six.parseConfig(bound), /exact seven-entry/);
  for (const patch of [{ APP_SCHEMA_MODE: 'strict' }, { APP_ACCOUNT_PROVISIONING_MODE: undefined },
    { APP_ACCOUNT_PROVISIONING_KEY: undefined }, { APP_ACTIVATION_CONFIG_DIGEST: undefined },
    { VERCEL_ENV: 'preview' }, { API_RUNTIME: 'local' }, { APP_FOUNDATION_ENABLED: 'false' }]) {
    assert.throws(() => seven.parseConfig({ ...bound, ...patch }));
  }
  const strict = { ...values, APP_SCHEMA_MODE: 'strict' };
  assert.equal(parseConfig({ ...strict, APP_ACTIVATION_CONFIG_DIGEST: runtimeConfigDigest(strict) }).schemaMode, 'strict');
  const eight = migrationManifest.slice(0, 8);
  assert.throws(() => assertProvisioningManifest(eight));
  assert.throws(() => assertProvisioningManifest([...eight.slice(0,7), { ...bpReaderTransition.migration, sha256: '0'.repeat(64) }]));
  assert.equal(readyHistory(eight, eight.map(row => row.name), transition.mode), false);
});

test('supplier bridge requires exact packaged six, production provisioning and a distinct configuration commitment', async t => {
  const values = { ...setupInput().runtime, VERCEL: '1', VERCEL_ENV: 'production',
    APP_SCHEMA_MODE: supplierTransition.mode, APP_ACCOUNT_PROVISIONING_MODE: 'hosted-v1',
    APP_ACCOUNT_PROVISIONING_KEY: 'sb_secret_supplier_canary' };
  const bound = { ...values, APP_ACTIVATION_CONFIG_DIGEST: runtimeConfigDigest(values) };
  assert.throws(() => parseConfig(bound), /exact six-entry/);
  const six = await historicalTeamRuntime(t, false, 6);
  assert.equal(six.parseConfig(bound).schemaMode, supplierTransition.mode);
  const historical = await historicalTeamRuntime(t);
  assert.throws(() => historical.parseConfig(bound), /exact six-entry/);
  for (const patch of [{ APP_SCHEMA_MODE: 'strict' }, { APP_ACCOUNT_PROVISIONING_MODE: undefined },
    { APP_ACCOUNT_PROVISIONING_KEY: undefined }, { APP_ACCOUNT_PROVISIONING_KEY: 'sb_secret_other' },
    { APP_ACTIVATION_CONFIG_DIGEST: undefined }, { VERCEL_ENV: 'preview' }, { API_RUNTIME: 'local' },
    { APP_FOUNDATION_ENABLED: 'false' }, { APP_AUTH_ADMIN_KEY: 'sb_secret_other' }]) {
    assert.throws(() => six.parseConfig({ ...bound, ...patch }));
  }
  const strict = { ...values, APP_SCHEMA_MODE: 'strict' };
  const config = parseConfig({ ...strict, APP_ACTIVATION_CONFIG_DIGEST: runtimeConfigDigest(strict) });
  assert.equal(config.accountProvisioning, 'hosted-v1');
  assert.equal(config.schemaMode, 'strict');
  assert.throws(() => parseConfig({ ...bound, APP_SCHEMA_MODE: 'strict' }));
  const names = migrationManifest.map(row => row.name);
  assert.equal(readyHistory(migrationManifest, names, supplierTransition.mode), false);
  assert.equal(readyHistory(migrationManifest.slice(0,6), names, 'strict'), false);
  assert.throws(() => assertProvisioningManifest([...migrationManifest.slice(0,6),
    { ...supplierTransition.migration, sha256: 'f'.repeat(64) }]));
});

test('fulfillment bridge preserves raw-key production authority and admits only the registered history pair', async t => {
  const currentParseConfig = parseConfig;
  const { parseConfig: parseHistorical, ConfigurationError: HistoricalConfigurationError, readyHistory: historicalReadyHistory, names: five } = await historicalTeamRuntime(t);
  const values = { ...setupInput().runtime, VERCEL: '1', VERCEL_ENV: 'production',
    APP_SCHEMA_MODE: fulfillmentTransition.mode, APP_ACCOUNT_PROVISIONING_MODE: 'hosted-v1',
    APP_ACCOUNT_PROVISIONING_KEY: 'sb_secret_fulfillment_canary' };
  const digest = runtimeConfigDigest(values), bound = { ...values, APP_ACTIVATION_CONFIG_DIGEST: digest };
  assert.throws(() => currentParseConfig(bound), /exact five-entry/);
  const config = parseHistorical(bound);
  const six = [...five, fulfillmentTransition.migration.name], rows = (names: readonly string[]) => names.map(name => ({ name }));
  assert.equal(config.accountProvisioning, 'hosted-v1');
  assert.equal(config.appFoundation?.provisioningKey, values.APP_ACCOUNT_PROVISIONING_KEY);
  assert.equal(config.appFoundation?.adminKey, undefined);
  for (const history of [five, six]) assert.equal(historicalReadyHistory(rows(history), five, config.schemaMode), true);
  for (const history of [[], five.slice(0, 4), [...five, '1796860800000-unapproved'],
    [...six, '1796860800001-extra'], [...five, five[4]!], [five[1]!, five[0]!, ...six.slice(2)]]) {
    assert.equal(historicalReadyHistory(rows(history), five, config.schemaMode), false);
  }
  assert.equal(historicalReadyHistory(rows(six), six, config.schemaMode), false);
  assert.equal(historicalReadyHistory(rows(six), five, 'strict'), false);
  assert.equal(historicalReadyHistory(rows(six), five, 'team-schema-bridge'), false);
  for (const changes of [{ APP_ACCOUNT_PROVISIONING_MODE: undefined }, { APP_ACCOUNT_PROVISIONING_KEY: undefined },
    { APP_ACCOUNT_PROVISIONING_KEY: 'sb_secret_changed_canary' }, { APP_SCHEMA_MODE: 'strict' },
    { APP_FOUNDATION_ENABLED: 'false' }, { API_RUNTIME: 'local' }, { VERCEL_ENV: 'preview' },
    { APP_ACTIVATION_CONFIG_DIGEST: undefined }, { PREVIEW_ACCESS_KEY: undefined }, { APP_EMAIL_ENABLED: 'true' },
    { APP_AUTH_ADMIN_KEY: 'sb_secret_invitation_canary' }]) {
    assert.throws(() => parseHistorical({ ...bound, ...changes }), HistoricalConfigurationError);
  }
  const target = migrationManifest;
  assertProvisioningManifest(target);
  for (const changed of [[...target, { name: '1796860800001-extra', sha256: 'a'.repeat(64) }],
    [...migrationManifest.slice(0, 5), { ...fulfillmentTransition.migration, sha256: 'b'.repeat(64) }],
    [...migrationManifest.slice(0, 4), fulfillmentTransition.migration, migrationManifest[4]!]]) {
    assert.throws(() => assertProvisioningManifest(changed));
  }
});



test('Team offline preparation validates actual input without authority injection or credential fallback', () => {
  const input = { runtime: setupInput().runtime, provisioningKey: 'sb_secret_provisioning_canary' };
  const original = JSON.stringify(input), prepared = prepareTeamProvisioningConfiguration(input);
  assert.equal(JSON.stringify(input), original);
  assert.equal(prepared.state, 'OWNER_INPUT_PENDING');
  assert.equal(prepared.runtime.APP_ACCOUNT_PROVISIONING_KEY, input.provisioningKey);
  assert.equal(prepared.release.BE_ACCOUNT_PROVISIONING_MODE, 'hosted-v1');
  assert.equal(prepared.release.BE_DELIVERY_CONFIG_SHA256, runtimeConfigDigest(prepared.runtime));
  assert.equal(parseConfig({ ...prepared.runtime, VERCEL: '1', VERCEL_ENV: 'production' }).accountProvisioning, 'hosted-v1');
  assert.equal(JSON.stringify(prepared.release).includes(input.provisioningKey), false);
  for (const value of [
    { runtime: input.runtime }, { ...input, provisioningKey: 'sb_publishable_public_canary' },
    { ...input, runtime: { ...input.runtime, APP_AUTH_ADMIN_KEY: 'sb_secret_invitation_canary' } },
    { ...input, runtime: { ...input.runtime, APP_ACTIVATION_CONFIG_DIGEST: '0'.repeat(64) } },
    { ...input, runtime: { ...input.runtime, APP_EMAIL_ENABLED: 'true' } },
    { ...input, runtime: { ...input.runtime, APP_SCHEMA_MODE: 'team-schema-bridge' } },
    { ...input, runtime: { ...input.runtime, VERCEL_TOKEN: 'private_canary' } },
  ]) assert.throws(() => prepareTeamProvisioningConfiguration(value), error => {
    assert.ok(error instanceof TeamProvisioningSetupError);
    assert.doesNotMatch(error.stack ?? '', /canary/); return true;
  });
});

test('Team preparation writes a new private output and never overwrites an original', async t => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'team-setup-')));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'prepared.json'), input = { runtime: setupInput().runtime, provisioningKey: 'sb_secret_owned_fixture' };
  saveTeamProvisioningConfiguration(input, path);
  const bytes = await readFile(path);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(bytes.toString()), prepareTeamProvisioningConfiguration(input));
  assert.throws(() => saveTeamProvisioningConfiguration({ ...input, provisioningKey: 'sb_secret_other_fixture' }, path), TeamProvisioningSetupError);
  assert.deepEqual(await readFile(path), bytes);
  const noninteractive = spawnSync(process.execPath, [new URL('../scripts/team-provisioning-setup.js', import.meta.url).pathname,
    'prepare', join(directory, 'not-created.json')], { env: {}, encoding: 'utf8' });
  assert.equal(noninteractive.status, 1);
  assert.doesNotMatch(noninteractive.stdout + noninteractive.stderr, /sb_secret_|canary| at /);
  await assert.rejects(stat(join(directory, 'not-created.json')));
});
test('Etsy setup binds every explicit field while preserving absent-key legacy digest', () => {
  const legacy = Object.fromEntries([...activationBaseKeys, ...activationAppKeys].sort()
    .flatMap(key => hosted[key as keyof typeof hosted] === undefined ? [] : [[key, hosted[key as keyof typeof hosted]]]));
  assert.equal(runtimeConfigDigest(hosted), createHash('sha256').update(JSON.stringify(legacy)).digest('hex'));
  const input = setupInput(), output = prepareEtsyConfiguration(input);
  assert.equal(output.runtime.ETSY_ENABLED, 'false');
  assert.equal(output.runtimeDigest, runtimeConfigDigest(input.runtime));
  assert.notEqual(output.runtimeDigest, output.enabledValidationDigest);
  for (const field of etsyRuntimeKeys) {
    assert.notEqual(runtimeConfigDigest({ ...input.runtime, [field]: 'changed' }), output.runtimeDigest, field);
    const missing = { ...input.runtime }; delete missing[field];
    assert.throws(() => prepareEtsyConfiguration({ ...input, runtime: missing }), /setup input/);
  }
  for (const runtime of [
    { ...input.runtime, ETSY_TOKEN_KEYRING: 'secret_canary' },
    { ...input.runtime, APP_ACTIVATION_CONFIG_DIGEST: 'a'.repeat(64) },
    { ...input.runtime, VERCEL_TOKEN: 'secret_canary' },
    { ...input.runtime, APP_SCHEMA_MODE: 'activation-bridge' },
    { ...input.runtime, ETSY_INVITATION_TTL_SECONDS: '299' },
  ]) assert.throws(() => prepareEtsyConfiguration({ ...input, runtime }), error => {
    assert.doesNotMatch(String(error), /secret_canary/); return true;
  });
});
test('Etsy setup outputs are durable private no-clobber files and reject symlink paths', async t => {
  const directory = await mkdtemp(join(await import('node:fs/promises').then(fs => fs.realpath(tmpdir())), 'esty-setup-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const output = join(directory, 'prepared.json');
  saveEtsyConfiguration(setupInput(), output);
  assert.equal((await stat(output)).mode & 0o777, 0o600);
  assert.equal(JSON.parse(await readFile(output, 'utf8')).runtime.ETSY_ENABLED, 'false');
  const before = await readFile(output);
  assert.throws(() => saveEtsyConfiguration(setupInput(), output));
  assert.deepEqual(await readFile(output), before);
  const alias = join(directory, 'alias'); await symlink(directory, alias);
  assert.throws(() => saveEtsyConfiguration(setupInput(), join(alias, 'unsafe.json')));
  const key = Buffer.alloc(32, 7), keyOutput = join(directory, 'key.json');
  saveEtsyKeyring(key, 'fixture', 'fixture-backup', keyOutput);
  assert.deepEqual(key, Buffer.alloc(32));
  assert.equal(JSON.parse(await readFile(keyOutput, 'utf8')).keyring.fixture, Buffer.alloc(32, 7).toString('base64url'));
  assert.equal((await stat(keyOutput)).mode & 0o777, 0o600);
  const result = spawnSync(process.execPath, [new URL('../scripts/etsy-setup.js', import.meta.url).pathname],
    { env: {}, encoding: 'utf8', timeout: 5000 });
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stdout + result.stderr, /secret_canary|fixture_app|postgresql:| at /);
});
