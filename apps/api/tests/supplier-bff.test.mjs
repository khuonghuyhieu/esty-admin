// After building both workspaces, from the repository root:
// SUPPLIER_BROWSER_E2E=1 CATALOG_BROWSER_E2E=1 node apps/api/scripts/etsy-local-check.mjs --supplier-bff
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { migrate } from '../build/scripts/migrations.js';
import { expectedMigrations } from '../build/src/generated/migrations.js';
import { AppDatabase } from '../build/src/app-foundation/adapters/postgres.js';
import { AuthVerifier } from '../build/src/app-foundation/adapters/auth-verifier.js';
import { AppError } from '../build/src/app-foundation/application/errors.js';
import { AppAuthGuard } from '../build/src/app-foundation/transport/auth-guard.js';
import { AppErrorFilter } from '../build/src/app-foundation/transport/error-filter.js';
import { EtsyService } from '../build/src/etsy/service.js';
import { FulfillmentModule } from '../build/src/fulfillment/fulfillment.module.js';
import { fulfillmentIngress } from '../build/src/fulfillment/ingress.js';
import { gridDigest } from '../build/src/fulfillment/runs.js';
import { previewAccess } from '../build/src/platform/preview-access.js';
import { readOwnedEtsyFixture, strictDatabaseFixture } from '../build/tests/etsy-fixture.js';
import { readSessionConfig } from '../../web/src/features/app-session/config.ts';
import { newContext, sealCookie } from '../../web/src/features/app-session/cookies.ts';
import { dynamicClient } from '../../web/src/features/fulfillment/dynamic-client.ts';

const origin = 'http://127.0.0.1:34931', api = 'http://127.0.0.1:4319';
const web = new URL('../../web/', import.meta.url);
const catalogBrowser = process.env.SUPPLIER_BROWSER_E2E === '1' && process.env.CATALOG_BROWSER_E2E === '1';

async function startNext(t, technicalKey, accessToken, userId, workspace) {
  const env = { APP_SESSION_MODE: 'local', APP_ORIGIN: origin, APP_API_ORIGIN: api, APP_AUTH_URL: api,
    APP_AUTH_API_KEY: 'synthetic-auth', APP_API_TECHNICAL_KEY: technicalKey,
    APP_SESSION_COOKIE_KEY: randomBytes(32).toString('base64url') };
  const config = readSessionConfig(env), context = newContext();
  const session = { generation: context.generation, accessToken, refreshToken: 'unused', expiresAt: Math.floor(Date.now() / 1000) + 3600 };
  const cookie = `${config.names.context}=${sealCookie(config, 'context', context)}; ${config.names.session}=${sealCookie(config, 'session', session)}`;
  const next = spawn(process.execPath, [createRequire(new URL('package.json', web)).resolve('next/dist/bin/next'),
    'start', '-H', '127.0.0.1', '-p', '34931'], { cwd: web, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...env, PATH: process.env.PATH, NODE_ENV: 'production', SITE_MODE: 'draft', NEXT_TELEMETRY_DISABLED: '1' } });
  const exited = once(next, 'exit');
  t.after(async () => { next.kill(); await exited; });
  const ready = Promise.withResolvers();
  next.stdout.on('data', chunk => { if (/ready in/i.test(String(chunk))) ready.resolve(); });
  await Promise.race([ready.promise, exited.then(() => { throw new Error('Next exited before readiness'); })]);
  // Keep Chromium optional for the default API-only test environment.
  if (process.env.SUPPLIER_BROWSER_E2E === '1') {
    const { withSupplierBrowser, publishSupplier } = await import('../../web/tests/supplier-preview/live.mjs');
    await t.test('browser publishes a supplier template and reloads the saved version', () =>
      withSupplierBrowser({ origin, api, cookie, userId, workspace }, publishSupplier));
  }
  // Node has no browser cookie jar or relative fetch. Keep every request on the production Next listener.
  const transport = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    assert.match(path, /^\/api\/(auth\/context|app\/fulfillment\/)/);
    const response = await transport(origin + path, { ...init, headers: { cookie, origin, 'sec-fetch-site': 'same-origin',
      ...Object.fromEntries(new Headers(init.headers)) } });
    if (!response.ok) t.diagnostic(`${init.method ?? 'GET'} ${path}: ${response.status}`);
    return response;
  });
  return { client: dynamicClient(context.generation, t.signal), cookie };
}

