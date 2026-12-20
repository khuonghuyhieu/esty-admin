import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { NextRequest } from "next/server.js";
import { readSessionConfig } from "../../src/features/app-session/config.ts";
import { newContext, sealCookie } from "../../src/features/app-session/cookies.ts";
import { handleFulfillmentRequest } from "../../src/features/fulfillment/handlers.ts";
import { dynamicClient } from "../../src/features/fulfillment/dynamic-client.ts";
import { csv, xlsx, responseLimit, requestLimit } from "../../src/features/fulfillment/dynamic-transport.ts";

const env = { APP_SESSION_MODE: "local", APP_ORIGIN: "http://127.0.0.1:3212", APP_API_ORIGIN: "http://127.0.0.1:4322", APP_AUTH_URL: "http://127.0.0.1:4323", APP_API_TECHNICAL_KEY: "synthetic-technical", APP_AUTH_API_KEY: "synthetic-auth", APP_SESSION_COOKIE_KEY: Buffer.alloc(32, 12).toString("base64url") };
const config = readSessionConfig(env), auth = newContext();
const cookie = `${config.names.context}=${sealCookie(config, "context", auth)}; ${config.names.session}=${sealCookie(config, "session", { generation: auth.generation, accessToken: "synthetic-caller", refreshToken: "private-token", expiresAt: Math.floor(Date.now() / 1000) + 3600 })}`;
const id = "12121212-1212-4212-8212-121212121212", other = "13131313-1313-4313-8313-131313131313";
const hash = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const headers = { host: "127.0.0.1:3212", origin: config.origin, "sec-fetch-site": "same-origin", "x-session-generation": auth.generation, "x-csrf-token": auth.csrf, "content-type": "application/json", cookie };
function request(path: string, method = "GET", body?: object | string, extra = {}) {
  return new NextRequest(`${config.origin}/api/app/fulfillment/${path}`, { method, headers: { ...headers, ...extra }, body: typeof body === "string" ? body : body && JSON.stringify({ ...body, generation: auth.generation }) });
}
async function forward(input: Request, result: unknown, status = 200) {
  return handleFulfillmentRequest(input, env, async () => result instanceof Response ? result : Response.json(result, { status }));
}
const testBody = { expectedRevision: 1, sample: "synthetic-order" };
const definition = { language: 1, format: "csv", headerRow: 1, dataStart: 2, dataEnd: 3, excludeRows: [], omissions: [], lookups: { sizes: [{ sku: "A" }] },
  columns: [{ position: 1, label: "SKU", map: { op: "if", when: { op: "eq", field: "sku", value: "A" }, then: { op: "source", field: "sku" }, else: { op: "manual" } } }] };
const draft = { expectedRevision: 0, baseVersionId: null, definition, mappingsConfirmed: true };
const shopId = "71", selection = [{ transactionId: "9007199254740993", receiptId: "17" }];
const group = { groupId: "art-1", supplierId: other, versionId: id, transactionIds: [selection[0].transactionId], edits: [] };
const run = { runId: id, shopId, revision: 2, connectionRevision: 1, selection, groups: [group], issues: [] };
const grid = [["A"]], gridDigest = hash(JSON.stringify([["SKU"], grid]));
const bindings = { supplierRevision: 1, assignmentRevision: 1, configurationRevision: 1 };
const rows = [{ ...selection[0], quantity: 1, cells: ["A"] }];
const manifest = { source: "csv" as const, shopId, connectionRevision: 1, groups: [{ groupId: group.groupId, supplierId: other, versionId: id, ...bindings, gridDigest, rows }] };
const submit = { ...manifest, operationId: id };
const pending = { operationId: id, groups: [{ groupId: group.groupId, state: "pending" }] };
const saved = { operationId: id, groups: [{ groupId: group.groupId, state: "saved", outputId: other }] };

