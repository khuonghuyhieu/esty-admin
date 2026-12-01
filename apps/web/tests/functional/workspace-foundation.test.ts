import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { handleTeamRequest } from "../../src/features/app-session/team-handlers.ts";
import { readSessionConfig } from "../../src/features/app-session/config.ts";
import { newContext, sealCookie } from "../../src/features/app-session/cookies.ts";
import type { AppMe } from "../../src/features/app-session/model.ts";
import type { Fetcher } from "../../src/features/app-session/transport.ts";

const environment = { APP_SESSION_MODE: "local", APP_ORIGIN: "http://127.0.0.1:51755", APP_API_ORIGIN: "http://127.0.0.1:51754",
  APP_AUTH_URL: "http://127.0.0.1:51752", APP_API_TECHNICAL_KEY: "synthetic007-api", APP_AUTH_API_KEY: "synthetic007-public",
  APP_SESSION_COOKIE_KEY: Buffer.alloc(32, 7).toString("base64url") };
const config = readSessionConfig(environment);
const userId = randomUUID(), workspaceId = randomUUID();
const member = { userId, displayName: "Current Name", role: "owner" as const, status: "active" as const, revision: 2 };
const owner: AppMe = { profile: { userId, displayName: member.displayName, revision: 2 }, email: "owner@example.test",
  workspace: { id: workspaceId, displayName: "Workspace", revision: 1 }, membership: member,
  capabilities: ["profile.read.self", "team.read", "team.account.create", "team.role.assign"] };
const password = "transient007-password-canary!";
function setup() {
  const context = newContext();
  const session = { generation: context.generation, accessToken: "synthetic007-access", refreshToken: "synthetic007-refresh", expiresAt: Date.now() + 300000 };
  const cookie = `${config.names.context}=${sealCookie(config, "context", context)}; ${config.names.session}=${sealCookie(config, "session", session)}`;
  const body = { email: "new@example.test", password, displayName: "  New Person  ", role: "member", idempotencyKey: randomUUID(), generation: context.generation };
  function request(input: object = body, overrides: Record<string, string> = {}, method = "POST", path = "/api/app/team/accounts") {
    return new Request(config.origin + path, { method, headers: { host: new URL(config.origin).host, origin: config.origin,
      "sec-fetch-site": "same-origin", "content-type": "application/json", "x-csrf-token": context.csrf, cookie, ...overrides },
      ...(method === "GET" ? {} : { body: JSON.stringify(input) }) });
  }
  return { context, body, request };
}
const noUpstream: Fetcher = async () => assert.fail("Rejected request reached upstream");

test("Team writes reject foreign origin, invalid CSRF, changed generation and unexpected fields before upstream", async () => {
  const f = setup();
  for (const [request, status] of [
    [f.request(f.body, { origin: "https://foreign.example.test" }), 403],
    [f.request(f.body, { "x-csrf-token": "bad" }), 403],
    [f.request({ ...f.body, generation: "other" }), 409],
    [f.request({ ...f.body, status: "active" }), 400],
    [f.request(f.body, { cookie: "" }), 401],
  ] as const) {
    const result = await handleTeamRequest("create", request, undefined, environment, noUpstream);
    assert.equal(result.status, status); assert.equal((await result.text()).includes(password), false);
    assert.deepEqual(result.headers.getSetCookie(), []);
  }
});

test("Team validates names and bounded identifiers before Auth or app admission", async () => {
  const f = setup();
  for (const displayName of ["", "  ", "a\n", "\ud800", "😀".repeat(101)]) {
    assert.equal((await handleTeamRequest("create", f.request({ ...f.body, displayName }), undefined, environment, noUpstream)).status, 400);
  }
  for (const delta of [{ email: "invalid" }, { password: "" }, { password: "a".repeat(4097) }, { role: "admin" }]) {
    assert.equal((await handleTeamRequest("create", f.request({ ...f.body, ...delta }), undefined, environment, noUpstream)).status, 400);
  }
});

