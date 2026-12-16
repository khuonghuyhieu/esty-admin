import { EtsyFileError, fileLimits, parseEtsyCsv, type FileCell } from "./etsy-file.ts";
import { parseEtsyVariations } from "./etsy-variations.ts";
import { readEtsyWorkbookRows } from "./etsy-workbook.ts";

function extract(rows: FileCell[][]) {
  if (rows.length < 2 || rows.length > fileLimits.rows + 1) throw new EtsyFileError("Include a header and 1–5,000 sample rows.");
  const header = rows[0];
  const variations = (value: FileCell) => typeof value === "string" && value.trim().toLowerCase() === "variations";
  const index = header.findIndex(variations);
  if (index < 0 || index !== header.findLastIndex(variations)) throw new EtsyFileError("Include exactly one Variations column in the first row.");
  const labels = new Set<string>();
  let ambiguous = false;
  for (const row of rows) {
    if (row.length > fileLimits.columns || row.length > header.length) throw new EtsyFileError("Check the header width and quote CSV values containing commas.");
    for (const cell of row) {
      if (typeof cell === "string" && cell.length > fileLimits.cell) throw new EtsyFileError("A cell exceeds 2,048 characters.");
    }
    if (row === header) continue;
    const raw = row[index];
    if (raw == null || raw === "") continue;
    if (typeof raw !== "string") throw new EtsyFileError("Use text in the Variations column, such as Size:Medium.");
    const parsed = parseEtsyVariations(raw);
    ambiguous ||= parsed.ambiguous;
    for (const { option } of parsed.variants) labels.add(option);
  }
  if (!labels.size) throw new EtsyFileError("No unique option names found. Use label:value pairs in Variations and remove duplicate labels within each row.");
  return { labels: [...labels], ambiguous };
}

// Only this result crosses the worker boundary. Parser failures must not echo source cells.
export async function readVariationSample(file: File) {
  try {
    if (!file.size || file.size > fileLimits.bytes) throw new EtsyFileError("Choose a nonempty file no larger than 5 MB.");
    if (/\.xlsx$/i.test(file.name)) return extract(await readEtsyWorkbookRows(await file.arrayBuffer()));
    if (/\.csv$/i.test(file.name)) return extract(parseEtsyCsv(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer())));
    throw new EtsyFileError("Choose an Etsy CSV or XLSX file.");
  } catch (error) {
    return { error: error instanceof EtsyFileError ? error.message : "Use a valid UTF-8 CSV or unencrypted XLSX file." };
  }
}
