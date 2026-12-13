import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCatalog, draftView } from "../../src/features/fulfillment/adapter.ts";
import { configurationIssue, editKey, fields, pendingEdits, validateCell, type Configuration } from "../../src/features/fulfillment/model.ts";
import type { components } from "../../src/lib/api/generated.ts";
import { fileCellIssue, fileReviewRows, finalizedFileRows } from "../../src/features/fulfillment/file-review.ts";
import { normalizeEtsyRows, parseEtsyCsv, type FileItem } from "../../src/features/fulfillment/etsy-file.ts";
import { parseEtsyWorkbook } from "../../src/features/fulfillment/etsy-workbook.ts";
import { etsyHeaders, syntheticCsv, syntheticFileRows, syntheticWorkbook } from "../e2e/etsy-file-fixture.ts";

test("catalog CSV preserves quoted commas, escaped quotes, Unicode and leading zeroes", () => {
  assert.deepEqual(parseCatalog('sku,product,facility,color,size\r\n001,"Tee, \"\"été\"\"",Test,Natural,M\r\n'), [{ sku: "001", product: 'Tee, "été"', facility: "Test", color: "Natural", size: "M" }]);
  assert.throws(() => parseCatalog('sku,product,facility,color,size\n1,"unclosed,Test,Red,M'), /Close/);
  assert.throws(() => parseCatalog('sku,sku,facility,color,size\n1,Tee,Test,Red,M'), /headers/);
  assert.throws(() => parseCatalog('sku,product,facility,color,size\n1,Tee,Test,Red'), /five columns/);
});
test("variant pair order cannot bypass duplicate detection, while artwork codes retain leading zeroes", () => {
  const config: Configuration = { revision: 1, mappingRevision: 1, artworkRevision: 1, catalogRevision: 1, connectionRevision: 1, shops: [], enabled: true, shopId: "1", catalog: [], catalogNextOffset: null,
    rules: [{ variants: [{ option: "Color", value: "Natural" }, { option: "Size", value: "M" }], sku: "A" }, { variants: [{ option: "Size", value: "M" }, { option: "Color", value: "Natural" }], sku: "B" }],
    artwork: [{ code: "01", url: "https://example.test/01.png" }, { code: "1", url: "https://example.test/1.png" }] };
  assert.match(configurationIssue(config)!, /Duplicate variant/);
  config.rules.pop(); assert.equal(configurationIssue(config), null);
  config.artwork[1].code = "01"; assert.match(configurationIssue(config)!, /Duplicate artwork/);
});
test("receipt corrections share sibling keys but item corrections cannot leak to a sibling", () => {
  const first = { receiptId: "9007199254741000", transactionId: "9107199254741000" };
  const second = { ...first, transactionId: "9107199254741001" };
  const shipping = fields.find(field => field.key === "K")!, sku = fields.find(field => field.key === "E")!;
  assert.equal(editKey(first, shipping), editKey(second, shipping));
  assert.notEqual(editKey(first, sku), editKey(second, sku));
  assert.deepEqual(pendingEdits({ [editKey(first, shipping)]: "00123", [editKey(first, sku)]: null }), [
    { scope: "receipt", id: first.receiptId, field: "K", value: "00123" }, { scope: "item", id: first.transactionId, field: "E", value: null },
  ]);
  assert.equal(validateCell("K", "00123"), null);
  assert.equal(validateCell("C", "1.5"), "Enter a positive whole number.");
  assert.equal(validateCell("O", "http://example.test/file.png"), "Enter an HTTPS URL without credentials.");
});
test("incomplete enrichment cannot be mistaken for a ready preview and preserves exact pending IDs", () => {
  const draft: components["schemas"]["FulfillmentDraft"] = { id: "draft", shopId: "1", revision: 4, connectionRevision: 1, configurationRevision: 1,
    state: "reviewed", selection: [{ receiptId: "9007199254741001", transactionId: "9107199254741001" }], edits: [], rows: [], batchId: null, previewComplete: false, remainingReceiptIds: ["9007199254741001"] };
  const view = draftView(draft);
  assert.equal(view.previewComplete, false); assert.equal(view.revision, 4); assert.equal(view.state, "reviewed");
  assert.deepEqual(view.remainingReceiptIds, ["9007199254741001"]);
});

