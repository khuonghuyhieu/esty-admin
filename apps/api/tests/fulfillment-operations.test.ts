import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { checkPreviewSize, closeUnseen, commitCsvGroup, failGroup, issueOperation, operationReceipt,
  operationStatus, reserveOperation, type Operation } from '../src/fulfillment/operations.js';
import { gridDigest, planRefresh, runDigest } from '../src/fulfillment/runs.js';
import type { Definition } from '../src/fulfillment/definitions.js';

const scope = { workspaceId: randomUUID(), actorId: randomUUID(), shopId: '71' };
const definition: Definition = { language: 1, format: 'csv', headerRow: 1, dataStart: 2, dataEnd: 21,
  excludeRows: [], omissions: [], lookups: {}, columns: [
    { position: 1, label: 'Units', map: { op: 'source', field: 'quantity' } },
    { position: 2, label: 'Design', map: { op: 'manual' }, required: true },
    { position: 3, label: '', map: { op: 'empty' } },
  ] };
const binding = { supplierId: randomUUID(), versionId: randomUUID(), supplierRevision: 3,
  assignmentRevision: 2, configurationRevision: 1 };
const version = { ...binding, definition, templateRevision: 4, routingRevision: 5 };
const current = { connectionRevision: 6, versions: new Map([[binding.versionId, version]]), retry: () => undefined };
const headers = ['Units', 'Design', ''];
const invalid = { code: 'invalid_request' }, stale = { code: 'stale_preview' }, conflict = { code: 'revision_conflict' };
function group(groupId: string, transactionId: string, cells = ['5', 'private, text', '']) {
  const rows = [{ receiptId: '8042', transactionId, quantity: 5, cells }];
  return { ...binding, groupId, rows, gridDigest: gridDigest(headers, [cells]) };
}
const a = group('a', '9223372036854775807'), b = group('b', '9223372036854775806');
function fixture() {
  const key = issueOperation(scope);
  const request = { operationId: key.operationId, shopId: scope.shopId, source: 'csv', connectionRevision: 6, groups: [a, b] };
  function reserve(value: unknown = request, snapshot: Operation | undefined = key) {
    return reserveOperation(scope, snapshot, value, Buffer.byteLength(JSON.stringify(value)), () => current);
  }
  const pending = reserve();
  const commit = { attemptId: pending.groups[0]!.attemptId, current, request, wireBytes: Buffer.byteLength(JSON.stringify(request)),
    outputId: randomUUID(), now: 0, memberships: new Set<string>() };
  return { key, request, reserve, pending, commit };
}

test('lost submit: only the authenticated scope can reconcile, close and fence an issued key', () => {
  const { key, request, reserve, pending } = fixture();
  assert.deepEqual(operationReceipt(scope, key), { operationId: key.operationId, state: 'issued' });
  assert.throws(() => reserveOperation(scope, undefined, request, 1000, () => current), { code: 'not_found' });
  for (const patch of [{ actorId: randomUUID() }, { workspaceId: randomUUID() }, { shopId: '72' }]) {
    const other = { ...scope, ...patch };
    assert.throws(() => operationReceipt(other, pending), { code: 'not_found' });
    assert.throws(() => reserveOperation(other, pending, request, 1000, () => current), { code: 'not_found' });
    assert.throws(() => closeUnseen(other, key), { code: 'not_found' });
  }
  const closed = closeUnseen(scope, key);
  assert.equal(closeUnseen(scope, closed), closed);
  assert.throws(() => reserve(request, closed), conflict);
  assert.equal(closeUnseen(scope, pending), pending);
  assert.equal(operationStatus(scope, pending).status, 202);
  assert.doesNotMatch(JSON.stringify(pending), /private|8042|922337/);
});

test('ordered manifest rejects overlap, unknown fields, invalid protected cells and stale bindings before reservation', () => {
  const { reserve, request } = fixture();
  for (const groups of [[], [a, a], [a, { ...a, groupId: 'c' }], [a, { ...b, groupId: 'a' }],
    [{ ...a, extra: 1 }], [{ ...a, rows: [{ ...a.rows[0], quantity: 1.5 }] }],
    [{ ...a, rows: [{ ...a.rows[0], transactionId: 42 }] }], [{ ...a, rows: [] }]]) {
    assert.throws(() => reserve({ ...request, groups }), invalid);
  }
  for (const cells of [['4', 'value', ''], ['5', '', ''], ['5', '=1', ''], ['5', 'value', 'x']]) {
    assert.throws(() => reserve({ ...request, groups: [group('a', '1', cells)] }), { code: 'invalid_export' });
  }
  for (const patch of [{ versionId: randomUUID() }, { supplierId: randomUUID() }, { supplierRevision: 4 },
    { configurationRevision: 3 }, { assignmentRevision: 3 }, { gridDigest: 'a'.repeat(64) }]) {
    assert.throws(() => reserve({ ...request, groups: [a, { ...b, ...patch }] }), stale);
  }
  assert.throws(() => reserve({ ...request, connectionRevision: 7 }), { code: 'connection_changed' });
});

