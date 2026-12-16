import { Unzip, UnzipInflate, unzipSync, zipSync } from "fflate";
import { readSheet } from "read-excel-file/universal-single-thread";
import { EtsyFileError, fileLimits, normalizeEtsyRows, type EtsyFile } from "./etsy-file.ts";

function reject(): never {
  throw new EtsyFileError("The workbook is malformed or exceeds the safe archive limits (20 MB expanded, 200 entries).");
}

// Both central-directory claims and actual streamed output are bounded. Repack the
// checked entries without compression so the spreadsheet parser never re-inflates
// the untrusted original archive. All buffers remain inside the disposable worker.
export function boundedWorkbookParts(buffer: ArrayBuffer): Record<string, Uint8Array> {
  if (buffer.byteLength > fileLimits.bytes) throw new EtsyFileError("Choose a file no larger than 5 MB.");
  const bytes = new Uint8Array(buffer), declared = new Map<string, number>(); let claimed = 0;
  unzipSync(bytes, { filter(entry) {
    claimed += entry.originalSize;
    if (declared.has(entry.name) || entry.name.length > 256 || entry.originalSize > fileLimits.expanded || claimed > fileLimits.expanded || declared.size >= fileLimits.entries) reject();
    declared.set(entry.name, entry.originalSize); return false;
  } });
  const checked: Record<string, Uint8Array> = Object.create(null);
  const seen = new Set<string>(); let expanded = 0, completed = 0;
  const unzip = new Unzip(entry => {
    if (seen.has(entry.name) || !declared.has(entry.name)) reject();
    seen.add(entry.name);
    const chunks: Uint8Array[] = []; let size = 0;
    entry.ondata = (error, data, final) => {
      if (error) reject();
      size += data.byteLength; expanded += data.byteLength;
      if (size > declared.get(entry.name)! || expanded > fileLimits.expanded) { entry.terminate(); reject(); }
      chunks.push(data);
      if (final) {
        if (size !== declared.get(entry.name)) reject();
        const content = new Uint8Array(size); let offset = 0;
        for (const chunk of chunks) { content.set(chunk, offset); offset += chunk.byteLength; }
        checked[entry.name] = content; completed++;
      }
    };
    entry.start();
  });
  unzip.register(UnzipInflate);
  // Small compressed chunks bound each decompressor callback, including dishonest sizes.
  for (let offset = 0; offset < bytes.length; offset += 1024) unzip.push(bytes.subarray(offset, offset + 1024), offset + 1024 >= bytes.length);
  if (completed !== declared.size || !completed) reject();
  return checked;
}

export async function readEtsyWorkbookRows(buffer: ArrayBuffer) {
  const checked = boundedWorkbookParts(buffer);
  for (const [path, content] of Object.entries(checked)) {
    if (!path.endsWith(".xml") && !path.endsWith(".rels")) continue;
    const xml = new TextDecoder("utf-8", { fatal: true }).decode(content);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) reject();
    if (/^xl\/worksheets\/.*\.xml$/.test(path)) {
      // Refuse sparse rows/cells before a parser can expand their empty coordinates.
      for (const match of xml.matchAll(/\s(?:r|ref)\s*=\s*["']([^"']+)["']/g)) {
        for (const reference of match[1].split(":")) {
          const address = /^\$?([A-Z]*)\$?(\d+)$/i.exec(reference);
          if (!address) reject();
          let column = 0;
          for (const character of address![1].toUpperCase()) column = column * 26 + character.charCodeAt(0) - 64;
          if (column > fileLimits.columns || Number(address![2]) > fileLimits.rows + 1) throw new EtsyFileError("The workbook exceeds 5,000 rows or 100 columns. Remove unused distant cells and try again.");
        }
      }
    }
  }
  const safe = zipSync(checked, { level: 0 });
  return readSheet<{ numeric: string }>(safe.buffer.slice(safe.byteOffset, safe.byteOffset + safe.byteLength) as ArrayBuffer, { trim: false, parseNumber: numeric => ({ numeric }) });
}

export async function parseEtsyWorkbook(buffer: ArrayBuffer, labels?: ReadonlySet<string>): Promise<EtsyFile> {
  return normalizeEtsyRows("xlsx", await readEtsyWorkbookRows(buffer), labels);
}
