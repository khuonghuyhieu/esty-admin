import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { applyRefresh, gridDigest, planRefresh, runDigest, runSelection, type RunPreview } from '../src/fulfillment/runs.js';

const invalid = { code: 'invalid_request' };
const stale = { code: 'stale_preview' };
const maximum = 9223372036854775807n;
const selection = Array.from({ length: 5 }, (_, i) => ({ receiptId: '71', transactionId: String(maximum - BigInt(i)),
  quantity: '5', fingerprint: `facts-${i}` }));
const first = selection[0]!;
const a = { groupId: 'a', supplierId: '1e784ef1-4ac2-4632-80f3-53cd0795488e', code: 'ART', supplierRevision: 1,
  assignmentRevision: 2, configurationRevision: 3, templateId: '24c970db-c29c-4170-b611-d8fa6cb07001',
  templateRevision: 4, versionId: '3cca1974-f84e-4bf9-b22f-d466cd6aee55', gridDigest: 'a'.repeat(64),
  lines: selection.filter((_, i) => i % 2 === 0) };
const b = { ...a, groupId: 'b', versionId: '24c970db-c29c-4170-b611-d8fa6cb07002', lines: [selection[1]!, selection[3]!] };
const run: RunPreview = { shopId: '7', revision: 3, connectionRevision: 1, selection, groups: [a, b] };
const items = selection.map(line => ({ transaction_id: line.transactionId, quantity: line.quantity }));
const receipts = new Map([['71', { items }]]);

test('selection keeps exact descending bigint identities and rejects ambiguous or repeated lines', () => {
  const lines = Array.from({ length: 20 }, (_, i) => ({ transactionId: String(maximum - BigInt(i)), receiptId: String(maximum) }));
  assert.deepEqual(runSelection(lines), lines);
  for (const bad of [[], [...lines, { receiptId: '1', transactionId: '2' }], [first],
    [lines[0], { ...lines[0], receiptId: '2' }]]) assert.throws(() => runSelection(bad), invalid);
  for (const id of [1, Number(maximum), '0', '-1', '01', '1.0', '1e2', String(maximum + 1n)]) {
    for (const key of ['receiptId', 'transactionId']) assert.throws(() => runSelection([{ ...lines[0], [key]: id }]), invalid);
  }
});

test('partition requires disjoint, complete ordered groups with full purchased quantities', () => {
  for (const groups of [[a], [a, { ...b, groupId: 'a' }], [a, b, { ...a, groupId: 'c', lines: [] }],
    [a, { ...b, lines: [first, ...b.lines] }], [{ ...a, lines: a.lines.toReversed() }, b]]) {
    assert.throws(() => runDigest({ ...run, groups }), invalid);
  }
  for (const patch of [{ quantity: '2' }, { receiptId: '8' }, { transactionId: '1' }]) {
    assert.throws(() => runDigest({ ...run, groups: [{ ...a, lines: [{ ...first, ...patch }, ...a.lines.slice(1)] }, b] }), invalid);
  }
  for (const quantity of ['0', '01', '1.5', '1000000000']) {
    assert.throws(() => runDigest({ ...run, selection: [{ ...first, quantity }, ...selection.slice(1)] }), invalid);
  }
});

test('grid digest preserves blank and repeated labels, Unicode, whitespace and display order', () => {
  const headers = ['A', '', 'A'];
  const rows = [['é', ' ', '5'], ['é', '', '7']];
  const hash = createHash('sha256').update('[["A","","A"],[["é"," ","5"],["é","","7"]]]').digest('hex');
  assert.equal(gridDigest(headers, rows), hash);
  assert.notEqual(gridDigest(headers, rows.toReversed()), hash);
  assert.throws(() => gridDigest(headers, [['short']]), invalid);
  assert.throws(() => gridDigest(['A'], [['x'.repeat(2049)]]), invalid);
});

