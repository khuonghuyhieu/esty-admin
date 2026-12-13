import type { Batch, Draft } from "./model.ts";

export type ExportIntent = { draft: Draft; key: string; remaining: string[] | null };
type Result = { state: "validating"; remainingReceiptIds: string[] } | { state: "exported"; batch: Batch };

// Only advance a successful, shrinking validation. Errors always return control to the owner.
export async function validateExport(intent: ExportIntent, submit: (draft: Draft, key: string) => Promise<Result>, progress: (intent: ExportIntent) => void) {
  let pending = new Set(intent.remaining ?? intent.draft.selection.map(item => item.receiptId));
  const limit = pending.size;
  for (let request = 0; request < limit; request++) {
    const result = await submit(intent.draft, intent.key);
    if (result.state === "exported") return result.batch;
    const remaining = result.remainingReceiptIds;
    if (!remaining.length || remaining.length >= pending.size || !remaining.every(id => pending.has(id))) return null;
    const next = new Set(remaining);
    if (next.size !== remaining.length) return null;
    progress({ ...intent, remaining });
    pending = next;
  }
  return null;
}
