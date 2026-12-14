import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server.js";
import { readSessionConfig } from "../../src/features/app-session/config.ts";
import { newContext, sealCookie } from "../../src/features/app-session/cookies.ts";
import { handleFulfillmentRequest } from "../../src/features/fulfillment/handlers.ts";
import type { components } from "../../src/lib/api/generated.ts";
import { isFulfillment } from "../../src/features/fulfillment/contract.ts";
import { layout } from "../e2e/fulfillment-fixture.ts";

test("BP v1 accepts JSON roundtrips but rejects renamed or reordered headers in every position", () => {
  assert.ok(isFulfillment(layout, "FulfillmentBpLayout"));
  const headers: readonly string[] = layout.headers;
  for (const [index, label] of headers.entries()) {
    const renamed = headers.with(index, `${label} changed`);
    assert.equal(isFulfillment({ ...layout, headers: renamed }, "FulfillmentBpLayout"), false);
    const swapped = [...headers];
    const next = (index + 1) % swapped.length;
    [swapped[index], swapped[next]] = [swapped[next], swapped[index]];
    assert.equal(isFulfillment({ ...layout, headers: swapped }, "FulfillmentBpLayout"), false);
  }
});

const environment = { APP_SESSION_MODE: "local", APP_ORIGIN: "http://127.0.0.1:3212", APP_API_ORIGIN: "http://127.0.0.1:4322", APP_AUTH_URL: "http://127.0.0.1:4323", APP_API_TECHNICAL_KEY: "synthetic-technical", APP_AUTH_API_KEY: "synthetic-auth", APP_SESSION_COOKIE_KEY: Buffer.alloc(32, 12).toString("base64url") };
const config = readSessionConfig(environment), context = newContext();
const id = "12121212-1212-4212-8212-121212121212";
const cookie = `${config.names.context}=${sealCookie(config, "context", context)}; ${config.names.session}=${sealCookie(config, "session", { generation: context.generation, accessToken: "synthetic-caller", refreshToken: "never-forward-refresh", expiresAt: Math.floor(Date.now() / 1000) + 3600 })}`;
function request(path: string, method = "GET", body?: Record<string, unknown>, headers: Record<string, string> = {}, signal?: AbortSignal) {
  return new NextRequest(`${config.origin}/api/app/fulfillment/${path}`, { method, signal, headers: { host: "127.0.0.1:3212", origin: config.origin, "sec-fetch-site": "same-origin", "x-session-generation": context.generation, "x-csrf-token": context.csrf, "content-type": "application/json", cookie, ...headers }, ...(body ? { body: JSON.stringify({ generation: context.generation, ...body }) } : {}) });
}
const noUpstream = async (): Promise<Response> => assert.fail("Denied request reached upstream");

test("BP layout is an authenticated, exact, no-store GET with no query or mutation", async () => {
  const path = "suppliers/bp/layout";
  const response = await handleFulfillmentRequest(request(path), environment, async (url, init) => {
    assert.equal(url, `${config.apiOrigin}/v1/app/fulfillment/${path}`);
    assert.equal(new Headers(init?.headers).get("x-app-access-token"), "synthetic-caller");
    assert.equal(init?.cache, "no-store");
    return Response.json(layout);
  });
  assert.deepEqual(await response.json(), layout);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  for (const [input, status] of [[request(`${path}?version=1`), 400], [request(path, "POST"), 405],
    [request(path, "GET", undefined, { cookie: "" }), 401], [request(path, "GET", undefined, { "x-session-generation": "old" }), 409]] as const) {
    assert.equal((await handleFulfillmentRequest(input, environment, noUpstream)).status, status);
  }
  for (const change of [{ version: 2 }, { headers: layout.headers.slice(1) }, { positions: { ...layout.positions, C: 2 } }, { extra: true }]) {
    assert.equal((await handleFulfillmentRequest(request(path), environment, async () => Response.json({ ...layout, ...change }))).status, 503);
  }
  const denied = await handleFulfillmentRequest(request(path), environment, async () => Response.json({ code: "forbidden", requestId: id }, { status: 403 }));
  assert.equal(denied.status, 403);
});

