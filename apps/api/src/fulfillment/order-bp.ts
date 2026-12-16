import { isDeepStrictEqual } from 'node:util';
import { AppError } from '../app-foundation/application/errors.js';
import { fields, type Row } from './configuration.js';
import type { Definition } from './definitions.js';
import { bpLayout } from './layout.js';

// Only pre-existing reservations can still render the immutable seed. Those
// reservations already contain the final values for its fifteen populated cells.
const populated = new Set<number>(Object.values(bpLayout.positions));
export const bpDefinition: Definition = {
  language: 1, format: 'csv', headerRow: 1, dataStart: 2, dataEnd: 21, excludeRows: [], omissions: [], lookups: {},
  columns: bpLayout.headers.map((label, index) => ({ label, position: index + 1,
    map: { op: populated.has(index + 1) ? 'manual' : 'empty' } })),
};

// Check all siblings before filtering by requested version or renderer. Old data may be ambiguous.
export const soleActiveTemplateSql = `t.active AND NOT EXISTS (
  SELECT FROM app_private.supplier_templates sibling
  WHERE (sibling.workspace_id,sibling.supplier_id)=(t.workspace_id,t.supplier_id)
    AND sibling.active AND sibling.id<>t.id)`;

// Both directory and new-work snapshots use v as the supplier_versions alias.
export const ordinaryVersionSql = `NOT (v.definition ? 'renderer')
  AND NOT (v.definition->'columns' @> '[{"map":{"op":"bpDefault"}}]'::jsonb)`;

export function isBpSeed(value: unknown, builtin: boolean) {
  if (!value || typeof value !== 'object' || !('renderer' in value)) return false;
  if (!builtin || !isDeepStrictEqual(value, { language: 1, format: 'csv', renderer: 'bp-v1',
    headers: bpLayout.headers, positions: Object.values(bpLayout.positions) })) throw new AppError('dependency_unavailable');
  return true;
}

export function bpRows(grid: readonly (readonly string[])[]): Row[] {
  return grid.map(values => {
    const cells = {} as Row['cells'];
    for (const field of fields) cells[field] = { value: values[bpLayout.positions[field] - 1]!, source: 'manual' };
    return { receiptId: cells.A.value, transactionId: cells.AS.value, cells, issues: [], additionalAddress: '' };
  });
}
