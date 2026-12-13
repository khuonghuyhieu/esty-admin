import type { components } from "../../lib/api/generated.ts";
import { editKey, fields, validateCell, type Configuration, type Field, type PreviewRow } from "./model.ts";
import { fileLimits, type FileItem } from "./etsy-file.ts";

export type FileExportRequest = components["schemas"]["FulfillmentFileExportRequest"];


export function fileCellIssue(field: Field, value: string): string | null {
  const basic = validateCell(field, value);
  if (basic) return basic;
  if (value.length > fileLimits.cell || !value.isWellFormed()) return "Use valid text no longer than 2,048 characters.";
  if (/^\s*[=+@-]|^[\t\r\n]/.test(value)) return "Remove spreadsheet formula prefixes.";
  if (field === "C" && !/^[1-9]\d{0,8}$/.test(value)) return "Enter a whole quantity from 1 to 999999999.";
  if ((field === "A" || field === "AS") && (!/^[1-9]\d{0,18}$/.test(value) || (value.length === 19 && value > "9223372036854775807"))) return "Enter an exact positive order or item ID.";
  if (field === "M" && !/^[A-Z]{2}$/.test(value)) return "Enter a two-letter uppercase country code.";
  if (field === "O" || field === "Q") {
    const url = new URL(value);
    if (url.hash || url.port || url.hostname === "localhost" || !url.hostname.includes(".") || /^[\d.]+$/.test(url.hostname) || url.hostname.startsWith("[")) return "Use a public HTTPS asset URL without a port or fragment.";
  }
  return null;
}

export function fileReviewRows(items: FileItem[], config: Configuration, edits: Record<string, string | null>): PreviewRow[] {
  return items.map(item => {
    // File parsing and the settings API each normalize once, before comparison.
    const variants = new Map(item.variants.map(pair => [pair.option, pair.value]));
    const matches = item.variantsUnavailable ? [] : config.rules.filter(rule => {
      if (!rule.variants.every(pair => variants.get(pair.option) === pair.value)) return false;
      if (rule.matchMode !== "exact") return true;
      let required = variants.size;
      for (const label of rule.ignoredLabels ?? []) if (variants.has(label)) required--;
      return required === rule.variants.length;
    });
    const code = /^[^-]+-[^-]+_([A-Za-z0-9_]+)-BP$/.exec(item.sku)?.[1];
    const shipping = item.shipping, first = shipping.firstLine ?? "", second = shipping.secondLine ?? "";
    const normalizedFirst = first.normalize("NFC").toLowerCase(), normalizedSecond = second.normalize("NFC").toLowerCase();
    const combined = first && second && normalizedFirst !== normalizedSecond && !normalizedFirst.endsWith(`, ${normalizedSecond}`) && !normalizedFirst.endsWith(`\n${normalizedSecond}`) ? `${first}, ${second}` : first;
    const values: Record<Field, string> = {
      A: item.receiptId, C: item.quantity ? String(item.quantity) : "", D: item.title, E: matches.length === 1 ? matches[0].sku : "", F: item.sku,
      G: shipping.name ?? "", H: combined, J: shipping.city ?? "", K: shipping.postalCode ?? "", L: shipping.state ?? "", M: shipping.countryCode ?? "",
      O: config.artwork.find(entry => entry.code === code)?.url ?? "", Q: "", AO: "", AS: item.transactionId,
    };
    const row: PreviewRow = { receiptId: item.receiptId, transactionId: item.transactionId, title: item.title, cells: {} as PreviewRow["cells"], additionalAddress: !first && second ? second : null };
    for (const field of fields) {
      const override = edits[editKey(item, field)], manual = typeof override === "string", value = manual ? override : values[field.key];
      let issue = fileCellIssue(field.key, value);
      if (!manual && field.key === "E" && matches.length !== 1) issue = item.variantsUnavailable
        ? "Invalid or ambiguous variations. Check the original text and enter a BP SKU."
        : matches.length ? "Multiple BP rules match. Enter the intended BP SKU." : "No exact BP rule matches. Enter a BP SKU or update settings.";
      if (!manual && field.key === "O" && !value) issue = "No artwork matches this SKU design code. Enter the front artwork URL.";
      if ((field.key === "A" && value !== item.receiptId) || (field.key === "AS" && value !== item.transactionId)) issue = "The file identity cannot be changed.";
      row.cells[field.key] = { value, source: manual ? "Manual" : field.key === "E" || field.key === "O" ? "Configuration" : "File", ...(issue ? { issue } : {}) };
      if (field.key === "H" && manual && !issue) row.additionalAddress = null;
    }
    return row;
  });
}

export function finalizedFileRows(rows: PreviewRow[]): FileExportRequest["rows"] {
  if (!rows.length || rows.length > fileLimits.selected || new Set(rows.map(row => row.transactionId)).size !== rows.length) throw new Error("Select 1–20 distinct items.");
  return rows.map(row => {
    if (fields.some(field => row.cells[field.key].issue || fileCellIssue(field.key, row.cells[field.key].value))) throw new Error("Complete all required export fields.");
    if (row.cells.A.value !== row.receiptId || row.cells.AS.value !== row.transactionId) throw new Error("The file identity cannot be changed.");
    return { receiptId: row.receiptId, transactionId: row.transactionId, values: Object.fromEntries(fields.map(field => [field.key, row.cells[field.key].value])) as FileExportRequest["rows"][number]["values"] };
  });
}
