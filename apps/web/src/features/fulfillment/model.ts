import type { components } from "../../lib/api/generated";
// UI view models adapted from the frozen canonical transport at the client boundary.
export const fields = [
  { key: "A", label: "Name", shared: true },
  { key: "C", label: "Lineitem quantity", shared: false },
  { key: "D", label: "Lineitem name", shared: false },
  { key: "E", label: "Lineitem sku", shared: false },
  { key: "F", label: "Reference Sku", shared: false },
  { key: "G", label: "Shipping Name", shared: true },
  { key: "H", label: "Shipping Address1", shared: true },
  { key: "J", label: "Shipping City", shared: true },
  { key: "K", label: "Shipping Zip", shared: true },
  { key: "L", label: "Shipping Province", shared: true },
  { key: "M", label: "Shipping Country", shared: true },
  { key: "O", label: "Design front url", shared: false },
  { key: "Q", label: "Mockup front url", shared: false },
  { key: "AO", label: "Shipping method", shared: true },
  { key: "AS", label: "Reference item id", shared: false },
] as const;
export type Field = components["schemas"]["FulfillmentField"];
export type Source = "Etsy" | "File" | "Configuration" | "Manual";
export interface Cell { value: string; source: Source; issue?: string }
export interface Shop { id: string; name: string }
export interface Variant { option: string; value: string }
export interface Rule { variants: Variant[]; sku: string }
export interface Artwork { code: string; url: string }
export interface CatalogItem { sku: string; product: string; facility: string; color: string; size: string }
export interface Configuration {
  revision: number; mappingRevision: number; artworkRevision: number; catalogRevision: number; connectionRevision: number; shops: Shop[]; shopId: string | null; enabled: boolean;
  rules: Rule[]; artwork: Artwork[]; catalog: CatalogItem[]; catalogNextOffset: number | null;
}
export interface CatalogPreview { id: string; revision: number; items: CatalogItem[]; issues: string[]; affectedReferences: string[] }
export interface Item {
  receiptId: string; transactionId: string; title: string; quantity: number; sku: string; variants: Variant[];
  variantsUnavailable: boolean; status: string; priorExport: string | null;
  thumbnail: components["schemas"]["FulfillmentPickerThumbnail"] | null;
  deliveryLocality: string | null; shippingMethod: string | null; shippingUpgrade: string | null;
}
export type Selection = Pick<Item, "receiptId" | "transactionId">;
export interface ItemPage { items: Item[]; nextCursor: string | null; maxCreated: string; connectionRevision: number }
export interface PreviewRow extends Selection { title: string; cells: Record<Field, Cell>; additionalAddress: string | null }
export interface Draft { id: string; revision: number; shopId: string; selection: Selection[]; rows: PreviewRow[]; state: "editing" | "reviewed" | "ready" | "exported"; previewComplete: boolean; remainingReceiptIds: string[] }
export interface Edit { scope: "receipt" | "item"; id: string; field: Field; value: string | null }
export interface Batch { id: string; shopName: string; exportedAt: string; orderCount: number; itemCount: number }
export interface BatchDetail extends Batch { rows: PreviewRow[] }
export interface BatchPage { items: Batch[]; nextCursor: string | null }

export function editKey(row: Selection, field: typeof fields[number]): string {
  return `${field.shared ? "receipt" : "item"}:${field.shared ? row.receiptId : row.transactionId}:${field.key}`;
}
export function pendingEdits(values: Record<string, string | null>): Edit[] {
  return Object.entries(values).map(([key, value]) => {
    const [scope, id, field] = key.split(":");
    return { scope: scope as Edit["scope"], id, field: field as Field, value };
  });
}
export function validateCell(field: Field, value: string): string | null {
  if (!value.trim()) return "Enter a value.";
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) return "Remove control characters.";
  if (field === "C" && (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))) return "Enter a positive whole number.";
  if (field === "AO" && !["standard", "express"].includes(value)) return "Choose standard or express.";
  if (field === "O" || field === "Q") {
    try { const url = new URL(value); if (url.protocol !== "https:" || url.username || url.password) return "Enter an HTTPS URL without credentials."; }
    catch { return "Enter an HTTPS URL."; }
  }
  return null;
}
export function configurationIssue(config: Configuration): string | null {
  if (config.enabled && !config.shopId) return "Choose a connected shop for this assignment.";
  const rules = new Set<string>(), codes = new Set<string>();
  for (const rule of config.rules) {
    if (!rule.sku.trim() || !rule.variants.length || rule.variants.some(pair => !pair.option.trim() || !pair.value.trim())) return "Each variant rule needs at least one option/value pair and a BP SKU.";
    const pairs = rule.variants.map(pair => [pair.option.trim().toLowerCase(), pair.value.trim().toLowerCase()] as const);
    if (new Set(pairs.map(pair => pair[0])).size !== pairs.length) return "Use each option only once in a rule.";
    const key = JSON.stringify(pairs.sort(([a], [b]) => a.localeCompare(b)));
    if (rules.has(key)) return "Duplicate variant combination. Keep one BP SKU per combination.";
    rules.add(key);
  }
  for (const artwork of config.artwork) {
    if (!artwork.code.trim() || artwork.code !== artwork.code.trim()) return "Enter an artwork code without surrounding spaces.";
    if (codes.has(artwork.code)) return "Duplicate artwork code. Keep one front artwork URL per code.";
    codes.add(artwork.code);
    const issue = validateCell("O", artwork.url);
    if (issue) return issue;
  }
  return null;
}
