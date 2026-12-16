import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewOrders, templateLabels } from "../../src/features/fulfillment/order-routing.ts";
import { items } from "../order-routing/sample.ts";
import type { RoutingSupplier } from "../../src/features/fulfillment/supplier-routing.ts";

const bp: RoutingSupplier = { id: "BP", code: "BP", name: "BurgerPrints", active: true, assigned: true, revision: 1, assignmentRevision: 1,
  templates: [{ id: "shirt", name: "Shirts", currentVersionId: "v1", format: "csv", active: true }] };
const art = { ...bp, id: "ART", code: "ART", templates: [...bp.templates, { ...bp.templates[0], id: "second", currentVersionId: "v2" }] };
const directory = [bp, art, { ...bp, id: "OLD", code: "OLD", active: false }, { ...bp, id: "OFF", code: "OFF", assigned: false },
  { ...bp, id: "EMPTY", code: "EMPTY", templates: [] }];

test("assignment errors stay on the original lines; overrides cannot bypass membership or source conflicts", () => {
  const lines = ["TEE-BP", "PRINT-ART", "MUG-OLD", "TEE-?", "CAP", "T-OFF", "T-EMPTY"].map((sku, index) =>
    ({ ...items[0], sku, transactionId: String(index + 101) }));
  const result = reviewOrders(directory, lines, new Map());
  assert.deepEqual(result.rows.map(row => row.message?.split(".")[0]), [undefined, "Multiple active templates", "Inactive supplier", "Unknown supplier", "Missing SKU suffix", "Not assigned to this shop", "No active template"]);
  assert.deepEqual(result.suppliers.map(s => s.code), ["BP"]);
  assert.deepEqual(result.rows.filter(row => row.canAssign).map(row => row.line.sku), ["TEE-?", "CAP"]);
  assert.deepEqual(result.rows.filter(row => row.needsSetup).map(row => row.line.sku), ["PRINT-ART", "MUG-OLD", "T-OFF", "T-EMPTY"]);
  const locked = reviewOrders(directory, [lines[3], { ...lines[4], blocked: true }],
    new Map([["105", { supplierId: "BP" }]]), new Set(["104"]));
  assert.deepEqual(locked.groups, []);
  assert.ok(locked.rows.every(row => !row.canAssign && !!row.message));
});

test("dropdown labels disambiguate only matching names and formats and remain stable after a save", () => {
  const first = { ...directory[0].templates[0], id: "a", name: "Packing slip" };
  const second = { ...first, id: "b", currentVersionId: "bb-1" };
  const workbook = { ...first, id: "c", format: "xlsx" as const };
  const labels = templateLabels([second, workbook, first]);
  assert.equal(labels.get("a"), "Packing slip · CSV (1)");
  assert.equal(labels.get("b"), "Packing slip · CSV (2)");
  assert.equal(labels.get("c"), "Packing slip · XLSX");
  assert.deepEqual(templateLabels([first, { ...second, currentVersionId: "bb-2" }, workbook]), labels);
  assert.equal(templateLabels([first, workbook]).get("a"), "Packing slip · CSV");
});

test("refresh replaces an exception choice with an exact match and follows only the current version", () => {
  const lines = [{ ...items[0], sku: "TEE-ART" }];
  const choices = new Map([[lines[0].transactionId, { supplierId: "BP" }]]);
  const manual = reviewOrders([bp], lines, choices);
  assert.equal(manual.rows[0].canAssign, true);
  assert.equal(manual.rows[0].supplier?.id, bp.id);
  const ambiguous = reviewOrders(directory, lines, choices);
  assert.equal(ambiguous.groups.length, 0);
  assert.equal(ambiguous.rows[0].canAssign, false);
  assert.equal(ambiguous.rows[0].needsSetup, true);
  const current = { ...art, templates: [art.templates[1]] };
  const refreshed = reviewOrders([bp, current], lines, choices);
  assert.equal(refreshed.rows[0].supplier?.id, art.id);
  assert.equal(refreshed.rows[0].template?.currentVersionId, "v2");
  assert.equal(refreshed.rows[0].canAssign, false);
  const replacement = { ...current, templates: [{ ...current.templates[0], currentVersionId: "v3" }] };
  assert.equal(reviewOrders([bp, replacement], lines, choices).rows[0].template?.currentVersionId, "v3");
  assert.equal(lines[0].sku, "TEE-ART");
});
