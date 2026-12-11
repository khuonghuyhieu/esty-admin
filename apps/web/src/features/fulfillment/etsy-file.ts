import type { components } from "../../lib/api/generated.ts";
import type { Item, Variant } from "./model.ts";

export const fileLimits = { bytes: 5 * 1024 * 1024, expanded: 20 * 1024 * 1024, entries: 200, rows: 5000, columns: 100, cell: 2048, selected: 20 } as const;
export type ImportedFact = components["schemas"]["FulfillmentImportedFact"];
type Shipping = NonNullable<ImportedFact["shipping"]>;
export type FileCell = string | number | boolean | Date | { numeric: string } | null;
export interface FileItem extends Item {
  saleDate: string | null; rawVariations: string; warnings: string[]; blocked: boolean; fact: ImportedFact;
}
export interface EtsyFile { items: FileItem[]; orderCount: number; duplicateCount: number; conflictOrders: number }
export class EtsyFileError extends Error {}
const fail = (message: string): never => { throw new EtsyFileError(message); };
const unsafeText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;
const numeric = (value: FileCell): string | null => typeof value === "number" ? String(value) : value && typeof value === "object" && "numeric" in value ? value.numeric : null;
function text(value: FileCell | undefined): string {
  const result = value === null || value === undefined ? "" : typeof value === "string" ? value : numeric(value) ?? "";
  if (result.length > fileLimits.cell || unsafeText.test(result)) fail("A cell is too long or contains unsupported control characters.");
  return result.trim();
}

export function exactEtsyId(value: FileCell): string {
  const raw = text(value);
  const match = /^(\d+)(?:\.(\d+))?(?:e\+?(\d{1,2}))?$/i.exec(raw);
  if (!match) return fail("Order ID and Transaction ID must be exact positive decimal identifiers.");
  const digits = match[1] + (match[2] ?? ""), shift = Number(match[3] ?? 0) - (match[2]?.length ?? 0);
  if (digits.length > 40 || Math.abs(shift) > 20) return fail("An identifier is outside the supported exact integer range.");
  if (shift < 0 && !/^0*$/.test(digits.slice(shift))) return fail("An identifier contains a fractional value.");
  const expanded = (shift < 0 ? digits.slice(0, shift) : digits + "0".repeat(shift)).replace(/^0+/, "");
  if (!expanded || expanded.length > 19 || (expanded.length === 19 && expanded > "9223372036854775807")) return fail("An identifier is outside the supported exact integer range.");
  // Excel numbers beyond fifteen decimal digits may already have been rounded before export.
  if (numeric(value) !== null && (expanded.length > 15 || (typeof value === "number" && !Number.isSafeInteger(value)))) return fail("A numeric identifier may have lost precision. Re-export IDs as text.");
  return expanded;
}

