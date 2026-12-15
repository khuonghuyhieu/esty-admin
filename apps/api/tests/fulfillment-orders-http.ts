import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { unzipSync } from 'fflate';
import type { Client } from 'pg';
import { AuthVerifier, type VerifiedIdentity } from '../src/app-foundation/adapters/auth-verifier.js';
import { AppError } from '../src/app-foundation/application/errors.js';
import { AppAuthGuard } from '../src/app-foundation/transport/auth-guard.js';
import { AppErrorFilter } from '../src/app-foundation/transport/error-filter.js';
import { EtsyService } from '../src/etsy/service.js';
import { AppDatabase } from '../src/app-foundation/adapters/postgres.js';
import { FulfillmentModule } from '../src/fulfillment/fulfillment.module.js';
import { fulfillmentIngress } from '../src/fulfillment/ingress.js';
import type { FulfillmentRepository } from '../src/fulfillment/repository.js';
import { previewAccess } from '../src/platform/preview-access.js';
import { gridDigest } from '../src/fulfillment/runs.js';
import { bpLayout } from '../src/fulfillment/layout.js';
import { bpRows } from '../src/fulfillment/order-bp.js';
import { serializeCsv } from '../src/fulfillment/export.js';
import type { Selection } from '../src/fulfillment/configuration.js';

// Substitute only the external boundaries. Controller registration, guards, repository
// creation and all fulfillment providers are the production module's responsibility.
export async function ordersApplication(workspace: string, database: AppDatabase, identity: VerifiedIdentity, source: object) {
  const key = randomBytes(32).toString('hex');
  @Module({
    providers: [AppAuthGuard, { provide: AppDatabase, useValue: database }, { provide: EtsyService, useValue: source },
      { provide: AuthVerifier, useValue: { verify(token: string) {
        if (token !== identity.sessionId) throw new AppError('unauthenticated');
        return identity;
      } } }],
    exports: [AppDatabase, AuthVerifier, AppAuthGuard, EtsyService],
  })
  class FixtureFoundation {}
  @Module({ imports: [FulfillmentModule.register(FixtureFoundation, workspace)] })
  class FixtureApplication {}
  const app = await NestFactory.create(FixtureApplication, { logger: false, abortOnError: false });
  app.use(previewAccess(key, 'http://127.0.0.1:4316'));
  app.use(fulfillmentIngress);
  app.useGlobalFilters(new AppErrorFilter());
  const headers = { authorization: `Bearer ${key}`, 'x-app-access-token': identity.sessionId, 'content-type': 'application/json' };
  return { app, headers, base: 'http://127.0.0.1:4316/v1/app/fulfillment/' };
}

