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

// Workbook order, sheet IDs and worksheet filenames are independent. Resolve the
// first sheet's relationship, including absolute targets emitted by some editors.
function firstWorksheet(parts: Record<string, Uint8Array>) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  function* tags(path: string) {
    const xml = decoder.decode(parts[path]).replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, "");
    for (const match of xml.matchAll(/<(?:[\w.-]+:)?(sheet|Relationship)\s+((?:[^<>"']|"[^"]*"|'[^']*')*)>/g)) {
      const attrs: Record<string, string> = Object.create(null);
      for (const attr of match[2].matchAll(/(?:[\w.-]+:)?([\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        attrs[attr[1]] = attr[2] ?? attr[3];
      }
      yield { tag: match[1], attrs };
    }
  }
  let id: string | undefined;
  for (const { tag, attrs } of tags("xl/workbook.xml")) {
    if (tag === "sheet" && attrs.name) { id = attrs.id; break; }
  }
  if (!id || id.includes("&")) reject();
  let path: string | undefined;
  for (const { tag, attrs } of tags("xl/_rels/workbook.xml.rels")) {
    if (tag !== "Relationship" || attrs.Id !== id || !attrs.Type?.endsWith("/worksheet")) continue;
    if (path || !attrs.Target) reject();
    path = attrs.Target.startsWith("/") ? attrs.Target.slice(1) : `xl/${attrs.Target}`;
  }
  if (!path || !/^xl\/worksheets\/.*\.xml$/.test(path) || !parts[path]) reject();
  return path;
}

export async function readEtsyWorkbookRows(buffer: ArrayBuffer, rejectFormulas = false) {
  const checked = boundedWorkbookParts(buffer);
  const selected = rejectFormulas ? firstWorksheet(checked) : undefined;
  for (const [path, content] of Object.entries(checked)) {
    if (!path.endsWith(".xml") && !path.endsWith(".rels")) continue;
    const xml = new TextDecoder("utf-8", { fatal: true }).decode(content);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) reject();
    if (/^xl\/worksheets\/.*\.xml$/.test(path)) {
      if (path === selected) {
        const formula = /<(?:[\w.-]+:)?f(?=[\s/>])/i.exec(xml);
        if (formula) {
          const cell = xml.slice(0, formula.index).match(/<(?:[\w.-]+:)?c\b[^>]*\sr\s*=\s*["']([A-Z]{1,3}\d{1,4})["'][^>]*>[^<]*$/i);
          throw new EtsyFileError(`${cell ? `Cell ${cell[1]}: ` : ""}Replace workbook formulas with plain text.`);
        }
      }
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
