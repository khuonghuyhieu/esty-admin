import test from "node:test";
import assert from "node:assert/strict";
import { ambiguousTemplates, mappingChange, supplierIssue, type Definition, type Supplier } from "../../src/features/fulfillment/supplier-setup.ts";
import { editableVersion, isOrdinaryVersion } from "../../src/features/fulfillment/template-bp.ts";
import { setup } from "../../src/features/fulfillment/dynamic-setup.ts";
import { dynamicClient } from "../../src/features/fulfillment/dynamic-client.ts";
import { layout } from "../e2e/fulfillment-fixture.ts";
import { setupAdapter, setupFailure, type SetupClient } from "../../src/features/fulfillment/supplier-setup-adapter.ts";
import { readSupplierPreset, savePresetTemplate } from "../../src/features/fulfillment/supplier-preset.ts";

const inactive: Supplier = { id: "old", name: "Studio", code: "ABC", active: false, revision: 3, templates: [], assignments: {} };
const seed = { renderer: "bp-v1", language: 1, format: "csv", headers: layout.headers, positions: Object.values(layout.positions) } as const;

const ordinary: Definition = {
  language: 1, format: "csv", headerRow: 1, dataStart: 2, dataEnd: 21, excludeRows: [], omissions: [],
  lookups: { units: [{ sku: "A=B", id: "001" }] },
  columns: [
    { position: 1, label: "Order", map: { op: "source", field: "receiptId" }, editable: false },
    { position: 2, label: "SKU", maxLength: 32, choices: ["001", "002"], requiredWhen: { field: "quantity", op: "present" },
      map: { op: "if", when: { field: "size", op: "eq", value: "XL" },
        then: { op: "lookup", table: "units", keys: ["sku"], return: "id" }, else: { op: "fixed", value: "002" } } },
    { position: 3, label: "Qty", map: { op: "source", field: "quantity" }, editable: false },
    { position: 4, label: "Note", map: { op: "empty" }, editable: false },
  ],
};

const preset = { schema: 1, supplier: { name: "Paper Studio", code: "PAP" }, template: { name: "Packing", definition: ordinary } };
const jsonFile = (data: unknown) => new File([JSON.stringify(data)], "preset.json");

test("supplier setup offers all 50 extra names without mixing in the built-in URLs", async t => {
  const names = Array.from({ length: 49 }, (_, i) => `Sleeve ${i + 1}`).concat("Back");
  const asset = { code: "A", designUrl: "https://example.test/design", mockupUrl: "https://example.test/mockup",
    extraUrls: names.map(name => ({ name, url: "https://example.test/asset" })) };
  t.mock.method(globalThis, "fetch", async () => Response.json({ revision: 1, nextCursor: null, items: [asset] }));
  const port = setupAdapter(dynamicClient("g".repeat(43), t.signal));
  assert.deepEqual(await port.assetNames(), new Set(names));
  asset.extraUrls.push({ name: "Too many", url: "https://example.test/extra" });
  await assert.rejects(port.assetNames(), { code: "upstream_unavailable" });
});

test("asset suggestions collect only distinct exact names across one catalog revision", async () => {
  const url = "https://example.test/asset";
  const asset = { code: "SKU", designUrl: url, mockupUrl: null };
  const designAssets: SetupClient["designAssets"] = async query => {
    if (!query?.cursor) return { revision: 4, nextCursor: "next", items: [asset,
      { ...asset, code: "A", extraUrls: [{ name: "Back", url }] }] };
    assert.deepEqual(query, { limit: 50, revision: 4, cursor: "next" });
    return { revision: 4, nextCursor: null, items: [
      { ...asset, code: "B", extraUrls: [{ name: "back", url }, { name: "Back", url }] }] };
  };
  const port = setupAdapter({ designAssets } as SetupClient);
  assert.deepEqual(await port.assetNames(), new Set(["Back", "back"]));
});