async function publish(client, supplierId, name, code) {
  const templateId = randomUUID();
  await client.putSupplier(supplierId, { expectedRevision: 0, name, code, active: true });
  await client.putAssignment(supplierId, '8', { expectedRevision: 0, enabled: true });
  const definition = { language: 1, format: 'csv', headerRow: 1, dataStart: 2, dataEnd: 21, excludeRows: [],
    omissions: [], lookups: {}, columns: [{ position: 1, label: 'Units', map: { op: 'source', field: 'quantity' } }] };
  const sample = await client.downloadExample({ definition });
  assert.equal(await sample.blob.text(), 'Units\r\n2\r\n');
  const published = await client.saveVersion(supplierId, templateId, { expectedRevision: 0, baseVersionId: null, name: 'Units', definition });
  assert.equal(published.revision, 1);
  const version = await client.version(published.versionId);
  assert.deepEqual(version.definition, definition);
  assert.equal(version.digest, published.digest);
  return version;
}

async function mixedExport(client, custom, background) {
  const { suppliers } = await client.directory('8');
  const studio = suppliers.find(s => s.id === custom.supplierId);
  const bg = suppliers.find(s => s.id === background.supplierId);
  assert.equal(studio.templates[0].currentVersionId, custom.versionId);
  assert.equal(bg.templates[0].currentVersionId, background.versionId);
  assert.deepEqual(suppliers.find(s => s.builtinBp).templates, []);
  function group(groupId, supplier, version, headers, transactionId, quantity, row) {
    return { groupId, supplierId: supplier.id, versionId: version.versionId, supplierRevision: version.supplierRevision,
      configurationRevision: version.configurationRevision, assignmentRevision: supplier.assignment.revision,
      gridDigest: gridDigest(headers, [row]), rows: [{ receiptId: '19', transactionId, quantity, cells: row }] };
  }
  const body = { source: 'csv', shopId: '8', connectionRevision: 1, groups: [
    group('bg', bg, background, ['Units'], '201', 5, ['5']),
    group('art', studio, custom, ['Units'], '202', 3, ['3']),
  ] };
  client.preflight(body);
  const request = { ...body, ...await client.issueKey('8') };
  const saved = await client.submit(request);
  assert.deepEqual(saved.groups.map(g => g.state), ['saved', 'saved']);
  assert.deepEqual(await client.submit(request), saved);
  assert.deepEqual(await client.operation(request.operationId), saved);
  const ids = saved.groups.map(g => g.outputId);
  assert.deepEqual((await client.operations('8')).items.map(o => o.operationId), [request.operationId]);
  const history = await client.outputs('8');
  assert.deepEqual(history.items.map(o => o.id).sort(), [...ids].sort());
  for (const [index, id] of ids.entries()) {
    const detail = await client.output(id);
    assert.deepEqual(detail.rows, body.groups[index].rows);
    const file = await client.file(id, history.items.find(o => o.id === id).sha256);
    assert.equal(file.filename, `${index ? 'ART' : 'BG'}-${id}.csv`);
    assert.equal(await file.blob.text(), `Units\r\n${index ? 3 : 5}\r\n`);
  }
  return history.items.find(item => item.id === ids[0]);
}

