import { AppError } from '../app-foundation/application/errors.js';
import { fields, type Row } from './configuration.js';
import { serializeCsv } from './export.js';

const maxBytes = 2 * 1024 * 1024;

function validateRows(rows: readonly unknown[]): void {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 20) throw new AppError('invalid_export');
}

function validateCell(value: string): void {
  if (typeof value !== 'string' || value.length > 2048 || !value.isWellFormed()
    || /^[\s\p{Cc}\p{Cf}]*[=+@-]/u.test(value)) throw new AppError('invalid_export');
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

export function renderBpCsv(rows: Row[]): Buffer {
  validateRows(rows);
  for (const row of rows) for (const field of fields) validateCell(row.cells[field].value);
  const bytes = serializeCsv(rows);
  if (bytes.length > maxBytes) throw new AppError('invalid_export');
  return bytes;
}
