import assert from 'node:assert/strict';
import test from 'node:test';
import type { Column, Definition, Facts, Mapping } from '../src/fulfillment/definitions.js';
import { compileProjection } from '../src/fulfillment/projection.js';
import { normalizedDefinition, renderExample } from '../src/fulfillment/management-definition.js';

const line: Facts = { receiptId: '1', transactionId: '9007199254740993', quantity: '5' };
const next = { ...line, transactionId: '9007199254740992' };
const correction = { versionId: 'v1', transactionId: line.transactionId, position: 1, value: 'Blue' };
const blank = { op: 'empty' } as const;
const lookup = { op: 'lookup', keys: ['sku', 'size'], table: 'sizes', return: 'variant' } as const;
function definition(...columns: Omit<Column, 'position' | 'label'>[]): Definition {
  return { language: 1, format: 'csv', headerRow: 2, dataStart: 4, dataEnd: 20, excludeRows: [3],
    omissions: [], lookups: {}, columns: columns.map((column, i) => ({ ...column, position: i + 1, label: '' })) };
}

test('catalog lookup preserves exact SKU, isolates mockups and respects locks and explicit blanks', () => {
  const design = { op:'designCatalog',field:'designUrl' } as const;
  const layout = definition({map:design,editable:false},{map:{op:'designCatalog',field:'mockupUrl'},required:true});
  const project = compileProjection('v1',layout);
  const code = '001A-e\u0301 ', designUrl = 'https://example.invalid/art.png';
  const assets = new Map([[code,{code,designUrl,mockupUrl:null}]]);
  const facts = {...line,sku:code,designFront:'wrong',mockupFront:'wrong'};
  assert.deepEqual(project([facts],[],assets),{grid:[[designUrl,'']],issues:[{transactionId:line.transactionId,position:2,code:'required'}]});
  for (const sku of [code.trim(),code.toLowerCase(),code.normalize('NFC'),code.slice(2),'',undefined]) {
    assert.deepEqual(project([{...facts,sku}],[],assets).grid,[['','']]);
  }
  assert.throws(() => project([facts]),{code:'stale_preview'});
  assert.throws(() => project([facts],[correction],assets),{code:'invalid_request'});
  const manual = {...correction,position:2,value:'https://example.invalid/custom.png'};
  assert.deepEqual(project([facts],[manual],assets).grid,[[designUrl,manual.value]]);
  const both = new Map([[code,{code,designUrl,mockupUrl:manual.value}]]);
  assert.deepEqual(project([facts],[{...manual,value:''}],both).grid,[[designUrl,'']]);
  assert.deepEqual(project([facts],[],new Map([[code,null]])).grid,[['','']]);
  assert.throws(() => project([{...facts,sku:123} as unknown as Facts],[],assets),{code:'invalid_request'});
  assert.match(renderExample(layout).bytes.toString(),/https:\/\/example.invalid\/design.png,https:\/\/example.invalid\/mockup.png/);
  for (const map of [{...design,catalogId:'x'},{...design,field:'sku'},
    {op:'if',when:{op:'present',field:'sku'},then:design,else:blank}]) {
    assert.throws(() => normalizedDefinition({...layout,columns:[{position:1,label:'Art',map}]},'v1'),{code:'invalid_request'});
  }
});

test('named catalog fields resolve by exact name independent of array order', () => {
  const map = {op:'designCatalog',field:'extra:Back'} as const;
  const layout = definition({map,required:true},{map:{...map,field:'extra:back'}});
  const {project} = normalizedDefinition(layout,'v1');
  const back = 'https://example.invalid/back', other = 'https://example.invalid/other';
  const asset = {code:'001',designUrl:other,mockupUrl:null,extraUrls:[{name:'back',url:other},{name:'Back',url:back}]};
  const facts = {...line,sku:asset.code};
  assert.deepEqual(project([facts],[],new Map([[asset.code,asset]])).grid,[[back,other]]);
  assert.deepEqual(project([facts],[],new Map([[asset.code,{...asset,extraUrls:asset.extraUrls.slice(0,1)}]])),
    {grid:[['',other]],issues:[{transactionId:line.transactionId,position:1,code:'required'}]});
  assert.match(renderExample(layout).bytes.toString(),/extra\/Back.png,https:\/\/example.invalid\/extra\/back.png/);
  for (const field of ['extra:','extra: x','extra:x ','extra:e\u0301','extra:x\u0085y','extra:'+'𐐀'.repeat(61)]) {
    assert.throws(()=>normalizedDefinition({...layout,columns:[{position:1,label:'Art',map:{...map,field}}]},'v1'),{code:'invalid_request'});
  }
});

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

