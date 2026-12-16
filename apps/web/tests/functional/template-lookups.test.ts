import test from "node:test";
import assert from "node:assert/strict";
import { lookupError, lookupGroups, lookupLabel, replaceRows, validField, variationField } from "../../src/features/fulfillment/template-lookups.ts";
import { setup } from "../../src/features/fulfillment/dynamic-setup.ts";
import { editableVersion } from "../../src/features/fulfillment/template-bp.ts";
import { projectOrder } from "../../src/features/fulfillment/order-projection.ts";
import type { Column, Definition, Leaf } from "../../src/features/fulfillment/supplier-setup.ts";

function match(result: string): Extract<Leaf, { op: "lookup" }> {
  return { op: "lookup", table: "sizes", keys: ["sku"], return: result };
}
const columns: Column[] = ["variantId", "design", "mockup", "price"].map((label, index) => ({
  label, position: index + 1, map: match(label),
}));
const row = { sku: "BG|A=7", variantId: "007", design: "https://example.com/a=b", mockup: "https://example.com/m", price: "09.50" };
const facts = { receiptId: "1001", transactionId: "2001", quantity: "2", sku: row.sku };

test("one SKU match supplies four columns without parsing punctuation or numeric text", () => {
  const tables = replaceRows({}, "sizes", [row]);
  assert.deepEqual(lookupGroups(columns, tables), [{ name: "sizes", fields: ["sku", "variantId", "design", "mockup", "price"] }]);
  assert.equal(lookupError(columns, tables), undefined);
  const result = projectOrder({ format: "csv", language: 1, columns, lookups: tables }, facts, new Map());
  assert.deepEqual(result.map(cell => cell.value), ["007", row.design, row.mockup, "09.50"]);
});

test("conditional branches share rows; unmapping retains older results until explicitly deleted", () => {
  const conditional: Column = { position: 5, label: "Art", map: { op: "if", when: { op: "present", field: "sku" },
    then: match("design"), else: { ...match("artwork"), table: "fallback" } } };
  const original: Definition["lookups"] = { sizes: [row], fallback: [{ sku: "A", artwork: "legacy|raw=1" }] };
  assert.deepEqual(lookupGroups([conditional], original).map(group => group.name), ["sizes", "fallback"]);
  assert.equal(lookupError([conditional], original), undefined);
  const updated = replaceRows(original, "sizes", [{ ...row, design: "new" }]);
  assert.equal(original.sizes[0].design, row.design);
  assert.deepEqual(lookupGroups([], updated)[0].fields, Object.keys(row));
  assert.deepEqual(replaceRows(updated, "sizes", []), { fallback: original.fallback });
  assert.equal(lookupError([conditional], updated), undefined);
  assert.match(lookupError([conditional], { sizes: [row] })!, /Column 5: Add a row/);
});

test("named options preserve exact labels through setup, including NFC, punctuation and Unicode boundaries", () => {
  assert.equal(variationField("  Cafe\u0301 &amp; Tea  "), "variation:Café &amp; Tea");
  assert.equal(lookupLabel(variationField("Enter Your Name")), "Enter Your Name");
  assert.ok(validField(variationField("𐐀".repeat(100))));
  for (const invalid of [" ", "a\u0001b", "a\u0085b", "𐐀".repeat(101)]) {
    assert.equal(validField(variationField(invalid)), false);
  }
  assert.equal(validField("variation: Pack"), false);
  assert.equal(validField("variation:Cafe\u0301"), false);
});

test("two exact option names match a single result independently of the personalization source", () => {
  const pack = variationField("Pack"), style = variationField("Style"), custom = variationField("Enter Your Name");
  const key = { [pack]: "No Box - Pack 1", [style]: "Heart shape & Blue" };
  const definition: Definition = {
    language: 1, format: "csv", headerRow: 1, dataStart: 2, dataEnd: 21, excludeRows: [], omissions: [],
    columns: [
      { position: 1, label: "Variant", map: { ...match("variantId"), keys: [pack, style] }, editable: true },
      { position: 2, label: "Name", map: { op: "source", field: custom }, editable: true },
    ], lookups: { sizes: [{ ...key, variantId: "ORN-HEART-BLUE" }] },
  };
  assert.ok(setup.saveVersion.input({ expectedRevision: 0, baseVersionId: null, definition }));
  assert.ok(setup.downloadExample.input({ definition }));
  const reopened = editableVersion(structuredClone(definition), false);
  assert.deepEqual(reopened, definition);
  assert.deepEqual(lookupGroups(reopened.columns, reopened.lookups), [{ name: "sizes", fields: [pack, style, "variantId"] }]);
  assert.equal(lookupError(reopened.columns, reopened.lookups), undefined);
  assert.match(lookupError(reopened.columns, { sizes: [{ [pack]: key[pack], "variation:style": key[style], variantId: "X" }] })!, /Enter Style/);
  assert.match(lookupError(reopened.columns, { sizes: [...reopened.lookups.sizes, { ...key, variantId: "X" }] })!, /duplicate match/);
  const cells = projectOrder(reopened, { ...facts, ...key, [custom]: "Owen" }, new Map());
  assert.deepEqual(cells.map(cell => cell.value), ["ORN-HEART-BLUE", "Owen"]);
});

test("validation identifies incomplete rows, repeated fields and trimmed duplicate tuples", () => {
  const mapping: Pick<Column, "position" | "map"> = { position: 2, map: { ...match("variantId"), keys: ["sku", "size"] } };
  const first = { ...row, size: "L" };
  assert.match(lookupError([mapping], { sizes: [row] })!, /Column 2: Enter Size in row 1/);
  assert.match(lookupError([mapping], { sizes: [{ ...first, variantId: " " }] })!, /Variant ID in row 1/);
  assert.match(lookupError([mapping], { sizes: [first, { ...first, size: " L " }] })!, /duplicate match in row 2/);
  assert.equal(lookupError([mapping], { sizes: [first, { ...first, size: "l" }] }), undefined);
  assert.match(lookupError([{ position: 1, map: { ...match("price"), keys: ["sku", "sku"] } }], { sizes: [row] })!, /distinct fields/);
});
