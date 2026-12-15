import { test } from "node:test";
import assert from "node:assert/strict";
import { loadOrderDirectory } from "../../src/features/fulfillment/order-directory.ts";
import type { DynamicResult } from "../../src/features/fulfillment/dynamic-client.ts";

const supplier = { id: "a", code: "ART", name: "Studio", active: true, revision: 4, builtinBp: false, assignment: { enabled: true, revision: 2 },
  templates: [{ id: "t", name: "Print", active: true, format: "csv" as const, currentVersionId: "v", revision: 3 }] };
const version: DynamicResult<"version"> = { versionId: "v", templateId: "t", supplierId: "a", templateRevision: 3, supplierRevision: 4,
  configurationRevision: 7, digest: "a".repeat(64), definition: { language: 1, format: "csv", headerRow: 1, dataStart: 2, dataEnd: 10,
    excludeRows: [], omissions: [], columns: [{ position: 1, label: "Quantity", map: { op: "source", field: "quantity" } }], lookups: {} } };

test("directory paginates the connected shop without loading disabled versions or requiring BP", async () => {
  const reads: string[] = [];
  const result = await loadOrderDirectory({
    async directory(shop, cursor) {
      assert.equal(shop, "71");
      return cursor ? { suppliers: [supplier], nextCursor: null } : { suppliers: [{ ...supplier, id: "b", code: "OFF", assignment: { enabled: false, revision: 0 } }], nextCursor: "second" };
    },
    async version(id) { reads.push(id); return version; },
  }, "71");
  assert.deepEqual(reads, ["v"]);
  assert.equal(result.needsBp, false);
  assert.equal(result.versions.get("v")?.configurationRevision, 7);
  assert.deepEqual(result.directory.map(s => [s.assigned, s.assignmentRevision]), [[false, 0], [true, 2]]);
});

test("never combine a stale publication with another supplier, version, revision or format", async () => {
  for (const change of [{ templateId: "other" }, { supplierId: "other" }, { versionId: "other" }, { templateRevision: 4 }, { supplierRevision: 3 }]) {
    await assert.rejects(loadOrderDirectory({ directory: async () => ({ suppliers: [supplier], nextCursor: null }), version: async () => ({ ...version, ...change }) }, "71"), /changed/);
  }
  await assert.rejects(loadOrderDirectory({ directory: async () => ({ suppliers: [{ ...supplier, templates: [{ ...supplier.templates[0], format: "xlsx" }] }], nextCursor: null }), version: async () => version }, "71"), /changed/);
});
