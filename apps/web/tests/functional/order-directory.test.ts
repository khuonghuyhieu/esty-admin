import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import assert from "node:assert/strict";
import { loadOrderDirectory, OrderSettingsChanged, settingsFailure } from "../../src/features/fulfillment/order-directory.ts";
import { dynamicClient, DynamicFailure, fulfillmentClient, type DynamicResult } from "../../src/features/fulfillment/client.ts";
import { FulfillmentFixture, layout, orderTemplate } from "../e2e/fulfillment-fixture.ts";

test("BP retains assignment but needs an ordinary publication before export", async () => {
  const bp = { ...supplier, builtinBp: true, code: "BP" };
  const directory = async () => ({ suppliers: [bp], nextCursor: null });
  const unconfigured = await loadOrderDirectory({
    directory: async () => ({ suppliers: [{ ...bp, templates: [] }], nextCursor: null }),
    version: async () => assert.fail("Unconfigured supplier has no version to read"),
  }, "71");
  assert.equal(unconfigured.directory[0].assigned, true);
  assert.equal(unconfigured.directory[0].templates.length, 0);
  const retired: DynamicResult<"version">["definition"][] = [
    { language: 1, format: "csv", renderer: "bp-v1", headers: layout.headers, positions: Object.values(layout.positions) },
    { ...orderTemplate, columns: [...orderTemplate.columns, { position: 8, label: "Address", map: { op: "bpDefault" } }] },
  ];
  for (const definition of retired) {
    const loaded = await loadOrderDirectory({ directory, version: async () => ({ ...version, definition }) }, "71");
    assert.equal(loaded.versions.size, 0);
    assert.deepEqual(loaded.directory[0].templates, []);
  }
  const published = { ...version, definition: orderTemplate };
  const loaded = await loadOrderDirectory({ directory, version: async () => published }, "71");
  assert.equal(loaded.versions.get("v")?.definition, orderTemplate);
  assert.equal(loaded.directory[0].assignmentRevision, 2);
  assert.equal(loaded.versions.get("v")?.configurationRevision, 7);
  await assert.rejects(loadOrderDirectory({ directory, version: async () => ({ ...published, configurationRevision: 0 }) }, "71"), OrderSettingsChanged);
});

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
  assert.equal(result.versions.get("v")?.configurationRevision, 7);
  assert.deepEqual(result.directory.map(s => [s.assigned, s.assignmentRevision]), [[false, 0], [true, 2]]);
});

test("four suppliers, BP configuration and history share two in-flight requests across clients", async t => {
  const legacy = new FulfillmentFixture();
  const suppliers = ["INK", "ART", "BG", "TEE"].map(code => ({
    ...supplier, code, id: crypto.randomUUID(),
    templates: [{ ...supplier.templates[0], id: crypto.randomUUID(), currentVersionId: crypto.randomUUID() }],
  }));
  let active = 0, peak = 0;
  const paths: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string) => {
    const url = new URL(path, "https://local.invalid");
    paths.push(url.pathname);
    peak = Math.max(peak, ++active);
    try {
      await setImmediate();
      if (active > 2) return Response.json({ code: "dependency_unavailable", requestId: crypto.randomUUID() }, { status: 503 });
      if (url.pathname.endsWith("/directory")) return Response.json({ suppliers, nextCursor: null });
      if (url.pathname.includes("/versions/")) {
        const entry = suppliers.find(row => url.pathname.endsWith(row.templates[0].currentVersionId))!;
        const template = entry.templates[0];
        return Response.json({ ...version, versionId: template.currentVersionId, templateId: template.id, supplierId: entry.id });
      }
      if (/\/(outputs|operations|batches)$/.test(url.pathname)) return Response.json({ items: [], nextCursor: null });
      const response = await legacy.respond(url.href, "GET");
      return new Response(response.body, { status: response.status, headers: { "content-type": response.contentType } });
    } finally { active--; }
  });
  const signal = new AbortController().signal;
  const bp = fulfillmentClient("owner", signal);
  const history = dynamicClient("owner", signal);
  const [result, config, layout] = await Promise.all([
    loadOrderDirectory(dynamicClient("owner", signal), "12001"), bp.configuration(), bp.columns(),
    history.operations("12001"), history.outputs("12001"), bp.batches(),
  ]);
  assert.equal(peak, 2);
  assert.equal(result.versions.size, 4);
  assert.equal(config.enabled, true);
  assert.equal(layout.length, 63);
  for (const suffix of ["assignment", "etsy", "mappings", "artwork", "catalog", "layout", "operations", "outputs", "batches"]) {
    assert.equal(paths.filter(path => path.endsWith(`/${suffix}`)).length, 1, suffix);
  }
});

test("a cancelled queued generation never fetches, and active aborts release slots for the next owner", async t => {
  const first = new AbortController(), queued = new AbortController();
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    const generation = new Headers(init.headers).get("x-session-generation")!;
    calls.push(generation);
    if (generation === "first") {
      const { promise, reject } = Promise.withResolvers<Response>();
      init.signal!.addEventListener("abort", () => reject(init.signal!.reason), { once: true });
      return promise;
    }
    return Response.json({ items: [], nextCursor: null });
  });
  const active = dynamicClient("first", first.signal);
  const pending = Promise.allSettled([active.operations("71"), active.outputs("71")]);
  const cancelled = fulfillmentClient("queued", queued.signal).batches();
  const next = dynamicClient("next", new AbortController().signal).operations("71");
  assert.deepEqual(calls, ["first", "first"]);
  queued.abort();
  await assert.rejects(cancelled, { name: "AbortError" });
  first.abort();
  assert.ok((await pending).every(result => result.status === "rejected"));
  assert.deepEqual(await next, { items: [], nextCursor: null });
  assert.deepEqual(calls, ["first", "first", "next"]);
});

test("a failed version read stops later pairs without reporting a settings change or retrying", async () => {
  const reads: string[] = [];
  const failure = new DynamicFailure("dependency_unavailable");
  await assert.rejects(loadOrderDirectory({
    directory: async () => ({ suppliers: ["a", "b", "c", "d"].map(id => ({
      ...supplier, id, templates: [{ ...supplier.templates[0], currentVersionId: id }],
    })), nextCursor: null }),
    async version(id) {
      reads.push(id);
      if (id === "a") throw failure;
      return { ...version, versionId: id, supplierId: id };
    },
  }, "71"), error => error === failure);
  assert.deepEqual(reads, ["a", "b"]);
  assert.doesNotMatch(settingsFailure(failure), /changed/i);
  assert.match(settingsFailure(new OrderSettingsChanged()), /changed/i);
  assert.match(settingsFailure(new DynamicFailure("revision_conflict")), /changed/i);
});

test("never combine a stale publication with another supplier, version, revision or format", async () => {
  for (const change of [{ templateId: "other" }, { supplierId: "other" }, { versionId: "other" }, { templateRevision: 4 }, { supplierRevision: 3 }]) {
    await assert.rejects(loadOrderDirectory({ directory: async () => ({ suppliers: [supplier], nextCursor: null }), version: async () => ({ ...version, ...change }) }, "71"), /changed/);
  }
  await assert.rejects(loadOrderDirectory({ directory: async () => ({ suppliers: [{ ...supplier, templates: [{ ...supplier.templates[0], format: "xlsx" }] }], nextCursor: null }), version: async () => version }, "71"), /changed/);
});
