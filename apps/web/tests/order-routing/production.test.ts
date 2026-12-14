import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { test } from "node:test";
import { chromium, expect, type BrowserContext } from "@playwright/test";
import { unzipSync, strFromU8 } from "fflate";
import next from "next";
import { readSessionConfig } from "../../src/features/app-session/config.ts";
import { newContext, sealCookie } from "../../src/features/app-session/cookies.ts";
import { syntheticWorkbook, syntheticCsv } from "../e2e/etsy-file-fixture.ts";
import { OrdersFixture } from "./production-fixture.ts";

const hostname = "127.0.0.1", port = 34910, origin = `http://${hostname}:${port}`;
const env = { APP_SESSION_MODE: "local", APP_ORIGIN: origin, APP_API_ORIGIN: origin, APP_AUTH_URL: origin,
  APP_API_TECHNICAL_KEY: "synthetic-technical", APP_AUTH_API_KEY: "synthetic-auth", APP_SESSION_COOKIE_KEY: randomBytes(32).toString("base64url") };
async function signIn(context: BrowserContext) {
  const config = readSessionConfig(env), auth = newContext();
  const session = { generation: auth.generation, accessToken: "synthetic-caller", refreshToken: "synthetic-refresh", expiresAt: Math.floor(Date.now() / 1000) + 3600 };
  await context.addCookies([
    { name: config.names.context, value: sealCookie(config, "context", auth), url: origin, httpOnly: true, sameSite: "Lax" },
    { name: config.names.session, value: sealCookie(config, "session", session), url: origin, httpOnly: true, sameSite: "Lax" },
  ]);
  return auth.generation;
}