test('XLSX imports can save CSV, but unsupported targets block the entire new reservation, not replay', () => {
  const { key, request, commit, reserve } = fixture();
  const imported = { ...request, source: 'xlsx' };
  const pending = reserve(imported);
  const saved = commitCsvGroup(scope, pending, 'a', { ...commit, request: imported, attemptId: pending.groups[0]!.attemptId });
  assert.equal(saved.bytes?.toString(), 'Units,Design,\r\n5,"private, text",\r\n');
  const xlsx = { ...version, versionId: randomUUID(), definition: { ...definition, format: 'xlsx' as const } };
  const versions = new Map(current.versions).set(xlsx.versionId, xlsx);
  const unsupported = { ...b, versionId: xlsx.versionId };
  for (const groups of [[unsupported], [a, unsupported]]) {
    assert.throws(() => reserveOperation(scope, key, { ...request, groups }, 1000, () => ({ ...current, versions })),
      { code: 'invalid_export' });
    assert.deepEqual(operationReceipt(scope, key), { operationId: key.operationId, state: 'issued' });
  }
  const changed = { ...current, versions: new Map([[version.versionId, { ...version, definition: xlsx.definition }]]) };
  assert.equal(reserveOperation(scope, saved.operation, imported, 1000, () => changed), saved.operation);
  assert.throws(() => commitCsvGroup(scope, pending, 'a', { ...commit, request: imported,
    attemptId: pending.groups[0]!.attemptId, current: changed }), { code: 'invalid_export' });
});

test('aggregate limits count exact UTF-8 envelopes, wire whitespace, preview metadata and all lines', () => {
  const { request, key, reserve } = fixture();
  const limit = 512 * 1024;
  assert.equal(reserveOperation(scope, key, request, limit, () => current).state, 'reserved');
  assert.throws(() => reserveOperation(scope, key, request, limit + 1, () => current), { status: 413, limit: 'request' });
  const groups = Array.from({ length: 20 }, (_, i) => group(String(i), String(i + 1)));
  assert.equal(reserve({ ...request, groups }).groups.length, 20);
  groups[0]!.rows.push({ ...a.rows[0]!, transactionId: '21' });
  assert.throws(() => reserve({ ...request, groups }), invalid);
  const cells = Array<string>(50).fill('界'.repeat(2048));
  const large = [a, b].map(item => ({ ...item, rows: [{ ...item.rows[0], cells }] }));
  assert.throws(() => reserve({ ...request, groups: large }), { status: 413, limit: 'request' });
  const size = 2 * 1024 * 1024 - Buffer.byteLength(JSON.stringify({ grid: '' }));
  checkPreviewSize({ grid: 'x'.repeat(size) });
  assert.throws(() => checkPreviewSize({ grid: 'x'.repeat(size), revision: 1 }), { status: 413, limit: 'preview' });
});

test('lost commit response: replay before stale reads, immutable terminal receipts and no duplicate bytes', () => {
  const { request, pending, commit, reserve } = fixture();
  const saved = commitCsvGroup(scope, pending, 'a', commit);
  assert.equal(saved.bytes?.toString(), 'Units,Design,\r\n5,"private, text",\r\n');
  assert.equal(operationStatus(scope, saved.operation).status, 202);
  const settled = failGroup(scope, saved.operation, 'b', 'closed');
  assert.deepEqual(operationStatus(scope, settled), { status: 200, body: { operationId: request.operationId, groups: [
    { groupId: 'a', state: 'saved', outputId: commit.outputId }, { groupId: 'b', state: 'failed', code: 'closed' }] } });
  assert.equal(failGroup(scope, settled, 'a', 'closed'), settled);
  for (const groupId of ['a', 'b']) {
    assert.deepEqual(commitCsvGroup(scope, settled, groupId, commit), { operation: settled, bytes: undefined });
  }
  const reordered = { groups: [Object.fromEntries(Object.entries(a).reverse()), b], ...Object.fromEntries(
    Object.entries(request).filter(([key]) => key !== 'groups').reverse()) };
  assert.equal(reserveOperation(scope, settled, reordered, 1000, () => assert.fail('stale directory read')), settled);
  for (const patch of [{ groups: [b, a] }, { groups: [a] }, { source: 'xlsx' }, { connectionRevision: 8 },
    { groups: [{ ...a, rows: [{ ...a.rows[0], quantity: 2 }] }, b] }]) {
    assert.throws(() => reserve({ ...request, ...patch }, settled), conflict);
  }
});