test("Etsy drafts withhold file facts and only accept explicit clears for purchased fields", async () => {
  const item = { receiptId: "17", transactionId: "18" };
  const importedFacts = [{ ...item, shipping: { name: "Private recipient" } }];
  for (const input of [request("drafts", "POST", { shopId: "8", expectedConnectionRevision: 1, selection: [item], importedFacts }),
    request(`drafts/${id}`, "PATCH", { expectedRevision: 1, importedFacts })]) {
    assert.equal((await handleFulfillmentRequest(input, environment, noUpstream)).status, 400);
  }
  for (const field of ["A", "C", "AS"]) {
    const edit = { ...item, transactionId: field === "A" ? null : item.transactionId, field };
    const patch = (value: string | null) => request(`drafts/${id}`, "PATCH", { expectedRevision: 1, edits: [{ ...edit, value }] });
    assert.equal((await handleFulfillmentRequest(patch("2"), environment, noUpstream)).status, 400);
    const clear = await handleFulfillmentRequest(patch(null), environment, async (_, init) => {
      assert.deepEqual(JSON.parse(String(init?.body)).edits, [{ ...edit, value: null }]);
      return Response.json({ code: "revision_conflict", requestId: id }, { status: 409 });
    });
    assert.equal(clear.status, 409);
  }
});
const assignment = { supplier: "bp", enabled: true, shopId: "8", revision: 1 };
const assignmentInput = { shopId: "8", enabled: true, expectedRevision: 0 };
const fileExport = { shopId: "8", expectedConfigurationRevision: 3, idempotencyKey: id, rows: [{ receiptId: "9007199254740993", transactionId: "9007199254741093",
  values: { A: "9007199254740993", C: "1", D: "Synthetic item", E: "BP-SKU", F: "Shirt-Collection_01-BP", G: "Synthetic Recipient", H: "123 Example Lane", J: "Boston", K: "01234", L: "MA", M: "US", O: "https://assets.example.test/front.png", Q: "https://assets.example.test/mockup.png", AO: "standard", AS: "9007199254741093" } }] };

test("fulfillment rejects missing session, cross-origin, CSRF and generation before any upstream effect", async () => {
  for (const [headers, status] of [[{ cookie: "" }, 401], [{ origin: "https://evil.test" }, 403], [{ host: "evil.test" }, 403], [{ "sec-fetch-site": "cross-site" }, 403], [{ "x-csrf-token": "wrong" }, 403], [{ "x-session-generation": "old" }, 409]] as [Record<string, string>, number][]) {
    const result = await handleFulfillmentRequest(request("suppliers/bp/assignment", "PUT", assignmentInput, headers), environment, noUpstream);
    assert.equal(result.status, status); assert.equal(result.headers.get("cache-control"), "private, no-store");
    assert.equal((await handleFulfillmentRequest(request("file-exports", "POST", fileExport, headers), environment, noUpstream)).status, status);
  }
  assert.equal((await handleFulfillmentRequest(request("suppliers/bp/assignment", "PUT", { ...assignmentInput, generation: "old" }), environment, noUpstream)).status, 409);
  assert.equal((await handleFulfillmentRequest(request("batches", "GET", undefined, { "x-session-generation": "old" }), environment, noUpstream)).status, 409);
});

