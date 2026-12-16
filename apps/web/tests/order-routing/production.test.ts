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
import { sheetControls } from "./sheet.ts";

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
  for (const fail of [false, true]) {
    await t.test(`Create export uses the unified editor on delayed directory ${fail ? "failure" : "success"}`, async () => {
      fixture = new OrdersFixture();
      const context = await browser.newContext();
      const release = Promise.withResolvers<void>();
      try {
        await signIn(context);
        const page = await context.newPage();
        page.setDefaultTimeout(6000);
        await page.route("**/api/app/fulfillment/directory?*", async route => {
          await release.promise;
          if (fail) await route.fulfill({ status: 503, json: { code: "dependency_unavailable" } });
          else await route.continue();
        }, { times: 1 });
        await page.goto(`${origin}/fulfillment`);
        const create = page.getByRole("button", { name: "Create export" });
        await expect(create).toBeVisible();
        const directory = page.waitForRequest(request => new URL(request.url()).pathname.endsWith("/directory"));
        await create.press("Enter");
        await directory;
        await expect(page.getByRole("group", { name: "Export type" })).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Load items" })).toHaveCount(0);
        release.resolve();
        if (fail) {
          await expect(page.getByText(/Could not load supplier settings/)).toBeVisible();
          await page.getByRole("button", { name: "Refresh supplier settings" }).click();
        }
        await expect(page.getByRole("radio", { name: "Load from Etsy" })).toBeChecked();
        await expect(page.getByRole("button", { name: "Load items" })).toBeEnabled();
        assert.ok(!fixture.paths.some(path => /^(suppliers\/bp\/layout|drafts|file-exports)$/.test(path)));
      } finally {
        release.resolve();
        await context.close();
      }
    });
  }
  await t.test("named variations use the configured pair for product and keep personalization independent", async () => {
    fixture = new OrdersFixture();
    fixture.personalized = true;
    const siblings = fixture.legacy.orders[0].items;
    for (const [index, item] of siblings.entries()) {
      item.sku = "ORN-BP";
      item.variants = [{ name: "Pack", value: "No Box - Pack 1" }, { name: "Style", value: "Heart shape & Blue" },
        { name: "Enter Your Name", value: index ? "Mia" : "Owen" }, { name: "Engraving script", value: "A &amp; B" }];
    }
    const context = await browser.newContext();
    try {
      await signIn(context);
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      for (const source of ["etsy", "csv"]) {
        await page.goto(`${origin}/fulfillment/new`);
        if (source === "etsy") await page.getByRole("button", { name: "Load items" }).click();
        else {
          await page.getByRole("radio", { name: "Import Etsy file" }).check();
          const rows = siblings.map(({ transactionId, title, sku, quantity, receiptId }, index) =>
            ["09/03/2026", title!, quantity!, sku!, transactionId, receiptId,
              `Pack:No Box - Pack 1,Style:Heart shape &amp; Blue,Enter Your Name:${index ? "Mia" : "Owen"},Engraving script:A &amp;amp; B,Other:ignored`]);
          await page.locator('input[type="file"]').setInputFiles({ name: "orders.csv", mimeType: "text/csv", buffer: Buffer.from(syntheticCsv(rows)) });
        }
        for (const item of siblings) await page.getByRole("checkbox", { name: new RegExp(item.transactionId) }).check();
        await page.getByRole("button", { name: /Assign suppliers/ }).click();
        const { active, actions } = sheetControls(page);
        const grid = await active("BurgerPrints / Classic");
        for (const [index, item] of siblings.entries()) {
          const input = (position: number) => grid.getByRole("textbox", { name: new RegExp(`column ${position} for ${item.transactionId}$`) });
          await expect(input(2)).toHaveValue("ORN-HEART-BLUE");
          await expect(input(4)).toHaveValue(index ? "Mia" : "Owen");
          await expect(input(5)).toHaveValue("A &amp; B");
          if (index) await input(4).fill("Mia corrected");
        }
        await actions.getByRole("button", { name: "Review groups (1)" }).click();
        const final = await active("BurgerPrints / Classic", true);
        await expect(final.getByRole("cell", { name: "ORN-HEART-BLUE", exact: true })).toHaveCount(2);
        for (const name of ["Owen", "Mia corrected"]) await expect(final.getByRole("cell", { name, exact: true })).toBeVisible();
        assert.equal(fixture.receipts.size, 0);
        assert.equal(fixture.submits.length, 0);
        await page.getByRole("button", { name: "Select items" }).click();
        page.once("dialog", dialog => dialog.accept());
        await page.getByRole("button", { name: "Back to exports" }).click();
        await expect(page.getByRole("button", { name: "Create export" })).toBeVisible();
      }
    } finally { await context.close(); }
  });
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
        await expect(page.getByRole("radio", { name: /BurgerPrints CSV|Supplier files/ })).toHaveCount(0);
        await expect(page.getByRole("heading", { name: "Create export", exact: true })).toBeVisible();
        const shop = page.getByRole("combobox", { name: "Shop", exact: true });
        await expect(shop).toHaveValue("12001");
        await expect(shop.getByRole("option")).toHaveText(["Choose a shop", "Etsy shop 12001"]);
        await expect(page.getByText(/Connected Etsy shop/)).toHaveCount(0);
        await fits();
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
        const { routing, actions, picker, active, switchTo, assignments } = sheetControls(page);
        const classic = "BurgerPrints / Classic", print = "Studio / Print";
        await expect(picker).toHaveCount(0);
        await expect(routing.getByRole("searchbox")).toHaveCount(1);
        await expect(routing.getByRole("table")).toHaveCount(1);
        await expect(routing.getByRole("table", { name: "Etsy items" }).getByRole("checkbox", { checked: true })).toHaveCount(2);
        let promptType: string | undefined;
        page.once("dialog", async prompt => {
          promptType = prompt.type();
          await prompt.dismiss();
        });
        await shop.selectOption("");
        assert.equal(promptType, "confirm");
        await expect(shop).toHaveValue("12001");
        await expect(routing.getByRole("table", { name: "Etsy items" }).getByRole("checkbox", { checked: true })).toHaveCount(2);
        await fits();
        await page.screenshot({ path: `/tmp/013-picker-${width}.png` });
        await page.getByRole("button", { name: /Assign suppliers/ }).click();
        assert.ok(!fixture.paths.some(path => path.startsWith("suppliers/bp/")));
        const firstGrid = await active(classic);
        await expect(assignments).not.toBeVisible();
        await expect(routing.getByRole("searchbox")).toHaveCount(0);
        await expect(picker.getByRole("option")).toHaveCount(2);
        await expect(firstGrid.getByRole("combobox")).toHaveCount(0);
        await expect(firstGrid.getByRole("columnheader")).toHaveCount(5);
        const remove = firstGrid.getByRole("button", { name: /^Remove \d+$/ });
        const actionCell = firstGrid.getByRole("cell").filter({ has: page.getByRole("button", { name: /^Remove / }) });
        await expect(remove).toBeVisible();
        await expect(firstGrid.getByRole("columnheader").last()).toHaveAccessibleName("Actions");
        await expect(actionCell).toHaveCSS("position", "sticky");
        await expect(actionCell).toHaveCSS("right", "0px");
        await button("Show all columns").click();
        await expect(firstGrid.getByRole("columnheader")).toHaveCount(25);
        const viewport = routing.getByRole("region", { name: "BurgerPrints / Classic sheet" });
        await viewport.focus();
        await page.keyboard.press("ArrowRight");
        await expect.poll(() => viewport.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);
        await expect(remove).toBeInViewport();
        await button("Show mapped columns").click();
        await expect(firstGrid.getByRole("columnheader")).toHaveCount(5);
        if (source === "etsy") {
          await expect(page.getByRole("textbox", { name: /Product column 2/ })).toBeVisible();
          await expect(button("Save files")).toHaveCount(0);
          assert.equal(fixture.paths.filter(path => path === "runs").length, 1);
        }
        const product = page.getByRole("textbox", { name: /Product column 2/ });
        await product.fill("Corrected product");
        await switchTo(print, "CSV");
        const sku = page.getByRole("textbox", { name: /^SKU column 3/ });
        await sku.focus();
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.type("Corrected");
        await switchTo(classic, "CSV");
        await expect(product).toHaveValue("Corrected product");
        await switchTo(print, "CSV");
        await expect(sku).toHaveValue("Corrected");
        await fits();
        await page.screenshot({ path: `/tmp/013-edit-${width}.png` });
        if (source === "etsy") {
          assert.equal(fixture.paths.filter(path => path === "runs").length, 1);
          fixture.staleQuantity = true;
          await page.getByRole("button", { name: /Review groups/ }).click();
          await expect(page.getByText(/Preview unavailable or changed/)).toBeVisible();
          assert.equal(fixture.receipts.size, 0);
          fixture.staleQuantity = false;
          await expect(routing.getByRole("table")).toHaveCount(0);
          await actions.getByRole("button", { name: "Retry preview" }).click();
          await switchTo(classic, "CSV");
          await expect(product).toHaveValue("Corrected product");
          await switchTo(print, "CSV");
          await expect(sku).toHaveValue("Corrected");
          await expect(button("Save files")).toHaveCount(0);
          const refreshed = page.waitForResponse(response => response.request().method() === "POST"
            && /^\/api\/app\/fulfillment\/runs\/[^/]+\/preview$/.test(new URL(response.url()).pathname));
          await button("Refresh supplier settings").click();
          await refreshed;
          await expect(actions.getByRole("button", { name: "Review groups (2)" })).toBeEnabled();
          await switchTo(print, "CSV");
          await expect(sku).toHaveValue("Corrected");
        }
        await actions.getByRole("button", { name: "Review groups (2)" }).click();
        await expect(actions).toContainText("2 groups · 2 items");
        const studio = await active(print, true);
        await expect(studio.getByRole("columnheader")).toHaveCount(4);
        await expect(studio.getByRole("columnheader", { name: "SKU", exact: true })).toContainText("C");
        await expect(studio.getByRole("cell")).toHaveText([source === "etsy" ? fixture.legacy.orders[0].items[1].transactionId : "101", "Corrected", "5"]);
        const bp = await switchTo(classic, "CSV", true);
        const item = fixture.legacy.orders[0].items[0];
        await expect(bp.getByRole("cell")).toHaveCount(3);
        await button("Show all columns").click();
        await expect(bp.getByRole("cell")).toHaveText([source === "etsy" ? item.receiptId : "8042", "Corrected product",
          source === "etsy" ? String(item.quantity) : "1", ...Array(20).fill("")]);
        await fits();
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: `/tmp/013-production-${width}.png` });
        const scroll = page.getByRole("region", { name: "BurgerPrints / Classic sheet" });
        await scroll.focus();
        await page.keyboard.press("ArrowRight");
        await expect.poll(() => scroll.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);
        assert.deepEqual(privateRequests, []);
        assert.equal(fixture.submits.length, 0);
        await button("Save files").click();
        await expect(button("Download all (2)")).toBeVisible();
        await expect(page.getByRole("button", { name: /New selection|Start another export/ })).toHaveCount(0);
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
        assert.match(strFromU8(Object.values(entries)[0]), /,Corrected product,/);
        assert.match(strFromU8(Object.values(entries)[1]), /,Corrected,5\r\n/);
        await button("Back to exports").click();
        await expect(button("Create export")).toHaveCount(1);
        const card = page.getByRole("button", { name: /^Open supplier export:/ });
        await expect(card).toHaveCount(1);
        await expect(card).toContainText("2 files");
        await expect(page.getByRole("table")).toHaveCount(0);
        await expect(page.getByText(/Operation |group-\d|Saved files are not|Check status|Refresh supplier files/)).toHaveCount(0);
        await expect(page.getByText(/No exports yet/)).toHaveCount(0);
        const legacyCards = page.getByRole("button", { name: /^Open export details:/ });
        await expect(legacyCards).toHaveCount(fixture.legacy.batches.size);
        await page.screenshot({ path: `/tmp/013-history-${width}.png` });
        await card.press("Enter");
        await expect(button("Download all (2)")).toBeVisible();
        const original = page.waitForEvent("download");
        await page.getByRole("button", { name: /^Download ART original/ }).click();
        assert.equal(await readFile(await (await original).path(), "utf8"), [...fixture.outputs.values()][1].bytes);
        await page.keyboard.press("Escape");
        await expect(card).toBeFocused();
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
  await t.test("one card for four supplier originals, paged mixed history, refresh and independent file access", async () => {
    fixture = new OrdersFixture();
    fixture.legacy.seedHistory();
    const when = "2026-12-10T10:00:00.000Z";
    fixture.seedExport(["Older"], "2026-12-01T10:00:00.000Z");
    const names = ["Ink", "ART", "BP", "Paper"];
    const id = fixture.seedExport(names, when);
    fixture.receipts.delete(fixture.seedExport(["Other"], when));
    const context = await browser.newContext();
    await signIn(context);
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    try {
      await page.goto(`${origin}/fulfillment`);
      const card = page.locator(`[data-operation-id="${id}"]`);
      await expect(card).toContainText("4 files");
      await expect(card).toBeEnabled();
      await expect(page.getByRole("button", { name: /^Open supplier export:/ })).toHaveCount(2);
      await expect(page.getByRole("button", { name: /Open supplier export: Other/ })).toBeVisible();
      await page.getByRole("button", { name: "Load older exports" }).click();
      await expect(page.getByRole("button", { name: /Open supplier export: Older/ })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Open export details:/ })).toHaveCount(9);
      await card.click();
      const drawer = page.getByRole("dialog", { name: "Export details" });
      await expect(drawer.getByRole("heading", { level: 3 })).toHaveText(names);
      await expect(drawer).not.toContainText(/group-|Operation |[a-f0-9]{8}-[a-f0-9]{4}-/);
      const download = page.waitForEvent("download");
      await drawer.getByRole("button", { name: "Download all (4)" }).click();
      const entries = unzipSync(await readFile(await (await download).path()));
      assert.deepEqual(Object.values(entries).map(data => strFromU8(data)), [...fixture.outputs.values()].slice(1, 5).map(file => file.bytes));
      const other = page.getByRole("button", { name: /Open supplier export: Other/ });
      for (let i = 0; i < 12; i++) {
        const next = i % 2 === 0;
        await page.keyboard.press("Escape");
        await expect(next ? card : other).toBeFocused();
        await (next ? other : card).focus();
        await page.keyboard.press("Enter");
        // Native dialog close events are queued until the next rendering step.
        await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        await expect(drawer.getByRole("button", { name: next ? "Download Other original" : "Download all (4)" })).toBeVisible();
      }
      await page.keyboard.press("Escape");
      await expect(card).toBeFocused();
      fixture.paths.length = 0;
      fixture.failReceipts = true;
      await page.getByRole("button", { name: "Refresh export history" }).click();
      await expect(page.getByText(/Unable to verify outstanding saves/)).toBeVisible();
      for (const path of ["operations", "outputs", "batches"]) assert.ok(fixture.paths.includes(path));
      await page.getByRole("button", { name: /Open supplier export: Ink,/ }).click();
      const original = page.waitForEvent("download");
      await drawer.getByRole("button", { name: "Download Ink original" }).click();
      assert.equal(await readFile(await (await original).path(), "utf8"), [...fixture.outputs.values()][1].bytes);
      assert.equal(fixture.submits.length, 0);
    } finally { await context.close(); }
  });
  await t.test("unknown save stays scoped to the shop and generation across reload", async () => {
    fixture = new OrdersFixture(); fixture.lose = true;
    const context = await browser.newContext();
    const generation = await signIn(context);
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const button = (name: string) => page.getByRole("button", { name });
    await page.goto(`${origin}/fulfillment/new`);
    await expect(button("Load items")).toBeEnabled();
    await expect(page.getByRole("group", { name: "Export type" })).toHaveCount(0);
    await button("Load items").click();
    await page.getByRole("checkbox", { name: /Synthetic sibling tote/ }).check();
    await button("Assign suppliers").click();
    const { active, picker } = sheetControls(page);
    await active("Studio / Print");
    await expect(picker).toHaveCount(0);
    await button("Review groups").click();
    await active("Studio / Print", true);
    await expect(picker).toHaveCount(0);
    assert.equal(fixture.submits.length, 0);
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
    await expect.poll(() => page.evaluate(name => sessionStorage.getItem(name), `orders:operation:${generation}`)).toBeNull();
    fixture.shopId = "12001";
    await page.reload();
    await button("Needs review").click();
    await button("Close unseen save").click();
    await expect(page.getByText("Closed without saving.")).toBeVisible();
    assert.equal(fixture.submits.length, 1);
    await context.close();
  });
});
