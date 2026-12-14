import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type { Row } from '../src/fulfillment/configuration.js';
import { serializeCsv } from '../src/fulfillment/export.js';
import { bpLayout } from '../src/fulfillment/layout.js';
import { renderBpCsv, renderCsv, renderXlsx } from '../src/fulfillment/render.js';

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
    assert.throws(() => renderXlsx(headers, rows, 'Orders'), invalid);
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

// Independent ZIP, XML and SpreadsheetML decoding, without a second runtime dependency.
function parseWorkbook(bytes: Buffer) {
  const result = spawnSync('python3', ['-c', String.raw`
import io, json, re, sys, zipfile, xml.etree.ElementTree as ET
z = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
assert sorted(z.namelist()) == sorted(['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml'])
parts = {p: ET.fromstring(z.read(p)) for p in z.namelist()}
assert {i.date_time for i in z.infolist()} == {(2000,1,1,0,0,0)}
ns = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
rid = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
def target(path, key):
    rel, = parts[path]
    assert rel.get('Id') == key and rel.get('TargetMode') is None
    return rel.attrib['Target']
book = parts[target('_rels/.rels', 'rId1')]
sheet, = book.find(ns+'sheets')
page = parts['xl/'+target('xl/_rels/workbook.xml.rels', sheet.attrib[rid])]
assert page.tag == ns+'worksheet' and not page.findall('.//'+ns+'f')
def decode(text):
    return re.sub(r'_x([0-9a-fA-F]{4})_', lambda m: chr(int(m[1],16)), text)
def column(n):
    return '' if n == 0 else column((n-1)//26) + chr(65+(n-1)%26)
grid = []
for r, row in enumerate(page.find(ns+'sheetData'), 1):
    assert row.get('r') == str(r)
    values = []
    for c, cell in enumerate(row, 1):
        assert cell.tag == ns+'c' and cell.get('r') == column(c)+str(r) and cell.get('t') == 'inlineStr'
        text = cell.find(ns+'is/'+ns+'t')
        assert text.get('{http://www.w3.org/XML/1998/namespace}space') == 'preserve'
        values.append(decode(text.text or ''))
    grid.append(values)
print(json.dumps([decode(sheet.attrib['name']), grid]))
`], { input: bytes, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('XLSX round-trips exact positional strings, never formulas or active workbook content', () => {
  const sheet = 'Đơn & "猫"';
  const headers = ['', '=1', 'x', 'x', '+1', '-1', '@test', '', '', ''];
  const rows = [['', '9007199254740993', '000001', ' \t=2+2 ', '+SUM(A1)', '-1', '@name', 'e\u0301猫🌿', 'a\rb\r\nc\nd', ''],
    ['', '</t><f>1</f>&"', '_x000D_', '_x005F_x0041_', '  ', '\t', '', 'Đơn', ']]>', '']];
  const bytes = renderXlsx(headers, rows, sheet);
  assert.deepEqual(bytes, renderXlsx(headers, rows, sheet));
  assert.deepEqual(parseWorkbook(bytes), [sheet, [headers, ...rows]]);
});

test('XLSX rejects XML-illegal text and invalid worksheet names', () => {
  for (const bad of ['\0', '\b', '\v', '\f', '\x1f', '\ufffe', '\uffff', '\udc00']) {
    assert.throws(() => renderXlsx([bad], [['']], 'Orders'), invalid);
    assert.throws(() => renderXlsx([''], [[bad]], 'Orders'), invalid);
    assert.throws(() => renderXlsx([''], [['']], 'Orders' + bad), invalid);
  }
  for (const sheet of ['', ' ', 'a'.repeat(32), "'start", "end'", 'History', ...'[]*?:/\\']) {
    assert.throws(() => renderXlsx([''], [['']], sheet), invalid);
  }
});

test('XLSX bounds actual archive and expanded XML independently at maximum dimensions', () => {
  const headers = Array<string>(100).fill('');
  const rows = Array.from({ length: 20 }, () => [...headers]);
  rows[19]![99] = 'a'.repeat(2048);
  const sheet = 'a'.repeat(31);
  assert.deepEqual(parseWorkbook(renderXlsx(headers, rows, sheet)), [sheet, [headers, ...rows]]);
  for (const row of rows) row.fill('&'.repeat(2048));
  assert.throws(() => renderXlsx(Array(100).fill('&'.repeat(2048)), rows, sheet), invalid);
  let seed = 0;
  for (const row of rows) for (let i = 0; i < row.length; i++) {
    row[i] = createHash('shake256', { outputLength: 1536 }).update(String(seed++)).digest('base64');
  }
  assert.throws(() => renderXlsx(headers, rows, sheet), invalid);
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
