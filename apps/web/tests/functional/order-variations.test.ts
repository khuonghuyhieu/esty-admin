import { test } from "node:test";
import assert from "node:assert/strict";
import { fulfillmentClient } from "../../src/features/fulfillment/client.ts";
import { normalizeEtsyRows, parseEtsyCsv } from "../../src/features/fulfillment/etsy-file.ts";
import { parseEtsyWorkbook } from "../../src/features/fulfillment/etsy-workbook.ts";
import { isVariationField, parseEtsyVariations } from "../../src/features/fulfillment/etsy-variations.ts";
import { orderFacts, projectOrder, type OrderDefinition } from "../../src/features/fulfillment/order-projection.ts";
import { FulfillmentFixture } from "../e2e/fulfillment-fixture.ts";
import { syntheticCsv, syntheticFileRows, syntheticWorkbook } from "../e2e/etsy-file-fixture.ts";

const example = "Pack:No Box - Pack 1,Style:Heart shape &amp; Blue,Enter Your Name:Owen";
const definition: OrderDefinition = {
  language: 1, format: "csv",
  lookups: { products: [{ "variation:Pack": "No Box - Pack 1", "variation:Style": "Heart shape & Blue", result: "ORN-HEART-BLUE" }] },
  columns: [
    { position: 1, label: "SKU", map: { op: "lookup", table: "products", keys: ["variation:Pack", "variation:Style"], return: "result" }, editable: true },
    { position: 2, label: "Name", map: { op: "source", field: "variation:Enter Your Name" }, editable: true },
    { position: 3, label: "Script", map: { op: "source", field: "variation:Engraving script" }, requiredWhen: { op: "eq", field: "variation:Pack", value: "Gift" } },
  ],
};
function file(raw: string) {
  return normalizeEtsyRows("csv", parseEtsyCsv(syntheticCsv([syntheticFileRows[0].with(6, raw)]))).items[0];
}

test("variation keys preserve case and Unicode boundaries; duplicate names are not sample candidates", () => {
  for (const name of ["Pack", "pack", "Enter Your Name", "é", "🌿".repeat(100)]) assert.ok(isVariationField(`variation:${name}`));
  for (const name of ["", " Pack", "A\nB", "X\u0080", "e\u0301", "🌿".repeat(101), "\ud800"]) assert.ok(!isVariationField(`variation:${name}`));
  assert.ok(!isVariationField("Variation:Pack"));
  const sample = parseEtsyVariations(" Cafe\u0301 :A,Caf&#233;:B,café:C, Name : Ann&#44; Jo: 42,Extra:A &amp;amp; B");
  assert.deepEqual(sample.duplicates, ["Café"]);
  assert.deepEqual(sample.variants, [{ option: "café", value: "C" }, { option: "Name", value: "Ann, Jo: 42" }, { option: "Extra", value: "A &amp; B" }]);
});

test("CSV and XLSX use only Pack and Style for SKU; custom fields survive an unavailable legacy combination", async () => {
  const rows = [syntheticFileRows[0].with(6, example), syntheticFileRows[1].with(6,
    example.replace("Owen", "Mia") + ",Engraving script:  Cafe\u0301 ,Other option:ignored")];
  const workbook = syntheticWorkbook(rows);
  for (const parsed of [normalizeEtsyRows("csv", parseEtsyCsv(syntheticCsv(rows))), await parseEtsyWorkbook(workbook.buffer as ArrayBuffer)]) {
    assert.equal(parsed.items[1].variantsUnavailable, true);
    const values = parsed.items.map(item => projectOrder(definition, orderFacts(item), new Map()).map(cell => cell.value));
    assert.deepEqual(values, [["ORN-HEART-BLUE", "Owen", ""], ["ORN-HEART-BLUE", "Mia", "Café"]]);
  }
  assert.equal(orderFacts(file("Name:A &amp;amp; B"))["variation:Name"], "A &amp; B");
});

