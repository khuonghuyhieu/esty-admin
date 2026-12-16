import assert from "node:assert/strict";
import { test } from "node:test";
import { columnLetter, mappedPositions, pendingCorrection, selectedSheet } from "../../src/features/fulfillment/order-sheet.ts";
import { orderFacts, projectOrder, type OrderDefinition } from "../../src/features/fulfillment/order-projection.ts";
import { items } from "../order-routing/sample.ts";

test("mapped review keeps original letters, flags invalid blanks and never compacts the export grid", () => {
  const definition: OrderDefinition = { language: 1, format: "csv", lookups: {}, columns: [
    { position: 1, label: "Order", map: { op: "source", field: "receiptId" } },
    { position: 2, label: "", map: { op: "empty" } },
    { position: 3, label: "SKU", map: { op: "source", field: "sku" }, editable: true },
    { position: 4, label: "Note", map: { op: "empty" } },
  ] };
  const positions = mappedPositions(definition.columns, () => false);
  assert.deepEqual(positions.map(columnLetter), ["A", "C"]);
  assert.deepEqual(mappedPositions(definition.columns, position => position === 4), [1, 3, 4]);
  const grid = projectOrder(definition, orderFacts(items[0]), new Map([[3, "Edited"]])).map(cell => cell.value);
  assert.deepEqual(grid, [items[0].receiptId, "", "Edited", ""]);
  assert.deepEqual([26, 27, 45, 63, 702, 703].map(columnLetter), ["Z", "AA", "AS", "BK", "ZZ", "AAA"]);
});

test("resolving a line shows its sheet, while a manual switch follows the version across regrouping", () => {
  const first = { versionId: "v1", rows: [{ line: { transactionId: "101" } }] };
  const next = { versionId: "v2", rows: [{ line: { transactionId: "102" } }] };
  const sheets = [first, next];
  assert.equal(selectedSheet(sheets), 0);
  assert.equal(selectedSheet(sheets, { transactionId: "102" }), 1);
  const choice = { versionId: "v2" };
  assert.equal(selectedSheet(sheets, choice), 1);
  assert.equal(selectedSheet([next, first], choice), 0);
  assert.equal(selectedSheet([first], choice), 0);
});

test("a rejected correction on a hidden sheet remains actionable until that cell changes", () => {
  const changes = new Map([[2, "bad URL"]]);
  const returned = ["SKU", "bad URL", ""];
  assert.equal(pendingCorrection(changes, 2, returned), false);
  changes.set(1, "another SKU");
  assert.equal(pendingCorrection(changes, 2, returned), false);
  changes.set(2, "");
  assert.equal(pendingCorrection(changes, 2, returned), true);
  assert.equal(pendingCorrection(changes, 2, ["SKU", "", ""]), false);
});
