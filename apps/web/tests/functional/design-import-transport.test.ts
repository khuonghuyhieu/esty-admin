import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server.js";
import { readSessionConfig } from "../../src/features/app-session/config.ts";
import { newContext, sealCookie } from "../../src/features/app-session/cookies.ts";
import { dynamicClient } from "../../src/features/fulfillment/dynamic-client.ts";
import { handleFulfillmentRequest } from "../../src/features/fulfillment/handlers.ts";

const env = { APP_SESSION_MODE: "local", APP_ORIGIN: "http://127.0.0.1:3212", APP_API_ORIGIN: "http://127.0.0.1:4322", APP_AUTH_URL: "http://127.0.0.1:4323", APP_API_TECHNICAL_KEY: "synthetic-technical", APP_AUTH_API_KEY: "synthetic-auth", APP_SESSION_COOKIE_KEY: Buffer.alloc(32, 12).toString("base64url") };
const config = readSessionConfig(env), auth = newContext();
const session = sealCookie(config, "session", { generation: auth.generation, accessToken: "synthetic-caller", refreshToken: "synthetic-refresh", expiresAt: Math.floor(Date.now() / 1000) + 3600 });
const cookie = `${config.names.context}=${sealCookie(config, "context", auth)}; ${config.names.session}=${session}`;
const path = "/api/app/fulfillment/design-catalogs/import";
const row = { row: 2, catalog: "Prints", code: " 001 ", designUrl: "https://example.org/a", extraUrls: [{ name: "Back", url: "https://example.org/b" }] };
const preview = { mode: "preview", rows: [row] } as const;
const apply = { mode: "apply" as const, rows: [row], expectedRevision: 7 };
const plan = { revision: 7, applied: false, catalogsCreated: 1, created: 1, updated: 0, unchanged: 0, issues: [] };
const saved = { ...plan, applied: true, revision: 8 };
function request(body: object, extra = {}, method = "POST", query = "") {
  return new NextRequest(config.origin + path + query, { method, headers: { host: "127.0.0.1:3212", origin: config.origin, "sec-fetch-site": "same-origin", cookie,
    "content-type": "application/json", "x-session-generation": auth.generation, "x-csrf-token": auth.csrf, ...extra },
    body: JSON.stringify({ generation: auth.generation, ...body }) });
}

test("preview and apply send the locked session generation and literal SKU; stale context stops the POST", async t => {
  const client = dynamicClient(auth.generation, t.signal);
  let context = auth, response = Response.json(plan);
  const bodies: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    assert.equal((await navigator.locks.query()).held?.[0].name, "lovora-app-session");
    if (input === "/api/auth/context") return Response.json(context);
    assert.equal(input, path);
    assert.equal(init.method, "POST");
    const headers = new Headers(init.headers);
    assert.equal(headers.get("x-session-generation"), auth.generation);
    assert.equal(headers.get("x-csrf-token"), auth.csrf);
    bodies.push(JSON.parse(String(init.body)));
    return response;
  });
  assert.deepEqual(await client.importDesigns({ mode: "preview", rows: [row] }), plan);
  response = Response.json(saved);
  assert.deepEqual(await client.importDesigns(apply), saved);
  response = Response.json({ code: "revision_conflict", requestId: "12121212-1212-4212-8212-121212121212" }, { status: 409 });
  await assert.rejects(client.importDesigns(apply), { code: "revision_conflict" });
  context = newContext();
  await assert.rejects(client.importDesigns(apply), { code: "session_changed" });
  assert.deepEqual(bodies, [preview, apply, apply].map(body => ({ ...body, generation: auth.generation })));
});