test("fixed fulfillment paths, methods, query bounds and canonical inputs reject proxy injection", async () => {
  for (const path of ["unknown", `batches/${id}/extra`, "suppliers/other/assignment"]) assert.equal((await handleFulfillmentRequest(request(path), environment, noUpstream)).status, 404);
  for (const path of ["batches/%2f", "batches?cursor=bad", "batches?limit=51", "suppliers/bp/catalog?offset=2001", "batches?limit=1&limit=2", "batches?url=https://evil.test", "batches?cursor=%ZZ", "etsy/orders?shopId=8&expectedConnectionRevision=1&limit=20", "etsy/orders?shopId=9223372036854775808&expectedConnectionRevision=1", "etsy/orders?shopId=8", "batches?limit=01"]) assert.equal((await handleFulfillmentRequest(request(path), environment, noUpstream)).status, 400);
  assert.equal((await handleFulfillmentRequest(request("batches", "DELETE"), environment, noUpstream)).status, 405);
  for (const change of [{ expectedRevision: -1 }, { expectedRevision: 0.5 }, { shopId: 8 }, { shopId: "9223372036854775808" }, { extra: "no" }]) assert.equal((await handleFulfillmentRequest(request("suppliers/bp/assignment", "PUT", { ...assignmentInput, ...change }), environment, noUpstream)).status, 400);
  const oversized = request("suppliers/bp/assignment", "PUT", { ...assignmentInput, extra: "x".repeat(512 * 1024) });
  assert.equal((await handleFulfillmentRequest(oversized, environment, noUpstream)).status, 400);
});

test("upstream credential isolation and exact confirmation survive outcome-unknown without retry", async () => {
  let calls = 0;
  const confirmation = { expectedRevision: 7, idempotencyKey: id };
  const result = await handleFulfillmentRequest(request(`drafts/${id}/export`, "POST", confirmation, { authorization: "attacker", "x-app-access-token": "attacker", "x-forwarded-host": "evil.test" }), environment, async (url, init) => {
    calls++; assert.equal(url, `${config.apiOrigin}/v1/app/fulfillment/drafts/${id}/export`);
    const headers = new Headers(init!.headers);
    assert.equal(headers.get("authorization"), "Bearer synthetic-technical"); assert.equal(headers.get("x-app-access-token"), "synthetic-caller");
    for (const key of ["cookie", "host", "x-forwarded-host", "x-csrf-token", "x-session-generation"]) assert.equal(headers.has(key), false);
    assert.deepEqual(JSON.parse(String(init!.body)), confirmation); assert.equal(init!.redirect, "manual"); assert.equal(init!.cache, "no-store");
    return Response.json({ code: "outcome_unknown", requestId: id }, { status: 503 });
  });
  assert.equal(calls, 1); assert.equal(result.status, 503); assert.equal((await result.json()).code, "outcome_unknown");
});

