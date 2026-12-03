import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { AppRoleError, inspectAppRoles, inspectPrivateSchemaExposure, observePrivateSchemaExposure } from '../scripts/app-roles.js';
import type { AppRoleInputs } from '../scripts/app-roles.js';
import { readBridgeHistory } from '../scripts/bridge-history.js';
import approvedTarget from '../config/hosted-target.example.json' with { type: 'json' };

test('Task D1 schema exposure reports bounded safe categories without relaxing the existing contract', async t => {
  const config = { authUrl: `https://${approvedTarget.SUPABASE_PROJECT_REF}.supabase.co/auth/v1`, apiKey: 'synthetic-private-key' };
  for (const scenario of [
    { name: 'denied', status: 406, body: '{"code":"PGRST106","message":"private-body"}', category: 'passed' },
    { name: 'exposed', status: 200, body: 'private-body', category: 'schema-exposure' },
    { name: 'unauthorized', status: 401, body: 'private-body', category: 'http-status' },
    { name: 'invalid-json', status: 406, body: 'private-body', category: 'json' },
    { name: 'wrong-code', status: 406, body: '{"code":"private-body"}', category: 'pgrst106' },
    { name: 'array', status: 406, body: '[{"code":"PGRST106"}]', category: 'pgrst106' },
    { name: 'oversized', status: 406, body: 'x'.repeat(16385), category: 'transport' },
    { name: 'redirect', status: 406, body: '{"code":"PGRST106"}', category: 'http-status' },
    { name: 'transport', status: null, body: '', category: 'transport' },
    { name: 'cancelled', status: null, body: '', category: 'transport' },
    { name: 'target', status: null, body: '', category: 'target' },
  ]) await t.test(scenario.name, async () => {
    let requests = 0;
    const abort = new AbortController();
    if (scenario.name === 'cancelled') abort.abort('private-abort');
    const selected = scenario.name === 'target' ? { ...config, authUrl: 'https://forbidden.invalid/auth/v1' } : config;
    const transport: typeof fetch = async (url, init) => {
      requests++;
      assert.equal(String(url), `https://${approvedTarget.SUPABASE_PROJECT_REF}.supabase.co/rest/v1/profiles?select=user_id&limit=0`);
      assert.equal(init?.method, 'GET'); assert.equal(init?.redirect, 'error'); assert.equal(init?.body, undefined);
      assert.deepEqual(init?.headers, { apikey: config.apiKey, 'Accept-Profile': 'app_private', Accept: 'application/json' });
      assert.ok(init?.signal);
      if (scenario.name === 'transport') throw new Error('private-transport');
      const response = new Response(scenario.body, { status: scenario.status! });
      if (scenario.name === 'redirect') Object.defineProperty(response, 'redirected', { value: true });
      return response;
    };
    const result = await observePrivateSchemaExposure(selected, abort.signal, transport);
    assert.deepEqual(result, { category: scenario.category, httpStatus: scenario.status,
      requests: ['target', 'cancelled'].includes(scenario.name) ? 0 : 1 });
    assert.equal(requests, result.requests); assert.doesNotMatch(JSON.stringify(result), /private|forbidden|https:|apikey|message/);
    if (scenario.category === 'passed') await inspectPrivateSchemaExposure(selected, abort.signal, transport);
    else await assert.rejects(inspectPrivateSchemaExposure(selected, abort.signal, transport),
      (error: unknown) => error instanceof AppRoleError && error.databaseOutcome === 'not_started');
  });
});