test("workspace routes reject invalid queries, stale sessions, missing CSRF and policy writes before transport", async () => {
  const body = { expectedRevision: 0, key: "BG", enabled: true };
  const product = `product-types/${id}`;
  let calls = 0;
  for (const [input, expected] of [
    [request("product-types/policy", "PUT", body), 405], [request("product-types/not-an-id", "PUT", body), 400],
    [request(product, "PUT", { ...body, workspaceId: id }), 400], [request(product, "PUT", { ...body, key: "B-G" }), 400],
    [request(product, "PUT", body, { "x-csrf-token": "" }), 403],
    [request("design-assets", "GET", undefined, { cookie: "" }), 401],
    [request("product-types/policy", "GET", undefined, { "x-session-generation": newContext().generation }), 409],
    [request(`design-catalogs/${id}`, "PUT", JSON.stringify({ name: "Art", archived: false, expectedRevision: 0, generation: newContext().generation })), 409],
  ] as const) {
    const result = await handleFulfillmentRequest(input, env, async () => { calls++; return Response.json({}); });
    assert.equal(result.status, expected);
    if (expected === 405) assert.equal(result.headers.get("allow"), "GET");
  }
  for (const path of ["product-types?limit=101", "product-types?limit=01", "product-types/policy?shopId=1",
    "product-types?cursor=a&cursor=b", "design-assets?revision=-1", "design-assets?q=BG", "design-assets?limit=51",
    "design-catalogs?status=disabled", "design-catalogs?q=", `design-catalogs/${id}/designs?revision=1`,
    `design-assets?cursor=${"x".repeat(2049)}`]) {
    assert.equal((await handleFulfillmentRequest(request(path), env, async () => { calls++; return Response.json({}); })).status, 400, path);
  }
  assert.equal(calls, 0);
  const denied = await forward(request("design-catalogs"), { code: "forbidden", requestId: id }, 403);
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("cache-control"), "private, no-store");
});

test("product policy distinguishes unconfigured and disabled; malformed snapshots never become a bypass", async () => {
  const path = "product-types/policy";
  const empty = { items: [], revision: 0, configured: false, nextCursor: null };
  const current = { ...empty, configured: true, revision: 3 };
  for (const page of [empty, current, { ...current, items: ["bg", "café"] }])
    assert.deepEqual(await (await forward(request(path), page)).json(), page);
  for (const page of [{ ...empty, items: ["bg"] }, { ...current, configured: false }, { ...current, items: ["BG"] },
    { ...current, items: ["bg", "bg"] }, { ...current, items: ["a-b"] }, { ...current, nextCursor: "next" },
    { ...current, workspaceId: id }, { ...current, items: ["a", "b"] }])
    assert.equal((await forward(request(path + "?limit=1"), page)).status, 503);
  const record = { id, key: "BG", enabled: false, revision: 1 };
  const page = { items: [record], revision: 2, nextCursor: "next" };
  assert.deepEqual(await (await forward(request("product-types?limit=100"), page)).json(), page);
  assert.equal((await forward(request("product-types?cursor=next"), page)).status, 503);
  assert.equal((await forward(request("product-types"), { ...page, items: [record, { ...record, id: other, key: "bg" }] })).status, 503);
  const put = () => request(`product-types/${id}`, "PUT", { key: " BG ", enabled: false, expectedRevision: 0 });
  assert.deepEqual(await (await forward(put(), record)).json(), record);
  for (const bad of [{ id: other }, { revision: 2 }, { enabled: true }, { key: "Other" }])
    assert.equal((await forward(put(), { ...record, ...bad })).status, 503);
});

test("catalog records bind parent and row identity; assets preserve literal codes and snapshot revision", async () => {
  const catalog = { id, name: "Art", archived: false, revision: 1, activeDesignCount: 0 };
  const page = { revision: 4, nextCursor: null };
  assert.deepEqual(await (await forward(request(`design-catalogs/${id}`, "PUT",
    { expectedRevision: 0, name: "Art", archived: false }), catalog)).json(), catalog);
  assert.equal((await forward(request("design-catalogs?status=archived"), { ...page, items: [catalog] })).status, 503);
  const pair = { code: " BG-e\u0301 ", designUrl: "https://assets.example/art.png", mockupUrl: null };
  const fields = { ...pair, name: null, archived: false };
  const row = { ...fields, id: other, catalogId: id, revision: 1 };
  const path = `design-catalogs/${id}/designs`;
  const put = (values = {}) => request(`${path}/${other}`, "PUT", { ...fields, expectedRevision: 0, expectedCatalogRevision: 1, ...values });
  assert.deepEqual(await (await forward(put(), row)).json(), row);
  for (const invalid of [{ expectedCatalogRevision: 0 }, { code: "" }, { mockupUrl: "http://example.org" },
    { designUrl: "https://user:pass@assets.example/art" }, { catalogId: id }])
    assert.equal((await forward(put(invalid), row)).status, 400);
  for (const mismatch of [{ catalogId: other }, { id }, { code: pair.code.trim() }, { revision: 2 }])
    assert.equal((await forward(put(), { ...row, ...mismatch })).status, 503);
  assert.equal((await forward(request(path + "?q=BG&status=active"), { ...page, items: [row] })).status, 200);
  assert.equal((await forward(request(path), { ...page, items: [{ ...row, catalogId: other }] })).status, 503);
  const assets = { ...page, items: [pair] };
  assert.deepEqual(await (await forward(request("design-assets?revision=4&limit=50"), assets)).json(), assets);
  for (const bad of [{ ...assets, revision: 5 }, { ...assets, items: [pair, pair] }, { ...assets, items: [row] },
    { ...assets, items: [{ ...pair, designUrl: "javascript:alert(1)" }] }, { ...assets, nextCursor: "again" }])
    assert.equal((await forward(request("design-assets?revision=4&cursor=again"), bad)).status, 503);
});