test("Member creation and role writes are denied before forwarding sensitive inputs", async () => {
  const f = setup();
  let reads = 0;
  const transport: Fetcher = async url => {
    assert.equal(String(url), `${config.apiOrigin}/v1/app/me`); reads++;
    return Response.json({ ...owner, membership: { ...member, role: "member" }, capabilities: ["profile.read.self", "team.read"] });
  };
  const create = await handleTeamRequest("create", f.request(), undefined, environment, transport);
  const role = await handleTeamRequest("role", f.request({ role: "owner", revision: 2, generation: f.context.generation }, {}, "PATCH"), userId, environment, transport);
  assert.equal(create.status, 403); assert.equal(role.status, 403); assert.equal(reads, 2);
});

test("Create confirms canonical result without changing the actor cookie or exposing credentials", async () => {
  const f = setup();
  const transport: Fetcher = async (url, init) => {
    if (String(url).endsWith("/me")) return Response.json(owner);
    assert.equal(String(url), `${config.apiOrigin}/v1/app/team/accounts`);
    const body = JSON.parse(String(init?.body));
    assert.equal(body.displayName, "New Person"); assert.equal(body.password, password);
    assert.equal(Object.hasOwn(body, "generation"), false);
    return Response.json({ idempotencyKey: f.body.idempotencyKey, outcome: "complete", member });
  };
  const result = await handleTeamRequest("create", f.request(), undefined, environment, transport);
  assert.equal(result.status, 200); assert.equal((await result.json()).member.displayName, "Current Name");
  assert.deepEqual(result.headers.getSetCookie(), []); assert.match(result.headers.get("cache-control")!, /no-store/);
});

test("Reconciliation is password-free and preserves incomplete/unknown distinctions", async () => {
  for (const outcome of ["incomplete", "unknown"]) {
    const f = setup();
    const result = await handleTeamRequest("reconcile", f.request({ idempotencyKey: f.body.idempotencyKey, generation: f.context.generation }), undefined, environment,
      async (url, init) => {
        if (String(url).endsWith("/me")) return Response.json(owner);
        assert.deepEqual(JSON.parse(String(init?.body)), { idempotencyKey: f.body.idempotencyKey });
        return Response.json({ idempotencyKey: f.body.idempotencyKey, outcome, member: null });
      });
    assert.equal(result.status, 200); assert.equal((await result.json()).outcome, outcome);
    assert.equal((await handleTeamRequest("reconcile", f.request({ ...f.body }), undefined, environment, noUpstream)).status, 400);
  }
});

test("Provider bodies and malformed success cannot leak a password through Team responses", async () => {
  for (const response of [Response.json({ password, error: password }, { status: 500 }),
    Response.json({ idempotencyKey: randomUUID(), outcome: "complete", member, password })]) {
    const f = setup();
    const result = await handleTeamRequest("create", f.request(), undefined, environment,
      async url => String(url).endsWith("/me") ? Response.json(owner) : response);
    assert.equal(result.status, 503); assert.equal((await result.text()).includes(password), false);
  }
});

test("Role revision and last-owner conflicts retain canonical safe errors for reload", async () => {
  for (const code of ["revision_conflict", "last_owner"]) {
    const f = setup();
    const result = await handleTeamRequest("role", f.request({ role: "member", revision: 2, generation: f.context.generation }, {}, "PATCH"), userId, environment,
      async url => String(url).endsWith("/me") ? Response.json(owner) : Response.json({ code, requestId: randomUUID() }, { status: 409 }));
    assert.equal(result.status, 409); assert.equal((await result.json()).code, code); assert.deepEqual(result.headers.getSetCookie(), []);
  }
});

test("Roster preserves Member read access and refuses unbounded or injected pagination", async () => {
  const f = setup();
  for (const query of ["?limit=101", "?limit=2&limit=3", "?cursor=../../me", "?password=canary"]) {
    assert.equal((await handleTeamRequest("roster", f.request({}, {}, "GET", `/api/app/team${query}`), undefined, environment, noUpstream)).status, 400);
  }
  const result = await handleTeamRequest("roster", f.request({}, {}, "GET", "/api/app/team?limit=1"), undefined, environment,
    async url => String(url).endsWith("/me") ? Response.json({ ...owner, membership: { ...member, role: "member" }, capabilities: ["team.read"] })
      : Response.json({ items: [member], nextCursor: userId }));
  assert.equal(result.status, 200); assert.deepEqual(await result.json(), { items: [member], nextCursor: userId });
});
