import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeEtsyRows } from "../../src/features/fulfillment/etsy-file.ts";
import { routeSupplierLines, type RoutingSupplier, type RoutingTemplate } from "../../src/features/fulfillment/supplier-routing.ts";

const csv: RoutingTemplate = { id: "shirts", name: "Shirts", active: true, currentVersionId: "shirts1", format: "csv" };
const posters: RoutingTemplate = { id: "posters", name: "Posters", active: true, currentVersionId: "posters2", format: "xlsx" };
const bp: RoutingSupplier = { id: "1", name: "BurgerPrints", code: "BP", active: true, assigned: true, revision: 1, assignmentRevision: 2, templates: [csv] };
const art = { ...bp, id: "2", name: "Art", code: "ART", templates: [posters, { ...csv, id: "cards", name: "Cards", currentVersionId: "cards1" }] };
const line = (transactionId: string, sku = "TEE-BLUE- bP ") => ({ receiptId: "8042", transactionId, sku, quantity: 5, priorExport: null });

test("one API receipt splits by supplier and version, preserving whole lines and order for this run only", () => {
  const selected = [line("101"), line("102", "MUG"), line("103", "MUG-UNKNOWN"), line("104", "X-ART"), line("105")];
  const directory = [bp, { ...art, templates: [posters] }];
  const choices = new Map([["101", { supplierId: art.id }], ["102", { supplierId: art.id }], ["103", { supplierId: bp.id }]]);
  const result = routeSupplierLines(directory, selected, choices);
  assert.deepEqual(result.exceptions, []);
  assert.deepEqual(result.groups.map(g => [g.supplier.code, g.template.currentVersionId, g.lines.map(l => l.transactionId)]), [
    ["BP", "shirts1", ["101", "103", "105"]], ["ART", "posters2", ["102", "104"]],
  ]);
  assert.deepEqual(result.groups[1].lines, [line("102", "MUG"), line("104", "X-ART")]);
  const fresh = routeSupplierLines(directory, selected);
  assert.deepEqual(fresh.groups[0].lines.map(l => l.transactionId), ["101", "105"]);
  assert.deepEqual(fresh.exceptions.map(e => e.issue), ["missing_suffix", "unknown_supplier"]);
});

test("only the final token matches; inactive and unassigned suppliers cannot be forced", () => {
  const directory = [{ ...bp, active: false }, { ...art, assigned: false }, { ...bp, id: "3", code: "SS", active: false }];
  const lines = ["BP", "T-BP- ", "T-BP-OTHER", "T-BP", "T-ART", "T-ß", "", "", "T-BP"].map((sku, i) => line(String(i + 1), sku));
  const result = routeSupplierLines(directory, lines, new Map([["7", { supplierId: "1" }], ["8", { supplierId: "2" }], ["9", { supplierId: "gone" }]]));
  assert.equal(result.eligible.size, 0);
  assert.deepEqual(result.groups, []);
  assert.deepEqual(result.exceptions.map(e => e.issue), ["missing_suffix", "missing_suffix", "unknown_supplier", "inactive_supplier", "unassigned_supplier", "unknown_supplier", "inactive_supplier", "unassigned_supplier", "inactive_supplier"]);
  assert.equal(result.exceptions[2].code, "OTHER");
});

test("only one active current template may route either a matched or an unmatched line", () => {
  const unavailable = [{ ...csv, active: false }, { ...posters, currentVersionId: null }];
  assert.equal(routeSupplierLines([{ ...bp, templates: unavailable }], [line("1")]).exceptions[0].issue, "no_template");
  const result = routeSupplierLines([{ ...bp, templates: [...unavailable, { ...csv, id: "new", currentVersionId: "new1" }] }, art],
    [line("1"), line("2", "PRINT-ART"), line("3", "MISSING")],
    new Map([["2", { supplierId: bp.id }], ["3", { supplierId: art.id }]]));
  assert.deepEqual(result.groups[0].lines, [line("1")]);
  assert.deepEqual(result.exceptions.map(e => e.issue), ["multiple_templates", "multiple_templates"]);
});

for (const format of ["csv", "xlsx"] as const) test(`${format}: exact text IDs, local history and format-independent routing`, () => {
  const headers = ["Order ID", "Transaction ID", "Item Name", "Quantity", "Sale Date", "SKU"];
  const row = (id: string | number) => ["8042", id, "Tee", "5", "12/01/2026", "TEE-BP"];
  const { items } = normalizeEtsyRows(format, [headers, row("9007199254740992"), row("9007199254740993")]);
  const directory = [{ ...bp, templates: [posters] }];
  const result = routeSupplierLines(directory, items, undefined, new Set(["9007199254740992"]));
  assert.equal(result.exceptions[0].issue, "already_exported");
  assert.equal(result.groups[0].template.format, "xlsx");
  assert.deepEqual(result.groups[0].lines.map(l => l.transactionId), ["9007199254740993"]);
  assert.equal(routeSupplierLines(directory, items).groups[0].lines.length, 2);
  assert.throws(() => normalizeEtsyRows(format, [headers, row(1000000000000000)]), /exact positive/);
});

test("blocked source and previous API export cannot be overridden", () => {
  const result = routeSupplierLines([bp], [{ ...line("1"), blocked: true }, { ...line("2"), priorExport: "batch" }], new Map([["1", { supplierId: bp.id }]]));
  assert.deepEqual(result.exceptions.map(e => e.issue), ["blocked_source", "already_exported"]);
  assert.deepEqual(result.groups, []);
});

test("reject ambiguous selection before grouping, never split quantities or overflow into another run", () => {
  for (const id of ["", "0", "01", "1e3", "9223372036854775808"]) assert.throws(() => routeSupplierLines([bp], [line(id)]), /identity/);
  for (const quantity of [0, 1.5, -1]) assert.throws(() => routeSupplierLines([bp], [{ ...line("1"), quantity }]), /quantity/);
  assert.throws(() => routeSupplierLines([bp, art], [{ ...line("1"), quantity: 2 }, { ...line("1", "T-ART"), quantity: 3, receiptId: "9" }]), /Repeated/);
  const lines = Array.from({ length: 20 }, (_, i) => line(String(i + 1)));
  assert.deepEqual(routeSupplierLines([bp], lines).groups[0].lines, lines);
  assert.throws(() => routeSupplierLines([bp], [...lines, line("9223372036854775807")]), /20/);
});