const countryCodes = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
const countryNames = new Intl.DisplayNames(["en"], { type: "region" });
const countries = new Map(countryCodes.flatMap(code => [[code.toLowerCase(), code], [countryNames.of(code)!.toLowerCase(), code]]));
for (const [name, code] of Object.entries({ "united states of america": "US", usa: "US", uk: "GB", "great britain": "GB", "czech republic": "CZ", "south korea": "KR", "republic of ireland": "IE", "the netherlands": "NL", "vatican city": "VA", turkey: "TR" })) countries.set(name, code);
export function countryCode(value: string): string { return countries.get(value.trim().toLowerCase()) ?? ""; }
export function postalCode(value: FileCell, country: string): string {
  const raw = text(value), num = numeric(value);
  if (num === null && !/^\d+$/.test(raw)) return raw;
  if (num !== null && !/^\d+(?:\.0+)?$/.test(num)) return "";
  const digits = (num ?? raw).replace(/\.0+$/, "");
  const width = ({ US: 5, AU: 4, NZ: 4, DK: 4, NO: 4, CH: 4, AT: 4, BE: 4, DE: 5, FR: 5, FI: 5, IT: 5, ES: 5 } as Record<string, number>)[country];
  return width && digits.length <= width ? digits.padStart(width, "0") : digits;
}
function calendarDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  return year >= 1900 && year <= 9999 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : null;
}
export function saleDate(value: FileCell): string | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? calendarDate(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate()) : null;
  const n = numeric(value);
  if (n !== null) { const serial = Number(n); if (Number.isFinite(serial) && serial >= 61 && serial <= 2958465) return new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000).toISOString().slice(0, 10); return null; }
  const raw = text(value);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]\d{2}:\d{2}(?::\d{2})?(?:Z)?)?$/.exec(raw);
  if (iso) return calendarDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  // Etsy's English export uses month/day/year. Do not infer locale from a shipping country.
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(raw);
  if (us) return calendarDate(us[3].length === 2 ? 2000 + Number(us[3]) : Number(us[3]), Number(us[1]), Number(us[2]));
  return null;
}
const optionName = /^(?:colou?rs?|sizes?|materials?|styles?|personalization|personalisation|custom(?:ization|isation)?|custom text|enter name here\s*!?)$/i;
export function parseVariations(raw: string): { variants: Variant[]; ambiguous: boolean } {
  if (!raw.trim()) return { variants: [], ambiguous: false };
  // A comma is a boundary only before a known option label. Unknown label-like segments
  // make the whole value ambiguous; never discard text or turn it into a guessed SKU.
  const segments = raw.split(/,(?=\s*[^,:\r\n]+:)/u);
  const variants: Variant[] = [];
  for (const segment of segments) {
    const colon = segment.indexOf(":");
    const option = segment.slice(0, colon).trim(), value = segment.slice(colon + 1).trim();
    if (colon <= 0 || !optionName.test(option) || !value || option.length > 128 || value.length > 256 || variants.some(pair => pair.option.toLowerCase() === option.toLowerCase())) return { variants: [], ambiguous: true };
    variants.push({ option, value });
  }
  return variants.length <= 10 ? { variants, ambiguous: false } : { variants: [], ambiguous: true };
}

