import assert from 'node:assert/strict';
import test from 'node:test';
import type { Column, Definition, Facts, Mapping } from '../src/fulfillment/definitions.js';
import { compileProjection } from '../src/fulfillment/projection.js';

const line: Facts = { receiptId: '1', transactionId: '9007199254740993', quantity: '5' };
const next = { ...line, transactionId: '9007199254740992' };
const correction = { versionId: 'v1', transactionId: line.transactionId, position: 1, value: 'Blue' };
const blank = { op: 'empty' } as const;
const lookup = { op: 'lookup', keys: ['sku', 'size'], table: 'sizes', return: 'variant' } as const;
function definition(...columns: Omit<Column, 'position' | 'label'>[]): Definition {
  return { language: 1, format: 'csv', headerRow: 2, dataStart: 4, dataEnd: 20, excludeRows: [3],
    omissions: [], lookups: {}, columns: columns.map((column, i) => ({ ...column, position: i + 1, label: '' })) };
}

test('preserves positional blanks, exact IDs, zero, empty split parts and ordered nonempty joins', () => {
  const project = compileProjection('v1', definition(
    { map: blank }, { map: { op: 'source', field: 'transactionId' } }, { map: { op: 'source', field: 'quantity' } },
    { map: { op: 'default', field: 'postalCode', value: 'fallback' } },
    { map: { op: 'split', field: 'title', separator: '.*', index: 1 } },
    { map: { op: 'join', fields: ['city', 'region', 'country', 'color'], separator: ';' } },
    { map: { op: 'fixed', value: 'Đỏ' } }, { map: blank },
  ));
  assert.deepEqual(project([{ ...line, postalCode: '0', title: 'a.*.*b', city: 'B', country: '', color: 'A' },
    { ...next, title: 'a.*b', postalCode: '' }]), { grid: [
    ['', line.transactionId, '5', '0', '', 'B;A', 'Đỏ', ''], ['', next.transactionId, '5', 'fallback', 'b', '', 'Đỏ', ''],
  ], issues: [] });
  assert.deepEqual(project([line]).issues, [{ transactionId: line.transactionId, position: 5, code: 'unresolved' }]);
});

test('lookup is version-owned, trimmed and case sensitive, with collision-free tuples and no duplicate winners', () => {
  const sizes = [{ sku: ' A|B ', size: 'C', variant: ' 001 ' }, { sku: 'A', size: 'B|C', variant: '002' }];
  const version = { ...definition({ map: lookup }), lookups: { sizes } };
  const project = compileProjection('v1', version);
  sizes[0]!.variant = 'changed';
  sizes.push({ sku: 'A|B', size: ' C ', variant: '003' });
  assert.throws(() => compileProjection('v2', version), /invalid_request/);
  assert.deepEqual(project([{ ...line, sku: 'A|B', size: ' C' }, { ...next, sku: 'A', size: 'B|C' }]),
    { grid: [[' 001 '], ['002']], issues: [] });
  assert.deepEqual(project([{ ...line, sku: 'a|B', size: 'C' }, next]).issues,
    [line, next].map(({ transactionId }) => ({ transactionId, position: 1, code: 'unresolved' })));
});

test('predicates distinguish absent and explicit empty; requirements use locked facts, not corrected output', () => {
  const project = compileProjection('v1', definition(
    { map: { op: 'if', when: { op: 'present', field: 'color' }, then: { op: 'fixed', value: 'yes' }, else: blank } },
    { map: { op: 'if', when: { op: 'eq', field: 'color', value: '' }, then: { op: 'fixed', value: 'empty' }, else: blank } },
    { map: { op: 'source', field: 'region' }, requiredWhen: { op: 'in', field: 'country', values: ['US', 'CA'] } },
    { map: { op: 'source', field: 'country' }, editable: false },
    { map: blank, requiredWhen: { op: 'eq', field: 'quantity', value: '1' } },
  ));
  assert.deepEqual(project([{ ...line, color: '', country: 'US' }, next]), {
    grid: [['yes', 'empty', '', 'US', ''], ['', '', '', '', '']],
    issues: [{ transactionId: line.transactionId, position: 3, code: 'required' }],
  });
  assert.throws(() => project([line], [correction]), /invalid_request/);
  assert.throws(() => project([line], [{ ...correction, position: 4 }]), /invalid_request/);
});