test("workspace client preserves opaque query data and rejects stale and malformed reads", async t => {
  const client = dynamicClient(auth.generation, t.signal);
  const page = { items: [], revision: 0, nextCursor: null };
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get("x-session-generation"), auth.generation);
    assert.equal(init.cache, "no-store");
    calls.push(input);
    if (input.endsWith("policy")) return Response.json({ code: "session_changed", requestId: id }, { status: 409 });
    return Response.json(page);
  });
  assert.deepEqual(await client.designCatalogs({ status: "all", q: "BG & +" }), page);
  assert.deepEqual(await client.designAssets({ revision: 0, limit: 1 }), page);
  await assert.rejects(client.productTypePolicy(), { code: "session_changed" });
  await assert.rejects(client.productTypes("a+b/c="), { code: "upstream_unavailable" });
  await assert.rejects(client.designs(id, { limit: 51 }), { code: "invalid_request" });
  assert.deepEqual(calls, ["/api/app/fulfillment/design-catalogs?status=all&q=BG+%26+%2B",
    "/api/app/fulfillment/design-assets?revision=0&limit=1", "/api/app/fulfillment/product-types/policy",
    "/api/app/fulfillment/product-types?cursor=a%2Bb%2Fc%3D"]);
});

test("catalog mappings survive save, read and example validation only as exact top-level fields", async () => {
  const mapped = (map: unknown) => ({ ...definition, columns: [{ position: 1, label: "Asset", map }] });
  const path = `directory/${id}/templates/${other}/version`;
  const save = (map: unknown) => request(path, "PUT", { expectedRevision: 0, baseVersionId: null, definition: mapped(map) });
  const published = { versionId: id, revision: 1, digest: gridDigest };
  for (const field of ["designUrl", "mockupUrl", "extra:Back:É"]) {
    const map = { op: "designCatalog", field };
    const version = { versionId: id, templateId: other, supplierId: id, supplierRevision: 1, templateRevision: 1,
      configurationRevision: 1, digest: gridDigest, definition: mapped(map) };
    assert.equal((await forward(save(map), published)).status, 200);
    assert.deepEqual(await (await forward(request(`versions/${id}`), version)).json(), version);
    assert.equal((await forward(request("templates/example", "POST", { definition: mapped(map) }),
      file(Buffer.from("Asset\r\n"), "sample.csv", csv))).status, 200);
    for (const bad of [{ ...map, field: "sku" }, { ...map, catalogId: id }, { ...definition.columns[0].map, then: map }])
      assert.equal((await forward(save(bad), published)).status, 400);
  }
});

test("directory separates management data, checks scope and never forwards browser credentials", async () => {
  const supplier = { id, name: "Studio", code: "ART", active: true, revision: 1, builtinBp: false, assignment: { enabled: true, revision: 1 } };
  const template = { id: other, name: "Sheet", active: true, revision: 1, currentVersionId: id, format: "csv" };
  const directory = { suppliers: [{ ...supplier, templates: [template] }], nextCursor: null };
  const path = "directory?shopId=71";
  const result = await handleFulfillmentRequest(request(path), env, async (url, init) => {
    assert.equal(url, `${config.apiOrigin}/v1/app/fulfillment/${path}`);
    assert.equal(init?.redirect, "manual");
    assert.equal(new Headers(init?.headers).get("x-app-access-token"), "synthetic-caller");
    assert.equal(new Headers(init?.headers).has("cookie"), false);
    return Response.json(directory);
  });
  assert.deepEqual(await result.json(), directory);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  const management = { suppliers: [{ ...supplier, active: false, templates: [{ ...template, draftRevision: 0 }] }], nextCursor: null };
  assert.equal((await forward(request(path), management)).status, 503);
  assert.equal((await forward(request(path + "&view=management"), management)).status, 200);
  const workspace = "directory?view=management&limit=20";
  const response = await handleFulfillmentRequest(request(workspace), env, async url => {
    assert.equal(url, `${config.apiOrigin}/v1/app/fulfillment/${workspace}`);
    return Response.json(management);
  });
  assert.deepEqual(await response.json(), management);
  assert.equal((await forward(request(workspace), directory)).status, 503);
  const version = { versionId: id, supplierId: other, templateId: id, supplierRevision: 1, templateRevision: 1, digest: gridDigest, definition };
  assert.equal((await forward(request(`versions/${id}`), version)).status, 503);
  assert.equal((await forward(request(`versions/${id}`), { ...version, configurationRevision: 3 })).status, 200);
});

