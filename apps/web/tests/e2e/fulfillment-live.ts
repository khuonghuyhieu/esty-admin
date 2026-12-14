import { test, expect, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { readSessionConfig } from "../../src/features/app-session/config.ts";
import { newContext, sealCookie } from "../../src/features/app-session/cookies.ts";
import { fields } from "../../src/features/fulfillment/model.ts";
import { finalCsvGrid } from "./final-csv";
import { csvHeader } from "./fulfillment-fixture.ts";
import { syntheticCsv, syntheticWorkbook } from "./etsy-file-fixture.ts";

function fixture() {
  const path = process.env.APP_SESSION_FIXTURE_PATH!;
  if (!path || !/\/bp-fe-live-[^/]+\/fixture\.json$/.test(path) || realpathSync(path) !== path
    || (lstatSync(path).mode & 0o777) !== 0o600 || (lstatSync(dirname(path)).mode & 0o777) !== 0o700) throw new Error("Owned live012 fixture required");
  const value = JSON.parse(readFileSync(path, "utf8"));
  if (value.profile !== "012-live" || value.nonce !== process.env.APP_SESSION_E2E_RUN_ID || value.control.socketPath !== join(dirname(path), "control.sock")) throw new Error("Mismatched live012 fixture");
  return value;
}
async function control(operation: string, values: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const f = fixture();
  const socket = lstatSync(f.control.socketPath);
  if (!socket.isSocket() || (socket.mode & 0o777) !== 0o600) throw new Error("Unsafe fixture control socket");
  const { promise, resolve, reject } = Promise.withResolvers<Record<string, unknown>>();
  const request = httpRequest({ socketPath: f.control.socketPath, path: "/", method: "POST", headers: { "content-type": "application/json" } }, response => {
    const chunks: Buffer[] = [];
    response.on("data", chunk => chunks.push(chunk));
    response.on("error", reject);
    response.on("end", () => {
      if (response.statusCode !== 200) { reject(new Error("Owned fixture operation failed")); return; }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString())); } catch { reject(new Error("Invalid fixture response")); }
    });
  });
  request.setTimeout(10000, () => request.destroy(new Error("Fixture control deadline")));
  request.on("error", reject); request.end(JSON.stringify({ operation, nonce: f.nonce, ...values }));
  return promise;
}
async function session(context: BrowserContext, member = false) {
  const f = fixture(), config = readSessionConfig(f.webEnv), auth = newContext();
  await context.addCookies([
    { name: config.names.context, value: sealCookie(config, "context", auth), url: config.origin, httpOnly: true, sameSite: "Lax" },
    { name: config.names.session, value: sealCookie(config, "session", { accessToken: member ? f.memberToken : f.accessToken, refreshToken: f.refreshToken, expiresAt: Math.floor(Date.now() / 1000) + 300, generation: auth.generation }), url: config.origin, httpOnly: true, sameSite: "Lax" },
  ]);
}
const receipt = (index: number) => String(BigInt("9007199254740993") + BigInt(index));
const item = (index: number, sibling = 0) => String(BigInt("9007199254741093") + BigInt(index * 2 + sibling));
async function idle(page: Page) { await expect(page.getByRole("status").first()).not.toHaveText("Checking fulfillment…"); }
async function preview(page: Page) {
  await idle(page);
  for (let i = 0; i < 10 && await page.getByRole("button", { name: "Continue preview", exact: true }).count(); i++) {
    await page.getByRole("button", { name: "Continue preview", exact: true }).click(); await idle(page);
  }
  await expect(page.getByRole("button", { name: "Refresh preview", exact: true })).toBeEnabled();
}
async function pick(page: Page, indices: number[], sibling = false) {
  await page.goto("/fulfillment/new");
  await page.getByRole("button", { name: "Load items", exact: true }).click(); await idle(page);
  for (const index of indices) {
    if (index === 5) { await page.getByRole("button", { name: "Next page of items" }).click(); await idle(page); }
    await page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(index)})`, exact: true }).check();
    if (index === 0 && sibling) await page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(0, 1)})`, exact: true }).check();
  }
  await page.getByRole("button", { name: "Review selected items" }).click(); await preview(page);
}
async function browserCall(page: Page, path: string, method = "GET", body?: Record<string, unknown>, csrf = true) {
  return page.evaluate(async ({ path, method, body, csrf }) => {
    const context = await (await fetch("/api/auth/context", { cache: "no-store" })).json();
    const response = await fetch(`/api/app/fulfillment/${path}`, { method, cache: "no-store", headers: { "x-session-generation": context.generation,
      ...(method === "GET" ? {} : { "content-type": "application/json", ...(csrf ? { "x-csrf-token": context.csrf } : {}) }) },
      ...(body ? { body: JSON.stringify({ ...body, generation: context.generation }) } : {}) });
    return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() };
  }, { path, method, body, csrf });
}
async function screenshot(page: Page, info: TestInfo, name: string) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath(name), fullPage: true });
}
function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], value = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') { value += '"'; i++; } else quoted = !quoted; }
    else if (!quoted && c === ",") { row.push(value); value = ""; }
    else if (!quoted && c === "\r" && text[i + 1] === "\n") { row.push(value); rows.push(row); row = []; value = ""; i++; }
    else value += c;
  }
  expect(quoted).toBe(false); expect(value).toBe(""); expect(row).toEqual([]); return rows;
}

