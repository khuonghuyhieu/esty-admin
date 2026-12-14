import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Row } from '../src/fulfillment/configuration.js';
import { serializeCsv } from '../src/fulfillment/export.js';
import { bpLayout } from '../src/fulfillment/layout.js';
import { parseContract } from './fulfillment-contract.js';

// Frozen pre-extraction CSV fixture, independent of the runtime descriptor.
const header = 'Name,Email,Lineitem quantity,Lineitem name,Lineitem sku,Reference Sku,Shipping Name,Shipping Address1,Shipping Address2,Shipping City,Shipping Zip,Shipping Province,Shipping Country,Shipping Phone,Design front url,Design back url,Mockup front url,Mockup back url,Design left sleeve,Design right sleeve,Design front oversize,Design back oversize,Design neck,Design pouch pocket,Design hood,Design left hem,Design right hem,Design Yoke,Mockup left sleeve,Mockup right sleeve,Mockup front oversize,Mockup back oversize,Mockup neck,Mockup pouch pocket,Mockup hood,Mockup Left Hem,Mockup Right Hem,Mockup Yoke,Unit Amount,Currency,Shipping method,IOSS Number,Store name,Shipping label file,Reference item id,Production Service,Additional Services,Design Left Front Leg,Design Left Back Leg,Design Right Front Leg,Design Right Back Leg,Mockup Front Legs,Mockup Back Legs,Design Visor,Design Left Side,Design Right Side,Mockup Visor,Mockup Left Side,Mockup Right Side,Design Front Layer,Design Background Layer,Mockup Front Layer,Mockup Background Layer';
const cell = (value: string) => ({ value, source: 'manual' as const });
function row(id: string): Row {
  return { receiptId: id, transactionId: id, issues: [], additionalAddress: '', cells: {
    A: cell(`Order ${id}`), C: cell('2'), D: cell('Áo xanh'), E: cell('BP-S'), F: cell('REF'),
    G: cell('Zoë'), H: cell('12 Main'), J: cell('Boston'), K: cell('02108'), L: cell('MA'), M: cell('US'),
    O: cell('https://example.invalid/design'), Q: cell('https://example.invalid/mockup'), AO: cell('express'), AS: cell(id),
  } };
}

test('BP v1 fixes all labels and one-based field positions in a closed descriptor', () => {
  parseContract(bpLayout, 'FulfillmentBpLayout');
  assert.deepEqual(bpLayout.headers, header.split(','));
  assert.deepEqual(bpLayout.positions, { A:1, C:3, D:4, E:5, F:6, G:7, H:8, J:10, K:11, L:12, M:13, O:15, Q:17, AO:41, AS:45 });
  for (const part of [bpLayout, bpLayout.headers, bpLayout.positions]) assert.ok(Object.isFrozen(part));
  for (const invalid of [{ extra: true }, { version: 2 }, { headers: bpLayout.headers.slice(1) },
    { positions: { ...bpLayout.positions, B: 2 } }, { positions: { ...bpLayout.positions, Q: 15 } }]) {
    assert.throws(() => parseContract({ ...bpLayout, ...invalid }, 'FulfillmentBpLayout'), /violates/);
  }
});

test('each BP record has 15 mapped cells and 48 blanks, including trailing columns through BK', () => {
  const records = serializeCsv([row('101'), row('102')]).toString().split('\r\n');
  assert.equal(records.length, 4);
  for (const [index, id] of ['101', '102'].entries()) {
    const cells = records[index + 1]!.split(',');
    assert.equal(cells.length, 63);
    assert.equal(cells.filter(value => value === '').length, 48);
    assert.deepEqual(cells, [`Order ${id}`, '', '2', 'Áo xanh', 'BP-S', 'REF', 'Zoë', '12 Main', '', 'Boston', '02108', 'MA', 'US', '',
      'https://example.invalid/design', '', 'https://example.invalid/mockup', ...Array(23).fill(''), 'express', '', '', '', id, ...Array(18).fill('')]);
  }
});

test('BP bytes preserve UTF-8, CSV quoting, embedded newlines and final CRLF without BOM', () => {
  const item = row('103');
  item.cells.D.value = 'Áo, "blue"\r\nM';
  const golden = header + '\r\nOrder 103,,2,"Áo, ""blue""\r\nM",BP-S,REF,Zoë,12 Main,,Boston,02108,MA,US,,https://example.invalid/design,,https://example.invalid/mockup'
    + ','.repeat(24) + 'express,,,,103' + ','.repeat(18) + '\r\n';
  assert.deepEqual(serializeCsv([item]), Buffer.from(golden, 'utf8'));
});
