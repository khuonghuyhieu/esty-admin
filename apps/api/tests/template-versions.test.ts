import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canPublishTemplate, diffTemplateDraft, normalizeSupplierCode, templateDigest } from '../src/fulfillment/template-versions.js';

const blank = { position: 1, label: '', map: { op: 'empty' } } as const;
const sku = { position: 2, label: 'Item', map: { op: 'source', field: 'sku' } } as const;
const title = { position: 3, label: 'Item', map: { op: 'source', field: 'title' } } as const;
const definition = { language: 1, format: 'csv', excludeRows: [2], columns: [blank, sku, title] } as const;

test('supplier codes collide after trimming and ASCII folding only', () => {
  assert.equal(normalizeSupplierCode(' bp9\t'), 'BP9');
  assert.equal(normalizeSupplierCode('BP9'), 'BP9');
  assert.equal(normalizeSupplierCode('a'.repeat(32)), 'A'.repeat(32));
  for (const input of ['', '  ', 'a'.repeat(33), 'B P', 'B-P', 'B_P', 'ß', 'ı', '９']) {
    assert.equal(normalizeSupplierCode(input), null);
  }
});

test('moves distinguish duplicate headers by complete rules and preserve blank destinations', () => {
  const columns = [{ ...title, position: 1 }, { ...blank, position: 2 }, { ...sku, position: 3 }];
  assert.deepEqual(diffTemplateDraft(definition, { ...definition, columns }).columns, [
    { kind: 'moved', from: 3, position: 1, label: 'Item' },
    { kind: 'moved', from: 1, position: 2, label: '' },
    { kind: 'moved', from: 2, position: 3, label: 'Item' },
  ]);
  assert.throws(() => diffTemplateDraft(null, { columns: [blank, blank] }), RangeError);
  assert.throws(() => diffTemplateDraft(null, { columns: [blank, title] }), RangeError);
});

test('ambiguous replacements do not borrow labels or pair identical blanks', () => {
  const columns = [blank, { ...sku, label: 'SKU' }, { ...blank, position: 3 }];
  assert.deepEqual(diffTemplateDraft(definition, { ...definition, columns }).columns, [
    { kind: 'removed', position: 2, label: 'Item' }, { kind: 'added', position: 2, label: 'SKU' },
    { kind: 'removed', position: 3, label: 'Item' }, { kind: 'added', position: 3, label: '' },
  ]);
  assert.deepEqual(diffTemplateDraft(null, { columns: [blank] }).columns, [{ kind: 'added', position: 1, label: '' }]);
  assert.deepEqual(diffTemplateDraft({ columns: [blank, sku] }, { columns: [blank, { ...sku, label: 'SKU' }] }).columns,
    [{ kind: 'renamed', position: 2, label: 'SKU', previousLabel: 'Item' }]);
});

test('reports mapping, validation and layout changes at their own positions', () => {
  const columns = [blank, { ...sku, map: { op: 'manual' }, choices: ['a'], editable: true, required: true }];
  assert.deepEqual(diffTemplateDraft(definition, { ...definition, format: 'xlsx', excludeRows: [], columns }), {
    fields: ['excludeRows', 'format'], columns: [
      { kind: 'edited', position: 2, label: 'Item', fields: ['choices', 'editable', 'map', 'required'] },
      { kind: 'removed', position: 3, label: 'Item' },
    ],
  });
});

const binding = { workspaceId: 'workspace', draftId: 'draft', revision: 2, digest: templateDigest(definition) };
const draft = { ...binding, definition, mappingsConfirmed: true, baseVersionId: 'v1' };
const receipt = { ...binding, id: 'sample', actorId: 'owner' };
const request = { expectedRevision: 2, expectedCurrentVersionId: 'v1', testReceipt: 'sample', acknowledgeDownload: true, acceptDiff: true };

test('publication requires a matching successful sample, current pointer and explicit consent', () => {
  assert.ok(canPublishTemplate(draft, 'v1', 'owner', receipt, request));
  assert.ok(canPublishTemplate({ ...draft, baseVersionId: null }, null, 'owner', receipt, { ...request, expectedCurrentVersionId: null }));
  assert.equal(canPublishTemplate(draft, 'v1', 'owner', null, request), false);
  for (const patch of [{ revision: 1 }, { actorId: 'other' }, { workspaceId: 'other' }, { draftId: 'other' }, { digest: '0'.repeat(64) }]) {
    assert.equal(canPublishTemplate(draft, 'v1', 'owner', { ...receipt, ...patch }, request), false);
  }
  for (const patch of [{ expectedRevision: 1 }, { testReceipt: 'other' }, { expectedCurrentVersionId: 'v2' },
    { acknowledgeDownload: false }, { acceptDiff: false }]) {
    assert.equal(canPublishTemplate(draft, 'v1', 'owner', receipt, { ...request, ...patch }), false);
  }
  assert.equal(canPublishTemplate(draft, 'v2', 'owner', receipt, { ...request, expectedCurrentVersionId: 'v2' }), false);
  assert.equal(canPublishTemplate({ ...draft, mappingsConfirmed: false }, 'v1', 'owner', receipt, request), false);
});

test('recomputes the complete normalized digest even when a stale stored digest matches the receipt', () => {
  const reordered = { ...definition, columns: [blank, { ...sku, map: { field: 'sku', op: 'source' } }, title] };
  assert.ok(canPublishTemplate({ ...draft, definition: reordered }, 'v1', 'owner', receipt, request));
  for (const patch of [{ columns: [blank, { ...sku, map: title.map }, title] }, { excludeRows: [3] },
    { language: 2 }, { lookups: { sizes: [{ sku: 'S' }] } }, { columns: [blank, title, sku] }]) {
    assert.equal(canPublishTemplate({ ...draft, definition: { ...definition, ...patch } }, 'v1', 'owner', receipt, request), false);
  }
});
