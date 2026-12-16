import type { OrderDefinition } from "./order-projection.ts";

export function columnLetter(position: number) {
  let label = "";
  for (let n = position; n > 0; n = Math.floor((n - 1) / 26)) {
    label = String.fromCharCode(65 + (n - 1) % 26) + label;
  }
  return label;
}

// Filtering is display-only. The complete positional grid still drives validation and save.
export function mappedPositions(columns: OrderDefinition["columns"], hasIssue: (position: number) => boolean) {
  return columns.filter(column => column.map.op !== "empty" || hasIssue(column.position)).map(column => column.position);
}

type Sheet = { versionId: string; rows: readonly { line: { transactionId: string } }[] };
export type SheetChoice = { versionId: string } | { transactionId: string };

// A newly resolved assignment follows the item, not its previous destination or group index.
export function selectedSheet(sheets: readonly Sheet[], choice?: SheetChoice) {
  if (!choice) return 0;
  const index = "versionId" in choice
    ? sheets.findIndex(sheet => sheet.versionId === choice.versionId)
    : sheets.findIndex(sheet => sheet.rows.some(row => row.line.transactionId === choice.transactionId));
  return Math.max(0, index);
}

// A rejected value remains in the edit map. Only a different value supersedes the server issue.
export function pendingCorrection(changes: ReadonlyMap<number, string>, position: number, gridRow: readonly string[]) {
  return changes.has(position) && changes.get(position) !== gridRow[position - 1];
}