test("directory cursors are opaque base64url; Orders cursors are scoped last UUIDs", async () => {
  const cursor = Buffer.from(`${id}:${hash("scope")}`).toString("base64url");
  const supplier = { id, name: "Studio", code: "ART", active: true, revision: 1, builtinBp: false,
    assignment: { enabled: false, revision: 0 }, templates: [] };
  const page = { suppliers: [supplier], nextCursor: cursor };
  const path = "directory?shopId=71&limit=1";
  assert.deepEqual(await (await forward(request(path), page)).json(), page);
  assert.equal((await forward(request(`${path}&cursor=${cursor}`), page)).status, 503);
  for (const malformed of [id, cursor.slice(1), cursor + "A", cursor.slice(1) + "!"]) {
    assert.equal((await forward(request(`${path}&cursor=${malformed}`), page)).status, 400);
    assert.equal((await forward(request(path), { ...page, nextCursor: malformed })).status, 503);
  }
  const items = [{ operationId: id, state: "issued" }];
  const operations = "operations?shopId=71&limit=1";
  assert.equal((await forward(request(operations), { items, nextCursor: id })).status, 200);
  assert.equal((await forward(request(operations), { items, nextCursor: other })).status, 503);
  assert.equal((await forward(request(`${operations}&cursor=${id}`), { items, nextCursor: null })).status, 503);
  assert.equal((await forward(request(`${operations}&cursor=${cursor}`), { items, nextCursor: null })).status, 400);
  const legacy = { kind: "legacy", id, supplier: "BurgerPrints", exportedAt: "2026-01-01T00:00:00Z", lineCount: 1, sha256: gridDigest, versionId: null };
  for (const [entry, status] of [[legacy, 200], [{ ...legacy, versionId: id }, 503], [{ ...legacy, kind: "output" }, 503]] as const) {
    assert.equal((await forward(request("outputs?shopId=71"), { items: [entry], nextCursor: null })).status, status);
  }
});

test("Nest failures preserve only valid status, request ID and bounded retry metadata", async () => {
  for (const [code, status] of [["invalid_export", 400], ["too_large", 413], ["upstream_rate_limited", 429], ["forbidden", 403], ["connection_busy", 409]] as const) {
    const body = { code, requestId: id, ...(status === 429 ? { retryAfterSeconds: 86400 } : {}) };
    const response = await forward(request(`operations/${id}`), body, status);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("x-request-id"), id);
    assert.equal(response.headers.get("retry-after"), status === 429 ? "86400" : null);
    assert.deepEqual(await response.json(), body);
  }
  for (const retryAfterSeconds of [0, 86401, "private"]) {
    const response = await forward(request(`operations/${id}`), { code: "upstream_rate_limited", requestId: id, retryAfterSeconds }, 429);
    assert.equal(response.status, 503);
    assert.equal(response.headers.has("retry-after"), false);
  }
});

