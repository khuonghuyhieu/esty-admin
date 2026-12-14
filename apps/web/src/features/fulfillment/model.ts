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
export type Source = "Etsy" | "File" | "Configuration" | "Manual" | "Default";
export function purchasedField(field: Field) {
  return field === "A" || field === "C" || field === "AS";
}
export interface Cell { value: string; source: Source; issue?: string; legacyOverride?: string }
export interface Shop { id: string; name: string }
export interface Variant { option: string; value: string }
export type Rule = Omit<components["schemas"]["FulfillmentRule"], "variants"> & { variants: Variant[] };

export function decodeLabel(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (all, entity: string) => {
    const named: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " };
    if (entity[0] !== "#") return named[entity.toLowerCase()] ?? all;
    const hex = entity[1]?.toLowerCase() === "x", code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : all;
  }).normalize("NFC").trim();
}
export type Artwork = components["schemas"]["FulfillmentArtworkEntry"];
export interface CatalogItem { sku: string; product: string; facility: string; color: string; size: string }
export interface Configuration {
  revision: number; mappingRevision: number; artworkRevision: number; catalogRevision: number; connectionRevision: number; shops: Shop[]; shopId: string | null; enabled: boolean;
  rules: Rule[]; artwork: Artwork[]; catalog: CatalogItem[]; catalogNextOffset: number | null;
}
export interface CatalogPreview { id: string; revision: number; items: CatalogItem[]; issues: string[]; affectedReferences: string[] }
export interface Item {
  saleDate: string | null;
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
export function artworkUrlIssue(value: string): string | null {
  const basic = validateCell("O", value);
  if (basic) return basic;
  if (value.length > 2048 || !value.isWellFormed()) return "Use valid text no longer than 2,048 characters.";
  const url = new URL(value);
  if (url.hash || url.port || url.hostname === "localhost" || !url.hostname.includes(".") || /^[\d.]+$/.test(url.hostname) || url.hostname.startsWith("[")) return "Use a public HTTPS asset URL without a port or fragment.";
  return null;
}
// Both export paths use the same final asset rules.
export function exportCellIssue(field: Field, value: string): string | null {
  const basic = field === "O" || field === "Q" ? artworkUrlIssue(value) : validateCell(field, value);
  if (basic) return basic;
  if ((field === "O" || field === "Q") && !value.startsWith("https://")) return "Start the URL with lowercase https:// and no leading spaces.";
  if (value.length > 2048 || !value.isWellFormed()) return "Use valid text no longer than 2,048 characters.";
  if (/^\s*[=+@-]|^[\t\r\n]/.test(value)) return "Remove spreadsheet formula prefixes.";
  if (field === "C" && !/^[1-9]\d{0,8}$/.test(value)) return "Enter a whole quantity from 1 to 999999999.";
  if (field === "AS" && (!/^[1-9]\d{0,18}$/.test(value) || (value.length === 19 && value > "9223372036854775807"))) return "Enter an exact positive order or item ID.";
  if (field === "M" && !/^[A-Z]{2}$/.test(value)) return "Enter a two-letter uppercase country code.";
  return null;
}

export function apiReviewRows(rows: PreviewRow[], edits: Record<string, string | null>): PreviewRow[] {
  return rows.map(row => {
    const cells = { ...row.cells };
    for (const field of fields) {
      const cell = cells[field.key], edit = edits[editKey(row, field)];
      if (purchasedField(field.key)) {
        const identityMismatch = (field.key === "A" && cell.value !== row.receiptId) || (field.key === "AS" && cell.value !== row.transactionId);
        if (cell.legacyOverride !== undefined || cell.source === "Manual") {
          cells[field.key] = { ...cell, issue: edit === null ? "Save corrections to refresh the purchased value." : "Clear the previous override to use the purchased value." };
        } else if (identityMismatch || cell.issue || exportCellIssue(field.key, cell.value)) {
          cells[field.key] = { ...cell, issue: "Refresh the purchased value from Etsy or remove this item." };
        }
        continue;
      }
      if (typeof edit === "string") {
        cells[field.key] = { source: "Manual", value: edit, issue: exportCellIssue(field.key, edit) ?? undefined };
      } else if (edit === null && cell.source === "Manual") {
        // Only the server knows the automatic value hidden by a persisted correction.
        cells[field.key] = { ...cell, issue: undefined };
      } else {
        const issue = exportCellIssue(field.key, cell.value);
        if (issue && (!cell.issue || cell.value)) cells[field.key] = { ...cell, issue };
      }
    }
    return { ...row, cells };
  });
}

export function completeReview(draft: Draft): boolean {
  return draft.previewComplete && !draft.remainingReceiptIds.length && draft.selection.length > 0 &&
    draft.selection.length === draft.rows.length && draft.selection.every((item, i) =>
      item.receiptId === draft.rows[i].receiptId && item.transactionId === draft.rows[i].transactionId);
}

export function matchesReview(rows: PreviewRow[], updated: Draft): boolean {
  return updated.state === "ready" && completeReview(updated) && rows.length === updated.rows.length &&
    rows.every((row, i) => {
      const next = updated.rows[i];
      return row.transactionId === next.transactionId && row.receiptId === next.receiptId &&
        row.additionalAddress === next.additionalAddress && fields.every(({ key }) =>
          !next.cells[key].issue && row.cells[key].value === next.cells[key].value);
    });
}

export function configurationIssue(config: Configuration): string | null {
  if (config.enabled && !config.shopId) return "Choose a connected shop for this assignment.";
  const rules = new Set<string>(), codes = new Set<string>();
  for (const rule of config.rules) {
    const pairs = rule.variants.map(pair => [decodeLabel(pair.option), decodeLabel(pair.value)] as const);
    if (!rule.sku.trim() || !pairs.length || pairs.some(([option, value]) => !option || !value)) return "Each variant rule needs complete Option:Value entries and a BP SKU.";
    if (pairs.length > 10 || rule.variants.some(pair => pair.option.length > 128 || pair.value.length > 256)) return "Use up to 10 options with labels up to 128 characters and values up to 256.";
    const labels = new Set(pairs.map(pair => pair[0]));
    if (labels.size !== pairs.length) return "Use each option only once in a rule.";
    const ignored = rule.ignoredLabels?.map(decodeLabel) ?? [];
    if (rule.ignoredLabels && (rule.matchMode !== "exact" || ignored.length > 10 || rule.ignoredLabels.some(label => label.length > 128))) return "Only exact rules can ignore up to 10 labels of up to 128 characters.";
    for (const label of ignored) {
      if (!label || labels.has(label)) return "Ignored labels must be nonempty, unique and different from required options.";
      labels.add(label);
    }
    const key = JSON.stringify([rule.matchMode ?? "subset", pairs.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0), ignored.sort()]);
    if (rules.has(key)) return "Duplicate variant combination. Keep one BP SKU per combination.";
    rules.add(key);
  }
  for (const artwork of config.artwork) {
    if (!artwork.code.trim() || artwork.code !== artwork.code.trim()) return "Enter an artwork code without surrounding spaces.";
    if (codes.has(artwork.code)) return "Duplicate artwork code. Keep one front artwork URL per code.";
    codes.add(artwork.code);
    const issue = artworkUrlIssue(artwork.url);
    if (issue) return `Design Front URL: ${issue}`;
    if (artwork.mockupFrontUrl !== undefined) {
      const mockupIssue = artworkUrlIssue(artwork.mockupFrontUrl);
      if (mockupIssue) return `Mockup Front URL: ${mockupIssue}`;
    }
  }
  return null;
}
