import { EtsyFileError, fileLimits } from "./etsy-file.ts";
import { boundedWorkbookParts } from "./etsy-workbook.ts";

export function rejectTemplate(): never {
  throw new EtsyFileError("Malformed or unsupported template. Use a simple UTF-8 CSV or unencrypted XLSX without macros, links or embedded objects.");
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

// The shared inflater bounds expansion but does not compare local headers or CRCs.
// Accept ordinary single-disk ZIP32, with optional signed data descriptors.
export function templateParts(buffer: ArrayBuffer) {
  const view = new DataView(buffer), end = buffer.byteLength - 22;
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  if (end < 0 || u32(end) !== 0x06054b50 || u32(end + 4) || u16(end + 20)) rejectTemplate();
  const count = u16(end + 10), start = u32(end + 16);
  if (!count || count > fileLimits.entries || count !== u16(end + 8) || start + u32(end + 12) !== end) rejectTemplate();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const checks = new Map<string, number>(), names = new Set<string>();
  const spans: [number, number][] = [];
  let offset = start;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || u32(offset) !== 0x02014b50 || u16(offset + 34)) rejectTemplate();
    const local = u32(offset + 42), flags = u16(offset + 8), method = u16(offset + 10);
    const length = u16(offset + 28), size = u32(offset + 20);
    if (flags & ~0x80e || ![0, 8].includes(method) || length > 256 || local + 30 > start ||
        u32(local) !== 0x04034b50 || u16(local + 6) !== flags || u16(local + 8) !== method || u16(local + 26) !== length) rejectTemplate();
    const data = local + 30 + length + u16(local + 28), finish = data + size;
    if (finish > start || offset + 46 + length > end) rejectTemplate();
    const name = decoder.decode(new Uint8Array(buffer, offset + 46, length));
    if (name !== decoder.decode(new Uint8Array(buffer, local + 30, length)) || names.has(name.toLowerCase()) ||
        !/^[\w.\[\]-]+(?:\/[\w.\[\]-]+)*\/?$/.test(name) || name.split("/").some(part => part === "." || part === "..") ||
        /(?:^|\/)(?:externalLinks|embeddings|activeX|macrosheets|dialogsheets|ctrlProps|drawings|media|connections\.xml|vbaProject)/i.test(name) ||
        !/(?:\/|\.xml|\.rels)$/.test(name) || (name.endsWith("/") && u32(offset + 24))) rejectTemplate();
    names.add(name.toLowerCase());
    const descriptor = flags & 8;
    if (descriptor && (finish + 16 > start || u32(finish) !== 0x08074b50)) rejectTemplate();
    const fields = descriptor ? finish + 4 : local + 14;
    for (const delta of [0, 4, 8]) if (u32(fields + delta) !== u32(offset + 16 + delta)) rejectTemplate();
    spans.push([local, finish + (descriptor ? 16 : 0)]);
    checks.set(name, u32(offset + 16));
    offset += 46 + length + u16(offset + 30) + u16(offset + 32);
  }
  if (offset !== end) rejectTemplate();
  let next = 0;
  for (const [from, to] of spans.sort(([a], [b]) => a - b)) {
    if (from !== next) rejectTemplate();
    next = to;
  }
  if (next !== start) rejectTemplate();
  const parts = boundedWorkbookParts(buffer);
  for (const [name, expected] of checks) {
    let crc = -1;
    for (const byte of parts[name]) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    if ((~crc >>> 0) !== expected) rejectTemplate();
  }
  return parts;
}