test('production Next → Nest → PG17 app_runtime: publish and replay mixed originals',
  { skip: !process.env.ETSY_TEST_FIXTURE_DIRECTORY, timeout: catalogBrowser ? 90000 : 45000 }, async t => {
  assert.equal((await readOwnedEtsyFixture()).port, 55449);
  const { database, client: admin } = await strictDatabaseFixture(t);
  assert.match((await admin.query('SHOW server_version')).rows[0].server_version, /^17\./);
  const password = randomUUID(), workspace = randomUUID(), key = randomBytes(32).toString('hex');
  const owner = { userId: randomUUID(), sessionId: randomUUID(), email: 'owner@example.invalid' };
  await admin.query(`CREATE ROLE app_runtime LOGIN NOINHERIT PASSWORD '${password}'; CREATE ROLE app_operator LOGIN NOINHERIT`);
  if (catalogBrowser) assert.equal(expectedMigrations.length, 12);
  else assert.ok([9, 11, 12].includes(expectedMigrations.length), 'Expected schema nine, eleven or twelve');
  assert.equal(await migrate(database), expectedMigrations.length);
  await admin.query(`SET search_path=app_private,public;
    CREATE SCHEMA auth; CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,not_after timestamptz);
    BEGIN;
    INSERT INTO profiles(user_id,display_name) VALUES ('${owner.userId}','Owner');
    INSERT INTO workspaces(id,bootstrap_request_id,bootstrap_fingerprint,display_name)
      VALUES ('${workspace}',gen_random_uuid(),repeat('a',64),'Synthetic');
    INSERT INTO memberships(workspace_id,user_id,role_code,status) VALUES ('${workspace}','${owner.userId}','owner','active');
    INSERT INTO auth.sessions(id,user_id) VALUES ('${owner.sessionId}','${owner.userId}');
    INSERT INTO etsy_connections(id,workspace_id,app_ref,intended_shop_id,etsy_user_id,shop_id,state,revision,next_version,active_version)
      VALUES(gen_random_uuid(),'${workspace}','synthetic_bp',8,7,8,'active',1,2,1);
    INSERT INTO bp_assignments VALUES ('${workspace}',8,true,1);
    COMMIT`);
  // Match the Vercel pool ceiling while loading more published versions than connections.
  const pool = new Pool({ ...database, user: 'app_runtime', password, max: 2 });
  try {
    assert.equal((await pool.query('SELECT current_user')).rows[0].current_user, 'app_runtime');
    class Foundation {}
    Module({ providers: [AppAuthGuard, { provide: AppDatabase, useValue: new AppDatabase(pool) },
      { provide: AuthVerifier, useValue: { verify(token) {
        if (token !== owner.sessionId) throw new AppError('unauthenticated');
        return owner;
      } } }, { provide: EtsyService, useValue: Object.freeze({}) }],
      exports: [AppAuthGuard, AppDatabase, AuthVerifier, EtsyService] })(Foundation);
    class Application {}
    Module({ imports: [FulfillmentModule.register(Foundation, workspace)] })(Application);
    const app = await NestFactory.create(Application, { logger: false, abortOnError: false });
    app.use(previewAccess(key, origin));
    app.use(fulfillmentIngress);
    app.useGlobalFilters(new AppErrorFilter());
    try {
      await app.listen(4319, '127.0.0.1');
      const { client, cookie } = await startNext(t, key, owner.sessionId, owner.userId, workspace);
      const version = await publish(client, randomUUID(), 'Studio', 'ART');
      const background = await publish(client, randomUUID(), 'Background Studio', 'BG');
      const original = await mixedExport(client, version, background);
      if (process.env.SUPPLIER_BROWSER_E2E === '1') {
        const { withSupplierBrowser, publishBpMapping } = await import('../../web/tests/supplier-preview/live.mjs');
        await t.test('browser replaces the seeded BP layout on its existing template', () =>
          withSupplierBrowser({ origin, api, cookie, userId: owner.userId, workspace }, publishBpMapping));
        const { exportSupplierFiles } = await import('../../web/tests/order-routing/live.mjs');
        await t.test('four assigned suppliers: browser exports BP and Ink originals without fulfillment 503s', async () => {
          const { suppliers } = await client.directory('8');
          const ready = suppliers.filter(s => s.active && s.assignment.enabled
            && s.templates.some(template => template.active && template.currentVersionId));
          assert.deepEqual(ready.map(s => s.code).sort(), ['ART', 'BG', 'BP', 'INK']);
          await withSupplierBrowser({ origin, api, cookie, userId: owner.userId, workspace }, async page => {
            const unavailable = [];
            page.on('response', response => {
              const { pathname } = new URL(response.url());
              if (pathname.startsWith('/api/app/fulfillment/') && response.status() === 503) {
                unavailable.push(`${response.request().method()} ${pathname}`);
              }
            });
            try {
              await exportSupplierFiles(page);
            } finally {
              assert.deepEqual(unavailable, [], 'Fulfillment returned 503 during the four-supplier export');
            }
          });
        });
        if (catalogBrowser) {
          const { exportCatalogFiles } = await import('../../web/tests/order-routing/catalog-live.mjs');
          await t.test('catalog assets and product policy govern fresh imports, not saved originals', () =>
            withSupplierBrowser({ origin, api, cookie, userId: owner.userId, workspace }, page =>
              exportCatalogFiles(page, client, background, version, original)));
          const { importCatalogSheet } = await import('../../web/tests/order-routing/import-live.mjs');
          await t.test('catalog sheet imports create groups and merge links without partial writes', () =>
            withSupplierBrowser({ origin, api, cookie, userId: owner.userId, workspace }, page =>
              importCatalogSheet(page, client)));
        }
      }
    } finally { await app.close(); }
  } finally { await pool.end(); }
});
