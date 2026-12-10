import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server.js";
import { readSessionConfig } from "../../src/features/app-session/config.ts";
import { newContext, sealCookie } from "../../src/features/app-session/cookies.ts";
import { handleFulfillmentRequest } from "../../src/features/fulfillment/handlers.ts";

const environment = { APP_SESSION_MODE: "local", APP_ORIGIN: "http://127.0.0.1:3212", APP_API_ORIGIN: "http://127.0.0.1:4322", APP_AUTH_URL: "http://127.0.0.1:4323", APP_API_TECHNICAL_KEY: "synthetic-technical", APP_AUTH_API_KEY: "synthetic-auth", APP_SESSION_COOKIE_KEY: Buffer.alloc(32, 12).toString("base64url") };
const config = readSessionConfig(environment), context = newContext();
const id = "12121212-1212-4212-8212-121212121212";
const cookie = `${config.names.context}=${sealCookie(config, "context", context)}; ${config.names.session}=${sealCookie(config, "session", { generation: context.generation, accessToken: "synthetic-caller", refreshToken: "never-forward-refresh", expiresAt: Math.floor(Date.now() / 1000) + 3600 })}`;
function request(path: string, method = "GET", body?: Record<string, unknown>, headers: Record<string, string> = {}, signal?: AbortSignal) {
  return new NextRequest(`${config.origin}/api/app/fulfillment/${path}`, { method, signal, headers: { host: "127.0.0.1:3212", origin: config.origin, "sec-fetch-site": "same-origin", "x-session-generation": context.generation, "x-csrf-token": context.csrf, "content-type": "application/json", cookie, ...headers }, ...(body ? { body: JSON.stringify({ generation: context.generation, ...body }) } : {}) });
}
const noUpstream = async (): Promise<Response> => assert.fail("Denied request reached upstream");
const assignment = { supplier: "bp", enabled: true, shopId: "8", revision: 1 };
const assignmentInput = { shopId: "8", enabled: true, expectedRevision: 0 };

test("fulfillment rejects missing session, cross-origin, CSRF and generation before any upstream effect", async () => {
  for (const [headers, status] of [[{ cookie: "" }, 401], [{ origin: "https://evil.test" }, 403], [{ host: "evil.test" }, 403], [{ "sec-fetch-site": "cross-site" }, 403], [{ "x-csrf-token": "wrong" }, 403], [{ "x-session-generation": "old" }, 409]] as [Record<string, string>, number][]) {
    const result = await handleFulfillmentRequest(request("suppliers/bp/assignment", "PUT", assignmentInput, headers), environment, noUpstream);
    assert.equal(result.status, status); assert.equal(result.headers.get("cache-control"), "private, no-store");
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
