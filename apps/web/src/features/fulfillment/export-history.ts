import type { OrderTransport, Output, Receipt } from "./order-operations.ts";

export type SupplierExport = {
  key: string;
  receipt?: Receipt;
  files: { id: string; output?: Output }[];
  exportedAt?: string;
  failed: number;
  pending: number;
};

export async function readSupplierOutputs(client: Pick<OrderTransport, "outputs">, shopId: string) {
  const outputs = new Map<string, Output>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await client.outputs(shopId, cursor, 100);
    for (const output of page.items) {
      if (output.kind === "legacy") continue;
      if (outputs.has(output.id)) throw new Error("Output history changed");
      outputs.set(output.id, output);
    }
    cursor = page.nextCursor ?? undefined;
    if (cursor && cursors.has(cursor)) throw new Error("Output pagination stalled");
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return outputs;
}

// Receipts are scoped to the actor, but other authorized shop files can still be listed.
export function supplierExports(receipts: readonly Receipt[], outputs: ReadonlyMap<string, Output>) {
  const used = new Set<string>();
  const cards: SupplierExport[] = [];
  for (const receipt of receipts) {
    if ("state" in receipt && receipt.state === "closed") continue;
    const card: SupplierExport = { key: `save:${receipt.operationId}`, receipt, files: [], failed: 0, pending: 0 };
    if ("state" in receipt) card.pending++;
    else for (const group of receipt.groups) {
      if (group.state === "pending") card.pending++;
      else if (group.state === "failed") card.failed++;
      else {
        const id = group.outputId;
        const output = outputs.get(id);
        used.add(id);
        card.files.push({ id, output });
        if (output && (!card.exportedAt || Date.parse(output.exportedAt) > Date.parse(card.exportedAt))) card.exportedAt = output.exportedAt;
      }
    }
    cards.push(card);
  }
  for (const [id, output] of outputs) if (!used.has(id)) {
    cards.push({ key: `file:${id}`, files: [{ id, output }], exportedAt: output.exportedAt, failed: 0, pending: 0 });
  }
  return cards;
}
