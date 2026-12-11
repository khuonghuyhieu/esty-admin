import assert from "node:assert/strict";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { countryCode, exactEtsyId, fileLimits, normalizeEtsyRows, parseEtsyCsv, parseVariations, postalCode, saleDate, selectedFileFacts } from "../../src/features/fulfillment/etsy-file.ts";
import { parseEtsyWorkbook } from "../../src/features/fulfillment/etsy-workbook.ts";
import { isFulfillment } from "../../src/features/fulfillment/contract.ts";
import { etsyHeaders, syntheticCsv, syntheticFileRows, syntheticWorkbook } from "../e2e/etsy-file-fixture.ts";
import { reviewedPhotoUrl } from "../../src/features/fulfillment/review-photo.ts";
import { fields } from "../../src/features/fulfillment/model.ts";
import type { PreviewRow } from "../../src/features/fulfillment/model.ts";

test("exact IDs retain text precision and expand scientific notation without floating-point coercion", () => {
  assert.equal(exactEtsyId("9.223372036854775807E18"), "9223372036854775807");
  assert.equal(exactEtsyId({ numeric: "8.100000001E9" }), "8100000001");
  assert.equal(exactEtsyId("009100000001"), "9100000001");
  for (const value of ["9223372036854775808", "1.2", "0", "-1", "1e99", 9007199254740992, { numeric: "9107199254741001" }]) assert.throws(() => exactEtsyId(value));
});

test("geographic postal rules preserve strings and only restore known fixed numeric widths", () => {
  assert.equal(countryCode("United Kingdom"), "GB"); assert.equal(countryCode("United States of America"), "US"); assert.equal(countryCode("Canada"), "CA"); assert.equal(countryCode("not a country"), "");
  assert.equal(postalCode(1234, "US"), "01234"); assert.equal(postalCode("01234-5678", "US"), "01234-5678");
  assert.equal(postalCode("1234", "US"), "01234"); assert.equal(postalCode("1234", "GB"), "1234");
  assert.equal(postalCode("SW1A 1AA", "GB"), "SW1A 1AA"); assert.equal(postalCode("K1A 0B1", "CA"), "K1A 0B1");
  assert.equal(postalCode(123, "AU"), "0123"); assert.equal(postalCode(1234, "GB"), "1234");
});

test("mixed Etsy dates have deterministic calendar boundaries, not permissive Date.parse rollover", () => {
  assert.equal(saleDate("08/31/26"), "2026-08-31"); assert.equal(saleDate("2026-08-01"), "2026-08-01");
  assert.equal(saleDate(new Date("2026-08-02T00:00:00Z")), "2026-08-02");
  assert.equal(saleDate({ numeric: "46235" }), "2026-08-01");
  assert.equal(saleDate("02/30/26"), null); assert.equal(saleDate("31/08/26"), null);
});

test("variation boundaries preserve punctuation and omit ambiguous or oversized mapping facts", () => {
  assert.deepEqual(parseVariations("Colors:Pepper,Size:CC- Tank S"), { variants: [{ option: "Colors", value: "Pepper" }, { option: "Size", value: "CC- Tank S" }], ambiguous: false });
  assert.deepEqual(parseVariations("Size:Medium (Recommend),Material:Twill Faux Leather,Enter Name Here !:Chas").variants, [{ option: "Size", value: "Medium (Recommend)" }, { option: "Material", value: "Twill Faux Leather" }, { option: "Enter Name Here !", value: "Chas" }]);
  assert.deepEqual(parseVariations("Personalization:Hello, world: keep this,Size:M").variants, []);
  assert.deepEqual(parseVariations("Colors:Black, White,Size:M:long").variants, [{ option: "Colors", value: "Black, White" }, { option: "Size", value: "M:long" }]);
  for (const value of ["Size:M,Unknown:keep", "Size:M,Size:L", `Personalization:${"x".repeat(257)}`, "broken"]) assert.equal(parseVariations(value).ambiguous, true);
});

test("CSV uses headers rather than positions, preserves quoted commas/newlines and ignores unselected facts", () => {
  const rows = structuredClone(syntheticFileRows); rows[0][6] = "Personalization:Hello, world\nKeep: punctuation";
  const input = parseEtsyCsv(syntheticCsv(rows));
  const normalized = normalizeEtsyRows(input.map(row => row.toReversed()));
  assert.equal(normalized.items[0].receiptId, "8100000001"); assert.equal(normalized.items[0].rawVariations, rows[0][6]);
  const selected = selectedFileFacts([normalized.items[1]]);
  assert.equal(selected.length, 1); assert.equal(selected[0].transactionId, "9100000002");
  assert.deepEqual(selected[0].shipping, { name: "Synthetic Recipient Two", firstLine: "3 Example Road", city: "Example Town", postalCode: "SW1A 1AA", countryCode: "GB" });
  assert.equal(isFulfillment({ shopId: "1", expectedConnectionRevision: 1, selection: [{ receiptId: "8100000002", transactionId: "9100000002" }], importedFacts: selected }, "FulfillmentDraftCreate"), true);
});

test("duplicate rows collapse once and conflicting receipts block every sibling atomically", () => {
  const row = syntheticFileRows[0];
  assert.equal(normalizeEtsyRows([etsyHeaders, row, row]).duplicateCount, 1);
  assert.equal(normalizeEtsyRows([etsyHeaders, row, row]).items.length, 1);
  const sibling = [...row]; sibling[4] = "9100000099"; sibling[8] = "Conflicting synthetic street";
  const parsed = normalizeEtsyRows([etsyHeaders, row, sibling]);
  assert.equal(parsed.conflictOrders, 1); assert.deepEqual(parsed.items.map(item => item.blocked), [true, true]);
  assert.throws(() => selectedFileFacts([parsed.items[0]]));
  sibling[4] = row[4]; assert.equal(normalizeEtsyRows([etsyHeaders, row, sibling]).items[0].blocked, true);
});