export function parseEtsyCsv(csv: string): FileCell[][] {
  if (new TextEncoder().encode(csv).byteLength > fileLimits.bytes) fail("Choose a file no larger than 5 MB.");
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false, closed = false;
  const addCell = () => { if (cell.length > fileLimits.cell) fail("A cell exceeds 2,048 characters."); row.push(cell); if (row.length > fileLimits.columns) fail("The file exceeds 100 columns."); cell = ""; closed = false; };
  const addRow = () => { rows.push(row); row = []; if (rows.length > fileLimits.rows + 1) fail("Import no more than 5,000 item rows."); };
  for (let i = 0; i < csv.length; i++) {
    const char = csv[i];
    if (quoted) {
      if (char === '"' && csv[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else cell += char;
    } else if (char === '"' && !cell && !closed) quoted = true;
    else if (char === "," || char === "\n" || char === "\r") { addCell(); if (char !== ",") { addRow(); if (char === "\r" && csv[i + 1] === "\n") i++; } }
    else { if (closed || char === '"') fail("Check the CSV quoting and save the file again."); cell += char; }
    if (cell.length > fileLimits.cell) fail("A cell exceeds 2,048 characters.");
  }
  if (quoted) fail("The CSV has an unclosed quoted value.");
  if (cell || row.length || closed) { addCell(); addRow(); }
  return rows;
}

export function normalizeEtsyRows(rows: FileCell[][]): EtsyFile {
  if (rows.length < 2 || rows.length > fileLimits.rows + 1) fail("Import between 1 and 5,000 item rows.");
  const headers = rows[0].map(value => text(value).replace(/^\uFEFF/u, "").toLowerCase());
  const required = ["order id", "transaction id", "item name", "quantity", "sale date"];
  if (headers.length > fileLimits.columns || new Set(headers).size !== headers.length || required.some(key => !headers.includes(key))) fail("Use unique Etsy headers including Order ID, Transaction ID, Item Name, Quantity and Sale Date.");
  const indexes = new Map(headers.map((header, i) => [header, i]));
  const items = new Map<string, FileItem>(), receiptShipping = new Map<string, Shipping>();
  const conflictReceipts = new Set<string>(); let duplicateCount = 0;
  for (let index = 1; index < rows.length; index++) {
    const row = rows[index];
    if (row.length > headers.length) fail(`Row ${index + 1} has more cells than the header.`);
    row.forEach(text);
    if (!row.some(value => text(value))) continue;
    const get = (key: string): FileCell => row[indexes.get(key) ?? -1] ?? null;
    let receiptId: string, transactionId: string;
    try { receiptId = exactEtsyId(get("order id")); transactionId = exactEtsyId(get("transaction id")); }
    catch { return fail(`Row ${index + 1}: use exact positive Order ID and Transaction ID values; re-export rounded IDs as text.`); }
    const warnings: string[] = [], country = countryCode(text(get("ship country")));
    if (text(get("ship country")) && !country) warnings.push("Country is unrecognized; complete it in Review.");
    const shipping: Shipping = Object.fromEntries(Object.entries({ name: text(get("ship name")) || text(get("full name")), firstLine: text(get("ship address1")), secondLine: text(get("ship address2")), city: text(get("ship city")), state: text(get("ship state")), postalCode: postalCode(get("ship zipcode"), country), countryCode: country }).filter(([, value]) => value !== ""));
    const previousShipping = receiptShipping.get(receiptId) ?? {};
    for (const key of Object.keys(shipping) as (keyof Shipping)[]) {
      if (previousShipping[key] && shipping[key] && previousShipping[key] !== shipping[key]) conflictReceipts.add(receiptId);
      else if (shipping[key]) previousShipping[key] = shipping[key];
    }
    receiptShipping.set(receiptId, previousShipping);
    const rawVariations = text(get("variations")), parsed = parseVariations(rawVariations), date = saleDate(get("sale date"));
    if (parsed.ambiguous) warnings.push("Variation text is ambiguous. Original text retained; Etsy variants will be checked in Review.");
    if (!date) warnings.push("Sale date unavailable; this item is excluded when date filters are active.");
    if (shipping.secondLine) warnings.push("Additional delivery line: verify the combined Shipping Address1 in Review.");
    const quantityText = text(get("quantity")), parsedQuantity = Number(quantityText);
    const quantity = /^\d+(?:\.0+)?$/.test(quantityText) && Number.isSafeInteger(parsedQuantity) && parsedQuantity > 0 ? parsedQuantity : 0;
    if (!quantity) warnings.push("Quantity unavailable; verify in Review.");
    const fact: ImportedFact = { receiptId, transactionId, shipping, ...(parsed.variants.length ? { variants: parsed.variants.map(pair => ({ name: pair.option, value: pair.value })) } : {}) };
    const item: FileItem = { receiptId, transactionId, title: text(get("item name")) || "Untitled Etsy item", sku: text(get("sku")), quantity, variants: parsed.variants, variantsUnavailable: parsed.ambiguous,
      thumbnail: null, deliveryLocality: [shipping.city, shipping.state, country].filter(Boolean).join(", ") || null, shippingMethod: null, shippingUpgrade: null, status: "Etsy file · identity checked at Review", priorExport: null,
      saleDate: date, rawVariations, warnings, blocked: false, fact };
    const previous = items.get(transactionId);
    if (previous) {
      duplicateCount++;
      if (JSON.stringify({ ...previous, blocked: false, warnings: [] }) !== JSON.stringify({ ...item, blocked: false, warnings: [] })) {
        previous.blocked = true; previous.warnings.push("Conflicting duplicate item. Correct the file and import it again.");
        conflictReceipts.add(previous.receiptId); conflictReceipts.add(receiptId);
      }
    } else items.set(transactionId, item);
  }
  if (!items.size) fail("The file has no item rows.");
  for (const item of items.values()) {
    item.fact.shipping = receiptShipping.get(item.receiptId);
    if (conflictReceipts.has(item.receiptId)) { item.blocked = true; item.warnings.push("Conflicting receipt facts. Correct the file before selecting this order."); }
  }
  return { items: [...items.values()], orderCount: receiptShipping.size, duplicateCount, conflictOrders: conflictReceipts.size };
}

export function selectedFileFacts(items: FileItem[]): ImportedFact[] {
  if (!items.length || items.length > fileLimits.selected || items.some(item => item.blocked)) fail("Select 1–20 non-conflicting items for this export.");
  return items.map(item => ({ receiptId: item.receiptId, transactionId: item.transactionId, shipping: item.fact.shipping, ...(item.fact.variants ? { variants: item.fact.variants } : {}) }));
}