test("production Orders pages → Next session and fulfillment BFF → loopback fixture", { timeout: 90000 }, async t => {
  Object.assign(process.env, env);
  const app = next({ dev: false, hostname, port });
  await app.prepare();
  const handle = app.getRequestHandler();
  let fixture = new OrdersFixture();
  const server = createServer((req, res) => {
    if (req.url?.startsWith("/v1/app/")) void fixture.respond(req, res).catch(error => { res.writeHead(500).end(); throw error; });
    else void handle(req, res);
  });
  server.listen(port, hostname);
  await once(server, "listening");
  t.after(async () => { server.closeAllConnections(); server.close(); await app.close(); });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const [width, source] of [[1440, "etsy"], [390, "csv"], [360, "xlsx"]] as const) {
    await t.test(`${width} ${source} mixed supplier consent and original files`, async () => {
      fixture = new OrdersFixture();
      if (source === "csv") fixture.legacy.batches.clear();
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      await signIn(context);
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      try {
        await page.goto(origin + (source === "csv" ? "/fulfillment/new" : "/fulfillment"));
        if (source === "etsy") {
          await button("Create export").click();
          await button("Load items").click();
          await expect(page.getByRole("checkbox", { name: /Select Synthetic studio tee 1/ })).toBeVisible();
          await button("Back to exports").click();
        }
        if (source !== "csv") {
          await expect(button("Create export")).toHaveCount(1);
          await expect(button("Create supplier files")).toHaveCount(0);
          await button("Create export").click();
        }
        await expect(button("Load items")).toBeEnabled();
        await expect(page.getByRole("radio", { name: "BurgerPrints CSV" })).toBeChecked();
        // Switching editors replaces the radio node. Assert the new editor's selection.
        const supplier = page.getByRole("radio", { name: "Supplier files" });
        await supplier.click();
        await expect(page.getByText("Connected Etsy shop 12001")).toBeVisible();
        await expect(supplier).toBeChecked();
        await page.screenshot({ path: `/tmp/013-step1-${width}.png` });
        const privateRequests: string[] = [];
        if (source === "etsy") {
          await button("Load items").click();
          for (const name of [/Synthetic studio tee 1/, /Synthetic sibling tote/]) await page.getByRole("checkbox", { name }).check();
        } else {
          await page.getByRole("radio", { name: "Import Etsy file" }).check();
          page.on("request", req => { if (req.method() !== "GET" || req.url().includes("PrivateMarker")) privateRequests.push(req.url()); });
          const rows = ["BP", "ART", "ART"].map((code, i) => ["09/03/2026", `PrivateMarker ${i}`, i ? 5 : 1, `Tee-Studio_01-${code}`, i ? `10${i}` : "9223372036854775807", "8042", "Color:Natural,Size:M", "Synthetic Name", "12 Lane", "", "City", "CA", "00123", "US"]);
          await page.locator("input[type=file]").setInputFiles({ name: `orders.${source}`, mimeType: source === "csv" ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            buffer: Buffer.from(source === "csv" ? syntheticCsv(rows) : syntheticWorkbook(rows)) });
          for (const name of [/PrivateMarker 0/, /PrivateMarker 1/]) await page.getByRole("checkbox", { name }).check();
        }
        await page.getByRole("button", { name: /Assign suppliers/ }).click();
        if (source === "xlsx") await page.getByRole("textbox", { name: /Shipping method column 41/ }).fill("standard");
        const sku = page.getByRole("textbox", { name: /^SKU column 3/ });
        await sku.focus();
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.type("Corrected");
        if (source === "etsy") {
          fixture.staleQuantity = true;
          await page.getByRole("button", { name: /Review groups/ }).click();
          await expect(page.getByText(/Preview unavailable or changed/)).toBeVisible();
          assert.equal(fixture.receipts.size, 0);
          fixture.staleQuantity = false;
          await button("Refresh supplier settings").click();
          await expect(sku).toHaveValue("Corrected");
        }
        await page.getByRole("button", { name: /Review groups/ }).click();
        await expect(page.getByRole("checkbox", { name: /Confirm all 2 groups/ })).toBeVisible();
        if (source === "etsy") {
          const studio = page.getByRole("table", { name: "Studio / Print sheet" });
          await expect(studio.getByRole("columnheader")).toHaveText(["", "Item", "SKU", "Units"]);
          await expect(studio.getByRole("cell")).toHaveText(["", fixture.legacy.orders[0].items[1].transactionId, "Corrected", "5"]);
        }
        await fits();
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: `/tmp/013-production-${width}.png` });
        const scroll = page.getByRole("region", { name: "BurgerPrints / Classic sheet" });
        await scroll.focus();
        await page.keyboard.press("ArrowRight");
        await expect.poll(() => scroll.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);
        assert.deepEqual(privateRequests, []);
        await page.getByRole("checkbox", { name: /Confirm all/ }).check();
        await button("Save files").click();
        await expect(button("Download all (2)")).toBeVisible();
        assert.equal(fixture.submits.length, 1);
        const manifest = fixture.submits[0];
        assert.equal(manifest.source, source);
        if (manifest.source === "etsy") assert.ok(manifest.groups.every(group => !("rows" in group)));
        else {
          assert.equal(manifest.groups[0].rows[0].transactionId, "9223372036854775807");
          assert.equal(manifest.groups[1].configurationRevision, 7);
          assert.equal(manifest.groups[1].rows[0].quantity, 5);
          assert.ok(!JSON.stringify(manifest).includes("PrivateMarker 2"));
        }
        const downloaded = page.waitForEvent("download");
        await button("Download all (2)").click();
        const entries = unzipSync(await readFile(await (await downloaded).path()));
        assert.deepEqual(Object.values(entries).map(bytes => strFromU8(bytes)), [...fixture.outputs.values()].map(file => file.bytes));
        assert.match(strFromU8(Object.values(entries)[1]), /,Corrected,5\r\n/);
        await button("Back to exports").click();
        await expect(button("Create export")).toHaveCount(1);
        await expect(page.getByRole("table", { name: "Original exports" }).getByRole("row")).toHaveCount(3);
        await expect(page.getByText(/No exports yet/)).toHaveCount(0);
        const legacyCards = page.getByRole("button", { name: /^Open export details:/ });
        await expect(legacyCards).toHaveCount(fixture.legacy.batches.size);
        await page.screenshot({ path: `/tmp/013-history-${width}.png` });
        const original = page.waitForEvent("download");
        await page.getByRole("button", { name: /^Download ART original/ }).click();
        assert.equal(await readFile(await (await original).path(), "utf8"), [...fixture.outputs.values()][1].bytes);
        if (source === "etsy") {
          await legacyCards.click();
          const legacyDownload = page.waitForEvent("download");
          await button("Download original CSV").click();
          assert.equal(await readFile(await (await legacyDownload).path(), "utf8"), [...fixture.legacy.batches.values()][0].csv);
          await page.keyboard.press("Escape");
        }
        await fits();
        assert.equal(fixture.submits.length, 1);
      } catch (error) {
        console.error((await page.locator("body").innerText()).slice(-1300), fixture.paths.slice(-15));
        throw error;
      } finally { await context.close(); }
    });
  }
  await t.test("unknown save stays scoped to the shop and generation across reload", async () => {
    fixture = new OrdersFixture(); fixture.lose = true;
    const context = await browser.newContext();
    const generation = await signIn(context);
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const button = (name: string) => page.getByRole("button", { name });
    await page.goto(`${origin}/fulfillment/new`);
    await expect(button("Load items")).toBeEnabled();
    const supplier = page.getByRole("radio", { name: "Supplier files" });
    await supplier.click();
    await expect(supplier).toBeChecked();
    await button("Load items").click();
    await page.getByRole("checkbox", { name: /Synthetic sibling tote/ }).check();
    await button("Assign suppliers").click();
    await button("Review groups").click();
    await page.getByRole("checkbox", { name: /Confirm all/ }).check();
    await button("Save files").click();
    await expect(page.getByText(/Unable to verify status/)).toBeVisible();
    const [key] = fixture.receipts.keys();
    assert.equal(await page.evaluate(name => sessionStorage.getItem(name), `orders:operation:${generation}`), key);
    fixture.shopId = "12003";
    await page.goto(`${origin}/fulfillment`);
    await expect(page.getByText(/Unable to verify outstanding saves/)).toBeVisible();
    assert.ok(!fixture.paths.includes(`operations/${key}`));
    await expect(button("Close unseen save")).toHaveCount(0);
    await signIn(context);
    await page.reload();
    await expect(page.getByText(/Saved files are not/)).toBeVisible();
    assert.equal(await page.evaluate(name => sessionStorage.getItem(name), `orders:operation:${generation}`), null);
    fixture.shopId = "12001";
    await page.reload();
    await button("Close unseen save").click();
    await expect(page.getByText("Closed without saving.")).toBeVisible();
    assert.equal(fixture.submits.length, 1);
    await context.close();
  });
});
