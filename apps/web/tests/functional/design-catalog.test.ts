import assert from "node:assert/strict";
import test from "node:test";
import { catalogBound, readAssets, usesCatalog, type Asset } from "../../src/features/fulfillment/design-assets.ts";
import { catalogIssues, findDesign, recordPages } from "../../src/features/fulfillment/design-catalog.ts";
import { normalizeEtsyRows, parseEtsyCsv } from "../../src/features/fulfillment/etsy-file.ts";
import { parseEtsyWorkbook } from "../../src/features/fulfillment/etsy-workbook.ts";
import { orderFacts, projectOrder } from "../../src/features/fulfillment/order-projection.ts";
import { readSupplierPreset, readTemplatePreset, templateJson } from "../../src/features/fulfillment/supplier-preset.ts";
import { mappingChange, type Definition } from "../../src/features/fulfillment/supplier-setup.ts";
import type { DynamicClient } from "../../src/features/fulfillment/dynamic-client.ts";
import { syntheticCsv, syntheticWorkbook } from "../e2e/etsy-file-fixture.ts";

const code = "Handbag-XMAS_01-BG";
const designUrl = "https://assets.example.test/art.png", mockupUrl = "https://assets.example.test/mock.jpg";
const asset = { code, designUrl, mockupUrl };
const definition: Definition = { language: 1, format: "csv", headerRow: 1, dataStart: 2, dataEnd: 21, excludeRows: [], omissions: [], lookups: {}, columns: [
  { position: 1, label: "Reference SKU", map: { op: "source", field: "sku" } },
  { position: 2, label: "Design", map: { op: "designCatalog", field: "designUrl" }, editable: false, required: true },
  { position: 3, label: "Mockup", map: { op: "designCatalog", field: "mockupUrl" }, type: "url" },
] };
const row = (sku: string | number, i = 0) => ["09/03/2026", "Private title", 1, sku, String(i + 1), "8042"];
const facts = (sku: string) => ({ sku, quantity: "1", transactionId: "1", receiptId: "8042" });

test("manual form preserves literal codes and accepts HTTPS assets without fetching images", () => {
  const fields = { ...asset, name: "" };
  assert.deepEqual(catalogIssues(fields, true), {});
  assert.ok(catalogIssues(fields, false).name);
  assert.deepEqual(catalogIssues({ ...fields, code: " ", mockupUrl: "" }, true), {});
  assert.ok(catalogIssues({ ...fields, code: "" }, true).code);
  assert.ok(catalogIssues({ ...fields, code: "é".repeat(2049) }, true).code);
  for (const link of ["http://example.test", "https://a:b@example.test", "https://example.test/a b", "javascript:alert(1)", "https://@example.test"]) {
    const errors = catalogIssues({ ...fields, designUrl: link, mockupUrl: link }, true);
    assert.ok(errors.designUrl && errors.mockupUrl);
  }
});

test("search can locate reserved codes in archived parents; partial and stale lists fail closed", async () => {
  const catalog = { id: crypto.randomUUID(), revision: 1, archived: true, name: "Archive", activeDesignCount: 0 };
  const design = { ...asset, id: crypto.randomUUID(), catalogId: catalog.id, name: null, revision: 1, archived: true };
  const client: Pick<DynamicClient, "designCatalogs" | "designs"> = {
    designCatalogs: async () => ({ revision: 7, items: [catalog], nextCursor: null }),
    designs: async () => ({ revision: 7, items: [design], nextCursor: null }),
  };
  assert.deepEqual(await findDesign(client, code), { catalog, design });
  assert.equal(await findDesign(client, code + " "), undefined);
  client.designs = async () => ({ revision: 8, items: [design], nextCursor: null });
  await assert.rejects(findDesign(client, code));
  client.designCatalogs = async () => ({ revision: 7, items: [catalog], nextCursor: "again" });
  const pages = recordPages(client);
  await pages.next();
  await assert.rejects(pages.next());
});

test("mixed Etsy preview and file groups bind mapped revisions including zero and reject stale or missing consent", () => {
  const snapshot = { revision: 0, matches: new Map<string, Asset>() };
  const ordinary = { ...definition, columns: definition.columns.slice(0, 1) };
  assert.equal(catalogBound(definition, undefined, undefined), false);
  assert.equal(catalogBound(definition, snapshot, undefined), false);
  assert.equal(catalogBound(definition, snapshot, 0), true);
  assert.equal(catalogBound(definition, snapshot, 1), false);
  assert.equal(catalogBound(ordinary, snapshot, 0), false);
  assert.equal(catalogBound(ordinary, snapshot, undefined), true);
});

