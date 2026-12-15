import test from "node:test";
import assert from "node:assert/strict";
import { describeChange, lookupTables, supplierIssue, type Supplier } from "../../src/features/fulfillment/supplier-setup.ts";
import { setupAdapter, setupFailure, type SetupClient } from "../../src/features/fulfillment/supplier-setup-adapter.ts";

const inactive: Supplier = { id: "old", name: "Studio", code: "ABC", active: false, revision: 3, templates: [], assignments: {} };
test("codes reserve inactive suppliers, allow self edits and reject non-ASCII folding", () => {
  assert.match(supplierIssue([inactive], "new", "Shop", " abc ")!, /already/);
  assert.equal(supplierIssue([inactive], "old", "Studio", "abc"), undefined);
  assert.match(supplierIssue([], "", "  ", "BP")!, /name/);
  for (const code of ["", "ß", "a-b", "a b", "x".repeat(33)]) assert.match(supplierIssue([], "", "Shop", code)!, /ASCII/);
  assert.equal(supplierIssue([], "", "Shop", "a1".repeat(16)), undefined);
});
test("lookup rows preserve text IDs, empty fields and literal equals without overwriting keys", () => {
  const tables = lookupTables("sizes|sku=A|id=001\nsizes|sku=B|id=x=y\nother|sku=A|id=");
  assert.deepEqual(tables.sizes, [{ sku: "A", id: "001" }, { sku: "B", id: "x=y" }]);
  assert.equal(tables.other[0].id, "");
  for (const row of ["sizes|sku=A|sku=B", "sizes|sku", "|id=1"]) assert.throws(() => lookupTables(row));
});

test("management pagination preserves inactive assignments and rejects Orders-only drafts", async () => {
  const cursor = "x".repeat(135);
  const template = { id: "layout", name: "Art", active: false, revision: 2, currentVersionId: null, format: null };
  const row = { ...inactive, templates: [], builtinBp: false, assignment: { enabled: false, revision: 7 } };
  const directory: SetupClient["directory"] = async (shop, next, limit, view) => {
    assert.equal(shop, "71");
    assert.equal(view, "management");
    assert.equal(limit, 20);
    if (!next) return { suppliers: [row], nextCursor: cursor };
    assert.equal(next, cursor);
    return { suppliers: [{ ...row, id: "second", templates: [{ ...template, draftRevision: 4 }] }], nextCursor: null };
  };
  const rows = await setupAdapter({ directory } as SetupClient).directory("71");
  assert.equal(rows[0].assignments["71"].revision, 7);
  assert.equal(rows[1].templates[0].draftRevision, 4);
  for (const page of [{ suppliers: [{ ...row, templates: [template] }], nextCursor: null }, { suppliers: [], nextCursor: cursor }]) {
    const invalid: SetupClient["directory"] = async () => page;
    await assert.rejects(setupAdapter({ directory: invalid } as SetupClient).directory("71"));
  }
});

test("attachment approval requires the matching format, receipt and bounded bytes", async () => {
  const blob = new Blob(["SKU"], { type: "text/csv; charset=utf-8" });
  const good = { blob, filename: "sample.csv", sha256: "0".repeat(64), receipt: crypto.randomUUID() };
  const input = { expectedRevision: 1, sample: "synthetic-order", sampleValues: { fields: {}, manual: {} } } as const;
  for (const attachment of [{ ...good, receipt: "invalid" }, { ...good, filename: "sample.xlsx" },
    { ...good, blob: new Blob(["error"], { type: "text/html" }) }, { ...good, blob: new Blob([], { type: "text/csv" }) },
    { ...good, blob: new Blob([new Uint8Array(2097153)], { type: "text/csv" }) }]) {
    const testDraft: SetupClient["testDraft"] = async () => attachment;
    await assert.rejects(setupAdapter({ testDraft } as SetupClient).test("draft", input, "csv"));
  }
});

test("diff details retain direction, position and edited rule names; errors never echo values", () => {
  assert.equal(describeChange({ position: 3, label: "", kind: "moved", from: 1 }), "#3 · (blank) · Moved from #1");
  assert.equal(describeChange({ position: 2, label: "New", kind: "renamed", previousLabel: "Old" }), "#2 · New · Renamed from Old");
  assert.match(describeChange({ position: 1, label: "SKU", kind: "edited", fields: ["choices", "map"] }), /choices, map/);
  assert.equal(setupFailure({ code: "session_changed" }).denied, true);
  assert.doesNotMatch(setupFailure({ code: "private", message: "private" }).message, /private/);
});
