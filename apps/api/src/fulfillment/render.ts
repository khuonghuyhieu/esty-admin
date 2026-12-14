import { zipSync } from 'fflate';
import { AppError } from '../app-foundation/application/errors.js';
import { fields, type Row } from './configuration.js';
import { serializeCsv } from './export.js';

const maxBytes = 2 * 1024 * 1024;

function validateRows(rows: readonly unknown[]): void {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 20) throw new AppError('invalid_export');
}

function validateText(value: string): void {
  if (typeof value !== 'string' || value.length > 2048 || !value.isWellFormed()) throw new AppError('invalid_export');
}

function validateCell(value: string): void {
  validateText(value);
  if (/^[\s\p{Cc}\p{Cf}]*[=+@-]/u.test(value)) throw new AppError('invalid_export');
}

export function renderCsv(headers: readonly string[], rows: readonly (readonly string[])[]): Buffer {
  validateRows(rows);
  if (!Array.isArray(headers) || headers.length < 1 || headers.length > 100) throw new AppError('invalid_export');
  const records: string[] = [];
  let remaining = maxBytes;
  for (let index = -1; index < rows.length; index++) {
    const row = index === -1 ? headers : rows[index];
    if (!Array.isArray(row) || row.length !== headers.length) throw new AppError('invalid_export');
    remaining -= row.length + 1; // Commas and CRLF.
    const cells: string[] = [];
    for (const value of row) {
      validateCell(value);
      const encoded = /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
      remaining -= Buffer.byteLength(encoded);
      if (remaining < 0) throw new AppError('invalid_export');
      cells.push(encoded);
    }
    records.push(cells.join(','));
  }
  return Buffer.from(records.join('\r\n') + '\r\n');
}

const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageNs = 'http://schemas.openxmlformats.org/package/2006';
const contentTypes = Buffer.from(`<Types xmlns="${packageNs}/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`);

function relationship(type: string, target: string): Buffer {
  return Buffer.from(`<Relationships xmlns="${packageNs}/relationships"><Relationship Id="rId1" Type="${relationships}/${type}" Target="${target}"/></Relationships>`);
}

const rootRels = relationship('officeDocument', 'xl/workbook.xml');
const workbookRels = relationship('worksheet', 'worksheets/sheet1.xml');

function xmlText(value: string): string {
  validateText(value);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(value)) throw new AppError('invalid_export');
  // Escape literal SpreadsheetML escape sequences before XML entity encoding.
  return value.replace(/_(?=x[\da-f]{4}_)/gi, '_x005F_')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('\r', '&#13;');
}

export function renderXlsx(headers: readonly string[], rows: readonly (readonly string[])[], sheet: string): Buffer {
  validateRows(rows);
  if (!Array.isArray(headers) || headers.length < 1 || headers.length > 100
    || typeof sheet !== 'string' || sheet.length > 31 || !sheet.trim() || /^'|'$|[\\/:?*[\]]/.test(sheet)
    || /^history$/i.test(sheet)) throw new AppError('invalid_export');
  const name = xmlText(sheet).replaceAll('"', '&quot;').replaceAll('\n', '&#10;').replaceAll('\t', '&#9;');
  const workbook = Buffer.from(`<workbook xmlns="${spreadsheet}" xmlns:r="${relationships}"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  const parts = [contentTypes, rootRels, workbookRels, workbook];
  let remaining = 20 * 1024 * 1024 - parts.reduce((sum, part) => sum + part.length, 0);
  const chunks: string[] = [];
  function append(xml: string): void {
    remaining -= Buffer.byteLength(xml);
    if (remaining < 0) throw new AppError('invalid_export');
    chunks.push(xml);
  }
  append(`<worksheet xmlns="${spreadsheet}"><sheetData>`);
  for (let r = 1; r <= rows.length + 1; r++) {
    const row = r === 1 ? headers : rows[r - 2];
    if (!Array.isArray(row) || row.length !== headers.length) throw new AppError('invalid_export');
    append(`<row r="${r}">`);
    for (let i = 0; i < row.length; i++) {
      const col = (i < 26 ? '' : String.fromCharCode(64 + Math.floor(i / 26))) + String.fromCharCode(65 + i % 26);
      append(`<c r="${col}${r}" t="inlineStr"><is><t xml:space="preserve">${xmlText(row[i])}</t></is></c>`);
    }
    append('</row>');
  }
  append('</sheetData></worksheet>');
  // ZIP stores local wall time, not UTC.
  const bytes = zipSync({
    '[Content_Types].xml': contentTypes,
    '_rels/.rels': rootRels,
    'xl/workbook.xml': workbook,
    'xl/_rels/workbook.xml.rels': workbookRels,
    'xl/worksheets/sheet1.xml': Buffer.from(chunks.join('')),
  }, { mtime: new Date(2000, 0, 1), level: 6 });
  if (bytes.length > maxBytes) throw new AppError('invalid_export');
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export function renderBpCsv(rows: Row[]): Buffer {
  validateRows(rows);
  for (const row of rows) for (const field of fields) validateCell(row.cells[field].value);
  const bytes = serializeCsv(rows);
  if (bytes.length > maxBytes) throw new AppError('invalid_export');
  return bytes;
}