test("decoded picker values are not decoded again; duplicate keys affect only their own projections", async t => {
  const fixture = new FulfillmentFixture();
  const [first, second] = fixture.orders[0].items;
  first.variants = [{ name: "Pack", value: "No Box - Pack 1" }, { name: "Style", value: "Heart shape & Blue" },
    { name: "Enter Your Name", value: "Owen" }, { name: "Engraving script", value: "A &amp; B" }];
  second.variants = [...first.variants, { name: " Style ", value: "Different" }];
  t.mock.method(globalThis, "fetch", async (path: string) => {
    const response = await fixture.respond(`http://localhost${path}`, "GET");
    return new Response(response.body, { status: response.status });
  });
  const { items } = await fulfillmentClient("owner", new AbortController().signal).items("12001", 1);
  const one = orderFacts(items[0]), two = orderFacts(items[1]);
  assert.deepEqual(projectOrder(definition, one, new Map()).map(cell => cell.value), ["ORN-HEART-BLUE", "Owen", "A &amp; B"]);
  assert.equal(two["variation:Style"], undefined);
  const cells = projectOrder(definition, two, new Map());
  assert.equal(cells[0].issue, "Enter a value");
  assert.equal(cells[1].value, "Owen");
});

test("missing and duplicate variations are distinct, correctable, and never inferred from unrelated options", () => {
  const duplicate = orderFacts(file(`${example},Enter Your Name:Mia`));
  const cells = projectOrder(definition, duplicate, new Map());
  assert.equal(cells[0].value, "ORN-HEART-BLUE");
  assert.equal(cells[1].issue, "Enter a value");
  assert.equal(projectOrder(definition, duplicate, new Map([[2, "=bad"]]))[1].issue, "Unsafe text");
  assert.equal(projectOrder(definition, duplicate, new Map([[2, "Corrected"]]))[1].value, "Corrected");
  for (const raw of ["Pack:Gift,style:Heart shape &amp; Blue", "Pack:Gift,Other:Owen"]) {
    const missing = orderFacts(file(raw));
    assert.deepEqual(projectOrder(definition, missing, new Map()).map(cell => cell.issue), ["Enter a value", undefined, "Required"]);
    assert.equal(projectOrder(definition, missing, new Map([[1, "ALT"]]))[0].value, "ALT");
  }
  const repeated = orderFacts(file(`${example},Pack:No Box - Pack 1`));
  assert.equal(projectOrder(definition, repeated, new Map())[0].issue, "Enter a value");
});

test("duplicate dependencies block fallback, partial joins and conditional guesses only on the evaluated path", () => {
  const field = "variation:Pack";
  const fallback = { op: "default", field, value: "Standard" } as const;
  const fixed = { op: "fixed", value: "Independent" } as const;
  const rules: OrderDefinition = { ...definition, columns: [
    { position: 1, label: "Default", map: fallback },
    { position: 2, label: "Join", map: { op: "join", fields: [field, "variation:Style"], separator: "/" } },
    { position: 3, label: "Predicate", map: { op: "if", when: { op: "present", field }, then: fixed, else: { op: "empty" } } },
    { position: 4, label: "Taken", map: { op: "if", when: { op: "present", field: "variation:Style" }, then: fallback, else: fixed } },
    { position: 5, label: "Untaken", map: { op: "if", when: { op: "present", field: "variation:Style" }, then: fixed, else: fallback } },
  ] };
  const ambiguous = orderFacts(file("Pack:A,Style:Blue,Pack:B"));
  const cells = projectOrder(rules, ambiguous, new Map());
  assert.deepEqual(cells.map(cell => cell.issue), ["Enter a value", "Enter a value", "Enter a value", "Enter a value", undefined]);
  assert.deepEqual(cells.map(cell => cell.value), ["", "", "", "", "Independent"]);
  assert.equal(projectOrder(rules, ambiguous, new Map([[3, "Reviewed"]]))[2].value, "Reviewed");
  const missing = projectOrder(rules, orderFacts(file("Style:Blue")), new Map());
  assert.deepEqual(missing.map(cell => cell.value), ["Standard", "Blue", "", "Standard", "Independent"]);
  assert.ok(missing.every(cell => !cell.issue));
});