function localConfiguration(): Configuration {
  return { revision: 3, mappingRevision: 3, artworkRevision: 3, catalogRevision: 3, connectionRevision: 1, shops: [{ id: "8", name: "Synthetic" }],
    enabled: true, shopId: "8", catalog: [], catalogNextOffset: null,
    rules: [{ variants: [{ option: "Colors", value: "Pepper" }, { option: "Size", value: "CC- Tank S" }], sku: "BP-EXACT" }],
    artwork: [{ code: "01", url: "https://assets.example.test/front-01.png" }, { code: "1", url: "https://assets.example.test/front-1.png" }] };
}
function localItem(): FileItem { return normalizeEtsyRows([etsyHeaders, syntheticFileRows[0]]).items[0]; }

test("Pack JSON and file vectors preserve a literal ampersand and vary only explicitly ignored personalization", async () => {
  const config = localConfiguration();
  const pack = { option: "Pack", value: "No Box - Pack 1" }, style = { option: "Style", value: "Heart shape & Blue" };
  const sku = "USTG5000-AshGrey-S";
  const examples = [
    ["Pack:No Box - Pack 1", [pack]],
    ["Pack:No Box - Pack 1,Style:Heart shape &amp; Blue,Enter Your Name:Owen", [pack, style, { option: "Enter Your Name", value: "Owen" }]],
    ["Enter Your Name:June: Jr.,Style:Heart shape & Blue,Pack:No Box - Pack 1", [{ option: "Enter Your Name", value: "June: Jr." }, style, pack]],
  ] as const;
  for (const [raw, pairs] of examples) {
    const rows = [syntheticFileRows[0].with(6, raw)];
    const workbook = syntheticWorkbook(rows);
    for (const file of [normalizeEtsyRows(parseEtsyCsv(syntheticCsv(rows))),
      await parseEtsyWorkbook(workbook.buffer.slice(workbook.byteOffset, workbook.byteOffset + workbook.byteLength) as ArrayBuffer)]) {
      const item = file.items[0];
      assert.deepEqual(item.variants, pairs);
      config.rules = [{ sku, variants: [pack] }];
      assert.equal(fileReviewRows([item], config, {})[0].cells.E.value, sku);
      config.rules[0].matchMode = "exact";
      assert.equal(fileReviewRows([item], config, {})[0].cells.E.value, pairs.length === 1 ? sku : "");
      config.rules = [{ sku, variants: [style, pack], matchMode: "exact", ignoredLabels: ["Enter Your Name"] }];
      assert.equal(fileReviewRows([item], config, {})[0].cells.E.value, pairs.length === 1 ? "" : sku);
    }
  }
});

test("CSV and XLSX map Pack, configured labels and ignored personalization without changing artwork", async () => {
  const config = localConfiguration();
  config.rules = [{ matchMode: "exact", ignoredLabels: ["Personalization"], sku: "USTG5000-AshGrey-S",
    variants: [{ option: "Pack", value: "1" }, { option: "Size", value: "S" }, { option: "Color", value: "Ash Grey" }] },
    { sku: "CUSTOM", variants: [{ option: "Café & Co", value: "A: B, C&D  / &amp;" }] }];
  const inputs = [" Size:S,Personalization:42: Ann, Jo &amp; Lee,Pack:1,Color:Ash Grey ", "Cafe\u0301 &amp; Co:A: B, C&amp;D  / &amp;amp;"];
  const rows = syntheticFileRows.map((row, i) => row.with(6, inputs[i]));
  const workbook = syntheticWorkbook(rows);
  const labels = new Set(["Café & Co"]);
  for (const file of [normalizeEtsyRows(parseEtsyCsv(syntheticCsv(rows)), labels),
    await parseEtsyWorkbook(workbook.buffer.slice(workbook.byteOffset, workbook.byteOffset + workbook.byteLength) as ArrayBuffer, labels)]) {
    const review = fileReviewRows(file.items, config, {});
    assert.deepEqual(review.map(row => row.cells.E.value), ["USTG5000-AshGrey-S", "CUSTOM"]);
    assert.equal(review[0].cells.O.value, config.artwork[0].url);
    assert.equal(file.items[0].rawVariations, inputs[0]);
    assert.equal(file.items[0].variants[1].value, "42: Ann, Jo & Lee");
  }
});