test('variation operands preserve exact labels across defaults, split, join and predicates', () => {
  const pack = 'variation:Pack', style = 'variation:Style';
  const project = compileProjection('v1', definition(
    { map: { op: 'source', field: pack }, editable: false },
    { map: { op: 'default', field: 'variation:pack', value: 'not Pack' } },
    { map: { op: 'split', field: pack, separator: ' - ', index: 1 } },
    { map: { op: 'join', fields: [pack, style], separator: '/' } },
    { map: { op: 'if', when: { field: style, op: 'eq', value: 'Blue' },
      then: { op: 'source', field: 'variation:Enter Your Name' }, else: blank },
      requiredWhen: { field: pack, op: 'present' } },
  ));
  const facts = { ...line, [pack]: 'Box - Pair', [style]: 'Blue' };
  assert.deepEqual(project([{ ...facts, 'variation:Enter Your Name': 'Owen' }]), {
    grid: [['Box - Pair', 'not Pack', 'Pair', 'Box - Pair/Blue', 'Owen']], issues: [],
  });
  assert.deepEqual(project([facts]).issues, [{ transactionId: line.transactionId, position: 5, code: 'required' }]);
  const direct = compileProjection('v1', definition({ map: { op: 'source', field: pack } }));
  assert.deepEqual(direct([line]), { grid: [['']], issues: [] });
  assert.equal(direct([{ ...line, [pack]: '=unsafe' }]).issues[0]?.code, 'unsafe_text');
});

test('duplicate options block fallback, partial joins and ambiguous conditions only on evaluated paths', () => {
  const field = 'variation:Pack';
  const fallback = { op: 'default', field, value: 'Single' } as const;
  const fixed = { op: 'fixed', value: 'Standard' } as const;
  const project = compileProjection('v1', definition(
    { map: fallback },
    { map: { op: 'join', fields: ['sku', field], separator: '/' } },
    { map: { op: 'if', when: { op: 'present', field }, then: fallback, else: fixed } },
    { map: { op: 'if', when: { op: 'present', field: 'sku' }, then: fixed, else: fallback } },
    { map: { op: 'if', when: { op: 'eq', field: 'sku', value: 'BG' }, then: fallback, else: fixed } },
  ));
  const missing = { ...line, sku: 'BG' };
  assert.deepEqual(project([missing]), { grid: [['Single', 'BG', 'Standard', 'Standard', 'Single']], issues: [] });
  assert.deepEqual(project([{ ...missing, [field]: undefined }]), {
    grid: [['', '', '', 'Standard', '']],
    issues: [1, 2, 3, 5].map(position => ({ transactionId: line.transactionId, position, code: 'unresolved' })),
  });
});

test('variation labels are canonical Unicode, bounded by code points, never arbitrary property names', () => {
  const label = '𐐀'.repeat(100);
  const field = `variation:${label}` as const;
  const direct = compileProjection('v1', definition({ map: { op: 'source', field } }));
  assert.deepEqual(direct([{ ...line, [field]: '100' }]).grid, [['100']]);
  for (const invalid of ['', ' Pack', 'Pack ', 'a\u0085b', 'a\tb', 'E\u0301', '\ud800', label + 'x']) {
    const field = `variation:${invalid}` as const;
    for (const map of [{ op: 'source', field }, { op: 'default', field, value: 'x' },
      { op: 'if', when: { op: 'present', field }, then: blank, else: blank }] as const) {
      assert.throws(() => compileProjection('v1', definition({ map })), { code: 'invalid_request' });
    }
  }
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