test("malformed routes, nested keys, overlapping groups and session failures never reach Nest", async () => {
  let calls = 0;
  const bad = [request("directory"), request("directory?shopId=71&shopId=71"), request("outputs?shopId=71&limit=101"), request("operations?shopId=71&cursor=oops"),
    request("directory?view=management&shopId="), request("directory?view=management&shopId=0"), request("directory?view=orders"),
    request("directory?view=management&view=management"), request("outputs?view=management"), request("operations?view=management"),
    request(`outputs/${id}?kind=legacy`), request(`operations/${id}/groups/Bad/close`, "POST", { expectedState: "pending" }),
    request(`templates/${id}/draft`, "PUT", { ...draft, mappingsConfirmed: false }), request(`templates/${id}/draft`, "PUT", { ...draft, definition: { ...definition, lookups: { a: [{ b: 3 }] } } }),
    ...["01", "0", "101"].map(key => request(`template-drafts/${id}/test`, "POST", { ...testBody, sampleValues: { manual: { [key]: "private" } } })),
    request(`template-drafts/${id}/test`, "POST", { ...testBody, sampleValues: { fields: { receiptId: "17" } } }),
    request(`runs/${id}`, "PATCH", { expectedRevision: 1, selection, groups: [group, group] }), request("operations", "POST", { ...submit, groups: [...submit.groups, { ...submit.groups[0], groupId: "second" }] }),
    request("operations", "POST", { ...submit, extra: "private" }), request("operation-keys", "POST", { shopId }, { "content-type": "text/plain" })];
  for (const [input, status] of [...bad.map(r => [r, 400] as const), [request("runs", "DELETE"), 405], [request("operations?shopId=71", "GET", undefined, { cookie: "" }), 401],
    [request("operation-keys", "POST", { shopId }, { "x-csrf-token": "x" }), 403], [request("operation-keys", "POST", JSON.stringify({ shopId, generation: "old" })), 409]] as const) {
    const response = await handleFulfillmentRequest(input, env, async () => { calls++; return Response.json({}); });
    assert.equal(response.status, status, input.url);
  }
  assert.equal(calls, 0);
});

test("setup writes strip generation and require resource-bound receipts", async () => {
  const supplier = { name: "Studio", code: "ART", active: true };
  const bp = { name: "BurgerPrints", code: "BP" };
  for (const [path, method, body, result] of [
    [`directory/${id}`, "PUT", { ...bp, active: false, expectedRevision: 1 }, { ...bp, id, active: false, revision: 2 }],
    [`directory/${id}`, "PUT", { ...bp, active: true, expectedRevision: 2 }, { ...bp, id, active: true, revision: 3 }],
    [`directory/${id}`, "PUT", { ...supplier, expectedRevision: 0 }, { ...supplier, id, revision: 1 }],
    [`directory/${id}/shops/71`, "PUT", { enabled: true, expectedRevision: 0 }, { supplierId: id, shopId, enabled: true, revision: 1 }],
    [`directory/${id}/templates/${other}`, "PUT", { name: "Sheet", active: true, expectedRevision: 0 }, { supplierId: id, id: other, name: "Sheet", active: true, revision: 1, currentVersionId: null }],
    [`templates/${id}/draft`, "PUT", draft, { draftId: other, revision: 1, digest: gridDigest, issues: [], diff: { fields: [], columns: [] } }],
    [`template-drafts/${id}/publish`, "POST", { expectedRevision: 1, expectedCurrentVersionId: null, testReceipt: other, acknowledgeDownload: true, acceptDiff: true }, { versionId: other, revision: 1, digest: gridDigest }],
  ] as const) {
    const response = await handleFulfillmentRequest(request(path, method, body), env, async (_, init) => {
      assert.deepEqual(JSON.parse(String(init?.body)), body);
      return Response.json(result);
    });
    assert.deepEqual(await response.json(), result, path);
    assert.equal((await forward(request(path, method, body), { ...result, debug: "private" })).status, 503);
  }
});