test("missing optional shipping and ambiguous variations omit invalid facts without guessing", () => {
  const row = [...syntheticFileRows[0]]; row[13] = "unknown"; row[6] = "Unclear:one,Other:two";
  const item = normalizeEtsyRows([etsyHeaders, row]).items[0];
  assert.equal(item.fact.shipping?.countryCode, undefined); assert.equal(item.fact.variants, undefined); assert.equal(item.rawVariations, row[6]);
  assert.equal(isFulfillment(item.fact, "FulfillmentImportedFact"), true);
});

test("CSV header, quoting, row, cell and selection limits reject before review", () => {
  assert.throws(() => parseEtsyCsv('a,b\n"unterminated'));
  assert.throws(() => parseEtsyCsv('a,b\n"closed"unexpected,1'));
  assert.throws(() => parseEtsyCsv("x".repeat(fileLimits.cell + 1)));
  assert.throws(() => normalizeEtsyRows([["Order ID", "Order ID"], ["1", "1"]]));
  assert.throws(() => normalizeEtsyRows(Array.from({ length: fileLimits.rows + 2 }, () => [])));
  assert.throws(() => selectedFileFacts(Array(21).fill(normalizeEtsyRows([etsyHeaders, syntheticFileRows[0]]).items[0])));
});

test("CSV and raw XLSX quantities accept exact positive integers without rounding fractional tails", async () => {
  const cases: [string, number][] = [
    ["1", 1], ["1.0", 1], ["2.00", 2], ["0003.000", 3], ["9007199254740991.00", Number.MAX_SAFE_INTEGER],
    ["", 0], ["0", 0], ["0.00", 0], ["-1", 0], ["1.5", 0], ["1.0000000000000001", 0],
    ["9007199254740991.1", 0], ["9007199254740992.00", 0], ["1e0", 0], ["1.", 0], ["1.0.0", 0], ["NaN", 0],
  ];
  const rows = cases.map(([quantity], index) => {
    const row = [...syntheticFileRows[0]]; row[2] = quantity; row[4] = String(9100000001 + index); return row;
  });
  const csv = normalizeEtsyRows(parseEtsyCsv(syntheticCsv(rows)));
  const workbook = syntheticWorkbook(rows.map(row => row.map((value, index) =>
    index === 2 && /^-?\d+(?:\.\d+)?(?:e\d+)?$/.test(String(value)) ? { numeric: String(value) } : value)));
  const xlsx = await parseEtsyWorkbook(workbook.buffer.slice(workbook.byteOffset, workbook.byteOffset + workbook.byteLength) as ArrayBuffer);
  assert.deepEqual(csv.items.map(item => item.quantity), cases.map(([, quantity]) => quantity));
  assert.deepEqual(xlsx.items.map(item => item.quantity), cases.map(([, quantity]) => quantity));
});

test("real XLSX reader preserves numeric cell identity and postal types through archive bounds", async () => {
  const rows = structuredClone(syntheticFileRows); rows[0][4] = 9100000001; rows[0][5] = 8100000001;
  const workbook = syntheticWorkbook(rows);
  const parsed = await parseEtsyWorkbook(workbook.buffer.slice(workbook.byteOffset, workbook.byteOffset + workbook.byteLength) as ArrayBuffer);
  assert.equal(parsed.items[0].transactionId, "9100000001"); assert.equal(parsed.items[0].fact.shipping?.postalCode, "01234");
  assert.equal(parsed.items[1].fact.shipping?.state, undefined); assert.equal(parsed.items[1].fact.shipping?.countryCode, "GB");
  assert.deepEqual(parsed.items[0].variants, [{ option: "Colors", value: "Pepper" }, { option: "Size", value: "CC- Tank S" }]);
});

test("compressed expansion and sparse worksheet coordinates are rejected", async () => {
  const oversized = zipSync({ "xl/worksheets/sheet1.xml": strToU8("x".repeat(fileLimits.expanded + 1)) });
  await assert.rejects(parseEtsyWorkbook(oversized.buffer as ArrayBuffer));
  const sparse = zipSync({ "xl/worksheets/sheet1.xml": strToU8('<worksheet><sheetData><row r="1048576"><c r="XFD1048576"><v>1</v></c></row></sheetData></worksheet>') });
  await assert.rejects(parseEtsyWorkbook(sparse.buffer as ArrayBuffer));
});

test("review photos require automatic exact-row Q provenance and the Etsy CDN", () => {
  const row: PreviewRow = { receiptId: "1", transactionId: "2", title: "Synthetic", additionalAddress: null,
    cells: Object.fromEntries(fields.map(field => [field.key, { value: "", source: "Etsy" }])) as PreviewRow["cells"] };
  row.cells.Q.value = "https://i.etsystatic.com/purchased.png";
  assert.equal(reviewedPhotoUrl(row), row.cells.Q.value);
  row.cells.Q.source = "Manual"; assert.equal(reviewedPhotoUrl(row), null);
  row.cells.Q.source = "Etsy"; row.cells.Q.issue = "Unavailable"; assert.equal(reviewedPhotoUrl(row), null);
  delete row.cells.Q.issue;
  for (const value of ["http://i.etsystatic.com/a", "https://i.etsystatic.com.evil.test/a", "https://user@i.etsystatic.com/a", "https://example.test/a"]) {
    row.cells.Q.value = value; assert.equal(reviewedPhotoUrl(row), null);
  }
  assert.equal(reviewedPhotoUrl(undefined), null);
});