test('manual edits bind transaction, version and position; revalidate literal choices, required, length and HTTPS', () => {
  const project = compileProjection('v1', definition(
    { map: { op: 'manual' }, required: true, choices: ['Blue'], maxLength: 5 },
    { map: { op: 'source', field: 'designFront' }, type: 'url' },
  ));
  assert.deepEqual(project([line]).issues, [{ transactionId: line.transactionId, position: 1, code: 'unresolved' }]);
  for (const [value, code] of [['blue', 'invalid_choice'], ['Blue ', 'invalid_choice'], [' ', 'required'], ['123456', 'too_long']] as const) {
    assert.deepEqual(project([{ ...line, designFront: 'http://example.org/a' }], [{ ...correction, value }]).issues,
      [{ transactionId: line.transactionId, position: 1, code }, { transactionId: line.transactionId, position: 2, code: 'invalid_url' }]);
  }
  assert.deepEqual(project([{ ...line, designFront: 'https://example.org/a' }], [correction]),
    { grid: [['Blue', 'https://example.org/a']], issues: [] });
  for (const edits of [[correction, correction], [{ ...correction, versionId: 'v0' }], [{ ...correction, position: 3 }],
    [{ ...correction, transactionId: next.transactionId }]]) assert.throws(() => project([line], edits), /invalid_request/);
});

test('rejects unsafe definitions, nested conditions, unknown fields and protected transformations before evaluation', () => {
  const conditional = { op: 'if', when: { op: 'present', field: 'sku' }, then: blank, else: blank };
  for (const map of [{ op: 'script' }, { op: 'source', field: 'constructor' }, { op: 'split', field: 'sku', separator: '', index: 0 },
    { op: 'default', field: 'quantity', value: '1' }, { op: 'join', fields: ['transactionId'], separator: '' },
    { ...conditional, else: conditional }, { ...conditional, then: { op: 'source', field: 'receiptId' } },
    { ...conditional, when: { op: 'regex', field: 'sku' } }, lookup]) {
    assert.throws(() => compileProjection('v1', definition({ map: map as Mapping })), /invalid_request/);
  }
  assert.throws(() => compileProjection('v1', definition({ map: { op: 'source', field: 'sku' } },
    { map: blank, requiredWhen: { op: 'present', field: 'sku' } })), /invalid_request/);
  for (const field of ['receiptId', 'transactionId', 'quantity'] as const) {
    const project = compileProjection('v1', definition({ map: { op: 'source', field } }));
    assert.throws(() => project([line], [correction]), /invalid_request/);
  }
});

test('blocks invalid selections, unsafe CSV headers and cells, excessive lengths and malformed XML text', () => {
  const version = definition({ map: { op: 'source', field: 'title' } });
  const project = compileProjection('v1', version);
  for (const rows of [[line, line], [{ ...line, quantity: '0' }], [{ ...line, transactionId: '9223372036854775808' }],
    [{ ...line, transactionId: '01' }], Array.from({ length: 21 }, (_, i) => ({ ...line, transactionId: String(i + 1) }))]) {
    assert.throws(() => project(rows), /invalid_request/);
  }
  for (const title of [' =1', '\t+1', '\n-1', '@x']) {
    assert.throws(() => compileProjection('v1', { ...version, columns: [{ ...version.columns[0]!, label: title }] }), /invalid_request/);
    assert.equal(project([{ ...line, title }]).issues[0]?.code, 'unsafe_text');
  }
  assert.equal(project([{ ...line, title: 'a'.repeat(2048) }]).issues.length, 0);
  assert.equal(project([{ ...line, title: 'a'.repeat(2049) }]).issues[0]?.code, 'too_long');
  const xlsx = compileProjection('v1', { ...version, format: 'xlsx', sheet: 'Orders' });
  assert.deepEqual(xlsx([{ ...line, title: '=1' }]), { grid: [['=1']], issues: [] });
  for (const title of ['\uffff', '\ud800', '\x00']) assert.equal(xlsx([{ ...line, title }]).issues[0]?.code, 'unsafe_text');
});