test("run preview verifies ordered grid hash and status; pending close cannot claim cancellation", async () => {
  const update = () => request(`runs/${id}`, "PATCH", { expectedRevision: 1, selection, groups: [group] });
  assert.equal((await forward(update(), run)).status, 200);
  assert.equal((await forward(update(), { ...run, groups: [{ ...group, versionId: other }] })).status, 503);
  const create = (expectedConnectionRevision: number) => request("runs", "POST", { shopId, expectedConnectionRevision, selection });
  const initial = { ...run, revision: 1, groups: [] };
  assert.equal((await forward(create(1), initial)).status, 200);
  assert.equal((await forward(create(2147483647), initial)).status, 400);
  assert.equal((await forward(create(1), { ...initial, shopId: "72" })).status, 503);
  const preview = { ...run, revision: 3, groups: [{ ...group, ...bindings, code: "ART", templateId: other, templateRevision: 1, headers: ["SKU"], grid, gridDigest }] };
  const input = () => request(`runs/${id}/preview`, "POST", { expectedRevision: 2 });
  assert.equal((await forward(input(), { remaining: 1 }, 202)).status, 202);
  assert.equal((await forward(input(), { remaining: 1 })).status, 503);
  assert.equal((await forward(input(), preview)).status, 200);
  for (const catalogRevision of [0, 7, -1, null]) {
    const valid = catalogRevision !== null && catalogRevision >= 0;
    const mapped = { ...preview, groups: [{ ...preview.groups[0], catalogRevision }] };
    assert.equal((await forward(input(), mapped)).status, valid ? 200 : 503);
    const fileSubmit = { ...submit, groups: [{ ...submit.groups[0], catalogRevision }] };
    assert.equal((await forward(request("operations", "POST", fileSubmit), pending, 202)).status, valid ? 202 : 400);
  }
  assert.equal((await forward(request("operations", "POST", { source: "etsy", shopId, operationId: id, connectionRevision: 1,
    runId: id, expectedRevision: 3, groups: [{ groupId: group.groupId, gridDigest, catalogRevision: 1 }] }), pending, 202)).status, 400);
  assert.equal((await forward(input(), { ...preview, groups: [{ ...preview.groups[0], grid: [["B"]] }] })).status, 503);
  assert.equal((await forward(request("operations", "POST", submit), pending, 202)).status, 202);
  assert.equal((await forward(request("operations", "POST", submit), pending)).status, 503);
  assert.equal((await forward(request("operations", "POST", submit), saved)).status, 200);
  assert.equal((await forward(request(`operations/${id}/close-unseen`, "POST", { shopId }), saved)).status, 200);
  const close = () => request(`operations/${id}/groups/art-1/close`, "POST", { expectedState: "pending" });
  assert.equal((await forward(close(), pending)).status, 503);
  assert.equal((await forward(close(), saved)).status, 200);
  assert.equal((await forward(request(`operations/${id}`), { ...saved, operationId: other })).status, 503);
  const output = { kind: "output", id, exportedAt: "2026-01-01T00:00:00Z", supplier: "Studio", versionId: other, lineCount: 1, sha256: gridDigest };
  const detail = { output, rows, membership: [{ ...selection[0], quantity: 1 }] };
  assert.equal((await forward(request(`outputs/${id}`), detail)).status, 200);
  assert.equal((await forward(request(`outputs/${id}`), { ...detail, membership: [{ ...selection[0], quantity: 2 }] })).status, 503);
});

function file(data: Buffer<ArrayBuffer>, filename: string, type: string, extra = {}) {
  return new Response(data, { headers: { "content-disposition": `attachment; filename="${filename}"`, "content-type": type, "content-length": String(data.length), "x-content-sha256": hash(data), ...extra } });
}
test("atomic saves bind the template revision and never synthesize a name or approval", async () => {
  const path = `directory/${id}/templates/${other}/version`;
  const create = { expectedRevision: 0, baseVersionId: null, definition };
  const update = { ...create, expectedRevision: 4, baseVersionId: other, name: "Units" };
  for (const body of [create, update]) {
    const result = { versionId: id, revision: body.expectedRevision + 1, digest: hash("layout") };
    const response = await handleFulfillmentRequest(request(path, "PUT", body), env, async (url, init) => {
      assert.equal(new URL(String(url)).pathname, `/v1/app/fulfillment/${path}`);
      assert.equal(init?.method, "PUT");
      assert.deepEqual(JSON.parse(String(init?.body)), body);
      return Response.json(result);
    });
    assert.deepEqual(await response.json(), result);
    assert.equal((await forward(request(path, "PUT", body), { ...result, revision: result.revision + 1 })).status, 503);
    assert.equal((await forward(request(path, "PUT", body), result, 202)).status, 503);
  }
  assert.equal((await forward(request(path, "POST", create), {})).status, 405);
  for (const body of [draft, { ...create, name: " " }, { ...create, baseVersionId: id }, { ...create, testReceipt: id }]) {
    assert.equal((await forward(request(path, "PUT", body), {})).status, 400);
  }
});

