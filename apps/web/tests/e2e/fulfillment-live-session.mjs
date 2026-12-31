// Test-only process: actual canonical Nest and PostgreSQL; only Etsy/Auth are synthetic.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { chmod, lstat, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as netServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const nonce = process.env.APP_SESSION_E2E_RUN_ID ?? "", build = process.env.F012_API_BUILD ?? "";
assert.equal(process.version, "v24.22.1");
assert.equal(process.env.APP_SESSION_E2E_PROFILE, "012-live");
assert.match(nonce, /^[a-f0-9]{32}$/);
assert.match(build, /\/esty-fe012-live-[^/]+\/repo\/apps\/api\/build$/);
assert.equal(await realpath(build), build);
assert.ok(process.env.DOCKER_HOST?.startsWith("unix://"));
assert.ok(process.env.DOCKER_CONFIG);
const webPort = Number(process.env.F012_WEB_PORT);
assert.ok(Number.isInteger(webPort) && webPort > 1024 && webPort < 65536 && ![3000,3100,3212,4312,4317,4322,54322,55432,55433,55440,55441,55442,55443,55444,55540,55541,55542,55543,55544,55644].includes(webPort));
const probe = netServer(); probe.listen(webPort, "127.0.0.1"); await once(probe, "listening"); probe.close(); await once(probe, "close");
const sourceManifest = JSON.parse(await readFile(resolve(build, "../../../../f012-source-manifest.json"), "utf8"));
assert.equal(sourceManifest.nonce, nonce);
for (const input of sourceManifest.inputs) {
  assert.ok(!input.path.includes("..") && input.path.startsWith("apps/api/"));
  assert.equal(createHash("sha256").update(await readFile(resolve(build, "../../..", input.path))).digest("hex"), input.sha256);
}
const load = relative => import(pathToFileURL(join(build, relative)).href);
const { etsyFixture, readOwnedEtsyFixture } = await load("tests/etsy-fixture.js");
const { parseEtsyConfig } = await load("src/config/config.js");
const { EtsyCredentials } = await load("src/etsy/credentials.js");
const { bpReceipt, bpRules, bpArtwork } = await load("tests/fulfillment-fixture.js");
const directory = await realpath(await mkdtemp(join(tmpdir(), "esty-etsy-local-")));
await chmod(directory, 0o700);
// Keep the owned Unix socket below Darwin's sockaddr_un path limit.
const handoff = await realpath(await mkdtemp("/tmp/bp-fe-live-"));
await chmod(handoff, 0o700);
const docker = (args, options = {}) => execFileSync("docker", args, { encoding: "utf8", timeout: 15000, ...options });
const name = `esty-etsy-${randomBytes(8).toString("hex")}`, password = randomBytes(24).toString("hex");
const after = [];
let container, control, cleaned = false;
async function cleanup() {
  if (cleaned) return; cleaned = true;
  if (control?.listening) { const closed = once(control, "close"); control.closeAllConnections(); control.close(); await closed; }
  for (const close of after.reverse()) await close();
  if (container) {
    assert.equal(docker(["inspect", "--format", '{{index .Config.Labels "esty.etsy.owner"}}', container]).trim(), name);
    docker(["rm", "--force", container]);
  }
  await rm(directory, { recursive: true }); await rm(handoff, { recursive: true });
  console.log(JSON.stringify({ cleanup: "complete", ownedContainerRemoved: true, sharedServicesUntouched: true }));
}
try {
  assert.equal(docker(["ps", "-a", "--filter", `name=^/${name}$`, "--format", "{{.ID}}" ]).trim(), "");
  container = docker(["run", "--detach", "--pull=never", "--name", name, "--label", `esty.etsy.owner=${name}`,
    "--publish", "127.0.0.1::5432", "--tmpfs", "/var/lib/postgresql/data:rw,noexec,nosuid,size=256m",
    "--env", "POSTGRES_PASSWORD", "--env", "POSTGRES_DB=etsy_fixture", "postgres:17-alpine"], { env: { ...process.env, POSTGRES_PASSWORD: password }, timeout: 30000 }).trim();
  assert.match(container, /^[a-f0-9]{64}$/);
  const binding = /^127\.0\.0\.1:(\d+)$/.exec(docker(["port", container, "5432/tcp"]).trim()); assert.ok(binding);
  await writeFile(join(directory, "fixture.json"), JSON.stringify({ name, id: container, port: Number(binding[1]), password }), { mode: 0o600, flag: "wx" });
  process.env.ETSY_TEST_FIXTURE_DIRECTORY = directory;
  await readOwnedEtsyFixture();
  docker(["exec", container, "sh", "-c", "for i in 1 2 3 4 5; do pg_isready -U postgres -d etsy_fixture >/dev/null && exit 0; sleep 1; done; exit 1"], { stdio: "ignore" });
  const config = parseEtsyConfig({ ETSY_ENABLED: "true", APP_FOUNDATION_ENABLED: "true", ETSY_CLIENT_ID: "synthetic_bp_fe012",
    ETSY_SHARED_SECRET: randomBytes(24).toString("hex"), ETSY_CALLBACK_URL: "https://api.fizzyglobalco.com/integrations/etsy/callback",
    ETSY_RETURN_ORIGIN: "https://website.example", ETSY_INVITATION_ORIGIN: "https://invite.example", ETSY_INVITATION_TTL_SECONDS: "600",
    ETSY_RETENTION_SECONDS: "900", ETSY_TOKEN_ACTIVE_KEY_ID: "test", ETSY_TOKEN_KEYRING: JSON.stringify({ test: randomBytes(32).toString("base64url") }) });
  const f = await etsyFixture({ after(fn) { after.push(fn); } }, config);
  // A separate synthetic Owner preserves the real last-owner constraint during demotion tests.
  const backupOwner = randomUUID();
  await f.admin.query("INSERT INTO app_private.profiles(user_id,display_name) VALUES($1,'Synthetic backup Owner')", [backupOwner]);
  await f.admin.query("INSERT INTO app_private.memberships(workspace_id,user_id,role_code,status) VALUES($1,$2,'owner','active')", [f.workspace, backupOwner]);
  const connection = randomUUID();
  const tokens = { accessToken: "7.synthetic", refreshToken: "synthetic-refresh", tokenType: "Bearer", scope: "shops_r listings_r transactions_r", expiresAt: Date.now() + 3600000 };
  const envelope = new EtsyCredentials(config).seal(JSON.stringify(tokens), `${f.workspace}/${connection}/1/credential`);
  await f.admin.query("INSERT INTO app_private.etsy_connections(id,workspace_id,app_ref,intended_shop_id,etsy_user_id,shop_id,state,revision,next_version,active_version) VALUES($1,$2,$3,8,7,8,'active',1,2,1)", [connection, f.workspace, config.clientId]);
  await f.admin.query("INSERT INTO app_private.etsy_credentials(workspace_id,connection_id,version,state,envelope,expires_at,refresh_expires_at) VALUES($1,$2,1,'active',$3,clock_timestamp()+interval '1 hour',clock_timestamp()+interval '1 day')", [f.workspace, connection, envelope]);
  const initialReceipts = () => Array.from({ length: 10 }, (_, i) => ({ ...bpReceipt(i), create_timestamp: 1700000100 - i }));
  let receipts = initialReceipts();
  let mode = "normal", reads = 0, receiptPages = 0, receiptDetails = 0, imageBatches = 0, imageMode = "normal";
  let batchListingIds = [], receiptQueries = [];
  f.state.handler = async (request, response) => {
    const url = new URL(request.url, "https://api.etsy.com");
    if (mode === "offline") { reads++; response.statusCode = 503; response.end("{}"); return true; }
    if (url.pathname === "/v3/application/shops/8/receipts") {
      reads++; receiptPages++; receiptQueries.push(Object.fromEntries(url.searchParams));
      const offset = Number(url.searchParams.get("offset")), limit = Number(url.searchParams.get("limit"));
      const newest = url.searchParams.get("sort_on") === "created";
      assert.equal(url.searchParams.get("sort_on"), newest ? "created" : "receipt_id");
      assert.equal(url.searchParams.get("sort_order"), newest ? "desc" : "asc");
      assert.deepEqual([...url.searchParams.keys()].sort(), ["limit", "max_created", "offset", "sort_on", "sort_order"]);
      const eligible = receipts.filter(row => row.create_timestamp <= Number(url.searchParams.get("max_created")));
      eligible.sort(newest ? (a, b) => b.create_timestamp - a.create_timestamp
        : (a, b) => BigInt(a.receipt_id) < BigInt(b.receipt_id) ? -1 : 1);
      response.end(JSON.stringify({ count: eligible.length, results: eligible.slice(offset, offset + limit) })); return true;
    }
    if (url.pathname === "/v3/application/listings/batch") {
      reads++; imageBatches++; batchListingIds = url.searchParams.get("listing_ids").split(",");
      assert.deepEqual(batchListingIds, ["9007199254742001"]); assert.equal(url.searchParams.get("includes"), "Images");
      if (imageMode === "failed") { response.statusCode = 503; response.end("{}"); return true; }
      const ids = imageMode === "partial" ? ["9007199254742002"] : ["9007199254742002", "9007199254742003"];
      response.end(JSON.stringify({ results: [{ listing_id: "9007199254742001", images: ids.map((listing_image_id, index) => ({
        listing_id: "9007199254742001", listing_image_id,
        url_170x135: `https://i.etsystatic.com/fixture-picker/purchased-${index ? "b" : "a"}.png`,
      })) }] })); return true;
    }
    const match = /^\/v3\/application\/shops\/8\/receipts\/(\d+)$/.exec(url.pathname);
    if (match) {
      reads++; receiptDetails++;
      if (mode === "unavailable") { response.statusCode = 503; response.end("{}"); return true; }
      const value = structuredClone(receipts.find(row => row.receipt_id === match[1]));
      if (!value) { response.statusCode = 404; response.end("{}"); return true; }
      if (mode === "changed") value.transactions[0].title = "Changed synthetic source";
      response.end(JSON.stringify(value)); return true;
    }
    if (url.pathname === "/v3/application/listings/9007199254742001/images/9007199254742002") {
      reads++; response.end(JSON.stringify({ listing_id: "9007199254742001", listing_image_id: "9007199254742002", url_fullxfull: "https://assets.example.invalid/purchased.png" })); return true;
    }
    if (url.pathname === "/v3/application/listings/9007199254742001/images/9007199254742003") {
      reads++; response.end(JSON.stringify({ listing_id: "9007199254742001", listing_image_id: "9007199254742003", url_fullxfull: "https://assets.example.invalid/purchased-b.png" })); return true;
    }
    return false;
  };
  async function api(path, method, body) {
    const response = await fetch(`${f.origin}/v1/app/fulfillment/${path}`, { method, headers: { authorization: `Bearer ${f.technical}`, "x-app-access-token": f.tokens.owner, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    assert.equal(response.status, 200); return response.json();
  }
  const socketPath = join(handoff, "control.sock");
  control = createServer((request, response) => {
    void (async () => {
      assert.equal(request.method, "POST"); assert.equal(request.url, "/");
      const chunks = []; let size = 0;
      for await (const chunk of request) { size += chunk.length; assert.ok(size <= 4096); chunks.push(chunk); }
      const input = JSON.parse(Buffer.concat(chunks).toString()); assert.equal(input.nonce, nonce);
      await readOwnedEtsyFixture();
      let result;
      if (input.operation === "reset") {
        // Published claims and batches are immutable. Reset only in the owned, single-workspace fixture.
        const client = f.admin;
        assert.match(f.database.database, /^etsy_[0-9a-f]{32}$/);
        try {
          await client.query("BEGIN");
          await client.query("LOCK TABLE app_private.workspaces IN SHARE MODE");
          await client.query("LOCK TABLE ONLY app_private.bp_export_memberships, ONLY app_private.bp_batches IN ACCESS EXCLUSIVE MODE");
          const scope = await client.query("SELECT id FROM app_private.workspaces WHERE current_database() = $1", [f.database.database]);
          assert.deepEqual(scope.rows, [{ id: f.workspace }]);
          const foreign = await client.query(`SELECT 1 FROM app_private.bp_batches WHERE workspace_id IS DISTINCT FROM $1
            UNION ALL SELECT 1 FROM app_private.bp_export_memberships WHERE workspace_id IS DISTINCT FROM $1 LIMIT 1`, [f.workspace]);
          assert.equal(foreign.rowCount, 0);
          await client.query("TRUNCATE ONLY app_private.bp_export_memberships, ONLY app_private.bp_batches RESTRICT");
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        }
        for (const table of ["bp_drafts", "bp_catalog_imports", "bp_catalog", "bp_artwork", "bp_rules", "bp_assignments"]) await f.admin.query(`DELETE FROM app_private.${table} WHERE workspace_id=$1`, [f.workspace]);
        await f.admin.query("UPDATE app_private.memberships SET role_code='owner',revision=revision+1 WHERE workspace_id=$1 AND user_id=$2", [f.workspace, f.owner]);
        await f.admin.query("DELETE FROM app_private.etsy_cooldowns WHERE app_ref=$1", [config.clientId]);
        receipts = initialReceipts(); mode = "normal"; reads = 0;
        receiptPages = 0; receiptDetails = 0; imageBatches = 0; imageMode = "normal"; batchListingIds = []; receiptQueries = [];
        if (input.configured === true) {
          let revision = (await api("suppliers/bp/assignment", "PUT", { shopId: "8", enabled: true, expectedRevision: 0 })).revision;
          revision = (await api("suppliers/bp/mappings", "PUT", { expectedRevision: revision, rules: bpRules })).revision;
          await api("suppliers/bp/artwork", "PUT", { expectedRevision: revision, entries: bpArtwork });
        }
        result = { reset: true };
      } else if (input.operation === "configuration-change") {
        const assignment = await api("suppliers/bp/assignment", "GET");
        result = await api("suppliers/bp/artwork", "PUT", { expectedRevision: assignment.revision, entries: bpArtwork.map(entry => ({ ...entry, url: "https://assets.example.invalid/updated-front.png" })) });
      } else if (input.operation === "newest-receipts") {
        receipts[8].create_timestamp = receipts[9].create_timestamp = Math.floor(Date.now() / 1000) - 1;
        result = { todayCreatedAt: String(receipts[8].create_timestamp) };
      } else if (input.operation === "insert-new-sale") {
        assert.match(input.after, /^[1-9][0-9]{9}$/); assert.equal(receipts.length, 10);
        const created = Math.floor(Date.now() / 1000);
        assert.ok(created > Number(input.after));
        receipts.push({ ...bpReceipt(10), create_timestamp: created });
        result = { receiptId: receipts[10].receipt_id, createdAt: String(created) };
      } else if (input.operation === "picker-details") {
        receipts[0].transactions[1].listing_image_id = "9007199254742003";
        receipts[0].transactions[0].shipping_upgrade = "express";
        receipts[0].transactions[1].shipping_method = null;
        receipts[1].city = null; receipts[1].state = null; receipts[1].country_iso = null;
        result = { changed: true };
      } else if (input.operation === "picker-images") {
        assert.ok(["normal", "partial", "failed"].includes(input.mode)); imageMode = input.mode; result = { imageMode };
      } else if (input.operation === "picker-variants") {
        const anomalies = [
          [{ formatted_name: "Personalization", formatted_value: "" }],
          [{ formatted_name: "Personalization", formatted_value: "x".repeat(257) }],
          [{ formatted_name: "n".repeat(129), formatted_value: "M" }],
          Array.from({ length: 9 }, (_, i) => ({ formatted_name: `Extra ${i}`, formatted_value: "M" })),
          [{ formatted_name: "Personalization", formatted_value: "\ud800" }],
          [{ formatted_name: "", formatted_value: "M" }],
        ];
        for (const [index, pairs] of anomalies.entries()) receipts[Math.floor(index / 2)].transactions[index % 2].variations.push(...pairs);
        result = { changedItems: anomalies.length };
      } else if (input.operation === "expire-credential") {
        await f.admin.query("UPDATE app_private.etsy_credentials SET expires_at=clock_timestamp()-interval '1 second' WHERE workspace_id=$1 AND state='active'", [f.workspace]);
        result = { expired: true };
      } else if (input.operation === "source") {
        assert.ok(["normal", "changed", "unavailable", "offline"].includes(input.mode)); mode = input.mode; result = { mode };
      } else if (input.operation === "authority") {
        assert.equal(typeof input.owner, "boolean");
        await f.admin.query("UPDATE app_private.memberships SET role_code=$3,revision=revision+1 WHERE workspace_id=$1 AND user_id=$2", [f.workspace, f.owner, input.owner ? "owner" : "member"]);
        result = { owner: input.owner };
      } else if (input.operation === "counts") {
        const batches = await f.admin.query("SELECT count(*) AS count FROM app_private.bp_batches WHERE workspace_id=$1", [f.workspace]);
        const memberships = await f.admin.query("SELECT count(*) AS count FROM app_private.bp_export_memberships WHERE workspace_id=$1", [f.workspace]);
        const current = await f.admin.query("SELECT revision FROM app_private.etsy_connections WHERE workspace_id=$1", [f.workspace]);
        const drafts = await f.admin.query("SELECT count(*) AS total,count(*) FILTER (WHERE b.id IS NULL) AS interim FROM app_private.bp_drafts d LEFT JOIN app_private.bp_batches b ON b.workspace_id=d.workspace_id AND b.draft_id=d.id WHERE d.workspace_id=$1", [f.workspace]);
        result = { batches: Number(batches.rows[0].count), memberships: Number(memberships.rows[0].count), drafts: Number(drafts.rows[0].total), interimDrafts: Number(drafts.rows[0].interim), providerReads: reads,
          receiptPages, receiptDetails, imageBatches, batchListingIds, receiptQueries,
          originalZip: receipts[0].zip, connectionRevision: current.rows[0].revision, refreshCalls: f.state.refreshCalls };
      } else throw new Error("Unknown fixture operation");
      response.setHeader("content-type", "application/json"); response.end(JSON.stringify(result));
    })().catch(() => { response.statusCode = 500; response.end('{"code":"fixture_control_failed"}'); });
  });
  control.listen(socketPath); await once(control, "listening"); await chmod(socketPath, 0o600);
  const authUrl = JSON.parse(Buffer.from(f.tokens.owner.split(".")[1], "base64url").toString()).iss;
  const fixture = { version: 1, purpose: "012-fulfillment-live", profile: "012-live", nonce,
    webEnv: { APP_SESSION_MODE: "local", APP_ORIGIN: `http://127.0.0.1:${webPort}`, APP_API_ORIGIN: f.origin, APP_AUTH_URL: authUrl,
      APP_API_TECHNICAL_KEY: f.technical, APP_AUTH_API_KEY: "synthetic-api-key", APP_SESSION_COOKIE_KEY: randomBytes(32).toString("base64url") },
    accessToken: f.tokens.owner, memberToken: f.tokens.member, refreshToken: "synthetic-not-refreshable", control: { socketPath, nonce } };
  const path = join(handoff, "fixture.json"); await writeFile(path, JSON.stringify(fixture), { mode: 0o600, flag: "wx" });
  assert.equal((await lstat(path)).mode & 0o777, 0o600);
  console.log(JSON.stringify({ ready: true, fixture: path, webPort, apiPort: Number(new URL(f.origin).port), authPort: Number(new URL(authUrl).port), databasePort: Number(binding[1]), container: name, network: "loopback-only; synthetic Etsy/Auth; actual Nest/PostgreSQL" }));
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { void cleanup().then(() => process.exit(0), () => { console.error("Owned fixture cleanup failed"); process.exit(1); }); });
} catch (error) {
  // Source locations only: never print error messages carrying SQL, tokens or receipt values.
  console.error(JSON.stringify({ setupFailed: true, locations: String(error?.stack ?? "").split("\n").filter(line => /^\s+at /.test(line)).slice(0, 4) }));
  await cleanup(); process.exitCode = 1;
}