test("proxy rejects invalid sessions, routes, modes, row identities and limits before forwarding", async t => {
  const rows = Array.from({ length: 500 }, (_, i) => ({ ...row, row: i + 2, code: String(i) }));
  const huge = rows.map(r => ({ ...r, code: "é".repeat(600) + r.code }));
  await assert.rejects(dynamicClient(auth.generation, t.signal).importDesigns({ mode: "preview", rows: huge }), { code: "too_large" });
  let calls = 0;
  const reject = async (input: Request, status: number) => {
    const result = await handleFulfillmentRequest(input, env, async () => { calls++; return Response.json(plan); });
    assert.equal(result.status, status);
    if (status === 405) assert.equal(result.headers.get("allow"), "POST");
  };
  await reject(request(preview, {}, "PUT"), 405);
  await reject(request(preview, {}, "POST", "?limit=1"), 400);
  await reject(request(preview, { cookie: "" }), 401);
  await reject(request(preview, { "x-csrf-token": "" }), 403);
  await reject(request(preview, { "x-session-generation": newContext().generation }), 409);
  await reject(request({ ...preview, generation: newContext().generation }), 409);
  await reject(request({ ...preview, rows: huge }), 413);
  for (const patch of [{ mode: "apply" }, { expectedRevision: 0 }, { mode: "apply", expectedRevision: -1 }, { workspaceId: "other" },
    { rows: [] }, { rows: [row, row] }, { rows: [...rows, { ...row, row: 5001 }] }]) await reject(request({ ...preview, ...patch }), 400);
  for (const patch of [{ row: 1 }, { row: 5002 }, { catalog: " Print" }, { catalog: "a".repeat(121) }, { code: "" }, { code: "x".repeat(2049) },
    { name: null }, { archived: false }, { designUrl: "http://example.org" }, { mockupUrl: "https://user@example.org" }, { extraUrls: [...row.extraUrls, ...row.extraUrls] }])
    await reject(request({ ...preview, rows: [{ ...row, ...patch }] }), 400);
  assert.equal(calls, 0);
  const response = await handleFulfillmentRequest(request({ ...preview, rows }), env, async (url, init) => {
    assert.equal(String(url), `${config.apiOrigin}/v1/app/fulfillment/design-catalogs/import`);
    assert.deepEqual(JSON.parse(String(init?.body)), { mode: "preview", rows });
    return Response.json({ ...plan, created: 500 });
  });
  assert.equal(response.status, 200);
});

test("proxy binds issue identities, totals, apply state and revision to the submitted rows", async () => {
  const forward = (body: object, result: object, status = 200) => handleFulfillmentRequest(request(body), env, async () => Response.json(result, { status }));
  const noop = { ...plan, applied: true, catalogsCreated: 0, created: 0, unchanged: 1 };
  assert.deepEqual(await (await forward(apply, noop)).json(), noop);
  const duplicates = { ...apply, rows: [{ ...row, row: 5001 }, row] };
  const issues = duplicates.rows.map(({ row }) => ({ row, code: "duplicate_code" }));
  const blocked = { ...noop, applied: false, unchanged: 0, issues };
  assert.deepEqual(await (await forward(duplicates, blocked)).json(), blocked);
  for (const bad of [issues.toReversed(), [issues[0], issues[0]], [issues[0], { row: 3, code: "archived" }]])
    assert.equal((await forward(duplicates, { ...blocked, issues: bad })).status, 503);
  for (const bad of [{ applied: true }, { revision: 8 }, { issues: [{ row: 2, code: "unknown" }, issues[0]] }])
    assert.equal((await forward(duplicates, { ...blocked, ...bad })).status, 503);
  for (const bad of [plan, { ...saved, revision: 7 }, { ...noop, revision: 8 }, { ...saved, created: 2 }, { ...saved, catalogsCreated: 2 }, { ...saved, private: true }])
    assert.equal((await forward(apply, bad)).status, 503);
  assert.equal((await forward(preview, saved)).status, 503);
  assert.equal((await forward(preview, plan, 202)).status, 503);
  assert.equal((await forward({ ...preview, rows: [{ row: 2, catalog: "Prints", code: "001" }] }, plan)).status, 503);
});