test("variation sources, exact lookup keys and predicates survive save, reopen and unsaved examples", async () => {
  const path = `directory/${id}/templates/${other}/version`;
  const keys = ["variation:Pack", "variation:Style"];
  const lookup = { op: "lookup", table: "items", keys, return: "variantId" };
  const row = { "variation:Pack": "No Box - Pack 1", "variation:Style": "Heart shape & Blue", variantId: "ORN-HEART-BLUE" };
  const source = { op: "source", field: "variation:Enter Your Name" };
  const mapping = { ...definition, lookups: { items: [row], archived: [{ "variation: old ": "unused" }] }, columns: [
    { position: 1, label: "Product", map: lookup },
    { position: 2, label: "Personalization", map: source },
    { position: 3, label: "Match", map: { op: "if", when: { op: "present", field: keys[0] }, then: lookup, else: { op: "empty" } } },
  ] };
  const update = { expectedRevision: 0, baseVersionId: null, definition: mapping };
  const published = { versionId: id, revision: 1, digest: gridDigest };
  const saved = await handleFulfillmentRequest(request(path, "PUT", update), env, async (_, init) => {
    assert.deepEqual(JSON.parse(String(init?.body)), update);
    return Response.json(published);
  });
  assert.deepEqual(await saved.json(), published);
  const version = { versionId: id, templateId: other, supplierId: id, supplierRevision: 1, templateRevision: 1,
    configurationRevision: 1, digest: gridDigest, definition: mapping };
  assert.deepEqual(await (await forward(request(`versions/${id}`), version)).json(), version);
  const example = await forward(request("templates/example", "POST", { definition: mapping }), file(Buffer.from("Product\r\n"), "sample.csv", csv));
  assert.equal(example.status, 200);
  assert.equal(example.headers.has("x-test-receipt"), false);
  const wrongCase = { ...mapping, lookups: { items: [{ "variation:pack": "No Box - Pack 1", "variation:Style": "Heart shape & Blue" }] } };
  assert.equal((await forward(request(path, "PUT", { ...update, definition: wrongCase }), published)).status, 400);
  assert.equal((await forward(request(`versions/${id}`), { ...version, definition: wrongCase })).status, 503);
  assert.equal((await forward(request(`template-drafts/${id}/test`, "POST", {
    ...testBody, sampleValues: { fields: { [source.field]: "private" } },
  }), {})).status, 400);
});

test("variation field boundaries use canonical NFC and Unicode code points", async () => {
  const path = `directory/${id}/templates/${other}/version`;
  const save = (field: string) => forward(request(path, "PUT", {
    expectedRevision: 0, baseVersionId: null, definition: { ...definition,
      columns: [{ position: 1, label: "Value", map: { op: "source", field } }] },
  }), { versionId: id, revision: 1, digest: gridDigest });
  for (const label of ["A", "Café", "𐐀".repeat(100), "Pack &amp; Style"]) {
    assert.equal((await save(`variation:${label}`)).status, 200);
  }
  for (const field of ["variation:", "variation: Pack", "variation:Pack ", "variation:Cafe\u0301", "Variation:Pack",
    "variation:A\u0085B", "variation:Pack\n", "variation:\ud800", `variation:${"𐐀".repeat(101)}`]) {
    assert.equal((await save(field)).status, 400, JSON.stringify(field));
  }
});

test("unsaved examples bind format and bytes without issuing a test receipt", async () => {
  const path = "templates/example", data = Buffer.from("SKU\r\n");
  const example = () => request(path, "POST", { definition });
  const response = await forward(example(), file(data, "sample.csv", csv));
  assert.equal(response.headers.has("x-test-receipt"), false);
  assert.equal(await response.text(), data.toString());
  const sheet = { ...definition, format: "xlsx", sheet: "Items" };
  const zip = Buffer.from([80, 75, 3, 4]);
  assert.equal((await forward(request(path, "POST", { definition: sheet }), file(zip, "sample.xlsx", xlsx))).status, 200);
  for (const invalid of [file(data, "sample.csv", csv, { "x-test-receipt": id }), file(zip, "sample.xlsx", xlsx),
    file(data, "sample.csv", csv, { "x-content-sha256": hash("different") }), file(data, "other.csv", csv)]) {
    assert.equal((await forward(example(), invalid)).status, 503);
  }
  assert.equal((await forward(request(path, "POST", { definition, sample: "synthetic-order" }), {})).status, 400);
  assert.equal((await forward(request(`${path}?shopId=71`, "POST", { definition }), {})).status, 400);
});

test("only the browser may use the verified byte length on chunked downloads", async t => {
  const data = Buffer.from("SKU,été"), filename = `burgerprints-${id}.csv`, path = `outputs/${id}/file`;
  const length = String(data.length), header = "x-fulfillment-length";
  const upstream = file(data, filename, csv, { [header]: length });
  upstream.headers.delete("content-length");
  assert.equal((await forward(request(path), upstream)).status, 503);
  assert.equal((await forward(request(path), file(data, filename, csv, { [header]: "1" }))).status, 503);
  const client = dynamicClient(auth.generation, t.signal);
  let response = await forward(request(path), file(data, filename, csv));
  assert.equal(response.headers.get(header), length);
  t.mock.method(globalThis, "fetch", async () => response);
  response.headers.delete("content-length");
  assert.deepEqual(Buffer.from(await (await client.file(id, hash(data))).blob.arrayBuffer()), data);
  response = file(data, filename, csv, { [header]: length });
  assert.equal((await client.file(id)).blob.size, data.length);
  for (const value of [null, "", "0" + length, "1", length + ", " + length, String(responseLimit + 1)]) {
    response = file(data, filename, csv);
    response.headers.delete("content-length");
    if (value !== null) response.headers.set(header, value);
    await assert.rejects(client.file(id), { code: value === String(responseLimit + 1) ? "too_large" : "upstream_unavailable" });
  }
  response = file(data, filename, csv, { [header]: "1" });
  await assert.rejects(client.file(id), { code: "upstream_unavailable" });
  for (const extra of [{ "x-content-sha256": hash("bad") }, { "content-encoding": "gzip" }]) {
    response = file(data, filename, csv, { ...extra, [header]: length });
    response.headers.delete("content-length");
    await assert.rejects(client.file(id), { code: "upstream_unavailable" });
  }
});

