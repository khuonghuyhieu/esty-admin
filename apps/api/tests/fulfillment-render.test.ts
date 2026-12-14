import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Row } from '../src/fulfillment/configuration.js';
import { serializeCsv } from '../src/fulfillment/export.js';
import { bpLayout } from '../src/fulfillment/layout.js';
import { renderBpCsv, renderCsv } from '../src/fulfillment/render.js';

function parse(bytes: Buffer): string[][] {
  const text = bytes.toString('utf8');
  const records: string[][] = [];
  let row: string[] = [];
  const token = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n)/y;
  while (token.lastIndex < text.length) {
    const match = token.exec(text);
    assert.ok(match);
    row.push(match[1]?.replaceAll('""', '"') ?? match[2]!);
    if (match[3] === '\r\n') { records.push(row); row = []; }
  }
  assert.deepEqual(row, []);
  return records;
}

const invalid = { code: 'invalid_export' };

test('CSV preserves ordered duplicate and empty positions, exact IDs, spaces and Unicode', () => {
  const headers = ['', 'x', 'x', 'a,"b"', ''];
  const rows = [['9007199254740993', ' Áo ', 'a\rb', 'c\nd', ''], ['9007199254740994', '', 'e\u0301', '"猫"\r\n', '']];
  const bytes = renderCsv(headers, rows);
  assert.deepEqual(bytes, Buffer.from(',x,x,"a,""b""",\r\n9007199254740993, Áo ,"a\rb","c\nd",\r\n9007199254740994,,e\u0301,"""猫""\r\n",\r\n'));
  assert.deepEqual(parse(bytes), [headers, ...rows]);
});

test('unsafe prefixes in headers or values fail without rewriting', () => {
  for (const prefix of ['=', '+', '-', '@']) for (const padding of ['', ' \t\r\n', '\u200b\u0085\ufeff', '\0']) {
    const value = padding + prefix + '1';
    assert.throws(() => renderCsv([value], [['ok']]), invalid);
    assert.throws(() => renderCsv(['ok'], [[value]]), invalid);
  }
});

test('requires a bounded rectangular string grid with well-formed text', () => {
  for (const [headers, rows] of [[[], [[]]], [['x'], []], [['x'], [[]]], [['x'], [['a', 'b']]],
    [Array(101).fill(''), [Array(101).fill('')]], [['x'], Array(21).fill([''])], [['x'], [[1]]],
    [['x'], [Array(1)]], [['x'], [['\ud800']]], [['x'.repeat(2049)], [['']]], [['x'], [['x'.repeat(2049)]]]] as [string[], string[][]][]) {
    assert.throws(() => renderCsv(headers, rows), invalid);
  }
  assert.deepEqual(parse(renderCsv([''], [['']])), [[''], ['']]);
});

test('2 MiB includes UTF-8, doubled quotes, delimiters and final CRLF', () => {
  const headers = Array<string>(100).fill('');
  const rows = Array.from({ length: 20 }, () => [...headers]);
  let remaining = 2 * 1024 * 1024 - 21 * 101;
  for (const row of rows) for (let i = 0; i < row.length; i++) {
    if (remaining >= 4098) { row[i] = '"'.repeat(2048); remaining -= 4098; }
    else { row[i] = 'é'.repeat(Math.floor(remaining / 2)) + 'a'.repeat(remaining % 2); remaining = 0; }
  }
  assert.equal(renderCsv(headers, rows).length, 2 * 1024 * 1024);
  rows[19]![99] = 'x';
  assert.throws(() => renderCsv(headers, rows), invalid);
});

test('BP v1 delegates domain validation and matches positional bytes including 48 blanks', () => {
  const cell = (value: string) => ({ value, source: 'manual' as const });
  const item: Row = { receiptId: '101', transactionId: '102', issues: [], additionalAddress: '', cells: {
    A: cell('Order 101'), C: cell('2'), D: cell('Áo, "blue"\r\nM'), E: cell('BP-S'), F: cell('REF'),
    G: cell('Zoë'), H: cell('12 Main'), J: cell('Boston'), K: cell('02108'), L: cell('MA'), M: cell('US'),
    O: cell('https://example.invalid/design'), Q: cell('https://example.invalid/mockup'), AO: cell('express'), AS: cell('102'),
  } };
  const grid = ['Order 101', '', '2', 'Áo, "blue"\r\nM', 'BP-S', 'REF', 'Zoë', '12 Main', '', 'Boston', '02108', 'MA', 'US', '',
    'https://example.invalid/design', '', 'https://example.invalid/mockup', ...Array(23).fill(''), 'express', '', '', '', '102', ...Array(18).fill('')];
  const bytes = renderBpCsv([item]);
  assert.deepEqual(bytes, serializeCsv([item]));
  assert.deepEqual(bytes, renderCsv(bpLayout.headers, [grid]));
  assert.deepEqual(parse(bytes), [bpLayout.headers, grid]);
  assert.throws(() => renderBpCsv(Array(21).fill(item)), invalid);
  item.cells.D.value = '\u200b=1';
  assert.throws(() => renderBpCsv([item]), invalid);
  item.cells.D.value = 'safe';
  item.cells.C.value = '0';
  assert.throws(() => renderBpCsv([item]), invalid);
});
