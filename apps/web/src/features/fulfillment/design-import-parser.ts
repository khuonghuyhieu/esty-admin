import { extraUrlLimit, validExtraUrlName, validExtraUrls } from "./design-catalog.ts";
import type { DesignImportReply, DesignImportRow } from "./design-import-file.ts";
import { requestLimit } from "./dynamic-transport.ts";
import { EtsyFileError, fileLimits, parseEtsyCsv, type FileCell } from "./etsy-file.ts";
import { readEtsyWorkbookRows } from "./etsy-workbook.ts";

const headers: Record<string, string> = {
  catalog: "catalog", "design code": "code", sku: "code", "design name": "name",
  "design url": "designUrl", "mockup url": "mockupUrl",
};

function invalid(row: number, index: number, reason: string): never {
  throw new EtsyFileError(`Row ${row}, column ${index + 1}: ${reason}`);
}

function text(cell: FileCell | undefined, row: number, index: number) {
  if (cell == null) return "";
  if (typeof cell !== "string") invalid(row, index, "Format this cell as text and enter the original value again.");
  if (cell.trimStart().startsWith("=")) invalid(row, index, "Replace the formula with plain text.");
  if (!cell.isWellFormed() || cell.includes("\0") || [...cell].length > fileLimits.cell) invalid(row, index, "Use valid text up to 2,048 characters.");
  return cell;
}

function extract([header, ...data]: FileCell[][]): DesignImportRow[] {
  const fields = new Map<string, number>();
  const extras = new Map<string, number>();
  for (const [index, cell] of (header ?? []).entries()) {
    const label = text(cell, 1, index).trim();
    const key = label.toLowerCase();
    if (Object.hasOwn(headers, key)) {
      const field = headers[key];
      if (fields.has(field)) invalid(1, index, "Remove the duplicate column. SKU and Design Code are the same field.");
      fields.set(field, index);
    } else {
      if (!/^URL:/i.test(label)) invalid(1, index, "Use a template heading or URL: followed by a field name.");
      const name = label.slice(4).trim().normalize("NFC");
      if (!validExtraUrlName(name)) invalid(1, index, "Use a URL name of 1–60 characters without control characters.");
      if (extras.has(name)) invalid(1, index, "Remove the duplicate URL name.");
      if (extras.size >= extraUrlLimit) invalid(1, index, "Include at most 50 named URL columns.");
      extras.set(name, index);
    }
  }
  const catalogIndex = fields.get("catalog"), codeIndex = fields.get("code");
  if (catalogIndex === undefined || codeIndex === undefined) throw new EtsyFileError("Row 1 must include Catalog and Design Code (or SKU).");
  const rows: DesignImportRow[] = [];
  for (const [offset, cells] of data.entries()) {
    const row = offset + 2;
    if (cells.every(cell => cell == null || cell === "")) continue;
    if (rows.length === 500) throw new EtsyFileError(`Row ${row}: split the file into batches of up to 500 designs.`);
    if (cells.length > header.length) invalid(row, header.length, "Add a column heading or quote CSV values containing commas.");
    const catalog = text(cells[catalogIndex], row, catalogIndex).trim();
    if (!catalog || /\p{Cc}/u.test(catalog) || [...catalog].length > 120) invalid(row, catalogIndex, "Enter a catalog name of 1–120 characters without control characters.");
    const code = text(cells[codeIndex], row, codeIndex);
    if (!code) invalid(row, codeIndex, "Enter the exact Design Code as text.");
    const item: DesignImportRow = { row, catalog, code };
    const nameIndex = fields.get("name");
    if (nameIndex !== undefined) {
      const name = text(cells[nameIndex], row, nameIndex).trim();
      if (/\p{Cc}/u.test(name) || [...name].length > 120) invalid(row, nameIndex, "Use up to 120 characters without control characters.");
      if (name) item.name = name;
    }
    function readUrl(index: number | undefined, name: string) {
      if (index === undefined) return;
      const url = text(cells[index], row, index);
      if (!url.trim()) return;
      if (!validExtraUrls([{ name, url }])) invalid(row, index, "Use an HTTPS link without spaces or credentials.");
      return url;
    }
    for (const field of ["designUrl", "mockupUrl"] as const) {
      const url = readUrl(fields.get(field), field);
      if (url) item[field] = url;
    }
    for (const [name, index] of extras) {
      const url = readUrl(index, name);
      if (url) (item.extraUrls ??= []).push({ name, url });
    }
    rows.push(item);
  }
  if (!rows.length) throw new EtsyFileError("Include at least one design below the header row.");
  // Reserve room for the revision added after preview, before sending any rows.
  const body = JSON.stringify({ mode: "apply", expectedRevision: Number.MAX_SAFE_INTEGER, rows });
  if (new TextEncoder().encode(body).length > requestLimit) throw new EtsyFileError("Split the file into smaller batches to fit the 512 KiB request limit.");
  return rows;
}

export async function readDesignImport(file: File): Promise<DesignImportReply> {
  try {
    if (!file.size || file.size > fileLimits.bytes) throw new EtsyFileError("Choose a nonempty file no larger than 5 MB.");
    if (/\.xlsx$/i.test(file.name)) return { rows: extract(await readEtsyWorkbookRows(await file.arrayBuffer(), true)) };
    if (!/\.csv$/i.test(file.name)) throw new EtsyFileError("Choose a CSV or XLSX file.");
    const csv = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    return { rows: extract(parseEtsyCsv(csv)) };
  } catch (error) {
    return { error: error instanceof EtsyFileError ? error.message : "Use a valid UTF-8 CSV or unencrypted XLSX file." };
  }
}
