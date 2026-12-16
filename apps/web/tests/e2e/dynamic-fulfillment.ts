// Run with Node 24 after the production Next build. No browser intercepts or live services.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readSessionConfig } from "../../src/features/app-session/config.ts";
import { newContext, sealCookie } from "../../src/features/app-session/cookies.ts";
import { dynamicClient } from "../../src/features/fulfillment/dynamic-client.ts";

const id = "12121212-1212-4212-8212-121212121212";
const bytes = Buffer.from("SKU\r\nA\r\n");
const sha256 = createHash("sha256").update(bytes).digest("hex");
async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return address.port;
}

test("client → production Next → synthetic Nest: authenticated key, reconciliation and verified original", { timeout: 30000 }, async t => {
  const calls: string[] = [];
  const cursor = Buffer.from(`${id}:${sha256}`).toString("base64url");
  const supplier = { id, code: "ART", name: "Studio", active: true, revision: 1, builtinBp: false,
    assignment: { enabled: true, revision: 1 }, templates: [] };
  const definition = { language: 1 as const, format: "csv" as const, headerRow: 1, dataStart: 2, dataEnd: 3,
    excludeRows: [], omissions: [], lookups: {}, columns: [{ position: 1, label: "SKU", map: { op: "source" as const, field: "sku" as const } }] };
  const create = { expectedRevision: 0, baseVersionId: null, definition };
  const templateId = "23232323-2323-4323-8323-232323232323";
  const published = { versionId: id, digest: sha256, revision: 1 };
  const api = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push(`${req.method} ${req.url}`);
    if (req.headers.cookie || req.headers.authorization !== "Bearer synthetic-technical" || req.headers["x-app-access-token"] !== "synthetic-caller") {
      res.writeHead(403).end(); return;
    }
    const base = "/v1/app/fulfillment/";
    if (req.url === `${base}outputs/${id}/file`) {
      res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="ART-${id}.csv"`, "content-length": bytes.length, "x-content-sha256": sha256 }).end(bytes);
      return;
    }
    if (req.method === "POST" && req.url === `${base}templates/example` && Buffer.concat(chunks).toString() === JSON.stringify({ definition })) {
      res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="sample.csv"', "content-length": bytes.length, "x-content-sha256": sha256 }).end(bytes);
      return;
    }
    res.setHeader("content-type", "application/json");
    if (req.method === "PUT" && req.url === `${base}directory/${id}/templates/${templateId}/version` && Buffer.concat(chunks).toString() === JSON.stringify(create)) {
      res.end(JSON.stringify(published)); return;
    }
    if (req.url === `${base}directory?shopId=71&limit=1&view=management`) {
      res.end(JSON.stringify({ suppliers: [supplier], nextCursor: cursor })); return;
    }
    if (req.url === `${base}directory?shopId=71&cursor=${cursor}&limit=1&view=management`) {
      res.end(JSON.stringify({ suppliers: [{ ...supplier, id: "23232323-2323-4323-8323-232323232323", code: "INK" }], nextCursor: null })); return;
    }
    if (req.url === `${base}directory?shopId=71&cursor=${cursor}&limit=1`) {
      res.writeHead(400).end(JSON.stringify({ code: "invalid_request", requestId: id })); return;
    }
    if (req.url === `${base}operation-keys` && Buffer.concat(chunks).toString() === '{"shopId":"71"}') res.end(JSON.stringify({ operationId: id }));
    else if (req.url === `${base}operations/${id}`) res.end(JSON.stringify({ operationId: id, state: "issued" }));
    else if (req.url === `${base}operations/${id}/close-unseen`) res.end(JSON.stringify({ operationId: id, state: "closed" }));
    else res.writeHead(404).end();
  });
  const apiPort = await listen(api);
  t.after(() => { api.closeAllConnections(); api.close(); });
  const port = 34930;
  const origin = `http://127.0.0.1:${port}`;
  const env = { APP_SESSION_MODE: "local", APP_ORIGIN: origin, APP_API_ORIGIN: `http://127.0.0.1:${apiPort}`, APP_AUTH_URL: `http://127.0.0.1:${apiPort}`, APP_API_TECHNICAL_KEY: "synthetic-technical", APP_AUTH_API_KEY: "synthetic-auth", APP_SESSION_COOKIE_KEY: Buffer.alloc(32, 12).toString("base64url") };
  const config = readSessionConfig(env), context = newContext();
  const cookie = `${config.names.context}=${sealCookie(config, "context", context)}; ${config.names.session}=${sealCookie(config, "session", { generation: context.generation, accessToken: "synthetic-caller", refreshToken: "never-forward", expiresAt: Math.floor(Date.now() / 1000) + 3600 })}`;
  const next = spawn(process.execPath, [createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)], {
    env: { ...env, PATH: process.env.PATH, NODE_ENV: "production", SITE_MODE: "draft", NEXT_TELEMETRY_DISABLED: "1" }, stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => { next.kill(); });
  const ready = Promise.withResolvers<void>();
  next.once("exit", () => ready.reject(new Error("Next exited before readiness")));
  next.stdout.on("data", chunk => { if (/ready in/i.test(String(chunk))) ready.resolve(); });
  await ready.promise;
  const transport = globalThis.fetch;
  const headers = { cookie, origin, "sec-fetch-site": "same-origin" };
  t.mock.method(globalThis, "fetch", (path: string, init: RequestInit) => transport(origin + path, { ...init, headers: { ...headers, ...Object.fromEntries(new Headers(init.headers)) } }));
  const client = dynamicClient(context.generation, t.signal);
  const first = await client.directory("71", undefined, 1, "management");
  assert.equal(first.nextCursor, cursor);
  const second = await client.directory("71", first.nextCursor, 1, "management");
  assert.equal(second.suppliers[0].code, "INK");
  assert.equal(second.nextCursor, null);
  await assert.rejects(client.directory("71", cursor, 1), { code: "invalid_request" });
  await assert.rejects(client.directory("71", id, 1), { code: "invalid_request" });
  const example = await client.downloadExample({ definition });
  assert.equal(example.filename, "sample.csv");
  assert.equal("receipt" in example, false);
  assert.equal(await example.blob.text(), bytes.toString());
  assert.deepEqual(await client.saveVersion(id, templateId, create), published);
  const { operationId } = await client.issueKey("71");
  assert.equal(operationId, id);
  assert.deepEqual(await client.operation(id), { operationId, state: "issued" });
  assert.deepEqual(await client.closeUnseen(id, "71"), { operationId, state: "closed" });
  const file = await client.file(id, sha256);
  assert.equal(await file.blob.text(), bytes.toString());
  await assert.rejects(client.file(id, "0".repeat(64)), { code: "upstream_unavailable" });
  await assert.rejects(dynamicClient("old", t.signal).issueKey("71"), { code: "session_changed" });
  const denied = await transport(`${origin}/api/app/fulfillment/operation-keys`, { method: "DELETE", headers });
  assert.equal(denied.status, 405);
  assert.equal(denied.headers.get("allow"), "POST");
  assert.equal(calls.length, 10);
});
