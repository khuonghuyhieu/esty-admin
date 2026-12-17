import type { components } from "../../lib/api/generated.ts";
import type { EtsyFile } from "./etsy-file.ts";

export type ProductType = components["schemas"]["FulfillmentProductType"];
export type ProductPolicy = { configured: boolean; revision: number; keys: ReadonlySet<string> };

function comparisonKey(value: string) {
  return value.trim().normalize("NFC").toLowerCase().normalize("NFC");
}

export function keyError(value: string, id: string, rows: ProductType[]) {
  if (!value.trim()) return "Enter a product key.";
  if (/[-\p{Cc}]/u.test(value)) return "Remove hyphens and control characters.";
  if ([...value.trim()].length > 100) return "Use at most 100 characters.";
  const key = comparisonKey(value);
  if (rows.some(row => row.id !== id && comparisonKey(row.key) === key)) return "This key is already in use.";
}

export function matchesProduct(policy: ProductPolicy, sku: string) {
  if (!policy.configured) return true;
  const delimiter = sku.indexOf("-");
  return delimiter > 0 && policy.keys.has(comparisonKey(sku.slice(0, delimiter)));
}

export function visibleProducts<T extends { sku: string; receiptId: string }>(rows: T[], policy: ProductPolicy) {
  const items = policy.configured ? rows.filter(row => matchesProduct(policy, row.sku)) : rows;
  const receipts = new Set<string>();
  for (const item of items) receipts.add(item.receiptId);
  return { items, orderCount: receipts.size };
}

export function visibleFile(file: EtsyFile, policy: ProductPolicy): EtsyFile {
  if (!policy.configured) return file;
  const visible = visibleProducts(file.items, policy);
  const conflicts = new Set<string>();
  for (const item of visible.items) if (item.blocked) conflicts.add(item.receiptId);
  // Duplicate diagnostics describe validation of the original file, not selectable lines.
  return { ...visible, conflictOrders: conflicts.size, duplicateCount: file.duplicateCount };
}

export function productAccessLost(error: unknown) {
  return error instanceof Error && "code" in error && ["forbidden", "unauthenticated", "session_changed", "csrf_denied"].includes(String(error.code));
}

type Page<T> = { items: T[]; nextCursor: string | null; revision: number };
async function readProducts<T>(read: (cursor?: string, limit?: number) => Promise<Page<T>>, signal: AbortSignal,
  accept: (row: T) => void) {
  const cursors = new Set<string>();
  let cursor: string | undefined, revision: number | undefined;
  do {
    signal.throwIfAborted();
    const page = await read(cursor, 100);
    signal.throwIfAborted();
    if ((revision !== undefined && page.revision !== revision) || (!page.items.length && (cursor || page.nextCursor))) throw new Error("Product types changed");
    revision = page.revision;
    for (const row of page.items) accept(row);
    if (page.nextCursor === null) return revision;
    cursor = page.nextCursor;
    if (!cursor || cursors.has(cursor)) throw new Error("Repeated product page");
    cursors.add(cursor);
  } while (true);
}

export async function readProductTypes(read: (cursor?: string, limit?: number) => Promise<Page<ProductType>>, signal: AbortSignal) {
  const rows: ProductType[] = [], keys = new Set<string>();
  await readProducts(read, signal, row => {
    const key = comparisonKey(row.key);
    if (keys.has(key) || (rows.length && rows[rows.length - 1].id >= row.id)) throw new Error("Inconsistent product list");
    keys.add(key);
    rows.push(row);
  });
  return rows;
}

export async function readProductPolicy(read: (cursor?: string, limit?: number) => Promise<Page<string> & { configured: boolean }>, signal: AbortSignal): Promise<ProductPolicy> {
  const keys = new Set<string>();
  let configured: boolean | undefined;
  const revision = await readProducts<string>(async (cursor, limit) => {
    const page = await read(cursor, limit);
    if ((configured !== undefined && configured !== page.configured) || (!page.configured && page.items.length)) throw new Error("Inconsistent product settings");
    configured = page.configured;
    return page;
  }, signal, key => {
    if (keys.has(key) || !key || comparisonKey(key) !== key) throw new Error("Inconsistent product key");
    keys.add(key);
  });
  return { keys, revision, configured: configured! };
}