test('PostgreSQL17 role ACL reachability preserves private policies and sequence controls', {
  skip: !process.env.ROLE_REACHABILITY_POSTGRES_BIN, timeout: 60000,
}, async t => {
  const bin = process.env.ROLE_REACHABILITY_POSTGRES_BIN!;
  // A private short Unix-socket path avoids TCP listeners and every shared fixture.
  const root = mkdtempSync(join(realpathSync('/tmp'), 'esty-role-reachability-'));
  const data = join(root, 'data');
  const env = { PATH: '/usr/bin:/bin', HOME: root, TMPDIR: root, LC_ALL: 'C' };
  let started = false;
  let admin: Client | undefined, runtime: Client | undefined;
  const command = (name: string, args: string[]) => {
    const result = spawnSync(join(bin, name), args, { env, encoding: 'utf8', timeout: 15000 });
    assert.equal(result.status, 0, `Owned PostgreSQL ${name} operation failed; output withheld.`);
    return result.stdout;
  };
  t.after(async () => {
    try { await runtime?.end(); } finally {
      try { await admin?.end(); } finally {
        if (started) command('pg_ctl', ['-D', data, '-w', '-t', '10', '-m', 'fast', 'stop']);
        rmSync(root, { recursive: true, force: true });
      }
    }
  });
  assert.match(command('postgres', ['--version']), /^postgres \(PostgreSQL\) 17\./);
  command('initdb', ['-D', data, '--username=fixture', '--auth=trust', '--no-locale', '--encoding=UTF8', '--no-sync']);
  command('pg_ctl', ['-D', data, '-l', join(root, 'server.log'), '-w', '-t', '10',
    '-o', `-c listen_addresses='' -c unix_socket_directories=${root} -p 55432`, 'start']);
  started = true;
  const config = { host: root, port: 55432, database: 'postgres', user: 'fixture',
    connectionTimeoutMillis: 1000, statement_timeout: 3000, query_timeout: 5000 };
  admin = new Client(config); await admin.connect();
  assert.deepEqual((await admin.query("SELECT current_setting('listen_addresses') AS listeners")).rows, [{ listeners: '' }]);
  await admin.query(`CREATE ROLE app_runtime LOGIN NOINHERIT;
    CREATE ROLE app_operator LOGIN NOINHERIT;
    CREATE SCHEMA reachability_fixture;
    CREATE TABLE reachability_fixture.sample(value integer);
    CREATE SEQUENCE reachability_fixture.counter;
    CREATE FUNCTION reachability_fixture.definer() RETURNS integer LANGUAGE sql SECURITY DEFINER AS 'SELECT 1';
    REVOKE EXECUTE ON FUNCTION reachability_fixture.definer() FROM PUBLIC`);
  const inputs: AppRoleInputs = { authority: config, runtime: { ...config, user: 'app_runtime' },
    operator: { ...config, user: 'app_operator' }, approvalId: '00000000-0000-4000-8000-000000000000', target: 'local' };
  runtime = new Client(inputs.runtime); await runtime.connect();
  const inspect = (target = false) => inspectAppRoles(inputs, target, AbortSignal.timeout(10000));
  const rejected = (target = false) => assert.rejects(inspect(target), AppRoleError);
  const schemaAccess = async (expected: boolean) => assert.equal((await admin!.query(
    "SELECT has_schema_privilege('app_runtime','reachability_fixture','USAGE') AS allowed")).rows[0].allowed, expected);
  const denied = (sql: string) => assert.rejects(runtime!.query(sql), (error: { code?: string }) => error.code === '42501');

  for (const [kind, grant, revoke, sql] of [
    ['table', 'GRANT SELECT ON reachability_fixture.sample TO PUBLIC',
      'REVOKE SELECT ON reachability_fixture.sample FROM PUBLIC', 'SELECT value FROM reachability_fixture.sample'],
    ['column', 'GRANT SELECT(value) ON reachability_fixture.sample TO PUBLIC',
      'REVOKE SELECT(value) ON reachability_fixture.sample FROM PUBLIC', 'SELECT value FROM reachability_fixture.sample'],
    ['function', 'GRANT EXECUTE ON FUNCTION reachability_fixture.definer() TO PUBLIC',
      'REVOKE EXECUTE ON FUNCTION reachability_fixture.definer() FROM PUBLIC', 'SELECT reachability_fixture.definer()'],
  ]) await t.test(`${kind}: inaccessible PUBLIC grant passes; either role-specific USAGE rejects`, async () => {
    await admin!.query(grant!);
    try {
      await schemaAccess(false); await denied(sql!); await inspect();
      for (const role of ['app_runtime', 'app_operator']) {
        await admin!.query(`GRANT USAGE ON SCHEMA reachability_fixture TO ${role}`);
        try { await rejected(); }
        finally { await admin!.query(`REVOKE USAGE ON SCHEMA reachability_fixture FROM ${role}`); }
      }
    } finally { await admin!.query(revoke!); }
  });
  await t.test('inherited schema and forbidden object authority still rejects', async () => {
    await admin!.query(`CREATE ROLE reachability_parent;
      GRANT USAGE ON SCHEMA reachability_fixture TO reachability_parent;
      GRANT SELECT ON reachability_fixture.sample TO reachability_parent;
      GRANT reachability_parent TO app_runtime WITH INHERIT TRUE`);
    try {
      await schemaAccess(true);
      assert.equal((await admin!.query("SELECT has_table_privilege('app_runtime','reachability_fixture.sample','SELECT') AS allowed")).rows[0].allowed, true);
      await rejected();
    } finally {
      await admin!.query('REVOKE reachability_parent FROM app_runtime; DROP OWNED BY reachability_parent; DROP ROLE reachability_parent');
    }
  });
  await t.test('sequence OID operations remain reachable without schema USAGE', async () => {
    const oid = (await admin!.query("SELECT 'reachability_fixture.counter'::regclass::oid AS oid")).rows[0].oid;
    for (const [privilege, sql, expected] of [
      ['USAGE', 'SELECT nextval($1::regclass) AS value', '1'],
      ['SELECT', 'SELECT currval($1::regclass) AS value', '1'],
      ['UPDATE', 'SELECT setval($1::regclass,7) AS value', '7'],
    ]) {
      await admin!.query(`GRANT ${privilege} ON SEQUENCE reachability_fixture.counter TO PUBLIC`);
      try {
        await schemaAccess(false);
        assert.equal((await runtime!.query(sql!, [oid])).rows[0].value, expected);
        await rejected();
      } finally { await admin!.query(`REVOKE ${privilege} ON SEQUENCE reachability_fixture.counter FROM PUBLIC`); }
    }
  });
  for (const object of ['TABLE reachability_fixture.sample', 'FUNCTION reachability_fixture.definer()']) {
    await t.test(`${object}: ownership rejects even without schema USAGE`, async () => {
      await admin!.query(`ALTER ${object} OWNER TO app_runtime`);
      try { await schemaAccess(false); await rejected(); }
      finally { await admin!.query(`ALTER ${object} OWNER TO fixture`); }
    });
  }

  await admin.query(`CREATE TABLE public.foundation_migrations(id integer,name text);
    GRANT SELECT ON public.foundation_migrations TO app_runtime;
    CREATE SCHEMA app_private;
    GRANT USAGE ON SCHEMA app_private TO app_runtime,app_operator;
    CREATE TABLE app_private.profiles(display_name text,revision integer,updated_at timestamptz);
    CREATE TABLE app_private.workspaces(display_name text,revision integer,updated_at timestamptz);
    CREATE TABLE app_private.memberships(role_code text,status text,revision integer,updated_at timestamptz,disabled_at timestamptz);
    CREATE TABLE app_private.invitations(status text,delivery_state text,revision integer,accepted_at timestamptz,
      accepted_by_user_id uuid,revoked_at timestamptz,superseded_by_id uuid);
    CREATE TABLE app_private.audit_events(id uuid);
    GRANT SELECT ON ALL TABLES IN SCHEMA app_private TO app_runtime,app_operator;
    GRANT INSERT ON app_private.profiles,app_private.memberships,app_private.invitations,app_private.audit_events TO app_runtime;
    GRANT INSERT ON app_private.profiles,app_private.workspaces,app_private.memberships,app_private.audit_events TO app_operator;
    GRANT UPDATE(display_name,revision,updated_at) ON app_private.profiles,app_private.workspaces TO app_runtime;
    GRANT UPDATE(role_code,status,revision,updated_at,disabled_at) ON app_private.memberships TO app_runtime;
    GRANT UPDATE(status,delivery_state,revision,accepted_at,accepted_by_user_id,revoked_at,superseded_by_id) ON app_private.invitations TO app_runtime;
    GRANT UPDATE(display_name) ON app_private.workspaces TO app_operator;
    GRANT UPDATE(delivery_state,revision) ON app_private.invitations TO app_operator;
    CREATE FUNCTION app_private.has_current_session(session_uuid uuid,user_uuid uuid) RETURNS boolean
      LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS 'SELECT false';
    CREATE FUNCTION app_private.lock_membership_workspace() RETURNS integer LANGUAGE sql AS 'SELECT 1';
    CREATE FUNCTION app_private.require_active_owner() RETURNS integer LANGUAGE sql AS 'SELECT 1';
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION app_private.has_current_session(uuid,uuid) TO app_runtime;
    GRANT EXECUTE ON FUNCTION app_private.lock_membership_workspace(),app_private.require_active_owner() TO app_runtime,app_operator`);
  await t.test('valid app_private target passes beside inaccessible other-schema PUBLIC grants', async () => {
    await admin!.query('GRANT SELECT ON reachability_fixture.sample TO PUBLIC');
    try { await inspect(true); }
    finally { await admin!.query('REVOKE SELECT ON reachability_fixture.sample FROM PUBLIC'); }
  });
  for (const [label, grant, revoke] of [
    ['extra private DELETE', 'GRANT DELETE ON app_private.workspaces TO app_runtime', 'REVOKE DELETE ON app_private.workspaces FROM app_runtime'],
    ['private PUBLIC exposure', 'GRANT SELECT ON app_private.workspaces TO PUBLIC', 'REVOKE SELECT ON app_private.workspaces FROM PUBLIC'],
    ['extra private column grant', 'GRANT UPDATE(display_name) ON app_private.profiles TO app_operator', 'REVOKE UPDATE(display_name) ON app_private.profiles FROM app_operator'],
    ['private definer path', 'ALTER FUNCTION app_private.has_current_session(uuid,uuid) SET search_path=public',
      'ALTER FUNCTION app_private.has_current_session(uuid,uuid) SET search_path=pg_catalog'],
    ['foundation operator access', 'GRANT SELECT ON public.foundation_migrations TO app_operator', 'REVOKE SELECT ON public.foundation_migrations FROM app_operator'],
  ]) await t.test(`${label} rejects without weakening target policy`, async () => {
    await admin!.query(grant!);
    try { await rejected(true); }
    finally { await admin!.query(revoke!); }
    await inspect(true);
  });
  await t.test('foundation policy remains strict when PUBLIC schema USAGE is absent', async () => {
    await admin!.query('REVOKE USAGE ON SCHEMA public FROM PUBLIC; GRANT DELETE ON public.foundation_migrations TO app_runtime');
    try { await rejected(true); }
    finally { await admin!.query('REVOKE DELETE ON public.foundation_migrations FROM app_runtime; GRANT USAGE ON SCHEMA public TO PUBLIC'); }
    await inspect(true);
  });
  await t.test('Team bridge distinguishes default TEMP from persistent and unexplained routine authority', async t => {
    const names = ['1792972800000-foundation', '1792972800001-app-foundation',
      '1792972800002-app-session-check', '1794890229976-etsy-connectivity'];
    await admin!.query(`CREATE ROLE be_bridge_history LOGIN NOINHERIT;
      GRANT SELECT ON public.foundation_migrations TO be_bridge_history;
      INSERT INTO reachability_fixture.sample VALUES (42)`);
    for (const [index, name] of names.entries()) {
      await admin!.query('INSERT INTO public.foundation_migrations VALUES ($1,$2)', [index + 1, name]);
    }
    const historyConfig = { ...config, user: 'be_bridge_history', options: '-c search_path=pg_catalog' };
    const authority = { version: 1 as const, role: 'be_bridge_history', database: 'postgres',
      project: 'eotmpaliqcxxcotrcols', host: 'aws-0-ap-northeast-2.pooler.supabase.com', port: 5432, caDigest: 'a'.repeat(64) };
    const observe = () => readBridgeHistory(historyConfig, authority, AbortSignal.timeout(10000));
    const refused = () => assert.rejects(observe(), /Dedicated bridge history authority/);
    const historyClient = new Client(historyConfig); await historyClient.connect();
    try {
      await t.test('default TEMP admits exact4 without allowing persistent writes or other data', async () => {
        assert.deepEqual((await historyClient.query(`SELECT
          has_database_privilege(current_user,current_database(),'TEMP') AS temp,
          has_database_privilege(current_user,current_database(),'CREATE') AS create`)).rows, [{ temp: true, create: false }]);
        for (const sql of ['CREATE TABLE public.forbidden(value integer)',
          "INSERT INTO public.foundation_migrations VALUES(5,'forbidden')",
          'SELECT value FROM reachability_fixture.sample']) {
          await assert.rejects(historyClient.query(sql), (error: { code?: string }) => error.code === '42501');
        }
        assert.deepEqual(await observe(), names);
      });
      await t.test('READ ONLY rejects CREATE TEMP but allows DML on a preexisting temporary table', async () => {
        await historyClient.query('CREATE TEMP TABLE scratch(value integer)');
        await historyClient.query('BEGIN READ ONLY');
        try {
          await historyClient.query('INSERT INTO scratch VALUES(7)');
          assert.deepEqual((await historyClient.query('SELECT value FROM scratch')).rows, [{ value: 7 }]);
          await assert.rejects(historyClient.query('CREATE TEMP TABLE forbidden(value integer)'),
            (error: { code?: string }) => error.code === '25006');
        } finally { await historyClient.query('ROLLBACK; DROP TABLE scratch'); }
      });
      for (const [label, grant, revoke] of [
        ['database CREATE', 'GRANT CREATE ON DATABASE postgres TO be_bridge_history', 'REVOKE CREATE ON DATABASE postgres FROM be_bridge_history'],
        ['schema CREATE', 'GRANT CREATE ON SCHEMA public TO be_bridge_history', 'REVOKE CREATE ON SCHEMA public FROM be_bridge_history'],
        ['history write', 'GRANT INSERT ON public.foundation_migrations TO be_bridge_history', 'REVOKE INSERT ON public.foundation_migrations FROM be_bridge_history'],
        ['other table', 'GRANT SELECT ON reachability_fixture.sample TO be_bridge_history', 'REVOKE SELECT ON reachability_fixture.sample FROM be_bridge_history'],
        ['other column', 'GRANT SELECT(value) ON reachability_fixture.sample TO be_bridge_history', 'REVOKE SELECT(value) ON reachability_fixture.sample FROM be_bridge_history'],
        ['sequence', 'GRANT USAGE ON SEQUENCE reachability_fixture.counter TO be_bridge_history', 'REVOKE USAGE ON SEQUENCE reachability_fixture.counter FROM be_bridge_history'],
        ['role membership', 'GRANT app_operator TO be_bridge_history', 'REVOKE app_operator FROM be_bridge_history'],
      ]) await t.test(`${label} remains refused with default TEMP`, async () => {
        await admin!.query(grant!);
        try { await refused(); }
        finally { await admin!.query(revoke!); }
      });
      for (const [label, change, restore] of [
        ['extra', "INSERT INTO public.foundation_migrations VALUES(5,'unexpected')", 'DELETE FROM public.foundation_migrations WHERE id=5'],
        ['missing', 'DELETE FROM public.foundation_migrations WHERE id=4', `INSERT INTO public.foundation_migrations VALUES(4,'${names[3]}')`],
        ['duplicate', `UPDATE public.foundation_migrations SET name='${names[0]}' WHERE id=2`, `UPDATE public.foundation_migrations SET name='${names[1]}' WHERE id=2`],
        ['reordered', 'UPDATE public.foundation_migrations SET id=9 WHERE id=1', 'UPDATE public.foundation_migrations SET id=1 WHERE id=9'],
      ]) await t.test(`${label} history still refuses`, async () => {
        await admin!.query(change!);
        try { await refused(); }
        finally { await admin!.query(restore!); }
      });
      await t.test('reported PUBLIC EXECUTE counts do not establish routine safety', async () => {
        // Synthetic definitions model grant counts only, never real Supabase routine identities.
        const counts = { auth: 4, extensions: 54, graphql_public: 1, realtime: 19, storage: 20 };
        for (const [schema, count] of Object.entries(counts)) {
          await admin!.query(`CREATE SCHEMA ${schema}`);
          for (let index = 0; index < count; index++) {
            const leak = schema === 'auth' && index === 0;
            await admin!.query(`CREATE FUNCTION ${schema}.synthetic_${index}(${leak ? 'integer,integer' : ''})
              RETURNS integer LANGUAGE sql ${leak ? 'SECURITY DEFINER SET search_path=pg_catalog' : ''}
              AS '${leak ? 'SELECT value FROM reachability_fixture.sample LIMIT 1' : 'SELECT 1'}'`);
          }
        }
        const actual = await historyClient.query(`SELECT n.nspname AS schema, count(*)::integer AS count,
          bool_or(has_schema_privilege(current_user,n.oid,'USAGE')) AS usage
          FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
          WHERE n.nspname = ANY($1) AND has_function_privilege(current_user,p.oid,'EXECUTE')
          GROUP BY n.nspname`, [Object.keys(counts)]);
        assert.deepEqual(Object.fromEntries(actual.rows.map(row => [row.schema, row.count])), counts);
        assert.equal(actual.rows.every(row => row.usage === false), true);
        await refused();
        await assert.rejects(historyClient.query('SELECT auth.synthetic_0(1,2)'),
          (error: { code?: string }) => error.code === '42501');
        await admin!.query('GRANT USAGE ON SCHEMA auth TO be_bridge_history');
        try {
          await historyClient.query('BEGIN READ ONLY');
          try { assert.deepEqual((await historyClient.query('SELECT auth.synthetic_0(1,2) AS value')).rows, [{ value: 42 }]); }
          finally { await historyClient.query('ROLLBACK'); }
          await refused();
        } finally { await admin!.query('REVOKE USAGE ON SCHEMA auth FROM be_bridge_history'); }
        // Schema lookup denial is not a blanket barrier to indirect function invocation.
        await admin!.query('CREATE OPERATOR public.## (LEFTARG=integer, RIGHTARG=integer, FUNCTION=auth.synthetic_0)');
        await historyClient.query('BEGIN READ ONLY');
        try { assert.deepEqual((await historyClient.query('SELECT 1 OPERATOR(public.##) 2 AS value')).rows, [{ value: 42 }]); }
        finally { await historyClient.query('ROLLBACK'); }
        await refused();
        await admin!.query('REVOKE EXECUTE ON FUNCTION auth.synthetic_0(integer,integer) FROM PUBLIC');
        await assert.rejects(historyClient.query('SELECT 1 OPERATOR(public.##) 2'),
          (error: { code?: string }) => error.code === '42501');
        await admin!.query('DROP OPERATOR public.## (integer,integer)');
        for (const schema of Object.keys(counts)) await admin!.query(`DROP SCHEMA ${schema} CASCADE`);
      });
      await t.test('restored least-privilege exact4 remains admissible', async () => {
        assert.deepEqual(await observe(), names);
        assert.deepEqual((await admin!.query('SELECT name FROM public.foundation_migrations ORDER BY id')).rows.map(row => row.name), names);
        assert.deepEqual((await admin!.query('SELECT value FROM reachability_fixture.sample')).rows, [{ value: 42 }]);
      });
    } finally { await historyClient.end(); }
  });
});