test("local preset accepts only a bounded new supplier and current ordinary template", async () => {
  const serialized = JSON.stringify(preset);
  const exact = serialized.padEnd(256 * 1024);
  const parsed = await readSupplierPreset(new File([exact], "preset.json"), []);
  assert.deepEqual(parsed.template, preset.template);
  assert.equal(parsed.issue, undefined);
  await assert.rejects(readSupplierPreset(new File([exact + " "], "preset.json"), []));
  await assert.rejects(readSupplierPreset(new File([new Uint8Array([255])], "invalid.json"), []));
  for (const invalid of [null, {}, { ...preset, schema: "1" }, { ...preset, shopId: "71" },
    { ...preset, supplier: { ...preset.supplier, id: crypto.randomUUID() } },
    { ...preset, template: { ...preset.template, active: true } },
    { ...preset, template: { name: "   ", definition: ordinary } }]) {
    await assert.rejects(readSupplierPreset(jsonFile(invalid), []));
  }
  for (const definition of [seed, { ...ordinary, excludeRows: [1] }, { ...ordinary, lookups: {} },
    { ...ordinary, columns: [{ position: 1, label: "Note", map: { op: "bpDefault" } }] },
    { ...ordinary, columns: [{ ...ordinary.columns[0], editable: true }] },
    { ...ordinary, columns: [{ ...ordinary.columns[0], label: "  =unsafe" }] },
    { ...ordinary, columns: [{ position: 1, label: "Note", map: { op: "fixed", value: "+unsafe" } }] },
    { ...ordinary, format: "xlsx", sheet: "bad/name" },
    { ...ordinary, lookups: { units: [{ sku: "A", id: "@unsafe" }] } }]) {
    await assert.rejects(readSupplierPreset(jsonFile({ ...preset, template: { ...preset.template, definition } }), []));
  }
  for (const code of ["bp", "abc"]) {
    const blocked = await readSupplierPreset(jsonFile({ ...preset, supplier: { ...preset.supplier, code } }), [inactive]);
    assert.ok(blocked.issue);
  }
});

test("preset recovery rechecks the created supplier, never replays an unknown write and stops on denial", async () => {
  const created = { ...inactive, id: crypto.randomUUID(), active: true, revision: 1 };
  const templateId = crypto.randomUUID();
  const pending = { created, templateId, template: preset.template };
  const saved: Supplier = { ...created, templates: [{ id: templateId, revision: 1, active: true, format: "csv", name: "Packing", currentVersionId: crypto.randomUUID() }] };
  let current: Supplier = created;
  const calls: string[] = [];
  const port = {
    directory: async () => { calls.push("read"); return [current]; },
    saveVersion: async (supplierId: string, id: string, body: unknown) => {
      calls.push("write");
      assert.equal(supplierId, created.id);
      assert.equal(id, templateId);
      assert.deepEqual(body, { ...preset.template, baseVersionId: null, expectedRevision: 0 });
      throw { code: "dependency_unavailable" };
    },
  };
  assert.equal((await savePresetTemplate(port, pending, false)).state, "empty");
  assert.deepEqual(calls.splice(0), ["write", "read"]);
  for (const row of [{ ...created, revision: 2 }, { ...created, active: false },
    { ...saved, templates: [{ ...saved.templates[0], id: crypto.randomUUID() }] }]) {
    current = row;
    assert.equal((await savePresetTemplate(port, pending, true)).state, "changed");
    assert.deepEqual(calls.splice(0), ["read"]);
  }
  current = saved;
  assert.equal((await savePresetTemplate(port, pending, false)).state, "saved");
  assert.deepEqual(calls.splice(0), ["write", "read"]);
  assert.equal((await savePresetTemplate(port, pending, true)).state, "saved");
  assert.deepEqual(calls.splice(0), ["read"]);
  current = created;
  const retry = { ...port, saveVersion: async () => {
    calls.push("write"); current = saved;
    return { revision: 1, versionId: saved.templates[0].currentVersionId!, digest: "a".repeat(64) };
  } };
  assert.equal((await savePresetTemplate(retry, pending, true)).state, "saved");
  assert.deepEqual(calls.splice(0), ["read", "write", "read"]);
  await assert.rejects(savePresetTemplate({ ...port, saveVersion: async () => { throw { code: "forbidden" }; } }, pending, false), { code: "forbidden" });
  assert.deepEqual(calls, []);
});

