import { zipSync } from "fflate";
import type { Edit } from "./order-projection.ts";

export type Identity = { transactionId: string; receiptId: string };
export type Assignment = { groupId: string; supplierId: string; versionId: string; transactionIds: string[]; edits: Edit[] };
export type Run = { runId: string; shopId: string; connectionRevision: number; revision: number; selection: Identity[];
  groups: (Assignment & { headers?: string[]; grid?: string[][]; gridDigest?: string; supplierRevision?: number; catalogRevision?: number;
    configurationRevision?: number; assignmentRevision?: number; templateId?: string; templateRevision?: number })[];
  issues: { transactionId: string; position: number; code: string }[] };
export type Retry = { operationId: string; groupId: string };
type Reference = { groupId: string; gridDigest: string; retryOf?: Retry };
export type FileGroup = Reference & { supplierId: string; supplierRevision: number; assignmentRevision: number; configurationRevision: number; catalogRevision?: number;
  versionId: string; rows: (Identity & { quantity: number; cells: string[] })[] };
export type Manifest = { shopId: string; connectionRevision: number } & (
  { source: "etsy"; runId: string; expectedRevision: number; groups: Reference[] } | { source: "csv" | "xlsx"; groups: FileGroup[] });
export type Result = { groupId: string } & ({ state: "pending" } | { state: "saved"; outputId: string } | { state: "failed"; code: string });
export type Receipt = { operationId: string } & ({ state: "issued" | "closed" } | { groups: Result[] });
export type Output = { kind: "legacy" | "output"; id: string; exportedAt: string; supplier: string; versionId: string | null; lineCount: number; sha256: string };
type Page<T> = { items: T[]; nextCursor: string | null };
// The caller supplies one authorized generation/lifetime. No API module enters this bundle.
export interface OrderTransport {
  createRun(body: { shopId: string; expectedConnectionRevision: number; selection: Identity[] }): Promise<Run>;
  updateRun(id: string, body: { expectedRevision: number; selection: Identity[]; groups: Assignment[] }): Promise<Run>;
  previewRun(id: string, body: { expectedRevision: number }): Promise<Run | { remaining: number }>;
  preflight(body: Manifest): void;
  issueKey(shopId: string): Promise<{ operationId: string }>;
  submit(body: Manifest & { operationId: string }): Promise<Receipt>;
  operation(id: string): Promise<Receipt>;
  operations(shopId: string, cursor?: string, limit?: number): Promise<Page<Receipt>>;
  closeUnseen(id: string, shopId: string): Promise<Receipt>;
  closeGroup(id: string, groupId: string): Promise<Receipt>;
  outputs(shopId: string, cursor?: string, limit?: number): Promise<Page<Output>>;
  output(id: string): Promise<{ output: Output }>;
  file(id: string, expectedSha256?: string): Promise<{ blob: Blob; filename: string; sha256: string }>;
}

export async function sha256(bytes: BufferSource) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}
export function gridDigest(headers: string[], rows: string[][]) {
  return sha256(new TextEncoder().encode(JSON.stringify([headers, rows])));
}
export function checkRequest(body: unknown) {
  if (new TextEncoder().encode(JSON.stringify(body)).length > 512 * 1024) throw new RangeError("Reduce the selection to fit 512 KiB.");
}
export function unresolved(receipt: Receipt) {
  return "state" in receipt ? receipt.state === "issued" : receipt.groups.some(group => group.state === "pending");
}

export async function previewOrders(client: OrderTransport, shopId: string, connectionRevision: number, groups: Assignment[], selection: Identity[]) {
  const run = await client.createRun({ shopId, expectedConnectionRevision: connectionRevision, selection });
  const patch = { expectedRevision: run.revision, selection, groups };
  checkRequest(patch);
  const updated = await client.updateRun(run.runId, patch);
  for (let step = 0; step <= selection.length; step++) {
    const result = await client.previewRun(run.runId, { expectedRevision: updated.revision });
    if ("remaining" in result) continue;
    if (result.shopId !== shopId || result.connectionRevision !== connectionRevision || result.runId !== run.runId || result.revision !== updated.revision + 1
      || result.groups.length !== groups.length || result.selection.length !== selection.length
      || selection.some((line, i) => line.transactionId !== result.selection[i].transactionId || line.receiptId !== result.selection[i].receiptId)) throw new Error("Stale selection");
    for (const [index, group] of result.groups.entries()) {
      const expected = groups[index];
      if (group.versionId !== expected.versionId || group.supplierId !== expected.supplierId || group.groupId !== expected.groupId
        || JSON.stringify(group.transactionIds) !== JSON.stringify(expected.transactionIds) || !group.headers || !group.grid
        || group.grid.length !== expected.transactionIds.length || group.grid.some(row => row.length !== group.headers!.length)
        || await gridDigest(group.headers, group.grid) !== group.gridDigest) throw new Error("Stale preview");
    }
    return result;
  }
  throw new Error("Preview stalled");
}

const fileLimit = 2 * 1024 * 1024, archiveLimit = 20 * fileLimit;
export async function originals(client: OrderTransport, ids: string[], zip: boolean, progress: (done: number) => void) {
  if (!ids.length || ids.length > 20 || new Set(ids).size !== ids.length || (!zip && ids.length !== 1)) throw new RangeError("Invalid output count");
  const files: Record<string, Uint8Array> = {};
  let size = 0, archive = 22;
  for (const [index, id] of ids.entries()) {
    const { output } = await client.output(id);
    if (output.id !== id || !/^[a-zA-Z0-9-]+$/.test(id)) throw new Error("Output mismatch");
    const { blob, filename, sha256: digest } = await client.file(id, output.sha256);
    const extension = filename.endsWith(".xlsx") ? "xlsx" : "csv";
    const mime = extension === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv";
    if (!filename.endsWith(`.${extension}`) || blob.type.split(";")[0] !== mime || !blob.size || blob.size > fileLimit || digest !== output.sha256) throw new Error("Invalid original");
    const name = `${id}.${extension}`;
    size += blob.size;
    // Stored ZIP: local header + central entry + two ASCII names; no extra fields.
    archive += blob.size + 76 + 2 * name.length;
    if (size > archiveLimit || archive > archiveLimit) throw new RangeError("ZIP exceeds 40 MiB");
    const bytes = await blob.arrayBuffer();
    if (await sha256(bytes) !== digest) throw new Error("Digest mismatch");
    progress(index + 1);
    if (!zip) return { blob, name };
    files[name] = new Uint8Array(bytes);
  }
  const bytes = zipSync(files, { level: 0 });
  if (bytes.length > archiveLimit) throw new RangeError("ZIP exceeds 40 MiB");
  return { blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/zip" }), name: "orders.zip" };
}
