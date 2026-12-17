import { cell, decimal, digest, format, integer, list, literal, nullableId, object, revision, text, union, uuid, type Value } from "./dynamic-shape.ts";

export const groupId = text(64, /^[a-z0-9][a-z0-9-]*$/);
const identity = { receiptId: decimal, transactionId: decimal };
const member = { ...identity, quantity: integer(1, 999999999) };
const cells = list(cell, 100, 1);
const rows = list(object({ ...member, cells }), 20, 1);
const selectionShape = list(object(identity), 20, 1);
function selection(v: unknown): v is Value<typeof selectionShape> {
  return selectionShape(v) && new Set(v.map(row => row.transactionId)).size === v.length;
}
const position = integer(1, 100);
const edit = object({ versionId: uuid, transactionId: decimal, position, value: cell });
const choice = { groupId, supplierId: uuid, versionId: uuid, transactionIds: list(decimal, 20, 1), edits: list(edit, 2000) };
const writableRevision = integer(1, 2147483646);
const revisions = { supplierRevision: writableRevision, assignmentRevision: writableRevision, configurationRevision: writableRevision };
const projected = object({ ...choice, ...revisions, code: text(32, /^[A-Z0-9]+$/), templateId: uuid, templateRevision: writableRevision,
  gridDigest: digest, headers: cells, grid: list(cells, 20, 1) }, { catalogRevision: integer(0) });
const update = object({ expectedRevision: writableRevision, selection, groups: list(object(choice), 20, 1) });
function disjoint({ selection, groups }: Pick<Value<typeof update>, "selection" | "groups">) {
  const remaining = new Map(selection.map((s, i) => [s.transactionId, i]));
  if (new Set(groups.map(g => g.groupId)).size !== groups.length) return false;
  for (const group of groups) {
    let last = -1;
    for (const id of group.transactionIds) {
      const index = remaining.get(id);
      if (index === undefined || index <= last) return false;
      remaining.delete(id);
      last = index;
    }
    const edits = new Set<string>();
    for (const edit of group.edits) {
      const key = `${edit.transactionId}:${edit.position}`;
      if (edit.versionId !== group.versionId || !group.transactionIds.includes(edit.transactionId) || edits.has(key)) return false;
      edits.add(key);
    }
  }
  return !remaining.size;
}
function patch(v: unknown): v is Value<typeof update> { return update(v) && disjoint(v); }
const issue = object({ transactionId: decimal, position, code: literal("required", "unresolved", "invalid_choice", "too_long", "invalid_url", "unsafe_text") });
const runShape = object({ runId: uuid, shopId: decimal, connectionRevision: writableRevision, revision, selection,
  groups: list(union(object(choice), projected), 20), issues: list(issue, 2000) });
export function run(v: unknown): v is Value<typeof runShape> {
  return runShape(v) && (!v.groups.length || disjoint(v)) && v.issues.every(i => v.selection.some(s => s.transactionId === i.transactionId));
}
const remaining = object({ remaining: integer(1, 20) });
const shop = object({ shopId: decimal });
const operationId = uuid;
const common = { operationId, shopId: decimal, connectionRevision: writableRevision };
const reference = { groupId, gridDigest: digest };
const retry = { retryOf: object({ groupId, operationId }) };
const manifest = union(object({ ...common, source: literal("etsy"), runId: uuid, expectedRevision: writableRevision, groups: list(object(reference, retry), 20, 1) }),
  object({ ...common, source: format, groups: list(object({ ...reference, ...revisions, supplierId: uuid, versionId: uuid, rows }, { ...retry, catalogRevision: integer(0) }), 20, 1) }));
export function submission(v: unknown): v is Value<typeof manifest> {
  if (!manifest(v) || new Set(v.groups.map(g => g.groupId)).size !== v.groups.length) return false;
  const seen = new Set<string>();
  if (v.source !== "etsy") for (const group of v.groups) for (const row of group.rows) {
    if (seen.has(row.transactionId) || seen.size >= 20 || row.cells.length !== group.rows[0].cells.length) return false;
    seen.add(row.transactionId);
  }
  return true;
}
const result = union(object({ groupId, state: literal("pending") }), object({ groupId, state: literal("saved"), outputId: uuid }),
  object({ groupId, state: literal("failed"), code: literal("closed", "stale_preview", "connection_changed", "already_exported", "invalid_export", "too_large") }));
const reservedShape = object({ operationId, groups: list(result, 20, 1) });
function reserved(v: unknown): v is Value<typeof reservedShape> {
  return reservedShape(v) && new Set(v.groups.map(g => g.groupId)).size === v.groups.length;
}
const receipt = union(reserved, object({ operationId, state: literal("issued", "closed") }));
const timestamp = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v));
const metadata = { id: uuid, exportedAt: timestamp, supplier: text(100, /\S/), lineCount: integer(1, 20), sha256: digest };
const summary = union(object({ ...metadata, kind: literal("legacy"), versionId: literal(null) }),
  object({ ...metadata, kind: literal("output"), versionId: uuid }));
const detail = object({ output: summary, rows, membership: list(object(member), 20, 1) });
function output(v: unknown): v is Value<typeof detail> {
  if (!detail(v) || v.output.lineCount !== v.rows.length || v.rows.length !== v.membership.length) return false;
  const byId = new Map(v.membership.map(m => [m.transactionId, m]));
  return v.rows.every(row => {
    const match = byId.get(row.transactionId);
    return match && match.receiptId === row.receiptId && match.quantity === row.quantity && byId.delete(row.transactionId)
      && row.cells.length === (v.output.kind === "legacy" ? 63 : v.rows[0].cells.length);
  });
}
export const orders = {
  createRun: { method: "POST", path: "runs", input: object({ shopId: decimal, expectedConnectionRevision: writableRevision, selection }), output: run },
  run: { method: "GET", path: "runs/:id", output: run },
  updateRun: { method: "PATCH", path: "runs/:id", input: patch, output: run },
  previewRun: { method: "POST", path: "runs/:id/preview", input: object({ expectedRevision: writableRevision }), output: union(run, remaining) },
  issueKey: { method: "POST", path: "operation-keys", input: shop, output: object({ operationId }) },
  submit: { method: "POST", path: "operations", input: submission, output: reserved },
  operation: { method: "GET", path: "operations/:id", output: receipt },
  operations: { method: "GET", path: "operations", output: object({ items: list(receipt, 100), nextCursor: nullableId }) },
  closeUnseen: { method: "POST", path: "operations/:id/close-unseen", input: shop, output: receipt },
  closeGroup: { method: "POST", path: "operations/:id/groups/:group/close", input: object({ expectedState: literal("pending") }), output: reserved },
  outputs: { method: "GET", path: "outputs", output: object({ items: list(summary, 100), nextCursor: nullableId }) },
  output: { method: "GET", path: "outputs/:id", output },
  file: { method: "GET", path: "outputs/:id/file", output: "original" },
} as const;
