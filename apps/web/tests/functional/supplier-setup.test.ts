import test from "node:test";
import assert from "node:assert/strict";
import { lookupTables, supplierIssue, type Supplier } from "../../src/features/fulfillment/supplier-setup.ts";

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