export function fulfillmentLiveTests() {
  test.describe("actual browser → Next BFF → Nest → isolated PostgreSQL", () => {
    test.skip(process.env.APP_SESSION_E2E_PROFILE !== "012-live", "Requires actual Nest/PostgreSQL and synthetic Etsy/Auth");
    test.setTimeout(120000);
    test.beforeEach(async ({ context }) => {
      await control("reset"); await session(context);
      // Synthetic image bytes only. No real Etsy/CDN or other external browser request.
      await context.route("https://**/*", route => route.abort());
      await context.route(/^https:\/\/i\.etsystatic\.com\/fixture-picker\/purchased-[ab]\.png$/, route => route.fulfill({
        status: 200, contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><rect width="80" height="80" fill="#f6f5f1"/><path d="M26 15 12 25 20 38 26 34V65H54V34L60 38 68 25 54 15 47 20H33Z" fill="${route.request().url().endsWith("b.png") ? "#377b65" : "#447ca5"}" stroke="#263d5b" stroke-width="2"/></svg>`,
      }));
    });

    for (const extension of ["csv", "xlsx"]) test(`Etsy ${extension} stays in browser memory through review and exports with Etsy offline`, async ({ page }, info) => {
      test.setTimeout(45000);
      await control("reset", { configured: true }); await control("source", { mode: "offline" });
      const rows: (string | number)[][] = [
        ["08/01/26", 'Synthetic, "Blue" Shirt', "1.0", "Shirt-Collection_01-BP", item(0), receipt(0), "Color:Blue,Size:M", "Synthetic Recipient", "123 Fixture Street", "Unit 02", "File City", "MA", extension === "xlsx" ? 1234 : "01234", "United States"],
        ["2026-08-01", "Synthetic sibling", 1, "Shirt-Collection_01-BP", item(0, 1), receipt(0), "Color:Blue,Size:M", "Synthetic Recipient", "123 Fixture Street", "Unit 02", "File City", "MA", extension === "xlsx" ? 1234 : "01234", "United States"],
        ["2026-08-02", "Unselected synthetic item", 1, "Unselected-SKU", item(1), receipt(1), "Personalization:Keep, punctuation: intact", "Unselected synthetic recipient", "999 Unselected Road", "", "Other City", "", "SW1A 1AA", "United Kingdom"],
      ];
      const requests: { path: string; body: Record<string, unknown> }[] = [], draftRequests: string[] = [];
      page.on("request", request => {
        const path = new URL(request.url()).pathname;
        if (path.includes("/fulfillment/drafts")) draftRequests.push(path);
        if (path.startsWith("/api/app/fulfillment/") && request.method() !== "GET") requests.push({ path, body: request.postDataJSON() });
      });
      await page.goto("/fulfillment/new");
      await expect(page.getByRole("radio", { name: "Load from Etsy", exact: true })).toBeChecked();
      await page.getByRole("radio", { name: "Import Etsy file", exact: true }).check();
      await page.getByLabel("Choose a CSV or XLSX file").setInputFiles({ name: "invalid.csv", mimeType: "text/csv", buffer: Buffer.from("Order ID,Order ID\n1,1") });
      await expect(page.getByRole("alert")).toBeVisible();
      await page.getByLabel("Choose a CSV or XLSX file").setInputFiles({ name: `synthetic-orders.${extension}`, mimeType: extension === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv",
        buffer: extension === "xlsx" ? Buffer.from(syntheticWorkbook(rows.map(row => row.map((value, index) => index === 2 ? { numeric: String(value) } : value)))) : Buffer.from(syntheticCsv(rows)) });
      await expect(page.getByRole("region", { name: "Etsy items" }).getByRole("checkbox")).toHaveCount(3);
      await expect(page.getByLabel("Choose another CSV or XLSX file")).toBeEnabled();
      await expect(page.getByRole("img", { name: /Purchased item/ })).toHaveCount(0);
      await expect(page.getByText("Image unavailable", { exact: true })).toHaveCount(0);
      const first = page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(0)})`, exact: true });
      await expect(first.locator("..")).toContainText("Qty 1"); await first.check();
      await page.getByLabel("Find order, SKU or title").fill("Unselected-SKU");
      await expect(page.getByRole("checkbox")).toHaveCount(1);
      await expect(page.getByRole("button", { name: "Review selected items" })).toBeEnabled();
      await page.getByLabel("Sale date from").fill("2026-08-03");
      await expect(page.getByRole("checkbox")).toHaveCount(0);
      await expect(page.getByRole("region", { name: "Selected items", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Review selected items" })).toBeEnabled();
      await page.getByLabel("Find order, SKU or title").fill(""); await page.getByLabel("Sale date from").fill("");
      await expect(first).toBeChecked();
      await page.getByRole("checkbox", { name: `Select Synthetic sibling (${item(0, 1)})`, exact: true }).check();
      await screenshot(page, info, `file-${extension}-selected.png`);
      await page.getByRole("button", { name: "Review selected items" }).click();
      const cell = (name: string, id = item(0)) => page.getByRole("textbox", { name: `${name} for item ${id}`, exact: true });
      await expect(cell("Name")).toHaveAttribute("readonly", ""); await expect(cell("Reference item id")).toHaveValue(item(0));
      await expect(cell("Reference item id")).toHaveAttribute("readonly", "");
      await expect(cell("Shipping Zip")).toHaveValue("01234"); await expect(cell("Shipping Address1")).toHaveValue("123 Fixture Street, Unit 02");
      await expect(cell("Lineitem sku")).toHaveValue("SYNTHETIC-BP-M-BLUE");
      await expect(cell("Design front url")).toHaveValue("https://assets.example.invalid/front-01.png");
      await expect(cell("Mockup front url")).toHaveValue("https://assets.example.invalid/front-01.png");
      await expect(page.getByLabel(`Shipping method for item ${item(0)}`, { exact: true })).toHaveValue(extension === "csv" ? "standard" : "");
      await expect(page.getByRole("button", { name: "Confirm CSV export", exact: true })).toBeEnabled({ enabled: extension === "csv" });
      await cell("Shipping City").fill("Manual City");
      await expect(cell("Shipping City", item(0, 1))).toHaveValue("Manual City");
      await page.getByRole("button", { name: `Use automatic Shipping City for item ${item(0)}`, exact: true }).click();
      await expect(cell("Shipping City", item(0, 1))).toHaveValue("File City");
      await cell("Shipping City").fill("Manual City");
      await cell("Mockup front url").fill("https://assets.example.invalid/manual-mockup.png");
      await page.getByRole("combobox", { name: `Shipping method for item ${item(0)}`, exact: true }).selectOption("standard");
      await expect(page.getByRole("combobox", { name: `Shipping method for item ${item(0, 1)}`, exact: true })).toHaveValue("standard");
      await page.getByRole("button", { name: `Remove item ${item(0, 1)}`, exact: true }).click();
      await expect(cell("Mockup front url", item(0, 1))).toHaveCount(0);
      await page.getByRole("button", { name: "Select items", exact: true }).click();
      await page.getByLabel("Find order, SKU or title").fill("does-not-match");
      await expect(page.getByRole("region", { name: "Selected items", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Review selected items" })).toBeEnabled();
      await page.getByRole("button", { name: "Review selected items" }).click();
      await expect(cell("Shipping City")).toHaveValue("Manual City");
      await expect(page.getByRole("region", { name: "Selected items for review" })).toHaveCount(0);
      const reviewGrid = page.getByRole("table", { name: "Editable export preview" });
      await expect(reviewGrid.getByRole("rowheader").filter({ hasText: item(0) })).toBeVisible();
      await expect(reviewGrid.getByRole("img")).toHaveCount(0);
      expect(requests).toEqual([]); expect(draftRequests).toEqual([]);
      expect(await control("counts")).toMatchObject({ providerReads: 0, receiptPages: 0, receiptDetails: 0, imageBatches: 0, drafts: 0, batches: 0, memberships: 0 });
      await screenshot(page, info, `file-${extension}-review.png`);
      let droppedResponse: Promise<number> | null = null;
      if (extension === "csv") await control("configuration-change");
      else {
        const cdp = await page.context().newCDPSession(page);
        droppedResponse = new Promise<number>((resolve, reject) => {
          cdp.once("Fetch.requestPaused", event => {
            void (async () => {
              const status = event.responseStatusCode ?? 0;
              await cdp.send("Fetch.failRequest", { requestId: event.requestId, errorReason: "Failed" });
              await cdp.send("Fetch.disable"); await cdp.detach(); resolve(status);
            })().catch(reject);
          });
        });
        await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/app/fulfillment/file-exports", requestStage: "Response" }] });
      }
      await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click();
      await expect(page.getByRole("table", { name: "Final CSV rows" })).toContainText("Manual City");
      let sheet = await finalCsvGrid(page);
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "Save & download CSV" }).click();
      if (extension === "csv") {
        await expect(page.getByRole("status").filter({ hasText: "BP settings changed" })).toBeVisible();
        await expect(page.getByRole("table", { name: "Final CSV rows" })).toContainText("Manual City");
        await page.getByRole("button", { name: "Back to review" }).click();
        await expect(page.getByRole("button", { name: "Confirm CSV export", exact: true })).toBeDisabled();
        expect(await control("counts")).toMatchObject({ drafts: 0, batches: 0, providerReads: 0 });
        await page.getByRole("button", { name: "Reload BP settings" }).click(); await idle(page);
        await expect(cell("Shipping City")).toHaveValue("Manual City");
        await expect(cell("Design front url")).toHaveValue("https://assets.example.invalid/updated-front.png");
        await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click();
        sheet = await finalCsvGrid(page);
        await page.getByRole("button", { name: "Save & download CSV" }).click();
      } else {
        expect(await droppedResponse).toBe(200);
        await expect(page.getByRole("button", { name: "Continue export confirmation" })).toBeEnabled();
        await expect(page.getByRole("button", { name: "Back to review" })).toBeDisabled(); await expect(page.getByRole("button", { name: "Select items", exact: true })).toBeDisabled();
        await expect(page.getByRole("link", { name: "View exports in a new tab" })).toHaveAttribute("target", "_blank");
        expect(await control("counts")).toMatchObject({ batches: 1, memberships: 1, providerReads: 0 });
        await control("configuration-change");
        await page.getByRole("button", { name: "Continue export confirmation" }).click();
      }
      await expect(page.getByRole("heading", { name: "CSV export saved" })).toBeVisible();
      expect(requests.map(request => request.path)).toEqual(["/api/app/fulfillment/file-exports", "/api/app/fulfillment/file-exports"]);
      if (extension === "xlsx") expect(requests[1].body).toEqual(requests[0].body);
      else { expect(requests[1].body.idempotencyKey).not.toBe(requests[0].body.idempotencyKey); expect(requests[1].body.expectedConfigurationRevision).toBe(Number(requests[0].body.expectedConfigurationRevision) + 1); }
      expect(draftRequests).toEqual([]);
      const finalRows = requests[1].body.rows as { receiptId: string; transactionId: string; values: Record<string, string> }[];
      expect(finalRows.map(row => [row.receiptId, row.transactionId])).toEqual([[receipt(0), item(0)]]);
      expect(JSON.stringify(requests)).not.toContain("Unselected synthetic recipient");
      const bytes = readFileSync((await (await download).path())!), output = parseCsv(bytes.toString());
      expect(sheet).toEqual(output);
      expect(output[0]).toEqual(csvHeader.split(",")); expect(output).toHaveLength(2);
      const expected = Array(63).fill("");
      for (const [index, value] of [[0, receipt(0)], [2, "1"], [3, 'Synthetic, "Blue" Shirt'], [4, "SYNTHETIC-BP-M-BLUE"], [5, "Shirt-Collection_01-BP"], [6, "Synthetic Recipient"],
        [7, "123 Fixture Street, Unit 02"], [9, "Manual City"], [10, "01234"], [11, "MA"], [12, "US"],
        [14, extension === "csv" ? "https://assets.example.invalid/updated-front.png" : "https://assets.example.invalid/front-01.png"],
        [16, "https://assets.example.invalid/manual-mockup.png"], [40, "standard"], [44, item(0)]] as const) expected[index] = value;
      expect(output[1]).toEqual(expected);
      expect(await control("counts")).toMatchObject({ providerReads: 0, receiptPages: 0, receiptDetails: 0, imageBatches: 0, batches: 1, memberships: 1, drafts: 1, interimDrafts: 0 });
      const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
      for (const value of ["Synthetic Recipient", "123 Fixture Street", "Unselected synthetic recipient"]) expect(storage).not.toContain(value);
      await page.getByRole("button", { name: "Back to exports" }).click(); await page.getByRole("button", { name: /^Open export details:/ }).click();
      const original = page.waitForEvent("download"); await page.getByRole("button", { name: "Download original CSV" }).click();
      expect(readFileSync((await (await original).path())!)).toEqual(bytes);
    });

    test("picker enrichment shows exact sibling thumbnails and limited locality without changing review sources", async ({ page }, info) => {
      await control("reset", { configured: true }); await control("picker-details");
      await page.goto("/fulfillment/new");
      const before = await control("counts");
      const legacy = await browserCall(page, `etsy/orders?shopId=8&expectedConnectionRevision=${before.connectionRevision}&limit=5`);
      expect(legacy.status).toBe(200); expect(legacy.cache).toBe("private, no-store");
      expect(legacy.body.orders[0]).not.toHaveProperty("deliveryLocality");
      expect(legacy.body.orders[0].items[0]).not.toHaveProperty("details");
      expect(legacy.body.orders[0]).not.toHaveProperty("createdAt");
      const { unavailableVariantItems: legacyWarnings, ...legacyCanonical } = legacy.body;
      expect(legacyWarnings).toEqual([]);
      await info.attach("legacy-picker.json", { body: Buffer.from(JSON.stringify(legacyCanonical)), contentType: "application/json" });
      expect(await control("counts")).toMatchObject({ receiptPages: 1, imageBatches: 0, receiptDetails: 0 });
      const loaded = page.waitForResponse(response => response.url().includes("/api/app/fulfillment/etsy/orders?"));
      await page.getByRole("button", { name: "Load items", exact: true }).click(); await idle(page);
      const response = await loaded; expect(response.status()).toBe(200);
      expect(new URL(response.url()).searchParams.get("include")).toBe("picker_details");
      expect(new URL(response.url()).searchParams.get("sort")).toBe("newest");
      const body = await response.json();
      expect(body.orders[0].items.map((row: { details: { thumbnail: { imageId: string } } }) => row.details.thumbnail.imageId))
        .toEqual(["9007199254742002", "9007199254742003"]);
      expect(await control("counts")).toMatchObject({ receiptPages: 2, imageBatches: 1, receiptDetails: 0, batchListingIds: ["9007199254742001"] });
      const first = page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(0)})`, exact: true });
      const second = page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(0, 1)})`, exact: true });
      const firstRow = first.locator(".."), secondRow = second.locator("..");
      await expect(firstRow.getByRole("img")).toHaveAttribute("src", "https://i.etsystatic.com/fixture-picker/purchased-a.png");
      await expect(secondRow.getByRole("img")).toHaveAttribute("src", "https://i.etsystatic.com/fixture-picker/purchased-b.png");
      await expect(firstRow.getByRole("img")).toHaveAttribute("loading", "lazy");
      await expect(firstRow.getByRole("img")).toHaveAttribute("referrerpolicy", "no-referrer");
      await expect.poll(() => firstRow.getByRole("img").evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(80);
      await expect(firstRow.getByText("Delivery: Boston, MA, US", { exact: true })).toBeVisible();
      await expect(firstRow.getByText("Shipping: standard · Upgrade: express", { exact: true })).toBeVisible();
      await expect(secondRow.getByText("Shipping method unavailable", { exact: true })).toBeVisible();
      await expect(page.getByText("Delivery locality unavailable", { exact: true })).toHaveCount(2);
      for (const privateValue of ["Synthetic Recipient", "123 Fixture Street", "02108"]) expect(await page.locator("body").innerText()).not.toContain(privateValue);
      await first.focus(); await first.press("Space"); await expect(first).toBeChecked(); await second.check();
      await screenshot(page, info, "picker-enriched.png");
      await page.getByRole("button", { name: "Next page of items" }).click(); await idle(page);
      await page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(5)})`, exact: true }).check();
      await expect(page.getByRole("region", { name: "Selected items", exact: true })).toHaveCount(0);
      const created = page.waitForRequest(request => request.method() === "POST" && new URL(request.url()).pathname === "/api/app/fulfillment/drafts");
      await page.getByRole("button", { name: "Review selected items" }).click(); await preview(page);
      expect((await created).postDataJSON().selection).toEqual([
        { receiptId: receipt(0), transactionId: item(0) }, { receiptId: receipt(0), transactionId: item(0, 1) },
        { receiptId: receipt(5), transactionId: item(5) },
      ]);
      await expect(page.getByRole("textbox", { name: `Shipping Name for item ${item(0)}`, exact: true })).toHaveValue("Synthetic Recipient");
      await expect(page.getByRole("textbox", { name: `Mockup front url for item ${item(0)}`, exact: true })).toHaveValue("https://assets.example.invalid/purchased.png");
      await expect(page.getByRole("textbox", { name: `Mockup front url for item ${item(0, 1)}`, exact: true })).toHaveValue("https://assets.example.invalid/purchased-b.png");
      await expect(page.getByRole("textbox", { name: `Design front url for item ${item(0)}`, exact: true })).toHaveValue("https://assets.example.invalid/front-01.png");
      await screenshot(page, info, "picker-enriched-review.png");
    });

    test("newest-first Load items keeps older orders reachable and refreshes the cutoff only on a fresh load", async ({ page }, info) => {
      await control("reset", { configured: true });
      const source = await control("newest-receipts");
      await page.goto("/fulfillment/new");
      async function load(button: string) {
        const pending = page.waitForResponse(response => response.url().includes("/api/app/fulfillment/etsy/orders?"));
        await page.getByRole("button", { name: button, exact: true }).click(); await idle(page);
        const response = await pending;
        expect(response.status()).toBe(200); expect(response.headers()["cache-control"]).toBe("private, no-store");
        expect(new URL(response.url()).searchParams.get("sort")).toBe("newest");
        return { body: await response.json(), query: new URL(response.url()).searchParams };
      }
      const first = await load("Load items");
      expect(first.query.has("offset")).toBe(false); expect(first.query.has("maxCreated")).toBe(false);
      expect(first.body.orders.map((order: { receiptId: string }) => order.receiptId)).toEqual([8,9,0,1,2].map(receipt));
      expect(first.body.orders.slice(0,2).map((order: { createdAt: string }) => order.createdAt)).toEqual([source.todayCreatedAt, source.todayCreatedAt]);
      expect(BigInt(first.body.orders[2].createdAt)).toBeLessThan(BigInt(first.body.orders[0].createdAt) - BigInt(86400));
      expect(first.body.orders[3].status).toBe("canceled"); expect(first.body.count).toBe("10");
      for (const [position, index] of [8,9,0,1,2].entries()) {
        await expect(page.getByRole("checkbox", { name: /^Select Synthetic/ }).nth(position * 2))
          .toHaveAccessibleName(`Select Synthetic, "Blue" Shirt (${item(index)})`);
      }
      const selected = page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(8)})`, exact: true });
      await selected.check(); await screenshot(page, info, "newest-first-tied-orders.png");
      const panel = page.getByRole("region", { name: "Etsy items", exact: true });
      const from = panel.getByLabel("Sale date from (UTC)");
      await from.fill(new Date(Number(source.todayCreatedAt) * 1000).toISOString().slice(0, 10));
      await expect(panel.getByRole("checkbox")).toHaveCount(4);
      await from.clear();
      await expect(selected).toBeChecked();
      // Nest runs separately with real Auth/DB clocks; await the actual next creation second, not a guessed delay.
      await expect.poll(() => Math.floor(Date.now() / 1000)).toBeGreaterThan(Number(first.body.maxCreated));
      const inserted = await control("insert-new-sale", { after: first.body.maxCreated });
      const next = await load("Next page of items");
      expect(next.query.get("offset")).toBe("5"); expect(next.query.get("maxCreated")).toBe(first.body.maxCreated);
      expect(next.body.maxCreated).toBe(first.body.maxCreated); expect(next.body.count).toBe("10");
      expect(next.body.orders.map((order: { receiptId: string }) => order.receiptId)).toEqual([3,4,5,6,7].map(receipt));
      expect(next.body.nextOffset).toBeNull();
      await page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(5)})`, exact: true }).check();
      const fresh = await load("Load items");
      expect(fresh.query.has("offset")).toBe(false); expect(fresh.query.has("maxCreated")).toBe(false);
      expect(fresh.body.offset).toBe("0"); expect(fresh.body.count).toBe("11");
      expect(BigInt(fresh.body.maxCreated)).toBeGreaterThan(BigInt(first.body.maxCreated));
      expect(fresh.body.orders.map((order: { receiptId: string }) => order.receiptId)).toEqual([10,8,9,0,1].map(receipt));
      expect(fresh.body.orders[0]).toMatchObject(inserted);
      await expect(selected).toBeChecked();
      await expect(page.getByRole("region", { name: "Selected items", exact: true })).toHaveCount(0);
      await expect(page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(10)})`, exact: true })).not.toBeChecked();
      const counts = await control("counts");
      expect(counts).toMatchObject({ receiptPages: 3, imageBatches: 3, receiptDetails: 0, providerReads: 6, batches: 0, memberships: 0 });
      expect(counts.receiptQueries).toEqual([
        { limit: "5", offset: "0", max_created: first.body.maxCreated, sort_on: "created", sort_order: "desc" },
        { limit: "5", offset: "5", max_created: first.body.maxCreated, sort_on: "created", sort_order: "desc" },
        { limit: "5", offset: "0", max_created: fresh.body.maxCreated, sort_on: "created", sort_order: "desc" },
      ]);
      await info.attach("newest-cutoff-pages.json", { body: Buffer.from(JSON.stringify({ first: first.body, next: next.body, fresh: fresh.body })), contentType: "application/json" });
      await screenshot(page, info, "newest-first-fresh-load.png");
      await load("Next page of items");
      await expect(page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(5)})`, exact: true })).toBeChecked();
    });

    test("missing, failed and browser-unloadable picker images never remove or disable items", async ({ page }, info) => {
      await control("reset", { configured: true }); await control("picker-details"); await control("picker-images", { mode: "partial" });
      await page.route("https://i.etsystatic.com/fixture-picker/purchased-a.png", route => route.abort());
      await page.goto("/fulfillment/new"); await page.getByRole("button", { name: "Load items", exact: true }).click(); await idle(page);
      const first = page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(0)})`, exact: true });
      const second = page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(0, 1)})`, exact: true });
      await expect(first.locator("..").getByRole("img")).toHaveCount(0);
      await expect(second.locator("..").getByRole("img")).toHaveCount(0);
      await expect(page.getByText("Image unavailable", { exact: true })).toHaveCount(0);
      await first.check(); await second.check();
      await control("picker-images", { mode: "failed" });
      const loaded = page.waitForResponse(response => response.url().includes("/api/app/fulfillment/etsy/orders?"));
      await page.getByRole("button", { name: "Load items", exact: true }).click(); await idle(page);
      expect((await loaded).status()).toBe(200);
      await expect(page.getByRole("checkbox", { name: /^Select Synthetic/ })).toHaveCount(10);
      await expect(page.getByRole("region", { name: "Etsy items", exact: true }).getByRole("img")).toHaveCount(0);
      await expect(page.getByText("Image unavailable", { exact: true })).toHaveCount(0);
      await expect(first).toBeChecked(); await expect(second).toBeChecked();
      await expect(page.getByRole("button", { name: "Review selected items" })).toBeEnabled();
      expect(await control("counts")).toMatchObject({ receiptPages: 2, imageBatches: 2, receiptDetails: 0, batches: 0, memberships: 0 });
      await screenshot(page, info, "picker-images-unavailable.png");
    });

    test("Load items recovers actual credential refresh only after an explicit fresh-page retry", async ({ page }, info) => {
      await control("reset", { configured: true });
      const before = await control("counts"), revision = Number(before.connectionRevision);
      const requests: URL[] = [], mutations: string[] = [];
      page.on("request", request => {
        const url = new URL(request.url());
        if (url.pathname === "/api/app/fulfillment/etsy/orders") requests.push(url);
        if (url.pathname.startsWith("/api/app/fulfillment/") && request.method() !== "GET") mutations.push(url.pathname);
      });
      await page.goto("/fulfillment/new"); await control("expire-credential");
      const first = page.waitForResponse(response => response.url().includes("/api/app/fulfillment/etsy/orders?"));
      await page.getByRole("button", { name: "Load items", exact: true }).click();
      const changed = await first; expect(changed.status()).toBe(409);
      expect(await changed.json()).toMatchObject({ code: "connection_changed" });
      await expect(page.getByRole("status").first()).toHaveText("The Etsy connection changed. Check the connected shop and load items again.");
      await expect(page.getByRole("button", { name: "Load items", exact: true })).toBeEnabled();
      await expect(page.getByRole("checkbox", { name: /^Select Synthetic/ })).toHaveCount(0);
      expect(requests).toHaveLength(1); expect(requests[0].searchParams.get("expectedConnectionRevision")).toBe(String(revision));
      await screenshot(page, info, "load-items-revision-retry.png");
      await page.getByRole("button", { name: "Load items", exact: true }).click(); await idle(page);
      expect(requests).toHaveLength(2); expect(requests[1].searchParams.get("expectedConnectionRevision")).toBe(String(revision + 1));
      await page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(0)})`, exact: true }).check();
      await control("expire-credential");
      const continuation = page.waitForResponse(response => response.url().includes("/api/app/fulfillment/etsy/orders?"));
      await page.getByRole("button", { name: "Next page of items" }).click();
      expect((await continuation).status()).toBe(409);
      await expect(page.getByRole("status").first()).toHaveText("The Etsy connection changed. Check the connected shop and load items again.");
      await expect(page.getByRole("region", { name: "Selected items", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Review selected items" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Next page of items" })).toHaveCount(0);
      expect(requests).toHaveLength(3); expect(requests[2].searchParams.get("offset")).toBe("5");
      await page.getByRole("button", { name: "Load items", exact: true }).click(); await idle(page);
      expect(requests).toHaveLength(4);
      expect(requests[3].searchParams.get("expectedConnectionRevision")).toBe(String(revision + 2));
      expect(requests[3].searchParams.has("offset")).toBe(false); expect(requests[3].searchParams.has("maxCreated")).toBe(false);
      await expect(page.getByRole("checkbox", { name: /^Select Synthetic/ })).toHaveCount(10);
      await expect(page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(0)})`, exact: true })).not.toBeChecked();
      expect(mutations).toEqual([]);
      expect(await control("counts")).toMatchObject({ connectionRevision: revision + 2, refreshCalls: Number(before.refreshCalls) + 2, batches: 0, memberships: 0 });
      await screenshot(page, info, "load-items-revision-recovered.png");
    });

    test("Load items recovery never reuses stale configuration when its recheck fails", async ({ page }) => {
      await control("reset", { configured: true }); await page.goto("/fulfillment/new");
      await page.getByRole("button", { name: "Load items", exact: true }).click(); await idle(page);
      await page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(0)})`, exact: true }).check();
      await control("expire-credential");
      // Negative dependency failure only. The picker/refresh still goes through actual Nest.
      const assignment = "**/api/app/fulfillment/suppliers/bp/assignment";
      await page.route(assignment, route => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ code: "upstream_unavailable" }) }));
      await page.getByRole("button", { name: "Next page of items" }).click();
      await expect(page.getByRole("button", { name: "Check availability" })).toBeEnabled();
      await expect(page.getByRole("button", { name: "Load items", exact: true })).toHaveCount(0);
      await expect(page.getByRole("checkbox", { name: /^Select Synthetic/ })).toHaveCount(0);
      await page.unroute(assignment);
      await page.getByRole("button", { name: "Check availability" }).click(); await idle(page);
      await expect(page.getByRole("region", { name: "Selected items", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Review selected items" })).toHaveCount(0);
      await page.getByRole("button", { name: "Load items", exact: true }).click(); await idle(page);
      await expect(page.getByRole("checkbox", { name: /^Select Synthetic/ })).toHaveCount(10);
      expect(await control("counts")).toMatchObject({ batches: 0, memberships: 0 });
    });

    test("Load items retains anomalous Etsy variations as selectable identities without changing mapping", async ({ page }, info) => {
      await control("reset", { configured: true }); await control("picker-variants");
      await page.goto("/fulfillment/new");
      const loaded = page.waitForResponse(response => response.url().includes("/api/app/fulfillment/etsy/orders?"));
      await page.getByRole("button", { name: "Load items", exact: true }).click();
      const response = await loaded; expect(response.status()).toBe(200);
      const body = await response.json();
      expect(body.orders.map((order: { receiptId: string }) => order.receiptId)).toEqual([0, 1, 2, 3, 4].map(receipt));
      expect(body.nextOffset).toBe("5"); expect(body.offset).toBe("0");
      expect(body.unavailableVariantItems).toEqual([item(0), item(0, 1), item(1), item(1, 1), item(2), item(2, 1)]);
      await expect(page.getByRole("checkbox", { name: /^Select Synthetic/ })).toHaveCount(10);
      await expect(page.getByText("Variation details unavailable here. Review this item before export.", { exact: true })).toHaveCount(6);
      await expect(page.getByText("Color: Blue / Size: M · SKU Shirt-Collection_01-BP", { exact: true })).toHaveCount(4);
      await screenshot(page, info, "load-items-variation-warning.png");
      await page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(0, 1)})`, exact: true }).check();
      await page.getByRole("button", { name: "Next page of items" }).click(); await idle(page);
      await expect(page.getByText("Variation details unavailable here. Review this item before export.", { exact: true })).toHaveCount(0);
      await page.getByRole("checkbox", { name: `Select Synthetic, "Blue" Shirt (${item(5)})`, exact: true }).check();
      const created = page.waitForRequest(request => request.method() === "POST" && new URL(request.url()).pathname === "/api/app/fulfillment/drafts");
      await page.getByRole("button", { name: "Review selected items" }).click();
      expect((await created).postDataJSON().selection).toEqual([
        { receiptId: receipt(0), transactionId: item(0, 1) }, { receiptId: receipt(5), transactionId: item(5) },
      ]);
      await preview(page);
      await expect(page.getByRole("textbox", { name: `Lineitem sku for item ${item(0, 1)}`, exact: true })).toHaveValue("SYNTHETIC-BP-M-BLUE");
      await expect(page.getByRole("textbox", { name: `Lineitem sku for item ${item(5)}`, exact: true })).toHaveValue("SYNTHETIC-BP-M-BLUE");
      expect(await control("counts")).toMatchObject({ batches: 0, memberships: 0 });
      await screenshot(page, info, "load-items-unchanged-mapping.png");
    });

    test("Owner config, seven receipts/eight items, exact CSV, idempotent export and immutable history", async ({ page }, info) => {
      const exportCalls: { path: string; expectedRevision: number; idempotencyKey: string }[] = [];
      page.on("request", request => {
        const url = new URL(request.url());
        if (/\/api\/app\/fulfillment\/drafts\/[^/]+\/export$/.test(url.pathname)) {
          const body = request.postDataJSON(); exportCalls.push({ path: url.pathname.replace("/api/app/fulfillment/", ""), expectedRevision: body.expectedRevision, idempotencyKey: body.idempotencyKey });
        }
      });
      // Only synthetic image bytes are intercepted; every fulfillment response comes from Nest.
      await page.goto("/fulfillment/settings");
      await page.getByRole("combobox", { name: "Connected Etsy shop", exact: true }).selectOption("8");
      await page.getByLabel("Use BurgerPrints for this shop").check();
      await page.getByRole("button", { name: "Save assignment", exact: true }).click();
      await expect(page.getByRole("status").first()).toContainText("Shop assignment saved");
      await page.getByRole("button", { name: "Add variant rule", exact: true }).click();
      await page.getByLabel("Rule 1 Option:Value 1", { exact: true }).fill("Color:Blue");
      await page.getByRole("button", { name: "Add option to rule 1", exact: true }).click();
      await page.getByLabel("Rule 1 Option:Value 2", { exact: true }).fill("Size:M");
      await page.getByLabel("Rule 1 BP SKU", { exact: true }).fill("SYNTHETIC-BP-M-BLUE");
      await page.getByRole("button", { name: "Save variant rules", exact: true }).click(); await expect(page.getByRole("status").first()).toContainText("Variant rules saved");
      await page.getByRole("button", { name: "Add artwork", exact: true }).click();
      await page.getByLabel("Artwork 1 code", { exact: true }).fill("01"); await page.getByLabel("Artwork 1 Design Front URL", { exact: true }).fill("https://assets.example.invalid/front-01.png");
      await page.getByRole("button", { name: "Save artwork", exact: true }).click(); await expect(page.getByRole("status").first()).toContainText("Artwork saved");
      await page.getByLabel("Sample option 1", { exact: true }).fill("Size"); await page.getByLabel("Sample value 1", { exact: true }).fill("M");
      await page.getByRole("button", { name: "Add sample option" }).click(); await page.getByLabel("Sample option 2", { exact: true }).fill("Color"); await page.getByLabel("Sample value 2", { exact: true }).fill("Blue");
      await page.getByLabel("Sample Etsy SKU", { exact: true }).fill("Shirt-Collection_01-BP"); await page.getByRole("button", { name: "Preview sample match" }).click();
      await expect(page.getByRole("status").filter({ hasText: "BP SKU:" })).toContainText("SYNTHETIC-BP-M-BLUE");
      const current = await browserCall(page, "suppliers/bp/mappings");
      expect(current.status).toBe(200);
      const duplicate = await browserCall(page, "suppliers/bp/mappings", "PUT", { expectedRevision: current.body.revision, rules: [...current.body.rules, ...current.body.rules] });
      expect(duplicate.status).toBe(409); expect(duplicate.body.code).toBe("duplicate_mapping");
      await page.getByLabel("Paste catalog CSV").fill("sku,product,facility,color,size\nSYNTHETIC-BP-M-BLUE,Synthetic tee,Test,Blue,M");
      await page.getByRole("button", { name: "Preview catalog import" }).click(); await expect(page.getByText("Affected references: None")).toBeVisible();
      await page.getByRole("button", { name: "Apply catalog import" }).click(); await expect(page.getByRole("status").first()).toContainText("Catalog applied atomically");
      await screenshot(page, info, "live-settings.png");
      await pick(page, [0,1,2,3,4,5,6], true); await expect(page.locator("tbody tr")).toHaveCount(8);
      await expect(page.getByRole("button", { name: "Confirm CSV export", exact: true })).toBeDisabled();
      await page.getByRole("textbox", { name: `Shipping Zip for item ${item(0)}`, exact: true }).fill("02108");
      await page.getByRole("button", { name: "Save corrections and refresh" }).click(); await preview(page);
      await expect(page.getByRole("textbox", { name: `Shipping Zip for item ${item(0,1)}`, exact: true })).toHaveValue("02108");
      expect((await control("counts")).originalZip).toBeNull();
      await screenshot(page, info, "live-preview.png");
      await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click();
      await expect(page.getByRole("table", { name: "Final CSV rows" }).locator("tbody tr")).toHaveCount(8);
      const sheet = await finalCsvGrid(page);
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "Save & download CSV" }).click();
      const file = await download;
      await expect(page.getByRole("heading", { name: "CSV export saved" })).toBeVisible();
      expect(exportCalls.length).toBeGreaterThanOrEqual(2); expect(new Set(exportCalls.map(call => JSON.stringify(call))).size).toBe(1);
      const confirmation = exportCalls[0];
      const replay = await browserCall(page, confirmation.path, "POST", { expectedRevision: confirmation.expectedRevision, idempotencyKey: confirmation.idempotencyKey });
      expect(replay.status).toBe(200); expect(replay.body.state).toBe("exported"); expect(replay.body.batch).toMatchObject({ orderCount: 7, itemCount: 8 });
      expect(await control("counts")).toMatchObject({ batches: 1, memberships: 8 });
      await file.saveAs(info.outputPath("synthetic-owner-review.csv"));
      const bytes = readFileSync((await file.path())!); const rows = parseCsv(bytes.toString());
      expect(sheet).toEqual(rows);
      expect(rows[0]).toEqual(csvHeader.split(",")); expect(rows[0]).toHaveLength(63); expect(rows).toHaveLength(9);
      for (const row of rows.slice(1)) { expect(row).toHaveLength(63); expect(row.flatMap((value, i) => value ? [i] : [])).toEqual([0,2,3,4,5,6,7,9,10,11,12,14,16,40,44]); }
      expect(new Set(rows.slice(1).map(row => row[0])).size).toBe(7); expect(rows[1][10]).toBe("02108"); expect(rows[1][44]).toBe(item(0)); expect(rows[1][3]).toBe('Synthetic, "Blue" Shirt');
      expect(bytes.subarray(0,3).equals(Buffer.from([0xef,0xbb,0xbf]))).toBe(false);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(replay.body.batch.csvSha256);
      const settings = await browserCall(page, "suppliers/bp/artwork");
      expect((await browserCall(page, "suppliers/bp/artwork", "PUT", { expectedRevision: settings.body.revision, entries: [{ code: "01", url: "https://assets.example.invalid/changed.png" }] })).status).toBe(200);
      await page.getByRole("button", { name: "Back to exports" }).click(); const card = page.getByRole("button", { name: /^Open export details:.*8 items$/ });
      await card.click(); await expect(page.getByRole("dialog", { name: "Export details" })).toBeVisible(); await screenshot(page, info, "live-history-drawer.png");
      const original = page.waitForEvent("download"); await page.getByRole("button", { name: "Download original CSV" }).click(); expect(readFileSync((await (await original).path())!)).toEqual(bytes);
      await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).not.toBeVisible(); await expect(card).toBeFocused();
      await screenshot(page, info, "live-history.png");
      await pick(page, [1]); await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click(); await page.getByRole("button", { name: "Save & download CSV" }).click();
      await expect(page.getByRole("status").first()).toContainText("An item already belongs to another export"); expect(await control("counts")).toMatchObject({ batches: 1, memberships: 8 });
    });

    test("partial selection, all fifteen editable fields, manual precedence and stale/failure recovery", async ({ page }, info) => {
      await control("reset", { configured: true }); await pick(page, [0], true);
      await page.getByRole("button", { name: `Remove item ${item(0,1)}`, exact: true }).click(); await preview(page); await expect(page.locator("tbody tr")).toHaveCount(1);
      const values: Record<string, string> = { A: "Manual order", C: "2", D: "Manual Unicode Tên", E: "Manual SKU", F: "Manual ref", G: "Synthetic Manual Recipient", H: "123 Fixture Street, Unit 4", J: "Toronto", K: "M5V2T6", L: "ON", M: "CA", O: "https://assets.example.invalid/manual-art.png", Q: "https://assets.example.invalid/manual-mock.png", AO: "express", AS: "123" };
      for (const field of fields) {
        const name = `${field.label} for item ${item(0)}`;
        if (field.key === "AO") await page.getByRole("combobox", { name, exact: true }).selectOption(values[field.key]);
        else await page.getByRole("textbox", { name, exact: true }).fill(values[field.key]);
      }
      await page.getByRole("button", { name: "Save corrections and refresh" }).click(); await preview(page);
      for (const field of fields) {
        const cell = page.getByRole(field.key === "AO" ? "combobox" : "textbox", { name: `${field.label} for item ${item(0)}`, exact: true });
        await expect(cell).toHaveValue(values[field.key]); await expect(cell.locator("..")).toContainText("Manual");
      }
      expect((await control("counts")).originalZip).toBeNull();
      const reusable = await browserCall(page, "suppliers/bp/mappings"); expect(reusable.body.rules[0].sku).toBe("SYNTHETIC-BP-M-BLUE");
      await page.getByRole("button", { name: `Use automatic Lineitem name for item ${item(0)}`, exact: true }).click();
      await page.getByRole("button", { name: "Save corrections and refresh" }).click(); await preview(page);
      await expect(page.getByRole("textbox", { name: `Lineitem name for item ${item(0)}`, exact: true })).toHaveValue('Synthetic, "Blue" Shirt');
      await control("source", { mode: "changed" });
      await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click(); await page.getByRole("button", { name: "Save & download CSV" }).click();
      await expect(page.getByRole("status").first()).toContainText("Source information changed"); await expect(page.getByRole("table", { name: "Final CSV rows" })).toBeVisible(); await page.getByRole("button", { name: "Back to review" }).click(); await expect(page.getByRole("button", { name: "Confirm CSV export", exact: true })).toBeDisabled();
      await control("source", { mode: "unavailable" }); await page.getByRole("button", { name: "Continue preview", exact: true }).click(); await idle(page);
      await expect(page.getByRole("button", { name: "Confirm CSV export", exact: true })).toBeDisabled(); expect(await control("counts")).toMatchObject({ batches: 0, memberships: 0 });
      await control("source", { mode: "changed" }); await preview(page);
      await expect(page.getByRole("textbox", { name: `Lineitem name for item ${item(0)}`, exact: true })).toHaveValue("Changed synthetic source");
      await expect(page.getByRole("textbox", { name: `Shipping Zip for item ${item(0)}`, exact: true })).toHaveValue("M5V2T6");
      await expect(page.getByRole("button", { name: "Confirm CSV export", exact: true })).toBeEnabled(); await screenshot(page, info, "live-stale-recovery.png");
    });

    test("actual authorization and CSRF denial hide shipping details and leave no new batch", async ({ page, context }, info) => {
      await control("reset", { configured: true }); await pick(page, [1]);
      const denied = await browserCall(page, "drafts", "POST", { shopId: "8", expectedConnectionRevision: 1, selection: [{ receiptId: receipt(1), transactionId: item(1) }] }, false);
      expect(denied.status).toBe(403); expect(denied.body.code).toBe("csrf_denied");
      await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click(); await page.getByRole("button", { name: "Save & download CSV" }).click();
      await expect(page.getByRole("heading", { name: "CSV export saved" })).toBeVisible();
      await page.getByRole("button", { name: "Back to exports" }).click(); await page.getByRole("button", { name: /^Open export details:/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible(); await control("authority", { owner: false });
      await page.getByRole("button", { name: "Download original CSV" }).click();
      await expect(page.getByText("Current access could not be confirmed. Private fulfillment details are hidden. Check your session.", { exact: true })).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0); await expect(page.getByText("Synthetic Recipient", { exact: true })).toHaveCount(0);
      expect((await browserCall(page, "batches")).status).toBe(403); expect(await control("counts")).toMatchObject({ batches: 1, memberships: 1 });
      const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
      for (const value of ["Synthetic Recipient", "123 Fixture Street", fixture().accessToken, fixture().refreshToken]) expect(storage.includes(value)).toBe(false);
      await screenshot(page, info, "live-authority-denied.png");
      await session(context, true); await page.goto("/fulfillment/new"); await expect(page.getByText("Fulfillment is currently available to workspace Owners only.")).toBeVisible();
      await context.clearCookies(); await page.goto("/fulfillment/settings"); await expect(page).toHaveURL(/\/login\?returnTo=%2Ffulfillment%2Fsettings$/);
    });
  });
}