test("mapping JSON retains exact and legacy rules, ignored labels and purchased punctuation", async () => {
  const pack = { name: "Pack", value: "No Box - Pack 1" };
  const rules = [{ sku: "USTG5000-AshGrey-S", variants: [pack] },
    { sku: "HEART", matchMode: "exact", ignoredLabels: ["Enter Your Name"], variants: [pack, { name: "Style", value: "Heart shape & Blue" }] }];
  const update = { expectedRevision: 1, rules };
  const saved = await handleFulfillmentRequest(request("suppliers/bp/mappings", "PUT", update), environment, async (_, init) => {
    assert.deepEqual(JSON.parse(String(init!.body)), update);
    return Response.json({ revision: 2, rules });
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { revision: 2, rules });
  const input = { etsySku: "Shirt-Collection_01-BP", variants: [{ name: "Enter Your Name", value: "Owen: Jr., III" }, ...rules[1].variants] };
  const preview = await handleFulfillmentRequest(request("suppliers/bp/mappings/preview", "POST", input), environment, async (_, init) => {
    assert.deepEqual(JSON.parse(String(init!.body)), input);
    return Response.json({ revision: 2, sku: "", designCode: "01", artworkUrl: "https://assets.example.test/front.png", issues: [{ field: "E", code: "ambiguous_variant_rule" }] });
  });
  assert.equal(preview.status, 200);
  assert.deepEqual((await preview.json()).issues, [{ field: "E", code: "ambiguous_variant_rule" }]);
});

test("artwork replacement forwards a file mockup and clears it by omission", async () => {
  const design = { code: "01", url: "https://assets.example.test/design.png" };
  for (const entry of [{ ...design, mockupFrontUrl: "https://assets.example.test/mockup.png" }, design]) {
    const update = { expectedRevision: 1, entries: [entry] };
    const saved = await handleFulfillmentRequest(request("suppliers/bp/artwork", "PUT", update), environment, async (_, init) => {
      assert.deepEqual(JSON.parse(String(init!.body)), update);
      return Response.json({ revision: 2, entries: [entry] });
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), { revision: 2, entries: [entry] });
  }
});

test("canonical responses reject extra private data, malformed bodies, redirects and wrong identities", async () => {
  for (const response of [Response.json({ ...assignment, secret: "do-not-disclose" }), Response.json({ ...assignment, revision: "1" }), new Response("do-not-disclose", { status: 502 }), Response.json({}, { status: 307, headers: { location: "https://evil.test" } }), Response.json({ code: "forbidden", requestId: id }, { status: 409 })]) {
    const result = await handleFulfillmentRequest(request("suppliers/bp/assignment"), environment, async () => response);
    assert.equal(result.status, 503); assert.equal((await result.text()).includes("do-not-disclose"), false); assert.equal(result.headers.has("location"), false);
  }
  const wrongShop = { shopId: "9", connectionRevision: 1, count: "0", offset: "0", maxCreated: "1700000000", nextOffset: null, orders: [] };
  assert.equal((await handleFulfillmentRequest(request("etsy/orders?shopId=8&expectedConnectionRevision=1"), environment, async () => Response.json(wrongShop))).status, 503);
});

test("current authority denial, stale preview and rate limits remain typed and private", async () => {
  for (const [status, code] of [[403, "forbidden"], [409, "stale_preview"], [409, "already_exported"], [429, "upstream_rate_limited"]] as const) {
    const body = { code, requestId: id, ...(status === 429 ? { retryAfterSeconds: 2 } : {}) };
    const result = await handleFulfillmentRequest(request(`drafts/${id}/export`, "POST", { expectedRevision: 1, idempotencyKey: id }), environment, async () => Response.json(body, { status }));
    assert.equal(result.status, status); assert.deepEqual(await result.json(), body); assert.equal(result.headers.get("cache-control"), "private, no-store");
    if (status === 429) assert.equal(result.headers.get("retry-after"), "2");
  }
});

test("file export rejects malformed or extra private inputs and mismatched final batch identities", async () => {
  const row = fileExport.rows[0];
  for (const payload of [{ ...fileExport, originalFile: "private" }, { ...fileExport, actorId: id }, { ...fileExport, rows: [] },
    { ...fileExport, rows: Array(21).fill(row) }, { ...fileExport, rows: [{ ...row, transactionId: 9007199254741093 }] },
    { ...fileExport, rows: [{ ...row, values: { ...row.values, Email: "private@example.test" } }] },
    { ...fileExport, rows: [{ ...row, values: { ...row.values, A: "9223372036854775808" } }] }]) {
    assert.equal((await handleFulfillmentRequest(request("file-exports", "POST", payload), environment, noUpstream)).status, 400);
  }
  const batch = { id, draftId: id, shopId: "8", supplier: "bp", exportedAt: "2026-08-01T00:00:00.000Z", orderCount: 1, itemCount: 1, csvSha256: "a".repeat(64) };
  const accepted = await handleFulfillmentRequest(request("file-exports", "POST", fileExport), environment, async () => Response.json(batch));
  assert.equal(accepted.status, 200); assert.equal(accepted.headers.get("cache-control"), "private, no-store");
  for (const result of [{ ...batch, shopId: "9" }, { ...batch, itemCount: 2 }, { ...batch, orderCount: 2 }, { ...batch, privateFile: "never-disclose" }]) {
    const response = await handleFulfillmentRequest(request("file-exports", "POST", fileExport), environment, async () => Response.json(result));
    assert.equal(response.status, 503); assert.equal((await response.text()).includes("never-disclose"), false);
  }
});

test("large valid catalog responses are not truncated by the legacy 64KiB JSON boundary", async () => {
  const items = Array.from({ length: 100 }, (_, i) => ({ sku: `SKU-${i}`, product: "p".repeat(256), facility: "f".repeat(256), color: "c".repeat(256), size: "s".repeat(256) }));
  const result = await handleFulfillmentRequest(request("suppliers/bp/catalog"), environment, async () => Response.json({ revision: 1, items, nextOffset: null }));
  assert.equal(result.status, 200); assert.deepEqual((await result.json()).items, items);
});

function csv(body: BodyInit | null, headers: Record<string, string> = {}) {
  return new Response(body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="burgerprints-${id}.csv"`, ...headers } });
}
test("original CSV streams byte-identically with safe download headers and no upstream cookies", async () => {
  const bytes = Buffer.from('Name,Email\r\n"Synthetic, été",\r\n');
  const result = await handleFulfillmentRequest(request(`batches/${id}/file`), environment, async () => csv(bytes, { "set-cookie": "must-not-forward=x" }));
  assert.equal(result.status, 200); assert.deepEqual(Buffer.from(await result.arrayBuffer()), bytes);
  assert.equal(result.headers.get("content-disposition"), `attachment; filename="burgerprints-${id}.csv"`); assert.equal(result.headers.get("x-content-type-options"), "nosniff");
  assert.equal(result.headers.get("cache-control"), "private, no-store"); assert.deepEqual(result.headers.getSetCookie(), []);
  const invalidHeaders: Record<string, string>[] = [{ "content-type": "text/html" }, { "content-disposition": 'inline; filename="bad.html"' }, { "content-length": "2097153" }];
  for (const headers of invalidHeaders) {
    assert.equal((await handleFulfillmentRequest(request(`batches/${id}/file`), environment, async () => csv("secret", headers))).status, 503);
  }
});

test("stream cancellation and oversized chunked CSV stop the upstream body", async () => {
  let canceled = false;
  const upstream = new ReadableStream<Uint8Array>({ pull(controller) { controller.enqueue(new Uint8Array(2 * 1024 * 1024 + 1)); }, cancel() { canceled = true; } });
  const result = await handleFulfillmentRequest(request(`batches/${id}/file`), environment, async () => csv(upstream));
  await assert.rejects(result.arrayBuffer()); assert.equal(canceled, true);
  canceled = false;
  const pending = new ReadableStream<Uint8Array>({ pull() { return Promise.withResolvers<void>().promise; }, cancel() { canceled = true; } });
  const controller = new AbortController();
  const response = await handleFulfillmentRequest(request(`batches/${id}/file`, "GET", undefined, {}, controller.signal), environment, async () => csv(pending));
  const body = response.arrayBuffer(); controller.abort(); await assert.rejects(body); assert.equal(canceled, true);
});

const pickerPath = "etsy/orders?shopId=8&expectedConnectionRevision=1&limit=5";
type PickerPage = components["schemas"]["FulfillmentOrders"];
function pickerPage(variants: unknown = [{ name: "Size", value: "M" }]): PickerPage {
  return { shopId: "8", connectionRevision: 1, count: "2", offset: "0", maxCreated: "1700000000", nextOffset: null,
    orders: ["9007199254740993", "9007199254740994"].map((receiptId, index) => ({
      receiptId, status: index ? "canceled" : "open", isPaid: false, isShipped: true,
      items: [{ receiptId, transactionId: String(BigInt("9007199254741093") + BigInt(index)), title: "Synthetic item",
        sku: "Tee-Synthetic_01-BP", quantity: "2", previousBatchId: null,
        variants: index ? [{ name: "Color", value: "Blue" }] : variants as components["schemas"]["FulfillmentVariant"][] }],
    })) };
}

test("newest picker accepts either ID order for creation ties only through an authenticated explicit opt-in", async () => {
  for (const reversed of [false, true]) {
    const page = pickerPage();
    page.orders.forEach(order => { order.createdAt = page.maxCreated; });
    if (reversed) page.orders.reverse();
    const response = await handleFulfillmentRequest(request(`${pickerPath}&sort=newest`), environment, async () => Response.json(page));
    assert.equal(response.status, 200); assert.deepEqual(await response.json(), { ...page, unavailableVariantItems: [] });
    const legacy = await handleFulfillmentRequest(request(pickerPath), environment, async () => Response.json(page));
    assert.equal(legacy.status, reversed ? 503 : 200);
  }
  for (const query of ["sort=oldest", "sort=", "sort=newest&sort=newest"]) {
    assert.equal((await handleFulfillmentRequest(request(`${pickerPath}&${query}`), environment, noUpstream)).status, 400);
  }
  for (const [headers, status] of [[{ cookie: "" }, 401], [{ "sec-fetch-site": "cross-site" }, 403], [{ "x-session-generation": "old" }, 409]] as [Record<string, string>, number][]) {
    assert.equal((await handleFulfillmentRequest(request(`${pickerPath}&sort=newest`, "GET", undefined, headers), environment, noUpstream)).status, status);
  }
});

test("newest picker rejects missing, invalid or increasing timestamps and duplicate receipt identities", async () => {
  const mutations: [string, (page: PickerPage) => void][] = [
    ["missing creation", page => { delete page.orders[0].createdAt; }],
    ["numeric creation", page => { Object.assign(page.orders[0], { createdAt: 1700000000 }); }],
    ["noncanonical creation", page => { page.orders[0].createdAt = "01700000000"; }],
    ["out of range", page => { page.orders[0].createdAt = "9223372036854775808"; }],
    ["before supported epoch", page => { page.orders[1].createdAt = "946684799"; }],
    ["after cutoff", page => { page.orders[0].createdAt = "1700000001"; }],
    ["nonmonotonic", page => { page.orders[0].createdAt = "1699999999"; }],
    ["duplicate receipt", page => {
      page.orders[1].receiptId = page.orders[0].receiptId;
      page.orders[1].items.forEach(item => { item.receiptId = page.orders[0].receiptId; });
    }],
  ];
  for (const [label, mutate] of mutations) {
    const page = pickerPage();
    page.orders.forEach(order => { order.createdAt = page.maxCreated; });
    mutate(page);
    const response = await handleFulfillmentRequest(request(`${pickerPath}&sort=newest`), environment, async () => Response.json(page));
    assert.equal(response.status, 503, label);
    assert.equal((await response.json()).code, "upstream_unavailable", label);
  }
});
const displayAnomalies: [string, unknown][] = [
  ["empty value", [{ name: "Personalization", value: "" }]],
  ["empty name", [{ name: "", value: "M" }]],
  ["long personalization", [{ name: "Personalization", value: "x".repeat(257) }]],
  ["long option name", [{ name: "x".repeat(129), value: "M" }]],
  ["eleven pairs", Array.from({ length: 11 }, (_, i) => ({ name: `Option ${i}`, value: "M" }))],
  ["ill-formed display text", [{ name: "Personalization", value: "\ud800" }]],
];
for (const [label, variants] of displayAnomalies) {
  test(`picker display anomalies preserve selectable items: ${label}`, async () => {
    // projectOrderItems accepts these strings/arrays; itemVariants forwards them without mapping-input bounds.
    const page = pickerPage(variants);
    const response = await handleFulfillmentRequest(request(pickerPath), environment, async () => Response.json(page));
    assert.equal(response.status, 200);
    const expected = structuredClone(page); expected.orders[0].items[0].variants = [];
    assert.deepEqual(await response.json(), { ...expected, unavailableVariantItems: ["9007199254741093"] });
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  });
}

test("picker preserves exact valid variant labels and empty arrays without an omission warning", async () => {
  for (const variants of [[], [{ name: " Size ", value: " M " }], [{ name: "n".repeat(128), value: "v".repeat(256) }]]) {
    const page = pickerPage(variants);
    const response = await handleFulfillmentRequest(request(pickerPath), environment, async () => Response.json(page));
    assert.equal(response.status, 200); assert.deepEqual(await response.json(), { ...page, unavailableVariantItems: [] });
  }
});

test("presentation projection cannot hide malformed structure, identity, cursor or private fields", async () => {
  const mutations: [string, (page: PickerPage) => void][] = [
    ["wrong shop", page => { page.shopId = "9"; }],
    ["invalid revision type", page => { Object.assign(page, { connectionRevision: "2" }); }],
    ["wrong offset", page => { page.offset = "1"; }],
    ["wrong cutoff", page => { page.maxCreated = "1700000001"; }],
    ["receipt mismatch", page => { page.orders[0].items[0].receiptId = "9"; }],
    ["duplicate item", page => { page.orders[1].items[0].transactionId = page.orders[0].items[0].transactionId; }],
    ["duplicate receipt", page => { page.orders[1].receiptId = page.orders[0].receiptId; }],
    ["invalid int64", page => { page.orders[0].items[0].transactionId = "9223372036854775808"; }],
    ["wrong count", page => { page.count = "3"; }],
    ["wrong next offset", page => { Object.assign(page, { nextOffset: "0" }); }],
    ["private field", page => { Object.assign(page.orders[0].items[0], { address: "synthetic-private" }); }],
    ["forged omission metadata", page => { Object.assign(page, { unavailableVariantItems: [] }); }],
    ["missing variants", page => { Reflect.deleteProperty(page.orders[0].items[0], "variants"); }],
    ["non-array variants", page => { Object.assign(page.orders[0].items[0], { variants: null }); }],
    ["non-string variant", page => { Object.assign(page.orders[0].items[0], { variants: [{ name: "Size", value: 3 }] }); }],
    ["extra variant field", page => { Object.assign(page.orders[0].items[0], { variants: [{ name: "Size", value: "", address: "synthetic-private" }] }); }],
    ["invalid status", page => { Object.assign(page.orders[0], { isPaid: "true" }); }],
    ["missing item identity", page => { Reflect.deleteProperty(page.orders[0].items[0], "transactionId"); }],
    ["malformed order items", page => { Object.assign(page.orders[0], { items: null }); }],
    ["too many orders", page => { page.orders.push(...structuredClone(page.orders), ...structuredClone(page.orders)); }],
    ["too many items", page => { page.orders[0].items = Array.from({ length: 101 }, () => structuredClone(page.orders[0].items[0])); }],
  ];
  for (const [label, mutate] of mutations) {
    const page = pickerPage([{ name: "Size", value: "" }]); mutate(page);
    const response = await handleFulfillmentRequest(request(`${pickerPath}&maxCreated=1700000000`), environment, async () => Response.json(page));
    assert.equal(response.status, 503, label); assert.equal((await response.json()).code, "upstream_unavailable", label);
  }
});

test("validated picker revision changes are recoverable but unrelated mismatches stay unavailable", async () => {
  const page = pickerPage(); page.connectionRevision = 2;
  const changed = await handleFulfillmentRequest(request(pickerPath), environment, async () => Response.json(page));
  assert.equal(changed.status, 409);
  const error = await changed.json(); assert.equal(error.code, "connection_changed");
  assert.deepEqual(Object.keys(error).sort(), ["code", "requestId"]);
  assert.equal(changed.headers.get("cache-control"), "private, no-store");
  for (const mutate of [
    (value: PickerPage) => { value.shopId = "9"; },
    (value: PickerPage) => { value.orders[0].items[0].receiptId = "9"; },
    (value: PickerPage) => { value.offset = "1"; },
    (value: PickerPage) => { value.nextOffset = "0"; },
    (value: PickerPage) => { Object.assign(value.orders[0].items[0], { address: "synthetic-private" }); },
  ]) {
    const invalid = structuredClone(page); mutate(invalid);
    assert.equal((await handleFulfillmentRequest(request(pickerPath), environment, async () => Response.json(invalid))).status, 503);
  }
});

test("picker display exceptions never relax mapping input or other response validation", async () => {
  for (const [, variants] of displayAnomalies) {
    const response = await handleFulfillmentRequest(request("suppliers/bp/mappings/preview", "POST", { variants, etsySku: "" }), environment, noUpstream);
    assert.equal(response.status, 400);
    const mappings = { revision: 1, rules: [{ variants, sku: "SYNTHETIC" }] };
    assert.equal((await handleFulfillmentRequest(request("suppliers/bp/mappings"), environment, async () => Response.json(mappings))).status, 503);
  }
});

function enrichedPicker(): PickerPage {
  const page = pickerPage([{ name: "Personalization", value: "" }]);
  page.orders[0].deliveryLocality = { city: "Boston", state: "MA", country: "US" };
  page.orders[0].items[0].details = { shippingMethod: "standard", shippingUpgrade: "express",
    thumbnail: { listingId: "9007199254742001", imageId: "9007199254742002", url: "https://i.etsystatic.com/fixture-picker/purchased-a.png" } };
  page.orders[1].deliveryLocality = { city: null, state: null, country: null };
  page.orders[1].items[0].details = { shippingMethod: null, shippingUpgrade: null, thumbnail: null };
  return page;
}
test("explicit picker enrichment retains optional details alongside variation warnings and recoverable revision changes", async () => {
  for (const suffix of ["&include=", "&include=all", "&include=picker_details&include=picker_details"]) {
    assert.equal((await handleFulfillmentRequest(request(pickerPath + suffix), environment, noUpstream)).status, 400);
  }
  const page = enrichedPicker(), path = `${pickerPath}&include=picker_details`;
  const response = await handleFulfillmentRequest(request(path), environment, async () => Response.json(page));
  assert.equal(response.status, 200);
  page.orders[0].items[0].variants = [];
  assert.deepEqual(await response.json(), { ...page, unavailableVariantItems: ["9007199254741093"] });
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  page.connectionRevision = 2;
  const changed = await handleFulfillmentRequest(request(path), environment, async () => Response.json(page));
  assert.equal(changed.status, 409); assert.equal((await changed.json()).code, "connection_changed");
});
test("picker enrichment never admits private fields, unsafe image URLs or malformed purchased identities", async () => {
  for (const mutate of [
    (page: PickerPage) => { Object.assign(page.orders[0].deliveryLocality!, { street: "synthetic-private" }); },
    (page: PickerPage) => { Object.assign(page.orders[0].items[0].details!, { recipientName: "synthetic-private" }); },
    (page: PickerPage) => { page.orders[0].items[0].details!.thumbnail!.imageId = "9223372036854775808"; },
    (page: PickerPage) => { Object.assign(page.orders[0].items[0].details!.thumbnail!, { listingId: 9007199254742001 }); },
    ...["http://i.etsystatic.com/a.png", "https://user:secret@i.etsystatic.com/a.png", "https://i.etsystatic.com/a.png#fragment"]
      .map(url => (page: PickerPage) => { page.orders[0].items[0].details!.thumbnail!.url = url; }),
  ]) {
    const page = enrichedPicker(); mutate(page);
    const response = await handleFulfillmentRequest(request(`${pickerPath}&include=picker_details`), environment, async () => Response.json(page));
    assert.equal(response.status, 503);
    assert.equal(Object.hasOwn(await response.json(), "orders"), false);
  }
});
