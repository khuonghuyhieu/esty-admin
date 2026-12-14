import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewOrders } from "../../src/features/fulfillment/order-routing.ts";
import { directory, items } from "../order-routing/sample.ts";

test("assignment errors stay on the original lines; overrides cannot bypass membership or source conflicts", () => {
  const result = reviewOrders(directory, items, new Map());
  assert.deepEqual(result.rows.map(row => row.message?.split(".")[0]), [undefined, "Choose a template", "Inactive supplier", "Unknown supplier", "Missing SKU suffix", "Not assigned to this shop", "No published template"]);
  assert.deepEqual(result.suppliers.map(s => s.code), ["BP", "ART", "EMPTY"]);
  const locked = reviewOrders(directory, [items[0], { ...items[1], blocked: true }],
    new Map([["102", { supplierId: "BP" }]]), new Set(["101"]));
  assert.deepEqual(locked.groups, []);
  assert.ok(locked.rows.every(row => row.locked));
});

test("explicit subsets move whole lines and reject a retired template instead of switching formats", () => {
  const selected = [items[0], items[2]];
  const choices = new Map([["101", { supplierId: "ART", versionId: "ART-Posters-1" }], ["103", { supplierId: "BP" }]]);
  const review = reviewOrders(directory, selected, choices);
  assert.deepEqual(review.groups.map(group => [group.template.format, group.lines.map(line => [line.transactionId, line.quantity])]),
    [["xlsx", [["101", 5]]], ["csv", [["103", 1]]]]);
  const changed = directory.map(s => s.code === "ART" ? { ...s, templates: s.templates.slice(0, 1) } : s);
  const stale = reviewOrders(changed, selected, choices);
  assert.match(stale.rows[0].message!, /Template changed/);
  assert.equal(stale.rows[1].supplier?.code, "BP");
  assert.equal(items[0].sku, "TEE-bp");
});