test('close before commit fences late work; revision, membership, attempt and body are checked at commit', () => {
  const { pending, commit, request } = fixture();
  const closed = failGroup(scope, pending, 'a', 'closed');
  assert.equal(commitCsvGroup(scope, closed, 'a', commit).bytes, undefined);
  assert.equal(failGroup(scope, closed, 'a', 'stale_preview'), closed);
  const duplicate = commitCsvGroup(scope, pending, 'a', { ...commit, memberships: new Set([a.rows[0]!.transactionId]) });
  assert.equal(duplicate.bytes, undefined);
  assert.match(JSON.stringify(operationReceipt(scope, duplicate.operation)), /already_exported/);
  for (const patch of [{ attemptId: randomUUID() }, { request: { ...request, groups: [b, a] } }]) {
    assert.throws(() => commitCsvGroup(scope, pending, 'a', { ...commit, ...patch }), conflict);
  }
  for (const patch of [{ routingRevision: 6 }, { templateRevision: 5 }, { assignmentRevision: 9 }]) {
    const versions = new Map([[binding.versionId, { ...version, ...patch }]]);
    assert.throws(() => commitCsvGroup(scope, pending, 'a', { ...commit, current: { ...current, versions } }), stale);
  }
});

test('only a failed attempt permits one matching successor; successful siblings and subsets cannot retry', () => {
  const { pending, commit, request } = fixture();
  const previous = failGroup(scope, commitCsvGroup(scope, pending, 'a', commit).operation, 'b', 'stale_preview');
  const key = issueOperation(scope);
  function retry(item: typeof a, groupId: string, hasSuccessor = false, operation = previous) {
    const value = { ...request, operationId: key.operationId, groups: [{ ...item, retryOf: { operationId: previous.operationId, groupId } }] };
    return reserveOperation(scope, key, value, 1000, () => ({ ...current, retry: () => ({ operation, hasSuccessor }) }));
  }
  assert.equal(retry(b, 'b').groups[0]!.retryOf, previous.groups[1]!.attemptId);
  assert.throws(() => retry(a, 'a'), conflict);
  assert.throws(() => retry(a, 'b'), conflict);
  assert.throws(() => retry(b, 'b', true), conflict);
  assert.throws(() => retry(b, 'b', false, pending), conflict);
});

test('Etsy requires exact ordered preview and completed, unexpired refresh at commit', () => {
  const { key, request, commit } = fixture();
  const selection = [a, b].map(({ rows }) => ({ receiptId: '8042', transactionId: rows[0]!.transactionId,
    quantity: '5', fingerprint: 'current' }));
  const groups = [a, b].map(({ groupId, gridDigest }, i) => ({ ...binding, groupId, gridDigest, code: 'ART',
    templateId: randomUUID(), templateRevision: 4, lines: [selection[i]!] }));
  const preview = { shopId: scope.shopId, connectionRevision: 6, revision: 7, selection, groups };
  const run = { runId: randomUUID(), preview, digest: runDigest(preview) };
  const value = { ...request, source: 'etsy', runId: run.runId, expectedRevision: 7,
    groups: groups.map(({ groupId, gridDigest }) => ({ groupId, gridDigest })) };
  const load = () => ({ ...current, run });
  for (const patch of [{ runId: randomUUID() }, { expectedRevision: 8 }, { groups: value.groups.toReversed() }]) {
    assert.throws(() => reserveOperation(scope, key, { ...value, ...patch }, 1000, load), stale);
  }
  assert.throws(() => reserveOperation(scope, key, { ...value, groups: [a, b] }, 1000, load), invalid);
  const xlsx = { ...version, versionId: randomUUID(), definition: { ...definition, format: 'xlsx' as const } };
  const mixed = { ...preview, groups: [groups[0]!, { ...groups[1]!, versionId: xlsx.versionId }] };
  assert.throws(() => reserveOperation(scope, key, value, 1000, () => ({
    ...current, versions: new Map(current.versions).set(xlsx.versionId, xlsx),
    run: { ...run, preview: mixed, digest: runDigest(mixed) },
  })), { code: 'invalid_export' });
  assert.deepEqual(operationReceipt(scope, key), { operationId: key.operationId, state: 'issued' });
  const op = reserveOperation(scope, key, value, 1000, load);
  const input = { ...commit, current: load(), request: value, etsyRows: a.rows, attemptId: op.groups[0]!.attemptId };
  const refresh = { ...planRefresh(preview, 7, 0).window, checked: 2 };
  assert.throws(() => commitCsvGroup(scope, op, 'a', input), stale);
  assert.throws(() => commitCsvGroup(scope, op, 'a', { ...input, refresh, now: 120000 }), stale);
  assert.ok(commitCsvGroup(scope, op, 'a', { ...input, refresh }).bytes);
});