test("exact and legacy rules follow JSON mapping vectors, without precedence or silent fallback", () => {
  const config = localConfiguration();
  const exact = { matchMode: "exact" as const, ignoredLabels: ["Personalization", "Note"], sku: "SYNTHETIC-BP-M-BLUE",
    variants: [{ option: "Color", value: "Blue" }, { option: "Size", value: "M" }] };
  config.rules = [exact];
  const item = (raw: string) => normalizeEtsyRows([etsyHeaders, syntheticFileRows[0].with(6, raw)], new Set(["Note"])).items[0];
  const cell = (raw: string) => fileReviewRows([item(raw)], config, {})[0].cells.E;
  for (const text of ["Size:M,Color:Blue", "Color:Blue,Size:M,Personalization:A: B, C=D", "Note:Hi,Size:M,Color:Blue"]) assert.equal(cell(text).value, exact.sku);
  for (const text of ["Color:Blue,Size:M,Style:Other", "Color:Blue", "Size:m,Color:Blue"]) assert.match(cell(text).issue!, /No exact/);
  assert.match(cell("Color:Blue,Size:M,Personalization:Ann, Jo &amp; Lee: 42").issue!, /Invalid or ambiguous/);
  const bad = item("Color:Blue,Size:M,Unknown:keep");
  assert.match(fileReviewRows([bad], config, {})[0].cells.E.issue!, /Invalid or ambiguous/);
  assert.deepEqual(fileReviewRows([bad], config, { "item:9100000001:E": "MANUAL" })[0].cells.E, { value: "MANUAL", source: "Manual" });
  config.rules.push({ variants: [exact.variants[0]], sku: "LEGACY" });
  assert.match(cell("Color:Blue,Size:M").issue!, /Multiple/);
  assert.equal(cell("Color:Blue,Size:M,Style:Other").value, "LEGACY");
  for (const ignoredLabels of [[" Color "], ["Café", "Cafe\u0301"], ["&nbsp;"], Array(11).fill("Note"), ["x".repeat(129)]]) {
    config.rules = [{ ...exact, ignoredLabels }]; assert.ok(configurationIssue(config));
  }
  config.rules = [exact, { ...exact, sku: "OTHER", variants: exact.variants.toReversed(), ignoredLabels: [" Note ", "Personalizatio&#110;"] }];
  assert.match(configurationIssue(config)!, /Duplicate/);
  config.rules[1] = { ...exact, ignoredLabels: ["Note"] }; assert.equal(configurationIssue(config), null);
  config.rules[1] = { ...exact, matchMode: "subset" }; assert.ok(configurationIssue(config));
  config.rules[1] = { variants: exact.variants, sku: "LEGACY" }; assert.equal(configurationIssue(config), null);
  config.rules[0] = { ...config.rules[1], matchMode: "subset" }; assert.match(configurationIssue(config)!, /Duplicate/);
});

test("local file mapping requires one exact subset rule and preserves the artwork code", () => {
  const item = localItem(), config = localConfiguration();
  item.variants.reverse(); item.variants.push({ option: "Personalization", value: "Keep, this: text" });
  let row = fileReviewRows([item], config, {})[0];
  assert.equal(row.cells.E.value, "BP-EXACT"); assert.equal(row.cells.E.source, "Configuration");
  assert.equal(row.cells.O.value, "https://assets.example.test/front-01.png");
  assert.equal(row.cells.H.value, "12 Example Lane, Unit 02"); assert.equal(row.cells.K.value, "01234");
  assert.deepEqual(row.cells.Q, { value: config.artwork[0].url, source: "Configuration" }); assert.ok(row.cells.AO.issue);
  config.rules.push({ variants: [{ option: "Colors", value: "Pepper" }], sku: "BP-AMBIGUOUS" });
  row = fileReviewRows([item], config, {})[0]; assert.equal(row.cells.E.value, ""); assert.match(row.cells.E.issue!, /Multiple/);
  config.rules = [{ variants: [{ option: "Colors", value: "pepper" }], sku: "BP-WRONG-CASE" }];
  row = fileReviewRows([item], config, {})[0]; assert.equal(row.cells.E.value, ""); assert.match(row.cells.E.issue!, /No exact/);
  item.variantsUnavailable = true; config.rules = localConfiguration().rules;
  assert.ok(fileReviewRows([item], config, {})[0].cells.E.issue);
  item.sku = "Shirt-Unknown_02-BP"; assert.ok(fileReviewRows([item], config, {})[0].cells.O.issue);
  row = fileReviewRows([item], config, { "item:9100000001:O": "https://assets.example.test/manual-front.png" })[0];
  assert.equal(row.cells.O.value, "https://assets.example.test/manual-front.png"); assert.equal(row.cells.O.source, "Manual"); assert.equal(row.cells.O.issue, undefined);
});