test("management retains BP IDs and revisions but excludes historical layouts from editing and new exports", async t => {
  const versionId = crypto.randomUUID(), templateId = crypto.randomUUID(), supplierId = crypto.randomUUID();
  const template = { id: templateId, name: "Classic", revision: 3, active: true, currentVersionId: versionId, format: "csv", draftRevision: 7 };
  const supplier = { id: supplierId, name: "BurgerPrints", code: "BP", active: true, builtinBp: true, revision: 1,
    templates: [template], assignment: { enabled: false, revision: 0 } };
  const inherited = { ...ordinary, columns: ordinary.columns.map(c => c.position === 4 ? { ...c, map: { op: "bpDefault" as const } } : c) };
  const response = { versionId, templateId, supplierId, supplierRevision: 1, templateRevision: 3, configurationRevision: 0, digest: "a".repeat(64) };
  let definition: typeof seed | typeof inherited | Definition = seed;
  t.mock.method(globalThis, "fetch", async (path: string) => {
    if (path.startsWith("/api/app/fulfillment/directory?")) return Response.json({ suppliers: [supplier], nextCursor: null });
    assert.equal(path, `/api/app/fulfillment/versions/${versionId}`);
    return Response.json({ ...response, definition });
  });
  const port = setupAdapter(dynamicClient("g".repeat(43), t.signal));
  for (const historical of [seed, inherited]) {
    definition = historical;
    const [row] = await port.directory();
    assert.deepEqual(row.templates, [{ id: templateId, name: "Classic", active: true, format: "csv", revision: 3, currentVersionId: versionId, needsUpload: true }]);
    assert.equal(setup.saveVersion.input({ definition: historical, baseVersionId: versionId, expectedRevision: 3 }), false);
    assert.equal(setup.downloadExample.input({ definition: historical }), false);
    assert.equal(isOrdinaryVersion(historical), false);
    await assert.rejects(port.version(versionId, supplierId, templateId, true), /Upload a supplier template/);
    await assert.rejects(port.version(versionId, supplierId, templateId, false), /Unexpected legacy/);
  }
  definition = ordinary;
  assert.equal((await port.directory())[0].templates[0].needsUpload, false);
  assert.deepEqual(await port.version(versionId, supplierId, templateId, true), ordinary);
  await assert.rejects(port.version(versionId, supplierId, crypto.randomUUID(), true), /Invalid version/);
});

test("ordinary CSV and XLSX mappings reopen identically for BP and custom suppliers", () => {
  const workbook: Definition = { ...ordinary, format: "xlsx", sheet: "Print", headerRow: 2, dataStart: 4, excludeRows: [3], omissions: ["Example"] };
  for (const definition of [ordinary, workbook]) {
    assert.ok(isOrdinaryVersion(definition));
    for (const bp of [true, false]) {
      const reopened = editableVersion(structuredClone(definition), bp);
      assert.deepEqual(reopened, definition);
      assert.equal(reopened.lookups.units[0].id, "001");
      assert.ok(setup.saveVersion.input({ definition: reopened, baseVersionId: crypto.randomUUID(), expectedRevision: 7 }));
      assert.ok(setup.downloadExample.input({ definition: reopened }));
    }
  }
});

test("editability follows the selected mapping, not the position, and blank clears conditional requirements", () => {
  const rule = structuredClone(ordinary.columns[0]);
  Object.assign(rule, mappingChange(rule, { op: "manual" }));
  assert.equal(rule.editable, true);
  Object.assign(rule, mappingChange(rule, { op: "source", field: "transactionId" }));
  assert.equal(rule.editable, false);
  rule.requiredWhen = { op: "present", field: "quantity" };
  Object.assign(rule, mappingChange(rule, { op: "empty" }));
  assert.equal(rule.requiredWhen, undefined);
  assert.equal(rule.required, false);
  assert.equal(rule.editable, false);
  Object.assign(rule, mappingChange(rule, { op: "fixed", value: "first" }));
  assert.equal(rule.editable, true);
  Object.assign(rule, mappingChange(rule, { op: "fixed", value: "second" }));
  assert.equal(rule.editable, true);
});

