import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { once } from 'node:events';
import { copyFile, cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { runner } from 'node-pg-migrate';
import { PostgresProbe } from '../src/connectivity/adapters/postgres.js';
import { migrationsDirectory, runMigrations } from '../scripts/migrations.js';
import { expectedMigrations, migrationManifest } from '../src/generated/migrations.js';
import { AppDatabase } from '../src/app-foundation/adapters/postgres.js';
import { exportClaims, FulfillmentRepository } from '../src/fulfillment/repository.js';
import { FulfillmentHistory } from '../src/fulfillment/history.js';
import { readOwnedEtsyFixture, strictDatabaseFixture } from './etsy-fixture.js';
import { ordersApplication, ordersHttp } from './fulfillment-orders-http.js';

test('seven to nine to eleven to twelve: setup and Orders share only shipped app_runtime privileges',
  { skip: !process.env.BP_TEST_FIXTURE_DIRECTORY }, async t => {
  assert.equal((await readOwnedEtsyFixture()).port, 55446);
  const { client: admin, database } = await strictDatabaseFixture(t);
  assert.match((await admin.query('SHOW server_version')).rows[0].server_version, /^17\./);
  const password = randomUUID(), workspace = randomUUID(), remainingOwner = randomUUID();
  const owner = { userId: randomUUID(), sessionId: randomUUID(), email: 'owner@example.invalid' };
  const recoveryOwner = { userId: remainingOwner, sessionId: randomUUID(), email: 'recovery@example.invalid' };
  await admin.query(`CREATE ROLE app_runtime LOGIN NOINHERIT PASSWORD '${password}'; CREATE ROLE app_operator LOGIN NOINHERIT`);
  const seven = expectedMigrations.slice(0, 7);
  const baseline = await runner({ dbClient: admin, dir: migrationsDirectory, direction: 'up', count: 7,
    migrationsTable: 'foundation_migrations', schema: 'public', verbose: false });
  assert.deepEqual(baseline.map(m => m.name), seven);
  await admin.query(`SET search_path=app_private,public;
    CREATE SCHEMA auth; CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,not_after timestamptz);
    BEGIN;
    INSERT INTO profiles(user_id,display_name) VALUES ('${owner.userId}','Owner'),('${remainingOwner}','Remaining owner');
    INSERT INTO workspaces(id,bootstrap_request_id,bootstrap_fingerprint,display_name)
      VALUES ('${workspace}',gen_random_uuid(),repeat('a',64),'Synthetic');
    INSERT INTO memberships(workspace_id,user_id,role_code,status) VALUES
      ('${workspace}','${owner.userId}','owner','active'),('${workspace}','${remainingOwner}','owner','active');
    INSERT INTO auth.sessions(id,user_id) VALUES ('${owner.sessionId}','${owner.userId}'),
      ('${recoveryOwner.sessionId}','${recoveryOwner.userId}');
    INSERT INTO etsy_connections(id,workspace_id,app_ref,intended_shop_id,etsy_user_id,shop_id,state,revision,next_version,active_version)
      VALUES(gen_random_uuid(),'${workspace}','synthetic_bp',8,7,8,'active',1,2,1);
    INSERT INTO bp_assignments VALUES ('${workspace}',8,true,1);
    COMMIT`);
  const runtime = { ...database, user: 'app_runtime', password };
  const nine = expectedMigrations.slice(0, 9);
  const directory = await mkdtemp(join(tmpdir(), 'supplier-nine-'));
  t.after(() => rm(directory, { recursive: true }));
  for (const name of nine) {
    const file = `${name}.mjs`;
    await copyFile(join(migrationsDirectory, file), join(directory, file));
  }
  const writer = new PostgresProbe(runtime, nine);
  const supplierId = randomUUID();
  const { pool } = writer;
  const originals: { kind: 'legacy' | 'output'; id: string; bytes: Buffer; transactions: readonly string[] }[] = [];
  try {
    assert.equal((await pool.query('SELECT current_user')).rows[0].current_user, 'app_runtime');
    await assert.rejects(pool.query('SELECT id FROM app_private.supplier_operations'), { code: '42501' });
    const report = await runMigrations(database, { directory, expectedBefore: seven });
    assert.equal(report.result, 'success', JSON.stringify(report));
    assert.deepEqual(report.before, seven);
    assert.deepEqual(report.attempted.map(m => m.name), ['1796860800002-bp-bootstrap-reader', '1796860800003-supplier-writers']);
    assert.deepEqual(report.after, nine);
    assert.equal(report.after.length, 9);
    assert.equal(await writer.check(), 'current');
    const replay = await runMigrations(database, { directory });
    assert.equal(replay.result, 'success');
    assert.deepEqual(replay.attempted, []);
    for (const sql of ['UPDATE app_private.suppliers SET builtin_bp=true', 'UPDATE app_private.supplier_versions SET definition=NULL',
      'UPDATE app_private.supplier_test_receipts SET revision=2', 'DELETE FROM app_private.supplier_runs',
      'SELECT layout FROM app_private.supplier_outputs', 'UPDATE app_private.supplier_outputs SET bytes=NULL',
      'UPDATE app_private.bp_export_memberships SET quantity=2']) {
      await assert.rejects(pool.query(sql), { code: '42501' }, sql);
    }
    const item = { transaction_id: '301', quantity: '3', variations: [
      { formatted_name: ' Pack ', formatted_value: ' No Box - Pack 1 ' },
      { formatted_name: 'Style', formatted_value: 'Heart shape &amp; Blue' },
      { formatted_name: 'Enter Your Name', formatted_value: ' Owen ' },
      { formatted_name: 'Cafe\u0301', formatted_value: 'A&amp;amp;B' },
    ] };
    const selection = [{ receiptId: '9301', transactionId: item.transaction_id }];
    const source = { async fulfillmentRead() {
      return { revision: 1, items: [{ ...selection[0], item, shipping: {}, mockup: '' }],
        receipts: [['9301', { items: [item] }]], currentGrant: async () => true };
    } };
    const { app, headers, base } = await ordersApplication(workspace, new AppDatabase(pool), owner, source);
    const notesId = randomUUID();
    const definition = { language: 1, format: 'csv', headerRow: 1, dataStart: 2, dataEnd: 21, excludeRows: [],
      omissions: [], lookups: {}, columns: [{ position: 1, label: 'Units', map: { op: 'source', field: 'quantity' } }] };
    async function request(path: string, method = 'GET', body?: unknown, status = 200) {
      const response = await fetch(base + path, { method, body: JSON.stringify(body), headers });
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      assert.equal(response.status, status, `${method} ${path}`);
      return response;
    }
    async function json(...args: Parameters<typeof request>) {
      const response = await request(...args);
      return JSON.parse(await response.text());
    }
    async function publish(id: string, manual: boolean) {
      const supplier = `directory/${id}`;
      await json(supplier, 'PUT', { expectedRevision: 0, name: manual ? 'Notes' : 'Studio', code: manual ? 'NOTE' : 'ART', active: true });
      await json(`${supplier}/shops/8`, 'PUT', { expectedRevision: 0, enabled: true });
      const templateId = randomUUID();
      const layout = manual ? { ...definition, lookups: { options: [
        { 'variation:Pack': 'No Box - Pack 1', 'variation:Style': 'Heart shape & Blue', code: 'ORN-HEART-BLUE' },
      ] }, columns: [...definition.columns,
        { position: 2, label: 'Note', map: { op: 'manual' }, required: true },
        { position: 3, label: 'Variant', map: { op: 'lookup', keys: ['variation:Pack', 'variation:Style'], table: 'options', return: 'code' } },
        { position: 4, label: 'Name', map: { op: 'source', field: 'variation:Enter Your Name' } },
        { position: 5, label: 'Pack', map: { op: 'source', field: 'variation:Pack' } },
        { position: 6, label: 'Text', map: { op: 'source', field: 'variation:Café' } },
      ] } : definition;
      const replies = await Promise.all([1, 2].map(() => fetch(`${base}${supplier}/templates/${templateId}/version`, {
        method: 'PUT', headers, body: JSON.stringify({ expectedRevision: 0, baseVersionId: null, definition: layout }),
      })));
      assert.deepEqual(replies.map(reply => reply.status).sort(), [200, 409]);
      assert.equal(JSON.parse(await replies.find(reply => reply.status === 409)!.text()).code, 'revision_conflict');
      const { versionId, digest, revision } = JSON.parse(await replies.find(reply => reply.status === 200)!.text());
      assert.equal(revision, 1);
      const version = await json(`versions/${versionId}`);
      assert.deepEqual(version.definition, layout);
      assert.equal(version.digest, digest);
      return versionId as string;
    }
    let units: string;
    try {
      await app.listen(4316, '127.0.0.1');
      const directory = 'directory?shopId=8';
      assert.equal((await fetch(base + directory)).status, 401);
      for (const list of ['operations', 'outputs']) {
        const url = `${base}${list}?shopId=8`;
        assert.equal((await fetch(url, { headers: { 'x-app-access-token': owner.sessionId } })).status, 401);
        for (const token of [undefined, 'invalid']) {
          const response = await fetch(url, { headers: { authorization: headers.authorization,
            ...(token ? { 'x-app-access-token': token } : {}) } });
          assert.equal(response.status, 401);
          assert.equal(response.headers.get('cache-control'), 'private, no-store');
          assert.equal(JSON.parse(await response.text()).code, 'unauthenticated');
        }
        for (const suffix of ['', '?shopId=8&shopId=8', '?shopId=8&view=management', '?shopId=8&limit=101',
          '?shopId=8&limit=01', '?shopId=8&cursor=invalid', `/${randomUUID()}?shopId=8`]) {
          const error = await json(list + suffix, 'GET', undefined, 400);
          assert.deepEqual(Object.keys(error).sort(), ['code', 'requestId']);
          assert.equal(error.code, 'invalid_request');
        }
        await request(`${list}?shopId=8`, 'HEAD', undefined, 400);
        assert.deepEqual(await json(`${list}?shopId=8&limit=100`), { items: [], nextCursor: null });
      }
      const endpoint = base + 'operation-keys', maximum = 512 * 1024;
      const exact = JSON.stringify({ shopId: '8' }).padEnd(maximum);
      const boundary = await fetch(endpoint, { method: 'POST', headers, body: exact });
      assert.equal(boundary.status, 200);
      const keyAtLimit = JSON.parse(await boundary.text());
      for (const [body, status] of [[exact + ' ', 413], ['{', 400]] as const) {
        const response = await fetch(endpoint, { method: 'POST', headers, body });
        assert.equal(response.status, status);
        assert.equal(response.headers.get('cache-control'), 'private, no-store');
        const error = JSON.parse(await response.text());
        assert.deepEqual(Object.keys(error).sort(), ['code', 'requestId']);
        assert.equal(error.code, status === 413 ? 'too_large' : 'invalid_request');
      }
      const stream = httpRequest(endpoint, { method: 'POST', headers });
      const received = once(stream, 'response');
      stream.write(exact);
      stream.end(' ');
      const [oversized] = await received as [IncomingMessage];
      assert.equal(oversized.statusCode, 413);
      assert.equal(oversized.headers['cache-control'], 'private, no-store');
      const chunks: Buffer[] = [];
      for await (const chunk of oversized) chunks.push(chunk);
      assert.equal(JSON.parse(Buffer.concat(chunks).toString()).code, 'too_large');
      assert.deepEqual((await json('operations?shopId=8')).items, [{ ...keyAtLimit, state: 'issued' }]);
      await json(`operations/${keyAtLimit.operationId}/close-unseen`, 'POST', { shopId: '8' });
      assert.equal((await json('suppliers/bp/layout')).headers.length, 63);
      assert.deepEqual((await json(directory)).suppliers[0].templates, []);
      const bp = (await json(directory + '&view=management')).suppliers[0];
      assert.equal(bp.builtinBp, true);
      assert.equal((await json(`versions/${bp.templates[0].currentVersionId}`)).definition.renderer, 'bp-v1');
      units = await publish(supplierId, false);
      const versionId = await publish(notesId, true);
      for (const suffix of ['', '&view=management']) {
        const { suppliers } = await json(directory + suffix);
        for (const [id, current] of [[supplierId, units], [notesId, versionId]]) {
          const custom = suppliers.find((s: { id: string }) => s.id === id);
          assert.deepEqual(custom.templates.map((v: { currentVersionId: string }) => v.currentVersionId), [current]);
          assert.equal(Object.hasOwn(custom.templates[0], 'draftRevision'), !!suffix);
        }
      }
      const { runId } = await json('runs', 'POST', { shopId: '8', expectedConnectionRevision: 1, selection });
      const path = `runs/${runId}`;
      const patch = { expectedRevision: 1, selection, groups: [{ supplierId: notesId, versionId, groupId: 'notes', transactionIds: ['301'],
        edits: [{ versionId, transactionId: '301', position: 2, value: 'Edited' }] }] };
      await json(path, 'PATCH', patch);
      await json(path, 'PATCH', patch, 409);
      item.variations.push({ formatted_name: 'P&#97;ck', formatted_value: 'Second' });
      const ambiguous = await json(`${path}/preview`, 'POST', { expectedRevision: 2 });
      assert.deepEqual(ambiguous.groups[0].grid, [['3', 'Edited', '', 'Owen', '', 'A&amp;B']]);
      assert.deepEqual(ambiguous.issues, [3, 5].map(position => ({ transactionId: '301', position, code: 'unresolved' })));
      const blocked = await json('operation-keys', 'POST', { shopId: '8' });
      await json('operations', 'POST', { ...blocked, shopId: '8', connectionRevision: 1, source: 'etsy', runId,
        expectedRevision: ambiguous.revision, groups: [{ groupId: 'notes', gridDigest: ambiguous.groups[0].gridDigest }] }, 409);
      await json(`operations/${blocked.operationId}/close-unseen`, 'POST', { shopId: '8' });
      item.variations.pop();
      await json(path, 'PATCH', { ...patch, expectedRevision: ambiguous.revision });
      const preview = await json(`${path}/preview`, 'POST', { expectedRevision: ambiguous.revision + 1 });
      const cells = ['3', 'Edited', 'ORN-HEART-BLUE', 'Owen', 'No Box - Pack 1', 'A&amp;B'];
      assert.deepEqual(preview.groups[0].grid, [cells]);
      const key = await json('operation-keys', 'POST', { shopId: '8' });
      const save = { ...key, shopId: '8', connectionRevision: 1, source: 'etsy', runId, expectedRevision: preview.revision,
        groups: [{ groupId: 'notes', gridDigest: preview.groups[0].gridDigest }] };
      const extra = await json(`directory/${notesId}/templates/${randomUUID()}/version`, 'PUT',
        { expectedRevision: 0, baseVersionId: null, definition });
      assert.notEqual(extra.versionId, versionId);
      assert.equal((await json('operations', 'POST', save, 409)).code, 'stale_preview');
      const old = await json(`versions/${versionId}`);
      const activate = `directory/${notesId}/templates/${old.templateId}`;
      const file = { ...key, shopId: '8', connectionRevision: 1, source: 'csv', groups: [{
        supplierId: notesId, versionId, supplierRevision: 1, assignmentRevision: 1, configurationRevision: 1,
        groupId: 'notes', gridDigest: preview.groups[0].gridDigest,
        rows: [{ receiptId: '9301', transactionId: '301', quantity: 3, cells }],
      }] };
      assert.equal((await json('operations', 'POST', file, 409)).code, 'stale_preview');
      await admin.query('UPDATE supplier_templates SET active=true WHERE supplier_id=$1', [notesId]);
      assert.equal((await json('operations', 'POST', file, 409)).code, 'stale_preview');
      assert.equal((await json('operations', 'POST', save, 409)).code, 'stale_preview');
      await json(activate, 'PUT', { expectedRevision: old.templateRevision, active: true, name: 'Template 1' });
      assert.equal((await json('operations', 'POST', save, 409)).code, 'stale_preview');
      await json(path, 'PATCH', { ...patch, expectedRevision: preview.revision });
      const reviewed = await json(`${path}/preview`, 'POST', { expectedRevision: preview.revision + 1 });
      save.expectedRevision = reviewed.revision;
      assert.deepEqual(reviewed.groups[0].grid, [cells]);
      const result = await json('operations', 'POST', save);
      assert.equal(result.groups[0].state, 'saved');
      assert.deepEqual(await json('operations', 'POST', save), result);
      const id = result.groups[0].outputId;
      const bytes = Buffer.from(await (await request(`outputs/${id}/file`)).arrayBuffer());
      assert.equal(bytes.toString(), 'Units,Note,Variant,Name,Pack,Text\r\n3,Edited,ORN-HEART-BLUE,Owen,No Box - Pack 1,A&amp;B\r\n');
      originals.push({ kind: 'output', id, bytes, transactions: ['301'] });
    } finally { await app.close(); }
    // Exercise mixed outcomes, XLSX, BP and legacy originals, replay and revoked Owner access on the same runtime pool.
    const binding = { supplierId, versionId: units, supplierRevision: 1, assignmentRevision: 1, configurationRevision: 1 };
    const frozen = await ordersHttp(admin, new FulfillmentRepository(workspace, new AppDatabase(pool)), owner, binding, definition);
    originals.push(...frozen.originals);
    // Local traffic freeze: both Nest listeners are closed, all requests awaited. Never switch on an unknown result.
    assert.equal(frozen.receipts.nextCursor, null);
    const saved = new Set<string>();
    for (const receipt of frozen.receipts.items) {
      if (receipt.state === 'closed') continue;
      assert.ok(receipt.groups?.length, 'unreserved key must be reconciled before cutover');
      for (const group of receipt.groups) {
        if (group.state === 'saved') saved.add(group.outputId);
        else assert.equal(group.state, 'failed', 'pending group must be reconciled before cutover');
      }
    }
    assert.deepEqual(saved, new Set(originals.filter(file => file.kind === 'output').map(file => file.id)));
    const unresolved = await pool.query(`SELECT o.id FROM app_private.supplier_operations o
      LEFT JOIN app_private.supplier_groups g ON (g.workspace_id,g.operation_id)=(o.workspace_id,o.id)
      WHERE o.workspace_id=$1 AND (o.state='issued' OR (o.state='reserved' AND (g.state IS NULL OR g.state='pending')))`, [workspace]);
    assert.deepEqual(unresolved.rows, []);
  } finally { await writer.onModuleDestroy(); }

  const snapshot = async () => (await admin.query(`
    SELECT to_jsonb(g) - 'catalog_revision' AS original FROM app_private.supplier_groups g
    ORDER BY workspace_id,operation_id,ordinal`)).rows;
  const groups = await snapshot();
  assert.ok(groups.length > 0);
  const grantQuery = `
    SELECT c.relname,c.relacl,a.attname,a.attacl FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid
    WHERE c.relnamespace='app_private'::regnamespace AND a.attnum>0 AND NOT a.attisdropped
    ORDER BY c.relname,a.attnum`;
  const before = (await admin.query(grantQuery)).rows;
  const eleven = expectedMigrations.slice(0, 11);
  for (const name of eleven.slice(9)) {
    await copyFile(join(migrationsDirectory, `${name}.mjs`), join(directory, `${name}.mjs`));
  }
  // Fail the second history insert after both files' DDL and grants, without changing pinned bytes.
  await admin.query(`CREATE FUNCTION public.reject_catalog() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Injected catalog failure'; END $$;
    CREATE TRIGGER reject_catalog BEFORE INSERT ON public.foundation_migrations
    FOR EACH ROW WHEN (NEW.name='1796860800005-design-catalog') EXECUTE FUNCTION public.reject_catalog()`);
  const failed = await runMigrations(database, { directory, expectedBefore: nine });
  assert.equal(failed.result, 'failed');
  assert.equal(failed.database_outcome, 'rolled_back', JSON.stringify(failed));
  assert.equal(failed.failed_version, expectedMigrations[10]);
  assert.deepEqual(failed.attempted, migrationManifest.slice(9, 11).map(entry => ({ ...entry, outcome: 'rolled_back' })));
  assert.deepEqual(failed.after, nine);
  assert.deepEqual((await admin.query(grantQuery)).rows, before);
  assert.deepEqual(await snapshot(), groups);
  assert.equal((await admin.query(`SELECT to_regprocedure('app_private.design_code_digest(text)') AS digest`)).rows[0].digest, null);
  await admin.query(`DROP TRIGGER reject_catalog ON public.foundation_migrations; DROP FUNCTION public.reject_catalog()`);

  // Each bridge must load its own packaged predecessor, not the current singleton.
  const packagedBridge = async (count: 9 | 11) => {
    const root = await mkdtemp(join(tmpdir(), `supplier-bridge-${count}-`));
    t.after(() => rm(root, { recursive: true }));
    await writeFile(join(root, 'package.json'), '{"type":"module"}\n');
    await cp(new URL('../src/', import.meta.url), join(root, 'src'), { recursive: true });
    await mkdir(join(root, 'tests'));
    await copyFile(new URL('./fulfillment-orders-http.js', import.meta.url), join(root, 'tests/fulfillment-orders-http.js'));
    await symlink(fileURLToPath(new URL('../../../../node_modules', import.meta.url)), join(root, 'node_modules'), 'dir');
    await symlink(fileURLToPath(new URL('../../node_modules', import.meta.url)), join(root, 'src/node_modules'), 'dir');
    await writeFile(join(root, 'src/generated/migrations.js'),
      `export const migrationManifest=${JSON.stringify(migrationManifest.slice(0, count))};export const expectedMigrations=migrationManifest.map(m=>m.name);\n`);
    const bridgeProbe: { PostgresProbe: typeof PostgresProbe } =
      await import(pathToFileURL(join(root, 'src/connectivity/adapters/postgres.js')).href);
    const bridgeHttp: { ordersApplication: typeof ordersApplication } =
      await import(pathToFileURL(join(root, 'tests/fulfillment-orders-http.js')).href);
    const bridge = new bridgeProbe.PostgresProbe(runtime, expectedMigrations.slice(0, count), 4, false,
      count === 9 ? 'catalog-9-to-11-bridge' : 'extra-urls-11-to-12-bridge');
    t.after(() => bridge.onModuleDestroy());
    return { bridge, bridgeHttp };
  };
  const catalogBridge = await packagedBridge(9);
  const recover = async (target: readonly string[], compatible?: typeof catalogBridge) => {
    const reader = compatible ? compatible.bridge : new PostgresProbe(runtime, target);
    const database = new AppDatabase(reader.pool);
    const repo = new FulfillmentRepository(workspace, database);
    const history = new FulfillmentHistory(repo);
    const signal = new AbortController().signal;
    try {
      assert.equal(await reader.check(), 'current');
      assert.equal((await reader.pool.query('SELECT current_user')).rows[0].current_user, 'app_runtime');
      const expected = new Map<string, string | null>();
      const parents = new Map<string, string>();
      for (const file of originals) {
        const recovered = await history.original(recoveryOwner, file.kind, file.id, signal);
        assert.deepEqual(recovered.bytes, file.bytes);
        assert.equal(recovered.sha256, createHash('sha256').update(file.bytes).digest('hex'));
        await assert.rejects(history.original(owner, file.kind, file.id, signal), { code: 'forbidden' });
        for (const id of file.transactions) {
          assert.ok(!parents.has(id));
          parents.set(id, file.id);
          expected.set(id, file.kind === 'legacy' ? file.id : null);
        }
      }
      await repo.transaction(recoveryOwner, signal, async client => {
        const { shop_id } = await repo.connectedShop(client);
        assert.equal(shop_id, '8');
        assert.deepEqual(await exportClaims(client, workspace, shop_id, [...expected.keys(), '204']), expected);
        const claims = await client.query(`SELECT transaction_id,coalesce(batch_id,output_id) AS parent
          FROM app_private.bp_export_memberships WHERE workspace_id=$1 AND shop_id=$2`, [workspace, shop_id]);
        assert.deepEqual(new Map(claims.rows.map(row => [row.transaction_id, row.parent])), parents);
      });
      if (compatible) {
        const { app, base, headers } = await compatible.bridgeHttp.ordersApplication(workspace, database, recoveryOwner, {});
        try {
          await app.listen(4316, '127.0.0.1');
          const get = async (path: string) => {
            const response = await fetch(base + path, { headers });
            assert.equal(response.status, 200, path);
            assert.equal(response.headers.get('cache-control'), 'private, no-store');
            return response;
          };
          assert.equal((await fetch(base + 'outputs?shopId=8')).status, 401);
          const outputs = JSON.parse(await (await get('outputs?shopId=8&limit=100')).text());
          assert.equal(outputs.nextCursor, null);
          assert.deepEqual(new Set(outputs.items.map((item: { id: string }) => item.id)), new Set(originals.map(file => file.id)));
          for (const suffix of ['', '&view=management']) {
            const listing = JSON.parse(await (await get(`directory?shopId=8${suffix}`)).text());
            const studio = listing.suppliers.find((supplier: { id: string }) => supplier.id === supplierId);
            assert.ok(studio);
            assert.ok(studio.templates[0].currentVersionId);
          }
          for (const file of originals) {
            const download = await get(`outputs/${file.id}/file`);
            assert.deepEqual(Buffer.from(await download.arrayBuffer()), file.bytes);
          }
        } finally { await app.close(); }
      } else if (target === expectedMigrations) {
        await admin.query('DELETE FROM auth.sessions WHERE id=$1', [recoveryOwner.sessionId]);
        await assert.rejects(history.original(recoveryOwner, originals[0]!.kind, originals[0]!.id, signal), { code: 'unauthenticated' });
      }
    } finally {
      database.onModuleDestroy();
      if (!compatible) await reader.onModuleDestroy();
    }
  };
  await t.test('strict nine recovers all originals and exclusions after rollback', () => recover(nine));
  await t.test('nine-entry bridge reads Orders, Suppliers and originals on nine', () => recover(nine, catalogBridge));
  const upgraded = await runMigrations(database, { directory, expectedBefore: nine });
  assert.equal(upgraded.result, 'success', JSON.stringify(upgraded));
  assert.deepEqual(upgraded.before, nine);
  assert.deepEqual(upgraded.attempted, migrationManifest.slice(9, 11).map(entry => ({ ...entry, outcome: 'applied_committed' })));
  assert.deepEqual(upgraded.after, eleven);
  assert.deepEqual(await snapshot(), groups);
  assert.equal((await admin.query('SELECT FROM app_private.supplier_groups WHERE catalog_revision IS NOT NULL')).rowCount, 0);
  await t.test('same nine-entry bridge retains Orders, Suppliers and originals on eleven', () => recover(eleven, catalogBridge));
  await t.test('strict eleven recovers all originals and exclusions after upgrade', () => recover(eleven));
  const extraBridge = await packagedBridge(11);
  await t.test('eleven-entry bridge reads the predecessor', () => recover(eleven, extraBridge));
  const catalogId = randomUUID();
  await admin.query(`INSERT INTO app_private.design_catalogs(workspace_id,id,name) VALUES ($1,$2,'Existing')`, [workspace, catalogId]);
  await admin.query(`INSERT INTO app_private.designs(workspace_id,id,catalog_id,code,design_url,mockup_url)
    VALUES ($1,gen_random_uuid(),$2,'existing','https://example.invalid/art','https://example.invalid/mock')`, [workspace, catalogId]);
  const elevenGrants = (await admin.query(grantQuery)).rows;
  await admin.query(`CREATE FUNCTION public.reject_extra() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Injected extra URL failure'; END $$;
    CREATE TRIGGER reject_extra BEFORE INSERT ON public.foundation_migrations
    FOR EACH ROW WHEN (NEW.name='1796860800006-design-extra-urls') EXECUTE FUNCTION public.reject_extra()`);
  const rollback = await runMigrations(database, { expectedBefore: eleven });
  assert.equal(rollback.database_outcome, 'rolled_back', JSON.stringify(rollback));
  assert.deepEqual(rollback.after, eleven);
  assert.deepEqual(rollback.attempted, [{ ...migrationManifest[11], outcome: 'rolled_back' }]);
  assert.deepEqual((await admin.query(grantQuery)).rows, elevenGrants);
  assert.equal(await extraBridge.bridge.check(), 'current');
  await admin.query('DROP TRIGGER reject_extra ON public.foundation_migrations; DROP FUNCTION public.reject_extra()');
  const twelve = await runMigrations(database, { expectedBefore: eleven });
  assert.equal(twelve.result, 'success', JSON.stringify(twelve));
  assert.deepEqual(twelve.after, expectedMigrations);
  assert.deepEqual(twelve.attempted, [{ ...migrationManifest[11], outcome: 'applied_committed' }]);
  assert.deepEqual((await extraBridge.bridge.pool.query(`SELECT design_url,mockup_url,extra_urls FROM app_private.designs
    WHERE workspace_id=$1 AND catalog_id=$2`, [workspace, catalogId])).rows,
  [{ design_url: 'https://example.invalid/art', mockup_url: 'https://example.invalid/mock', extra_urls: [] }]);
  assert.deepEqual(await snapshot(), groups);
  await t.test('same eleven-entry bridge retains originals on twelve', () => recover(expectedMigrations, extraBridge));
  await t.test('strict twelve recovers originals and exclusions', () => recover(expectedMigrations));
});
