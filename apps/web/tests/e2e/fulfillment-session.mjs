import { createServer } from "node:http";
import { createConnection } from "node:net";
import { mkdtemp, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

if (process.env.APP_SESSION_E2E_PROFILE !== "012" || !/^[a-f0-9]{32}$/.test(process.env.APP_SESSION_E2E_RUN_ID ?? "")) throw new Error("Explicit synthetic012 run required");
await new Promise((resolve, reject) => {
  const socket = createConnection({ host: "127.0.0.1", port: 4322 });
  socket.once("connect", () => { socket.destroy(); reject(new Error("Allocated fixture port4322 already in use")); });
  socket.once("error", error => error.code === "ECONNREFUSED" ? resolve() : reject(error));
});
const directory = await mkdtemp(join(tmpdir(), "bp-fe-session-"));
await chmod(directory, 0o700);
const nonce = process.env.APP_SESSION_E2E_RUN_ID;
const userId = "12121212-1212-4212-8212-121212121212";
const me = { profile: { userId, displayName: "Synthetic Owner", revision: 1 }, email: "owner@example.test",
  workspace: { id: "12121212-0000-4000-8000-000000000001", displayName: "Print studio fixture", revision: 1 },
  membership: { userId, displayName: "Synthetic Owner", role: "owner", status: "active", revision: 1 },
  capabilities: ["profile.read.self", "profile.update.self", "workspace.read", "workspace.update", "etsy.connection.read", "etsy.connection.manage"] };
const fixture = { version: 1, purpose: "012-fulfillment-ui", profile: "012", nonce,
  webEnv: { APP_SESSION_MODE: "local", APP_ORIGIN: "http://127.0.0.1:3212", APP_API_ORIGIN: "http://127.0.0.1:4322", APP_AUTH_URL: "http://127.0.0.1:4322",
    APP_API_TECHNICAL_KEY: `synthetic-technical-${nonce}`, APP_AUTH_API_KEY: `synthetic-auth-${nonce}`, APP_SESSION_COOKIE_KEY: randomBytes(32).toString("base64url") },
  accessToken: `synthetic-access-${nonce}`, refreshToken: `synthetic-refresh-${nonce}`, me };
await writeFile(join(directory, "fixture.json"), JSON.stringify(fixture), { flag: "wx", mode: 0o600 });
const server = createServer((request, response) => {
  response.setHeader("cache-control", "private, no-store");
  response.setHeader("content-type", "application/json");
  if (request.url === "/v1/app/me" && request.method === "GET"
    && request.headers.authorization === `Bearer ${fixture.webEnv.APP_API_TECHNICAL_KEY}`
    && [fixture.accessToken, `${fixture.accessToken}-member`].includes(request.headers["x-app-access-token"])) {
    response.end(JSON.stringify(request.headers["x-app-access-token"] === fixture.accessToken ? me : {
      ...me, membership: { ...me.membership, role: "member" }, capabilities: ["profile.read.self", "workspace.read"],
    }));
  } else { response.statusCode = 403; response.end(JSON.stringify({ code: "forbidden", requestId: "12121212-0000-4000-8000-000000000002" })); }
});
server.listen(4322, "127.0.0.1", () => console.log(JSON.stringify({ ready: true, fixture: join(directory, "fixture.json"), port: 4322, network: "loopback-only synthetic session" })));
for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => { server.closeAllConnections(); server.close(() => process.exit(0)); });
