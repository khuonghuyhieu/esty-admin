import type { components } from "../../lib/api/generated";
import { fields, purchasedField, type Batch, type CatalogItem, type Draft, type PreviewRow } from "./model.ts";

type Schemas = components["schemas"];
const sources = { etsy: "Etsy", configuration: "Configuration", manual: "Manual" } as const;
const issueLabels: Record<Schemas["FulfillmentIssue"]["code"], string> = {
  missing_etsy_shipping: "Shipping data is missing. Enter the correct value.",
  unknown_shipping_service: "Choose standard or express.", missing_etsy_value: "Etsy value is missing. Enter a value.",
  missing_variant_rule: "No BP variant rule matched. Enter a BP SKU or update settings.",
  ambiguous_variant_rule: "Multiple BP rules matched. Correct the rules or enter a BP SKU.",
  missing_artwork: "No artwork code matched. Enter the front artwork HTTPS URL.",
  unavailable_mockup: "The purchased-item mockup is unavailable. Enter its HTTPS URL.",
  invalid_value: "Correct this value before export.", unsafe_formula: "Spreadsheet formula-like text is not allowed. Enter a safe export value.",
  additional_address: "Include the additional delivery details in Shipping Address1.",
};
export function previewRow(row: Schemas["FulfillmentPreviewRow"]): PreviewRow {
  return { receiptId: row.receiptId, transactionId: row.transactionId, title: row.cells.D.value,
    additionalAddress: row.additionalAddress || null,
    cells: Object.fromEntries(fields.map(field => [field.key, { value: row.cells[field.key].value,
      source: sources[row.cells[field.key].source], issue: row.issues.filter(issue => issue.field === field.key).map(issue => issueLabels[issue.code]).join(" ") || undefined }])) as PreviewRow["cells"] };
}
export function draftView(draft: Schemas["FulfillmentDraft"]): Draft {
  const rows = draft.rows.map(previewRow);
  for (const edit of draft.edits) {
    if (!purchasedField(edit.field) || edit.value === null) continue;
    for (const row of rows) {
      if (row.receiptId === edit.receiptId && (edit.transactionId === null || row.transactionId === edit.transactionId)) {
        row.cells[edit.field].legacyOverride = edit.value;
      }
    }
  }
  return { id: draft.id, revision: draft.revision, shopId: draft.shopId, selection: draft.selection,
    state: draft.state, rows, previewComplete: draft.previewComplete, remainingReceiptIds: draft.remainingReceiptIds };
}
export function batchView(batch: Schemas["FulfillmentBatch"]): Batch {
  return { id: batch.id, shopName: `Etsy shop ${batch.shopId}`, exportedAt: batch.exportedAt, orderCount: batch.orderCount, itemCount: batch.itemCount };
}
export function mappingIssues(issues: Schemas["FulfillmentIssue"][]): string[] {
  return issues.map(issue => `${issue.field}: ${issueLabels[issue.code]}`);
}

// CSV input parsing is local only; the API remains authoritative for catalog validation/apply.
export function parseCatalog(csv: string): CatalogItem[] {
  if (csv.length > 1_000_000) throw new Error("Choose a catalog smaller than 1 MB.");
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false, closed = false;
  for (let i = 0; i < csv.length; i++) {
    const char = csv[i];
    if (quoted) {
      if (char === '"' && csv[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else cell += char;
    } else if (char === '"' && !cell && !closed) quoted = true;
    else if (char === "," || char === "\n" || char === "\r") {
      row.push(cell); cell = ""; closed = false;
      if (char !== ",") { rows.push(row); row = []; if (char === "\r" && csv[i + 1] === "\n") i++; }
    } else {
      if (closed || char === '"') throw new Error("Check CSV quoting before previewing the import.");
      cell += char;
    }
  }
  if (quoted) throw new Error("Close the quoted CSV value before previewing the import.");
  if (cell || row.length || closed) { row.push(cell); rows.push(row); }
  const header = rows.shift()?.map(value => value.replace(/^\uFEFF/u, "").trim().toLowerCase());
  const keys = ["sku", "product", "facility", "color", "size"] as const;
  if (!header || header.length !== keys.length || new Set(header).size !== keys.length || keys.some(key => !header.includes(key))) throw new Error("Use the CSV headers sku, product, facility, color and size exactly once.");
  if (!rows.length || rows.length > 2000) throw new Error("Import between 1 and 2,000 catalog rows.");
  return rows.map((values, index) => {
    if (values.length !== header.length) throw new Error(`Catalog row ${index + 2} must have five columns.`);
    return Object.fromEntries(keys.map(key => [key, values[header.indexOf(key)]])) as unknown as CatalogItem;
  });
}
