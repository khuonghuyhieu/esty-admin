import { AppError } from '../app-foundation/application/errors.js';
import { fields, isPurchasedField, type Field, type Row } from './configuration.js';
import type { Definition, Edit, SourceField } from './definitions.js';
import type { SourceItem } from './etsy-source.js';
import { bpLayout } from './layout.js';
import { consistentReceipts, fieldIssue, projectItem } from './preview.js';
import type { ProjectionIssue } from './projection.js';
import type { Configuration } from './repository.js';

const positions = new Map<number, Field>(fields.map(field => [bpLayout.positions[field], field]));
const purchased: Partial<Record<Field, SourceField>> = { A: 'receiptId', C: 'quantity', AS: 'transactionId' };
export const bpDefinition: Definition = {
  language: 1, format: 'csv', headerRow: 1, dataStart: 2, dataEnd: 21, excludeRows: [], omissions: [], lookups: {},
  columns: bpLayout.headers.map((label, index) => {
    const position = index + 1, field = positions.get(position);
    if (!field) return { label, position, map: { op: 'empty' } };
    const source = purchased[field];
    return { label, position, required: true, map: source ? { op: 'source', field: source } : { op: 'manual' },
      type: field === 'O' || field === 'Q' ? 'url' : 'text', choices: field === 'AO' ? ['standard', 'express'] : undefined };
  }),
};

export function bpRows(grid: readonly (readonly string[])[]): Row[] {
  return grid.map(values => {
    const cells = {} as Row['cells'];
    for (const field of fields) cells[field] = { value: values[bpLayout.positions[field] - 1]!, source: 'manual' };
    return { receiptId: cells.A.value, transactionId: cells.AS.value, cells, issues: [], additionalAddress: '' };
  });
}

export function projectBp(items: SourceItem[], config: Configuration, edits: Edit[]) {
  const issues: ProjectionIssue[] = [];
  const grid = items.map(item => {
    const { row } = projectItem(item, config, []);
    const values = Array<string>(bpLayout.headers.length).fill('');
    const corrected = new Set<Field>();
    for (const edit of edits) {
      if (edit.transactionId !== row.transactionId) continue;
      const field = positions.get(edit.position);
      if (!field || isPurchasedField(field) || corrected.has(field)) throw new AppError('invalid_request');
      corrected.add(field); row.cells[field].value = edit.value;
    }
    for (const field of fields) {
      const position = bpLayout.positions[field], value = row.cells[field].value;
      values[position - 1] = value;
      if (fieldIssue(field, value) || ((field === 'O' || field === 'Q') && !value.startsWith('https://'))
        || (!corrected.has(field) && row.issues.some(issue => issue.field === field))) {
        issues.push({ position, transactionId: row.transactionId, code: value ? 'invalid_choice' : 'required' });
      }
    }
    return values;
  });
  if (!consistentReceipts(bpRows(grid))) throw new AppError('invalid_export');
  return { grid, issues };
}