test("file Q uses only the exact artwork rule, independently of manual O and Q corrections", () => {
  const item = localItem(), config = localConfiguration();
  const mockup = "https://assets.example.test/mockup-01.png", manual = "https://assets.example.test/manual.png";
  config.artwork[1].mockupFrontUrl = "https://assets.example.test/mockup-1.png";
  const edits = { "item:9100000001:O": manual, "receipt:8100000001:AO": "standard" };
  assert.equal(fileReviewRows([item], config, edits)[0].cells.Q.value, config.artwork[0].url);
  config.artwork[0].mockupFrontUrl = mockup;
  const rows = fileReviewRows([item], config, { "receipt:8100000001:AO": "standard" });
  assert.deepEqual(rows[0].cells.Q, { value: mockup, source: "Configuration" });
  assert.equal(rows[0].cells.O.value, config.artwork[0].url);
  assert.equal(finalizedFileRows(rows)[0].values.Q, mockup);
  config.artwork[0].mockupFrontUrl = "https://localhost/mockup.png";
  assert.ok(configurationIssue(config));
  assert.ok(fileReviewRows([item], config, {})[0].cells.Q.issue);
  item.sku = "Tank-Studio_02-BP";
  const missing = fileReviewRows([item], config, edits)[0].cells.Q;
  assert.equal(missing.value, ""); assert.ok(missing.issue);
  assert.deepEqual(fileReviewRows([item], config, { ...edits, "item:9100000001:Q": manual })[0].cells.Q, { value: manual, source: "Manual" });
});

test("local manual edits share receipt fields, isolate item fields and restore automatic values immediately", () => {
  const first = localItem(), second = { ...first, transactionId: "9100000002" }, config = localConfiguration();
  const edits: Record<string, string | null> = { "receipt:8100000001:J": "Manual City", "item:9100000001:E": "Manual SKU" };
  let rows = fileReviewRows([first, second], config, edits);
  assert.deepEqual(rows.map(row => row.cells.J.value), ["Manual City", "Manual City"]);
  assert.deepEqual(rows.map(row => row.cells.E.value), ["Manual SKU", "BP-EXACT"]);
  assert.equal(rows[0].cells.E.source, "Manual");
  edits["item:9100000001:E"] = null; edits["receipt:8100000001:J"] = null;
  rows = fileReviewRows([first, second], config, edits);
  assert.deepEqual(rows.map(row => row.cells.J.value), ["Example City", "Example City"]);
  assert.equal(rows[0].cells.E.value, "BP-EXACT"); assert.equal(rows[0].cells.E.source, "Configuration");
  first.shipping.firstLine = ""; rows = fileReviewRows([first], config, {});
  assert.ok(rows[0].cells.H.issue); assert.equal(rows[0].additionalAddress, "Unit 02");
});

test("local finalization snapshots only selected valid rows with exact immutable IDs", () => {
  const item = localItem(), config = localConfiguration();
  item.receiptId = "9007199254740993"; item.transactionId = "9007199254741093";
  const edits = { "receipt:9007199254740993:AO": "standard", "item:9007199254741093:Q": "https://assets.example.test/mockup.png" };
  const rows = fileReviewRows([item], config, edits), output = finalizedFileRows(rows);
  assert.equal(output[0].values.A, item.receiptId); assert.equal(output[0].values.AS, item.transactionId);
  assert.equal(output[0].values.Q, edits["item:9007199254741093:Q"]);
  rows[0].cells.J.value = "Changed after confirmation"; assert.equal(output[0].values.J, "Example City");
  assert.throws(() => finalizedFileRows([])); assert.throws(() => finalizedFileRows([...rows, ...rows]));
  assert.throws(() => finalizedFileRows(Array.from({ length: 21 }, (_, index) => ({ ...rows[0], transactionId: String(index + 1) }))));
  rows[0].cells.A.value = "1"; assert.throws(() => finalizedFileRows(rows), /identity/);
  assert.throws(() => finalizedFileRows(fileReviewRows([item], config, {})), /required/);
});

test("local output validity rejects unsafe cells without rewriting supplier values", () => {
  for (const [field, value] of [["D", "=FORMULA()"], ["D", " \t+formula"], ["D", "\ntext"], ["D", "x".repeat(2049)], ["D", "\ud800"],
    ["C", "1000000000"], ["M", "United States"], ["AS", "9223372036854775808"], ["Q", "http://example.test/a"],
    ["Q", "https://user:secret@example.test/a"], ["Q", "https://example.test:444/a"], ["O", "https://example.test/a#fragment"],
    ["Q", "https://127.0.0.1/a"], ["AO", "overnight"]] as const) assert.ok(fileCellIssue(field, value), `${field} must reject its invalid value`);
  assert.equal(fileCellIssue("C", "999999999"), null); assert.equal(fileCellIssue("AS", "9223372036854775807"), null);
  assert.equal(fileCellIssue("K", "00123"), null); assert.equal(fileCellIssue("M", "US"), null);
});