test("suggested and configured mappings default to editable except exact purchased facts and blanks", () => {
  const source = { op: "source", field: "sku" } as const;
  for (const field of ["receiptId", "transactionId", "quantity"] as const) {
    const exact = mappingChange({}, { op: "source", field });
    assert.equal(exact.editable, false);
    assert.equal(mappingChange(exact, source).editable, true);
  }
  for (const map of [source, { op: "fixed", value: "SKU" }, { op: "default", field: "size", value: "XL" },
    { op: "lookup", keys: ["sku"], table: "units", return: "id" },
    { op: "join", fields: ["sku", "size"], separator: "-" }, { op: "split", field: "sku", separator: "-", index: 0 },
    { op: "if", when: { op: "present", field: "quantity" }, then: source, else: { op: "empty" } }] satisfies Definition["columns"][number]["map"][]) {
    assert.equal(mappingChange({}, map).editable, true);
    assert.equal(mappingChange({ map: source, editable: false }, map).editable, false);
    assert.equal(mappingChange({ map: { op: "empty" }, editable: false }, map).editable, true);
  }
  assert.equal(mappingChange({ map: source, editable: false }, { op: "manual" }).editable, true);
});

test("hidden BP layouts and placeholders count as active siblings but cannot resolve ambiguity themselves", () => {
  const saved = { id: "a", name: "Print", currentVersionId: "v", format: "csv" as const, active: true, revision: 4 };
  const retired = { ...saved, id: "b", needsUpload: true };
  const placeholder = { ...saved, id: "c", currentVersionId: null, format: null };
  assert.equal(ambiguousTemplates([saved, placeholder]), true);
  assert.equal(ambiguousTemplates([saved, retired]), true);
  assert.equal(ambiguousTemplates([retired, placeholder]), false);
  assert.equal(ambiguousTemplates([saved, { ...retired, active: false }]), false);
  assert.equal(ambiguousTemplates([{ ...saved, active: false }, placeholder, retired]), true);
});

test("activation targets an existing immutable version and preserves its name, including ambiguous active rows", async () => {
  const supplierId = crypto.randomUUID();
  const template = { id: crypto.randomUUID(), currentVersionId: crypto.randomUUID(), revision: 5, active: false, name: "Packing", format: "csv" as const };
  const result = { supplierId, id: template.id, name: template.name, revision: 6, active: true, currentVersionId: template.currentVersionId };
  let calls = 0;
  const putTemplate: SetupClient["putTemplate"] = async (supplier, id, body) => {
    calls++;
    assert.equal(supplier, supplierId);
    assert.equal(id, template.id);
    assert.deepEqual(body, { name: "Packing", expectedRevision: 5, active: true });
    return result;
  };
  const port = setupAdapter({ putTemplate } as SetupClient);
  await port.activate(supplierId, template);
  await port.activate(supplierId, { ...template, active: true });
  await assert.rejects(port.activate(supplierId, { ...template, needsUpload: true }), /Missing saved/);
  await assert.rejects(port.activate(supplierId, { ...template, currentVersionId: null }), /Missing saved/);
  assert.equal(calls, 2);
  result.currentVersionId = crypto.randomUUID();
  await assert.rejects(port.activate(supplierId, template), /Unconfirmed/);
  result.currentVersionId = template.currentVersionId;
  result.revision = 5;
  await assert.rejects(port.activate(supplierId, template), /Unconfirmed/);
});

test("codes reserve inactive suppliers, allow self edits and reject non-ASCII folding", () => {
  assert.match(supplierIssue([inactive], "new", "Shop", " abc ")!, /already/);
  assert.equal(supplierIssue([inactive], "old", "Studio", "abc"), undefined);
  assert.match(supplierIssue([], "", "  ", "BP")!, /name/);
  const removed = { ...inactive, builtinBp: true, name: "BurgerPrints", code: "BP" };
  for (const id of ["", "another"]) assert.match(supplierIssue([removed], id, "Another supplier", " bp ")!, /reserved/);
  for (const code of ["", "ß", "a-b", "a b", "x".repeat(33)]) assert.match(supplierIssue([], "", "Shop", code)!, /ASCII/);
  assert.equal(supplierIssue([], "", "Shop", "a1".repeat(16)), undefined);
});