export async function ordersHttp(admin: Client, repo: FulfillmentRepository, identity: VerifiedIdentity,
  binding: { supplierId: string; versionId: string }, definition: object) {
  const template = randomUUID(), xlsx = randomUUID();
  await admin.query(`INSERT INTO supplier_templates(workspace_id,id,supplier_id,name) VALUES($1,$2,$3,'Workbook')`,
    [repo.workspaceId, template, binding.supplierId]);
  await admin.query(`INSERT INTO supplier_versions(workspace_id,id,supplier_id,template_id,definition,digest)
    VALUES($1,$2,$3,$4,$5,repeat('b',64))`, [repo.workspaceId, xlsx, binding.supplierId, template,
    { ...definition, format: 'xlsx', sheet: 'Orders' }]);
  await admin.query('UPDATE supplier_templates SET current_version_id=$1 WHERE id=$2', [xlsx, template]);
  let drift = false, unavailable = false;
  const reads: number[] = [];
  const source = {
    async fulfillmentRead(_: unknown, revision: number, shopId: string, selection: Selection[]) {
      if (unavailable) throw new AppError('upstream_unavailable');
      reads.push(selection.length);
      const items = selection.map(row => ({ ...row, shipping: {}, mockup: '',
        item: { transaction_id: row.transactionId, quantity: drift && row.transactionId === '105' ? '4' : '3' } }));
      return { revision, items, receipts: items.map(row => [row.receiptId, { items: [row.item] }]),
        currentGrant: async () => assert.equal(shopId, '8') };
    },
  };
  const { app, base, headers } = await ordersApplication(repo.workspaceId, repo.database, identity, source);
  async function call(path: string, body?: unknown, status = 200, method = body ? 'POST' : 'GET') {
    const response = await fetch(base + path, { method, headers, body: JSON.stringify(body) });
    const data = JSON.parse(await response.text());
    assert.equal(response.status, status, `${path}: ${JSON.stringify(data)}`);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    if (status >= 400) assert.deepEqual(Object.keys(data).sort(), ['code', 'requestId']);
    return data;
  }
  try {
    await app.listen(4316, '127.0.0.1');
    assert.equal((await fetch(base + 'operations?shopId=8')).status, 401);
    const selection = ['101', '102', '103', '104', '105'].map(transactionId => ({ transactionId, receiptId: `9${transactionId}` }));
    const { runId } = await call('runs', { shopId: '8', expectedConnectionRevision: 1, selection });
    const path = `runs/${runId}`;
    const groups = [{ groupId: 'book', supplierId: binding.supplierId, versionId: xlsx, transactionIds: ['101', '102', '103', '104'], edits: [] },
      { groupId: 'csv', supplierId: binding.supplierId, versionId: binding.versionId, transactionIds: ['105'], edits: [] }];
    const patch = { selection, groups, expectedRevision: 1 };
    await call(path, { ...patch, groups: groups.slice(0, 1) }, 400, 'PATCH');
    await call(path, { ...patch, groups: [...groups, { ...groups[0], groupId: 'duplicate' }] }, 400, 'PATCH');
    await call(path, patch, 200, 'PATCH');
    await call(path, patch, 409, 'PATCH');
    assert.deepEqual(await call(`${path}/preview`, { expectedRevision: 2 }, 202), { remaining: 1 });
    const preview = await call(`${path}/preview`, { expectedRevision: 2 });
    assert.deepEqual(await call(path), preview);
    assert.deepEqual(preview.groups[0].grid, [['3'], ['3'], ['3'], ['3']]);
    const key = await call('operation-keys', { shopId: '8' });
    const op = `operations/${key.operationId}`;
    assert.deepEqual((await call('operations?shopId=8&limit=1')).items, [{ ...key, state: 'issued' }]);
    const request = { ...key, shopId: '8', connectionRevision: 1, source: 'etsy', runId, expectedRevision: preview.revision,
      groups: preview.groups.map(({ groupId, gridDigest }: { groupId: string; gridDigest: string }) => ({ groupId, gridDigest })) };
    unavailable = true;
    await call('operations', request, 503);
    assert.equal((await call(op)).groups[0].state, 'pending');
    unavailable = false; drift = true;
    await call('operations', request, 202);
    const result = await call('operations', request);
    assert.deepEqual(reads, [4, 1, 4, 1]);
    assert.equal(result.groups[0].state, 'saved');
    assert.deepEqual(result.groups[1], { groupId: 'csv', state: 'failed', code: 'stale_preview' });
    assert.deepEqual(await call('operations', request), result);
    assert.deepEqual(await call(`${op}/groups/book/close`, { expectedState: 'pending' }), result);
    const outputId = result.groups[0].outputId;
    const detail = await call(`outputs/${outputId}`);
    assert.equal(detail.membership[0].quantity, 3);
    assert.equal(detail.output.versionId, xlsx);
    const file = await fetch(`${base}outputs/${outputId}/file`, { headers });
    const bytes = Buffer.from(await file.arrayBuffer());
    assert.equal(file.headers.get('x-content-sha256'), createHash('sha256').update(bytes).digest('hex'));
    assert.equal(file.headers.get('content-disposition'), `attachment; filename="ART-${outputId}.xlsx"`);
    assert.match(Buffer.from(unzipSync(bytes)['xl/worksheets/sheet1.xml']!).toString(), />3<\/t>/);
    const issued = await call('operation-keys', { shopId: '8' });
    const fileRequest = { ...issued, shopId: '8', source: 'xlsx', connectionRevision: 1,
      groups: ['101', '105'].map(transactionId => ({ ...binding, groupId: `g-${transactionId}`, gridDigest: gridDigest(['Units'], [['3']]),
        rows: [{ transactionId, receiptId: `9${transactionId}`, quantity: 3, cells: ['3'] }] })) };
    const mixed = await call('operations', fileRequest);
    assert.equal(mixed.groups[0].code, 'already_exported');
    assert.equal(mixed.groups[1].state, 'saved');
    const page = await call('outputs?shopId=8&limit=1');
    assert.equal(page.items[0].id, mixed.groups[1].outputId);
    assert.equal((await call(`outputs?shopId=8&cursor=${page.nextCursor}`)).items[0].id, outputId);
    assert.equal(await (await fetch(`${base}outputs/${mixed.groups[1].outputId}/file`, { headers })).text(), 'Units\r\n3\r\n');
    const bp = (await admin.query(`SELECT s.id AS "supplierId",t.current_version_id AS "versionId"
      FROM suppliers s JOIN supplier_templates t ON t.supplier_id=s.id WHERE s.builtin_bp`)).rows[0];
    const cells = Array<string>(63).fill('');
    const values = { A: '19', C: '5', D: 'Café, \"print\"', E: 'A3', F: 'ART-10-BP', G: 'Synthetic', H: 'Test St',
      J: 'City', K: '00123', L: 'CA', M: 'US', O: 'https://example.invalid/design', Q: 'https://example.invalid/mockup',
      AO: 'standard', AS: '201' };
    for (const [field, value] of Object.entries(values)) cells[bpLayout.positions[field as keyof typeof values] - 1] = value;
    const bpKey = await call('operation-keys', { shopId: '8' });
    const bpBody = { ...bpKey, shopId: '8', source: 'csv', connectionRevision: 1, groups: [{ ...bp, supplierRevision: 1,
      configurationRevision: 1, assignmentRevision: 1, groupId: 'bp', gridDigest: gridDigest(bpLayout.headers, [cells]),
      rows: [{ receiptId: '19', transactionId: '201', quantity: 5, cells }] },
    { ...binding, versionId: xlsx, groupId: 'art', gridDigest: gridDigest(['Units'], [['2']]),
      rows: [{ receiptId: '19', transactionId: '203', quantity: 2, cells: ['2'] }] }] };
    const confirmed = await call('operations', bpBody);
    assert.deepEqual(confirmed.groups.map((group: { state: string }) => group.state), ['saved', 'saved']);
    const bpOutput = confirmed.groups[0].outputId, artOutput = confirmed.groups[1].outputId;
    const workbook = await fetch(`${base}outputs/${artOutput}/file`, { headers });
    const workbookBytes = Buffer.from(await workbook.arrayBuffer());
    assert.equal(workbook.headers.get('x-content-sha256'), createHash('sha256').update(workbookBytes).digest('hex'));
    assert.match(Buffer.from(unzipSync(workbookBytes)['xl/worksheets/sheet1.xml']!).toString(), />2<\/t>/);
    const original = serializeCsv(bpRows([cells]));
    assert.deepEqual(Buffer.from(await (await fetch(`${base}outputs/${bpOutput}/file`, { headers })).arrayBuffer()), original);
    cells[44] = '202';
    const csv = serializeCsv(bpRows([cells]));
    const legacyRequest = { shopId: '8', expectedConfigurationRevision: 1, idempotencyKey: randomUUID(),
      rows: [{ receiptId: '19', transactionId: '202', values: { ...values, AS: '202' } }] };
    const { id: legacyId, csvSha256 } = await call('file-exports', legacyRequest);
    assert.equal(csvSha256, createHash('sha256').update(csv).digest('hex'));
    for (const transactionId of ['201', '202', '203']) {
      const conflict = await call('file-exports', { ...legacyRequest, idempotencyKey: randomUUID(),
        rows: [{ receiptId: '19', transactionId, values: { ...values, AS: transactionId } }] }, 409);
      assert.equal(conflict.code, 'already_exported');
    }
    await call('suppliers/bp/assignment', { shopId: '8', enabled: false, expectedRevision: 1 }, 200, 'PUT');
    const legacy = await call(`outputs/${legacyId}`);
    assert.equal(legacy.output.kind, 'legacy');
    assert.deepEqual(legacy.rows[0].cells, cells);
    assert.deepEqual(Buffer.from(await (await fetch(`${base}outputs/${legacyId}/file`, { headers })).arrayBuffer()), csv);
    assert.deepEqual(Buffer.from(await (await fetch(`${base}outputs/${bpOutput}/file`, { headers })).arrayBuffer()), original);
    const unseen = await call('operation-keys', { shopId: '8' });
    assert.equal((await call(`operations/${unseen.operationId}/close-unseen`, { shopId: '8' })).state, 'closed');
    await call('operations', { ...fileRequest, ...unseen }, 409);
    // Stop initiating work. Read back durable outcomes, including keys whose responses could have been lost.
    const receipts = await call('operations?shopId=8&limit=100');
    assert.deepEqual(await call(`operations/${bpKey.operationId}`), confirmed);
    await admin.query(`UPDATE memberships SET role_code='member' WHERE user_id=$1`, [identity.userId]);
    await call(`outputs/${outputId}/file`, undefined, 403);
    await call('operations', request, 403);
    return { receipts, originals: [
      { kind: 'output', id: outputId, bytes, transactions: ['101', '102', '103', '104'] },
      { kind: 'output', id: mixed.groups[1].outputId, bytes: Buffer.from('Units\r\n3\r\n'), transactions: ['105'] },
      { kind: 'output', id: bpOutput, bytes: original, transactions: ['201'] },
      { kind: 'output', id: artOutput, bytes: workbookBytes, transactions: ['203'] },
      { kind: 'legacy', id: legacyId, bytes: csv, transactions: ['202'] },
    ] as const };
  } finally { await app.close(); }
}