test("attachments verify size, hash, MIME, exact names, receipt and cancellation before release", async () => {
  const sample = () => request(`template-drafts/${id}/test`, "POST", testBody);
  const data = Buffer.from("SKU\r\nA\r\n");
  const response = await forward(sample(), file(data, "sample.csv", csv, { "x-test-receipt": other }));
  assert.equal(response.headers.get("x-test-receipt"), other);
  assert.equal(await response.text(), data.toString());
  assert.equal((await forward(sample(), file(data, "sample.csv", csv))).status, 503);
  const path = `outputs/${id}/file`, filename = `ART-${id}.xlsx`;
  assert.equal((await forward(request(path), file(data, filename, xlsx))).status, 503);
  assert.equal((await forward(request(path), file(data, `burgerprints-${id}.csv`, "text/csv"))).status, 200);
  for (const invalid of [Buffer.from([0xff]), Buffer.from([0])]) {
    assert.equal((await forward(request(path), file(invalid, `ART-${id}.csv`, csv))).status, 503);
  }
  const workbook = Buffer.from([0x50, 0x4b, 3, 4, 1]);
  for (const extra of [{ "content-type": csv }, { "x-content-sha256": hash("wrong") }, { "content-length": "1" }, { "content-disposition": "attachment; filename=private" }]) {
    assert.equal((await forward(request(path), file(workbook, filename, xlsx, extra))).status, 503);
  }
  for (const delta of [0, 1]) {
    const bytes = Buffer.alloc(responseLimit + delta, 65);
    bytes.writeUInt32BE(0x504b0304);
    const result = await forward(request(path), file(bytes, filename, xlsx, { "content-length": String(responseLimit) }));
    assert.equal(result.status, delta ? 503 : 200);
    if (!delta) assert.equal((await result.arrayBuffer()).byteLength, responseLimit);
  }
  const controller = new AbortController();
  let cancelled = false;
  const stalled = new Response(new ReadableStream({ cancel() { cancelled = true; } }), { headers: file(data, filename, xlsx).headers });
  const pendingRead = forward(new Request(request(path), { signal: controller.signal }), stalled);
  setImmediate(() => controller.abort());
  assert.equal((await pendingRead).status, 503);
  assert.ok(cancelled);
});

test("actual UTF-8 request and JSON response ceilings, error redaction and browser preflight", async () => {
  const wire = JSON.stringify({ generation: auth.generation, shopId });
  const json = JSON.stringify(saved);
  for (const delta of [0, 1]) {
    const body = wire.padEnd(requestLimit + delta);
    assert.equal((await forward(request("operation-keys", "POST", body), { operationId: id })).status, delta ? 413 : 200);
    const response = new Response(json.padEnd(responseLimit + delta), { headers: { "content-type": "application/json" } });
    assert.equal((await forward(request(`operations/${id}`), response)).status, delta ? 503 : 200);
  }
  const client = dynamicClient(auth.generation, new AbortController().signal);
  const large = { ...manifest, groups: [{ ...manifest.groups[0], rows: Array.from({ length: 3 }, (_, i) => ({ ...rows[0], transactionId: String(i + 1), cells: Array(100).fill("界".repeat(2048)) })) }] };
  assert.throws(() => client.preflight(large), { code: "too_large" });
  await assert.rejects(client.submit({ ...large, operationId: id }), { code: "too_large" });
  await assert.rejects(client.operation("../directory"), { code: "invalid_request" });
  for (const result of [Response.redirect("https://example.invalid/"), Response.json({ code: "private", requestId: id }, { status: 409 }), Response.json({ ...saved, private: "private" })]) {
    const response = await forward(request(`operations/${id}`), result);
    assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /private/);
  }
});