test("supplier removal and shop changes reject stale or opposite write results", async () => {
  const id = crypto.randomUUID();
  const supplier = { name: "Studio", code: "ART", active: false, expectedRevision: 4 };
  const assignment = { enabled: true, expectedRevision: 8 };
  const putSupplier: SetupClient["putSupplier"] = async () => ({ id, name: "Studio", code: "ART", active: true, revision: 5 });
  const putAssignment: SetupClient["putAssignment"] = async () => ({ supplierId: id, shopId: "71", enabled: false, revision: 9 });
  const port = setupAdapter({ putSupplier, putAssignment } as SetupClient);
  await assert.rejects(port.supplier(id, supplier), /Invalid supplier/);
  await assert.rejects(port.assign(id, "71", assignment), /Invalid assignment/);
  await assert.rejects(port.assign(id, "71", { enabled: false, expectedRevision: 7 }), /Invalid assignment/);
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
  assert.equal(rows[1].templates[0].revision, 2);
  const workspace: SetupClient["directory"] = async (shop, next, limit, view) => {
    assert.equal(shop, undefined);
    assert.equal(view, "management");
    return directory("71", next, limit, view);
  };
  const unscoped = await setupAdapter({ directory: workspace } as SetupClient).directory();
  assert.deepEqual(unscoped.map(row => row.assignments), [{}, {}]);
  assert.equal(unscoped[1].templates[0].active, false);
  for (const page of [{ suppliers: [{ ...row, templates: [template] }], nextCursor: null }, { suppliers: [], nextCursor: cursor }]) {
    const invalid: SetupClient["directory"] = async () => page;
    await assert.rejects(setupAdapter({ directory: invalid } as SetupClient).directory("71"));
  }
});

test("Save uses template revision and version, never draft state or a test receipt", async () => {
  const supplier = crypto.randomUUID(), template = crypto.randomUUID(), versionId = crypto.randomUUID();
  const result = { versionId, digest: "a".repeat(64), revision: 1 };
  const saveVersion: SetupClient["saveVersion"] = async (owner, target, body) => {
    assert.equal(owner, supplier);
    assert.equal(target, template);
    assert.deepEqual(body, { expectedRevision: 0, baseVersionId: null, definition: ordinary });
    return result;
  };
  const port = setupAdapter({ saveVersion } as SetupClient);
  const input = { expectedRevision: 0, baseVersionId: null, definition: ordinary };
  assert.deepEqual(await port.saveVersion(supplier, template, input), result);
  result.revision = 3;
  await assert.rejects(port.saveVersion(supplier, template, input), /Unconfirmed/);
});

test("unsaved examples require matching type, filename and bounded bytes but no receipt", async () => {
  const blob = new Blob(["SKU"], { type: "text/csv; charset=utf-8" });
  const good = { blob, filename: "sample.csv", sha256: "0".repeat(64) };
  for (const attachment of [good, { ...good, filename: "sample.xlsx" },
    { ...good, blob: new Blob(["error"], { type: "text/html" }) }, { ...good, blob: new Blob([], { type: "text/csv" }) },
    { ...good, blob: new Blob([new Uint8Array(2097153)], { type: "text/csv" }) }]) {
    const downloadExample: SetupClient["downloadExample"] = async body => {
      assert.deepEqual(body, { definition: ordinary });
      return attachment;
    };
    const example = setupAdapter({ downloadExample } as SetupClient).downloadExample(ordinary);
    if (attachment === good) assert.equal(await example, blob);
    else await assert.rejects(example, /Invalid example/);
  }
});

test("access failures clear setup and errors never echo values", () => {
  assert.equal(setupFailure({ code: "session_changed" }).denied, true);
  assert.doesNotMatch(setupFailure({ code: "private", message: "private" }).message, /private/);
});
