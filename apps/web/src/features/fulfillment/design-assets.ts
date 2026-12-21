import type { components } from "../../lib/api/generated.ts";
import type { OrderDefinition } from "./order-projection.ts";

export type Asset = components["schemas"]["FulfillmentDesignAsset"];
export type Snapshot = { revision: number; matches: ReadonlyMap<string, Asset> };
type Reader = (query: { limit: number; cursor?: string; revision?: number }) => Promise<components["schemas"]["FulfillmentDesignAssetPage"]>;

export function usesCatalog(definition: OrderDefinition) {
  return definition.columns.some(column => column.map.op === "designCatalog");
}

export function catalogBound(definition: OrderDefinition, snapshot: Snapshot | undefined, revision: number | undefined) {
  return usesCatalog(definition) ? snapshot !== undefined && revision === snapshot.revision : revision === undefined;
}

async function visitAssets(read: Reader, visit: (asset: Asset) => void) {
  const cursors = new Set<string>();
  let revision: number | undefined, cursor: string | undefined;
  do {
    const page = await read(cursor ? { limit: 50, cursor, revision } : { limit: 50 });
    revision ??= page.revision;
    if (page.revision !== revision || (page.nextCursor && cursors.has(page.nextCursor))) throw new Error("Inconsistent catalog snapshot");
    for (const asset of page.items) visit(asset);
    cursor = page.nextCursor ?? undefined;
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return revision;
}

export async function readAssetNames(read: Reader) {
  const names = new Set<string>();
  await visitAssets(read, asset => {
    if (asset.extraUrls) for (const { name } of asset.extraUrls) names.add(name);
  });
  return names;
}

export async function readAssets(read: Reader, selected: ReadonlySet<string>): Promise<Snapshot> {
  const matches = new Map<string, Asset>();
  const ambiguous = new Set<string>();
  const revision = await visitAssets(read, asset => {
    if (!selected.has(asset.code) || ambiguous.has(asset.code)) return;
    if (matches.delete(asset.code)) ambiguous.add(asset.code);
    else matches.set(asset.code, asset);
  });
  return { revision, matches };
}