test("asset scan sends only cursor and revision, withholds ambiguous values and discards unrelated assets", async () => {
  const queries: unknown[] = [];
  const result = await readAssets(async query => {
    queries.push(query);
    return { revision: 3, items: query.cursor ? [asset, { ...asset, code: "second" }] : [asset, { ...asset, code: "private" }], nextCursor: query.cursor ? null : "next" };
  }, new Set([code, "second"]));
  assert.deepEqual(queries, [{ limit: 50 }, { limit: 50, cursor: "next", revision: 3 }]);
  assert.deepEqual([...result.matches.keys()], ["second"]);
  for (const mode of ["repeat", "drift", "failure"]) await assert.rejects(readAssets(async query => {
    if (query.cursor && mode === "failure") throw new Error("offline");
    return { items: [asset], revision: query.cursor && mode === "drift" ? 4 : 3, nextCursor: "next" };
  }, new Set([code])));
});

test("CSV, XLSX and connected facts keep case, whitespace, Unicode and leading zeroes for full matching", async () => {
  const skus = [code, code + " ", " " + code, "Handbag-XMAS_01-BP", "Mug-XMAS_01-BG", "001A", "001a", "1A", "001A ", "é", "e\u0301", ""];
  const rows = skus.map(row);
  const csv = normalizeEtsyRows("csv", parseEtsyCsv(syntheticCsv(rows)));
  const xlsx = await parseEtsyWorkbook(Uint8Array.from(syntheticWorkbook(rows)).buffer);
  const matches = new Map<string, Asset>([code, "001A", "é"].map(key => [key, { ...asset, code: key }]));
  for (const [index, sku] of skus.entries()) {
    for (const source of [facts(sku), orderFacts(csv.items[index]), orderFacts(xlsx.items[index])]) {
      const cells = projectOrder(definition, source, new Map(), matches);
      assert.deepEqual(cells.map(cell => cell.value), matches.has(sku) ? [sku, designUrl, mockupUrl] : [sku, "", ""]);
      assert.equal(cells[1].issue, matches.has(sku) ? undefined : "Required");
    }
  }
});

test("numeric XLSX never guesses a code and duplicate checks distinguish text and literal spaces", async () => {
  const parsed = await parseEtsyWorkbook(Uint8Array.from(syntheticWorkbook([row(123)])).buffer);
  const item = parsed.items[0];
  assert.match(item.warnings.join(" "), /text SKU/);
  assert.equal(projectOrder(definition, orderFacts(item), new Map(), new Map([["123", { ...asset, code: "123" }]]))[1].value, "");
  for (const pair of [[row(123), row("123")], [row(code), row(code + " ")]]) {
    const duplicate = await parseEtsyWorkbook(Uint8Array.from(syntheticWorkbook(pair)).buffer);
    assert.equal(duplicate.items[0].blocked, true);
  }
});

test("20 mixed items use paired assets; locks, missing mockups and explicit editable blanks remain independent", () => {
  const second = { code: "Handbag-Halloween-BG", designUrl: "https://assets.example.test/b.png", mockupUrl: null };
  const matches = new Map<string, Asset>([[code, asset], [second.code, second]]);
  for (let index = 0; index < 20; index++) {
    const item = index % 2 ? asset : second;
    const cells = projectOrder(definition, facts(item.code), new Map([[2, "override"]]), matches);
    assert.deepEqual(cells.map(c => c.value), [item.code, item.designUrl, item.mockupUrl ?? ""]);
    assert.equal(cells[1].editable, false);
    assert.equal(cells[2].issue, undefined);
  }
  assert.equal(projectOrder(definition, facts(code), new Map([[3, ""]]), matches)[2].value, "");
  assert.equal(projectOrder(definition, facts(code), new Map([[3, "bad"]]), matches)[2].issue, "Enter a public HTTPS URL");
  const required = { ...definition, columns: definition.columns.map(column => ({ ...column, required: true })) };
  assert.equal(projectOrder(required, facts(second.code), new Map(), matches)[2].issue, "Required");
});

test("editor changes, JSON and presets retain only the two top-level catalog operators", async () => {
  const supplier = { name: "Studio", code: "BG" }, template = { name: "Artwork", definition };
  const json = templateJson(supplier, template);
  assert.ok(usesCatalog(definition));
  assert.deepEqual(mappingChange({ map: { op: "empty" }, editable: false }, definition.columns[2].map), { map: definition.columns[2].map, editable: true });
  assert.deepEqual(await readTemplatePreset(json, "BG"), template);
  assert.deepEqual((await readSupplierPreset(new File([json], "preset.json"), [])).template, template);
  for (const map of [{ op: "designCatalog", field: "sku" }, { ...definition.columns[1].map, catalogId: "other" },
    { op: "if", when: { op: "present", field: "sku" }, then: definition.columns[1].map, else: { op: "empty" } }]) {
    const invalid = JSON.parse(json);
    invalid.template.definition.columns[1].map = map;
    await assert.rejects(readTemplatePreset(JSON.stringify(invalid), "BG"));
  }
});
