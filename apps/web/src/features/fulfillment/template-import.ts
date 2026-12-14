import { EtsyFileError, fileLimits, parseEtsyCsv } from "./etsy-file.ts";
import { rejectTemplate } from "./template-archive.ts";
import { workbookSheets, type Sheet, type Finding } from "./template-workbook.ts";

export interface TemplateSelection {
  sheet: string | null;
  header: number;
  first: number;
  last: number;
  width: number;
  excluded: number[];
  approveOmissions: boolean;
}

const sources = ["receiptId", "transactionId", "quantity", "sku", "title", "product", "size", "color", "recipient", "address1", "address2", "city", "region", "postalCode", "country", "shipping", "designFront", "mockupFront"] as const;
type Source = typeof sources[number];
export type TemplateAliases = Partial<Record<Source, string[]>>;
const unsafe = /^[\s\u0000-\u001f\u007f]*[=+@-]/u;

function csvSheet(buffer: ArrayBuffer, header?: number): Sheet {
  const rows = parseEtsyCsv(new TextDecoder("utf-8", { fatal: true }).decode(buffer));
  if (!rows.length || rows.length > fileLimits.rows) throw new EtsyFileError("Choose a CSV containing 1–5,000 rows.");
  const sheet: Sheet = { name: null, width: 0, rows: rows.length, headers: [], findings: [] };
  rows.forEach((cells, index) => {
    sheet.width = Math.max(sheet.width, cells.length);
    cells.forEach((cell, position) => {
      if (typeof cell !== "string") rejectTemplate();
      if (unsafe.test(cell)) {
        if (sheet.findings.length >= fileLimits.rows) rejectTemplate();
        sheet.findings.push({ kind: "formula", first: index + 1, last: index + 1, left: position + 1, right: position + 1 });
      } else if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(cell)) rejectTemplate();
      else if (index + 1 === header) sheet.headers[position] = cell;
    });
  });
  return sheet;
}

function review(sheet: Sheet, selection: TemplateSelection, aliases: TemplateAliases) {
  const { header, first, last, width, excluded } = selection;
  if (![header, first, last, width].every(Number.isInteger) || header < 1 || header > sheet.rows || first <= header || last < first || last > fileLimits.rows ||
      width < sheet.width || width > fileLimits.columns || !Array.isArray(excluded) || excluded.length > fileLimits.rows ||
      excluded.some(row => !Number.isInteger(row) || row < 1 || row > fileLimits.rows || row === header)) {
    throw new EtsyFileError("Confirm the full width, header, exclusions and a data range after the header.");
  }
  const skip = new Set(excluded);
  const retained = new Uint16Array(last + 1);
  for (let row = first; row <= last; row++) retained[row] = retained[row - 1] + Number(!skip.has(row));
  if (!retained[last]) throw new EtsyFileError("Keep at least one data row.");
  const choices = new Map<number, string[]>(), omitted: Finding[] = [];
  for (const finding of sheet.findings) {
    const { left, right, kind } = finding;
    const from = Math.max(first, finding.first), to = Math.min(last, finding.last);
    const count = from > to ? 0 : retained[to] - retained[from - 1];
    const location = `row ${finding.first}, column ${left}`;
    if (!count && !(finding.first <= header && finding.last >= header)) {
      omitted.push(finding);
      continue;
    }
    if (kind !== "dropdown" || !finding.choices || count !== retained[last] || finding.first <= header) {
      throw new EtsyFileError(`Unsupported ${kind} at ${location}. Correct it or exclude the affected rows.`);
    }
    for (let position = left; position <= right; position++) {
      if (choices.has(position)) throw new EtsyFileError(`Overlapping dropdowns at ${location}.`);
      choices.set(position, finding.choices);
    }
  }
  const candidates = new Map<string, Source | null>();
  for (const source of sources) {
    for (const alias of [source, ...(aliases[source] ?? [])]) {
      const key = alias.trim().toLowerCase();
      if (key) candidates.set(key, candidates.has(key) && candidates.get(key) !== source ? null : source);
    }
  }
  const labels = new Set<string>(), repeated = new Set<string>();
  for (const label of sheet.headers) {
    const key = label?.trim().toLowerCase();
    if (key && labels.has(key)) repeated.add(key);
    if (key) labels.add(key);
  }
  const columns = Array.from({ length: width }, (_, index) => {
    const label = sheet.headers[index] ?? "", key = label.trim().toLowerCase();
    return { position: index + 1, label, suggestion: repeated.has(key) ? null : candidates.get(key) ?? null, choices: choices.get(index + 1) };
  });
  const omissions = sheet.name === null ? [] : ["Spreadsheet styling and controls are not copied. Literal dropdown choices become review and save constraints."];
  if (omitted.length) omissions.push("Excluded formulas, errors and validations are not copied.");
  return { columns, omitted, omissions, needsApproval: omissions.length > 0 && selection.approveOmissions !== true };
}

// First pass lists sheet bounds and findings. Only a selected, safe header can
// leave the worker; no example cells, formulas or cached results are returned.
export async function importTemplate(file: File, selection?: TemplateSelection, aliases: TemplateAliases = {}) {
  if (!file.size || file.size > fileLimits.bytes || !/\.(csv|xlsx)$/i.test(file.name)) throw new EtsyFileError("Choose a nonempty CSV or XLSX up to 5 MiB.");
  try {
    const buffer = await file.arrayBuffer();
    const sheets = /\.csv$/i.test(file.name) ? [csvSheet(buffer, selection?.header)] : workbookSheets(buffer, selection?.sheet, selection?.header);
    if (!selection) return { sheets: sheets.map(({ name, width, rows, findings }) => ({ name, width, rows, findings })) };
    const sheet = sheets.find(item => item.name === selection.sheet);
    if (!sheet) throw new EtsyFileError("Select a worksheet from this file, or no sheet for CSV.");
    return { review: review(sheet, selection, aliases) };
  } catch (error) {
    if (error instanceof EtsyFileError) throw error;
    rejectTemplate();
  }
}