test('continuation pins group order, revisions, source and grid to the reviewed projection', () => {
  const { window } = planRefresh(run, 3, 100);
  assert.throws(() => planRefresh(run, 2, 100), { code: 'revision_conflict' });
  assert.throws(() => planRefresh({ ...run, revision: 4 }, 4, 100, window), { code: 'revision_conflict' });
  for (const changed of [{ groups: [b, a] }, { connectionRevision: 2 }, { shopId: '8' },
    { selection: [{ ...first, fingerprint: 'changed' }, ...selection.slice(1)] },
    ...[{ code: 'NEW' }, { supplierRevision: 2 }, { assignmentRevision: 3 }, { configurationRevision: 4 },
      { templateRevision: 5 }, { versionId: b.versionId }, { gridDigest: 'b'.repeat(64) }].map(patch => ({ groups: [{ ...a, ...patch }, b] }))]) {
    assert.throws(() => planRefresh({ ...run, ...changed }, 3, 100, window), stale);
  }
});

test('four items per read even on one receipt; the window never slides and expires at 120 seconds', () => {
  const { window, pending } = planRefresh(run, 3, 100);
  assert.deepEqual(pending, selection.slice(0, 4));
  assert.throws(() => applyRefresh(run, window, 101, selection, receipts), stale);
  const next = applyRefresh(run, window, 110000, pending.toReversed(), receipts);
  const tail = planRefresh(run, 3, 120099, next);
  assert.deepEqual(tail.pending, selection.slice(4));
  assert.equal(tail.remaining, 1);
  const complete = applyRefresh(run, next, 120099, tail.pending, receipts);
  assert.equal(planRefresh(run, 3, 120099, complete).remaining, 0);
  assert.throws(() => planRefresh(run, 3, 120100, complete), stale);
  assert.throws(() => applyRefresh(run, next, 120100, tail.pending, receipts), stale);
  assert.throws(() => planRefresh(run, 3, 99, window), stale);
});

test('refresh requires current receipts but only rechecks prior lines when their receipt is observed', () => {
  const lines = selection.map((line, index) => index === 0 ? { ...line, receiptId: '72' } : line);
  const mixed = { ...run, selection: lines, groups: [{ ...a, lines: [lines[0]!, ...a.lines.slice(1)] }, b] };
  const { window, pending } = planRefresh(mixed, 3, 100);
  const priorReceipt = { items: items.slice(0, 1) };
  const currentReceipt = { items: items.slice(1) };
  const next = applyRefresh(mixed, window, 101, pending, new Map([['72', priorReceipt], ['71', currentReceipt]]));
  const tail = planRefresh(mixed, 3, 102, next).pending;
  assert.deepEqual(tail, [lines[4]]);
  assert.throws(() => applyRefresh(mixed, next, 103, tail, new Map([['72', priorReceipt]])), stale);
  assert.throws(() => applyRefresh(mixed, next, 103, tail, new Map([['71', { items: items.slice(2) }]])), stale);
  const complete = applyRefresh(mixed, next, 103, tail, new Map([['71', currentReceipt]]));
  assert.equal(planRefresh(mixed, 3, 104, complete).remaining, 0);
});

test('missing, moved, changed or duplicate observations invalidate the preview, including prior siblings', () => {
  const { window, pending } = planRefresh(run, 3, 100);
  for (const patch of [{ quantity: '4' }, { receiptId: '8' }, { transactionId: '1' }, { fingerprint: 'new' }]) {
    assert.throws(() => applyRefresh(run, window, 101, [{ ...first, ...patch }, ...pending.slice(1)], receipts), stale);
  }
  assert.throws(() => applyRefresh(run, window, 101, pending.slice(1), receipts), stale);
  const next = applyRefresh(run, window, 101, pending, receipts);
  for (const changed of [items.slice(1), [...items, items[0]!], [{ ...items[0]!, quantity: '2' }, ...items.slice(1)]]) {
    assert.throws(() => applyRefresh(run, next, 102, selection.slice(4), new Map([['71', { items: changed }]])), stale);
  }
});
