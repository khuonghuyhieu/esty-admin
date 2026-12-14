import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync, lstatSync } from "node:fs";
import { readSessionConfig } from "../../src/features/app-session/config.ts";
import { newContext, sealCookie } from "../../src/features/app-session/cookies.ts";
import { FulfillmentFixture, apiGolden, fileGolden } from "./fulfillment-fixture.ts";
import { finalCsvGrid } from "./final-csv";
import { fulfillmentLiveTests } from "./fulfillment-live";
import { syntheticCsv, syntheticFileRows, syntheticWorkbook } from "./etsy-file-fixture";
import { parseEtsyCsv } from "../../src/features/fulfillment/etsy-file.ts";

async function expectReviewToolbar(page: Page) {
  const grid = page.getByRole("region", { name: "Editable export preview" });
  const confirm = page.getByRole("button", { name: "Confirm CSV export", exact: true });
  await expect(page.getByRole("region", { name: "Selected items for review" })).toHaveCount(0);
  await expect(page.getByText("Resolve all field issues and review current BP settings before export.")).toHaveCount(0);
  await expect(grid.getByRole("button", { name: "Confirm CSV export" })).toHaveCount(0);
  await expect(confirm).toBeVisible();
  const action = (await confirm.boundingBox())!;
  const viewport = (await grid.boundingBox())!;
  expect(action.y + action.height).toBeLessThanOrEqual(viewport.y);
  expect(Math.abs(action.x + action.width - viewport.x - viewport.width)).toBeLessThan(3);
}

async function session(context: BrowserContext, member = false) {
  const path = process.env.APP_SESSION_FIXTURE_PATH!;
  if (!path || !/bp-fe-session-[^/]+\/fixture\.json$/.test(path) || (lstatSync(path).mode & 0o777) !== 0o600) throw new Error("Owned synthetic012 session fixture required");
  const fixture = JSON.parse(readFileSync(path, "utf8"));
  if (fixture.nonce !== process.env.APP_SESSION_E2E_RUN_ID || fixture.profile !== "012") throw new Error("Mismatched synthetic012 session");
  const config = readSessionConfig(fixture.webEnv), auth = newContext();
  await context.addCookies([
    { name: config.names.context, value: sealCookie(config, "context", auth), url: config.origin, httpOnly: true, sameSite: "Lax" },
    { name: config.names.session, value: sealCookie(config, "session", { accessToken: member ? `${fixture.accessToken}-member` : fixture.accessToken, refreshToken: fixture.refreshToken, expiresAt: Math.floor(Date.now() / 1000) + 3600, generation: auth.generation }), url: config.origin, httpOnly: true, sameSite: "Lax" },
  ]);
}
async function boundary(target: Page | BrowserContext, fixture = new FulfillmentFixture()) {
  await target.route("**/api/app/fulfillment/**", async route => {
    const response = await fixture.respond(route.request().url(), route.request().method(), route.request().postDataJSON() ?? undefined);
    await route.fulfill({ ...response, headers: { "cache-control": "private, no-store" } });
  });
  await target.route("**/api/app/integrations/etsy", async route => { await route.fulfill(await fixture.respond(route.request().url(), "GET")); });
  return fixture;
}
async function choose(page: Page, fixture: FulfillmentFixture, siblings = true) {
  await page.goto("/fulfillment/new");
  await page.getByRole("button", { name: "Load items", exact: true }).click();
  await page.getByRole("checkbox", { name: `Select Synthetic studio tee 1 (${fixture.orders[0].items[0].transactionId})`, exact: true }).check();
  if (siblings) await page.getByRole("checkbox", { name: `Select Synthetic sibling tote (${fixture.orders[0].items[1].transactionId})`, exact: true }).check();
  await page.getByRole("button", { name: "Review selected items" }).click();
}
async function correct(page: Page, fixture: FulfillmentFixture) {
  await page.getByRole("textbox", { name: `Shipping Zip for item ${fixture.orders[0].items[0].transactionId}`, exact: true }).fill("00123");
  await page.getByRole("textbox", { name: `Shipping Address1 for item ${fixture.orders[0].items[0].transactionId}`, exact: true }).fill("12 Test Lane, Unit 02");
  await page.getByRole("button", { name: "Save corrections and refresh" }).click();
}
async function screenshot(page: Page, path: string) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path, fullPage: true });
}

test.describe("test-only UI fixtures", () => {
test.skip(process.env.APP_SESSION_E2E_PROFILE !== "012", "Requires the synthetic UI-only profile");
test.beforeEach(async ({ context }) => { await session(context); });

test("Orders opens the wizard in place and keeps supplier navigation separate", async ({ page }, info) => {
  await boundary(page);
  const sidebar = page.getByRole("navigation", { name: "Application", exact: true });
  const openSidebar = async () => {
    if (page.viewportSize()!.width < 1024) await page.getByRole("button", { name: "Open sidebar" }).click();
  };
  const parent = sidebar.getByRole("link", { name: "Fulfillments", exact: true });
  const active = sidebar.locator('a[aria-current="page"]');
  await page.goto("/fulfillment/settings");
  await expect(page.getByLabel("Rule 1 BP SKU")).toBeVisible();
  await openSidebar();
  await expect(active).toHaveText(["Suppliers"]);
  const children = sidebar.getByRole("group", { name: "Fulfillments" }).getByRole("link");
  await expect(children).toHaveText(["Orders", "Suppliers"]);
  const parentX = await parent.evaluate(link => link.getBoundingClientRect().left);
  for (const child of await children.all()) expect(await child.evaluate(link => link.getBoundingClientRect().left)).toBeGreaterThan(parentX);
  await screenshot(page, info.outputPath("fulfillments-sidebar.png"));
  await parent.press("Enter");
  await expect(page).toHaveURL("/fulfillment");
  const tabs = page.getByRole("navigation", { name: "Orders" });
  await expect(tabs).toHaveCount(0);
  const create = page.getByRole("button", { name: "Create export", exact: true });
  const back = page.getByRole("button", { name: "Back to exports" });
  await expect(create).toHaveCount(1);
  await create.press("Enter");
  const steps = page.getByRole("list", { name: "Export steps" });
  await expect(steps.locator('[aria-current="step"]')).toContainText("Select items");
  await expect(steps.getByRole("button")).toHaveCount(0);
  await expect(page).toHaveURL("/fulfillment");
  await expect(create).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review selected items" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Etsy items" })).toHaveCount(0);
  await page.getByRole("radio", { name: "Load from Etsy" }).press("Tab");
  await expect(page.getByRole("combobox", { name: "Etsy shop" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Load items", exact: true })).toBeFocused();
  await back.click();
  await expect(create).toBeVisible();
  await create.click();
  await expect(steps).toBeVisible();
  await openSidebar();
  await expect(active).toHaveText(["Orders"]);
  await parent.click();
  await expect(create).toBeVisible();
  await openSidebar();
  await expect(active).toHaveText(["Orders"]);
  await sidebar.getByText("Suppliers").click();
  const region = page.getByRole("region", { name: "Supported suppliers" });
  const table = region.getByRole("table", { name: "Supported suppliers" });
  await expect(table.getByRole("row").nth(1)).toContainText("12001");
  await expect(table.getByRole("cell", { name: "Enabled" })).toBeVisible();
  await screenshot(page, info.outputPath("suppliers.png"));
  const bp = table.getByRole("link", { name: "BurgerPrints" });
  await region.focus();
  await page.keyboard.press("Tab");
  await expect(bp).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/suppliers\/bp$/);
  await expect(page.getByLabel("Rule 1 BP SKU")).toBeVisible();
  await expect(tabs).toHaveCount(0);
  await screenshot(page, info.outputPath("bp-settings.png"));
  await openSidebar();
  await expect(active).toHaveText(["Suppliers"]);
  if (page.viewportSize()!.width < 1024) await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Back to suppliers" }).click();
  await expect(table).toBeVisible();
  await openSidebar();
  await expect(active).toHaveText(["Suppliers"]);
  await sidebar.getByText("Orders").click();
  await expect(create).toBeVisible();
});

test("supplier list reads only assignment and distinguishes absent and unavailable data", async ({ page }) => {
  const fixture = await boundary(page);
  fixture.assignment = { supplier: "bp", enabled: false, shopId: null, revision: 1 };
  const reads: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/app/fulfillment/") || path === "/api/app/integrations/etsy") reads.push(path);
  });
  await page.goto("/suppliers");
  await expect(page.getByRole("cell", { name: "Unassigned" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Disabled" })).toBeVisible();
  expect(reads).toEqual(["/api/app/fulfillment/suppliers/bp/assignment"]);
  await page.route("**/suppliers/bp/assignment", route => route.fulfill({ status: 503, json: { code: "unavailable" } }));
  await page.reload();
  await expect(page.getByText(/Assignment unavailable/)).toBeVisible();
  await expect(page.getByText("Unassigned")).toHaveCount(0);
});

test("supplier and legacy routes preserve member denial and signed-out return paths", async ({ page, context }) => {
  await session(context, true);
  const reads: string[] = [];
  await page.route("**/api/app/fulfillment/**", route => { reads.push(route.request().url()); return route.abort(); });
  const paths = ["/suppliers", "/suppliers/bp", "/fulfillment/settings"];
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByText(/Only an Owner can/)).toBeVisible();
    if (page.viewportSize()!.width < 1024) await page.getByRole("button", { name: "Open sidebar" }).click();
    await expect(page.getByRole("link", { name: "Fulfillments", exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "Fulfillments" }).getByRole("link")).toHaveText(["Orders"]);
    if (page.viewportSize()!.width < 1024) await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Save assignment" })).toHaveCount(0);
  }
  expect(reads).toEqual([]);
  await context.clearCookies();
  for (const path of paths) {
    await page.goto(path);
    await expect(page).toHaveURL(`/login?returnTo=${encodeURIComponent(path)}`);
  }
});

for (const extension of ["csv", "xlsx"]) test(`Pack ${extension} uses saved exact settings locally and allows manual correction`, async ({ page }, info) => {
  const fixture = await boundary(page);
  fixture.catalog.items = [];
  await page.goto("/fulfillment/settings");
  await expect(page.getByLabel("Rule 1 match mode")).toHaveValue("subset");
  await page.getByLabel("Rule 1 match mode").selectOption("exact");
  await page.getByRole("button", { name: "Add ignored label to rule 1" }).click();
  await page.getByLabel("Rule 1 ignored label 1").fill("Enter Your Name");
  await page.getByLabel("Rule 1 Option:Value 1").fill("Pack:No Box - Pack 1");
  await page.getByLabel("Rule 1 Option:Value 2").fill("Style:Heart shape & Blue");
  await page.getByLabel("Rule 1 BP SKU").fill("USTG5000-AshGrey-S");
  await page.getByRole("button", { name: "Save variant rules" }).click();
  await expect(page.getByRole("status").first()).toContainText("Variant rules saved");
  expect(fixture.mappings.rules[0]).toEqual({ matchMode: "exact", ignoredLabels: ["Enter Your Name"], sku: "USTG5000-AshGrey-S",
    variants: [{ name: "Pack", value: "No Box - Pack 1" }, { name: "Style", value: "Heart shape & Blue" }] });
  const mockup = "https://assets.example.test/file-mockup.png";
  const optional = page.getByLabel("Artwork 1 Mockup Front URL");
  await optional.fill(mockup);
  await page.getByRole("button", { name: "Save artwork" }).click();
  await expect(page.getByRole("status").first()).toContainText("Artwork saved");
  await page.reload();
  await expect(optional).toHaveValue(mockup);
  if (extension === "csv") {
    await optional.clear();
    await page.getByRole("button", { name: "Save artwork" }).click();
    await expect(page.getByRole("status").first()).toContainText("Artwork saved");
    expect(fixture.artwork.entries[0]).not.toHaveProperty("mockupFrontUrl");
  }
  await screenshot(page, info.outputPath("exact-settings.png"));
  await page.goto("/fulfillment/new");
  await page.getByLabel("Import Etsy file").check();
  const rows = [syntheticFileRows[0].with(6, "Pack:No Box - Pack 1,Style:Heart shape &amp; Blue,Enter Your Name:Owen"), syntheticFileRows[1].with(6, "Pack:1,Unknown:keep")];
  rows[1][3] = "Patch-Studio_02-BP";
  const upload = page.getByLabel("Choose a CSV or XLSX file", { exact: true });
  await expect(upload).toHaveAccessibleDescription("Up to 5 MB · 5,000 rows · First worksheet only");
  await page.getByRole("radio", { name: "Import Etsy file" }).press("Tab");
  await expect(page.getByRole("combobox", { name: "Etsy shop" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(upload).toBeFocused();
  await expect(upload.locator("..")).toHaveCSS("text-decoration-line", "underline");
  const reviewItems = page.getByRole("button", { name: "Review selected items" });
  await expect(reviewItems).toHaveCount(0);
  await screenshot(page, info.outputPath("upload-empty.png"));
  const chooser = page.waitForEvent("filechooser");
  await upload.press("Enter");
  const input = { name: `pack.${extension}`, mimeType: "application/octet-stream",
    buffer: extension === "csv" ? Buffer.from(syntheticCsv(rows)) : Buffer.from(syntheticWorkbook(rows)) };
  await (await chooser).setFiles(input);
  const panel = page.getByRole("region", { name: "Etsy items", exact: true });
  const items = panel.getByRole("checkbox");
  await expect(items).toHaveCount(rows.length);
  await expect(panel.locator('input[type="file"]')).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Review selected items" })).toBeDisabled();
  await expect(panel.getByRole("region")).toHaveCount(0);
  const search = panel.getByLabel("Find order, SKU or title");
  const from = panel.getByLabel("Sale date from");
  const to = panel.getByLabel("Sale date to");
  await from.fill("2026-08-03");
  await to.fill("2026-08-01");
  await expect(panel.getByRole("alert")).toContainText("end date");
  await to.clear();
  await from.clear();
  await expect(items).toHaveCount(rows.length);
  await expect(page.getByText(/(?:CSV|XLSX) loaded/)).toHaveCount(0);
  await expect(page.getByText(/\d+ matching items?|\d+ items? selected/)).toHaveCount(0);
  if (page.viewportSize()!.width >= 1024) {
    const controls = [search, from, to, reviewItems];
    const bottoms = await Promise.all(controls.map(control => control.evaluate(node => node.getBoundingClientRect().bottom)));
    expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThanOrEqual(1);
  }
  await page.getByLabel(`Select ${rows[0][1]} (${rows[0][4]})`).check();
  await page.getByLabel("Choose another CSV or XLSX file").setInputFiles(input);
  await expect(page.getByLabel(`Select ${rows[0][1]} (${rows[0][4]})`)).not.toBeChecked();
  for (const row of rows) await page.getByLabel(`Select ${row[1]} (${row[4]})`).check();
  await page.getByRole("button", { name: "Review selected items" }).click();
  await expect(page.getByLabel("Lineitem sku for item 9100000001")).toHaveValue("USTG5000-AshGrey-S");
  await expect(page.getByLabel("Design front url for item 9100000001")).toHaveValue(fixture.artwork.entries[0].url);
  const automatic = extension === "csv" ? fixture.artwork.entries[0].url : mockup;
  const q = page.getByLabel("Mockup front url for item 9100000001", { exact: true });
  await expect(q).toHaveValue(automatic);
  await q.fill("https://assets.example.test/manual.png");
  await page.getByRole("button", { name: "Select items", exact: true }).press("Enter");
  for (const row of rows) await expect(page.getByLabel(`Select ${row[1]} (${row[4]})`)).toBeChecked();
  await expect(items).toHaveCount(rows.length);
  await expect(page.getByLabel("Choose another CSV or XLSX file")).toBeEnabled();
  await expect(page.getByRole("region", { name: "Selected items", exact: true })).toHaveCount(0);
  await screenshot(page, info.outputPath("upload-back.png"));
  await search.fill("no matching title");
  await expect(items).toHaveCount(0);
  await expect(panel.getByText(/No items match these filters/)).toBeVisible();
  await expect(panel.getByRole("button", { name: "Review selected items" })).toBeEnabled();
  await expect(page.getByText(/\d+ matching items?|\d+ items? selected/)).toHaveCount(0);
  await expect(reviewItems).toBeEnabled();
  await reviewItems.click();
  await expect(q).toHaveValue("https://assets.example.test/manual.png");
  await page.getByLabel("Use automatic Mockup front url for item 9100000001").click();
  await expect(q).toHaveValue(automatic);
  const missing = page.getByLabel("Mockup front url for item 9100000002", { exact: true });
  await expect(missing).toHaveValue("");
  await expect(missing).toHaveAttribute("aria-invalid", "true");
  await missing.fill("https://assets.example.test/manual.png");
  await expect(missing).toHaveAttribute("aria-invalid", "false");
  await expectReviewToolbar(page);
  await expect(page.getByRole("rowheader").filter({ hasText: "9100000002" })).toContainText("Original variations: Pack:1,Unknown:keep");
  const manual = page.getByLabel("Lineitem sku for item 9100000002", { exact: true });
  await expect(manual).toHaveAccessibleDescription(/Invalid or ambiguous/);
  await manual.click();
  await expect(manual).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(manual).toBeFocused();
  await expect(manual).not.toHaveCSS("box-shadow", "none");
  await expect(manual).toHaveAttribute("aria-invalid", "true");
  await manual.fill("MANUAL");
  await expect(manual).toHaveAttribute("aria-invalid", "false");
  await page.getByLabel("Use automatic Lineitem sku for item 9100000002").click();
  await expect(manual).toHaveAccessibleDescription(/Invalid or ambiguous/);
  expect(fixture.drafts.size).toBe(0);
  const review = page.getByRole("region", { name: "Editable export preview" });
  await expect(review.getByRole("table", { name: "Editable export preview", exact: true })).toBeVisible();
  await expect(review.locator("..")).toHaveCSS("border-right-width", "2px");
  await expect(review.locator("..")).toHaveCSS("padding", "16px");
  await expect(review).toHaveCSS("border-right-width", "0px");
  await expect(review.getByRole("columnheader").last()).toHaveCSS("border-right-width", "0px");
  await review.focus();
  await review.evaluate(element => { element.scrollLeft = 0; });
  await expect.poll(() => review.evaluate(element => element.scrollLeft)).toBe(0);
  await screenshot(page, info.outputPath("pack-review.png"));
  const width = await review.evaluate(element => element.clientWidth);
  await review.press("ArrowRight");
  await expect.poll(() => review.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  expect(await review.evaluate(element => element.clientWidth)).toBe(width);
  await page.emulateMedia({ forcedColors: "active" });
  await expect(review).toHaveCSS("outline-style", "solid");
  await page.emulateMedia({ forcedColors: "none" });
});

for (const code of ["already_exported", "stale_preview", "invalid_export", "invalid_request"]) test(`file rejection ${code} keeps the final rows until explicit review`, async ({ page }) => {
  await boundary(page);
  await page.goto("/fulfillment/new");
  await page.getByLabel("Import Etsy file").check();
  const rows = [syntheticFileRows[0].with(6, "Color:Natural,Size:M")];
  await page.locator("input[type=file]").setInputFiles({ name: "order.csv", mimeType: "text/csv", buffer: Buffer.from(syntheticCsv(rows)) });
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Review selected items" }).click();
  const city = page.getByLabel("Shipping City for item 9100000001", { exact: true });
  await city.fill("Manual City");
  await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click();
  const final = page.getByRole("table", { name: "Final CSV rows" });
  const save = page.getByRole("button", { name: "Save & download CSV" });
  const back = page.getByRole("button", { name: "Back to review" });
  const pending = page.waitForRequest("**/fulfillment/file-exports");
  const gate = Promise.withResolvers<void>();
  await page.route("**/fulfillment/file-exports", async route => {
    await gate.promise;
    await route.fulfill({ status: code.startsWith("invalid") ? 400 : 409, json: { code } });
  });
  await save.click();
  await pending;
  await page.keyboard.press("Escape");
  await expect(back).toBeDisabled();
  await expect(final).toContainText("Manual City");
  gate.resolve();
  await expect(back).toBeEnabled();
  await expect(save).toBeDisabled();
  await expect(final).toContainText("Manual City");
  await expect(page.getByRole("status").first()).toContainText(code === "already_exported" ? "already belongs" : code === "stale_preview" ? "BP settings changed" : "server rejected");
  if (code === "already_exported") await expect(page.getByRole("link", { name: "Open export history in a new tab" })).toHaveAttribute("href", "/fulfillment");
  await back.click();
  await expect(city).toHaveValue("Manual City");
});

for (const format of ["csv", "xlsx"]) test(`${format} shipping method is shared, restorable and exported per receipt`, async ({ page }, info) => {
  const fixture = await boundary(page);
  fixture.artwork.entries[0].mockupFrontUrl = "https://assets.example.test/file-only.png";
  await page.goto("/fulfillment/new");
  await page.getByLabel("Import Etsy file").check();
  const first = syntheticFileRows[0].with(6, "Color:Natural,Size:M");
  const rows = [first, first.with(4, "9100000002"), first.with(4, "9100000003").with(5, "8100000002")];
  await page.getByLabel("Choose a CSV or XLSX file").setInputFiles({
    name: `orders.${format}`, mimeType: "application/octet-stream",
    buffer: Buffer.from(format === "csv" ? syntheticCsv(rows) : syntheticWorkbook(rows)),
  });
  for (const row of rows) await page.getByLabel(`Select ${row[1]} (${row[4]})`).check();
  await page.getByRole("button", { name: "Review selected items" }).click();
  const method = (index: number) => page.getByLabel(`Shipping method for item ${rows[index][4]}`, { exact: true });
  const submit = page.getByRole("button", { name: "Confirm CSV export", exact: true });
  const automatic = format === "csv" ? "standard" : "";
  await expect(method(0)).toHaveValue(automatic);
  await expect(submit).toBeEnabled({ enabled: format === "csv" });
  for (const label of ["Name", "Reference item id"]) await expect(page.getByLabel(`${label} for item 9100000001`, { exact: true })).not.toBeEditable();
  const quantity = page.getByLabel("Lineitem quantity for item 9100000001", { exact: true });
  await quantity.fill("1.5");
  await expect(quantity).toHaveAttribute("aria-invalid", "true");
  await expect(submit).toBeDisabled();
  await quantity.fill("1");
  await method(0).selectOption("express");
  await expect(method(1)).toHaveValue("express");
  await expect(method(1).locator("..").getByText("Manual", { exact: true })).toBeVisible();
  await expect(method(2)).toHaveValue(automatic);
  await method(1).selectOption("");
  await expect(method(0)).toHaveAttribute("aria-invalid", "true");
  await expect(submit).toBeDisabled();
  await page.getByLabel("Use automatic Shipping method for item 9100000001").click();
  await expect(method(1)).toHaveValue(automatic);
  if (format === "csv") {
    await expect(method(1).locator("..").getByText("Default", { exact: true })).toBeVisible();
  } else {
    await expect(submit).toBeDisabled();
    await method(0).selectOption("standard");
  }
  await method(2).selectOption("express");
  const title = `Final file title, "${"LongText".repeat(80)}"`;
  await page.getByLabel("Lineitem name for item 9100000001", { exact: true }).fill(title);
  await screenshot(page, info.outputPath("shipping-review.png"));
  await submit.click();
  const orders = page.getByRole("table", { name: "Final CSV rows" });
  await expect(orders.locator("tbody tr")).toHaveCount(3);
  await expect(orders.locator("input, select, button, a")).toHaveCount(0);
  await expect(orders.getByRole("cell", { name: "standard" })).toHaveCount(2);
  await expect(orders.getByRole("cell", { name: "express" })).toHaveCount(1);
  await expect(orders.getByRole("cell", { name: title })).toBeVisible();
  expect(await orders.evaluate(table => table.parentElement!.scrollWidth > table.parentElement!.clientWidth)).toBe(true);
  await expect(orders.locator("xpath=../..").getByRole("button", { name: "Save & download CSV" })).toBeVisible();
  const viewport = page.getByRole("region", { name: "Final CSV rows" });
  await viewport.press("End");
  await expect(orders.getByRole("columnheader", { name: "BK Mockup Background Layer" })).toBeInViewport({ ratio: 0.95 });
  await expect(viewport).toBeFocused();
  await viewport.press("Home");
  await expect(orders.getByRole("columnheader", { name: "A Name", exact: true })).toBeInViewport({ ratio: 0.95 });
  await screenshot(page, info.outputPath("file-consent.png"));
  await page.getByRole("button", { name: "Back to review" }).press("Enter");
  await expect(submit).toBeFocused();
  await expect(method(2)).toHaveValue("express");
  await submit.click();
  await page.getByRole("button", { name: "Select items", exact: true }).press("Enter");
  await expect(page.getByRole("region", { name: "Etsy items" }).locator("input:checked")).toHaveCount(3);
  await page.getByRole("button", { name: "Review selected items" }).click();
  await expect(method(2)).toHaveValue("express");
  await submit.click();
  const sheet = await finalCsvGrid(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save & download CSV" }).click();
  expect(sheet).toEqual(parseEtsyCsv(fileGolden.toString()));
  expect(readFileSync(await (await download).path())).toEqual(fileGolden);
});

test("Owner settings save independently, preserve code01, resolve variants, reject duplicate rules and preview catalog", async ({ page }, info) => {
  const fixture = await boundary(page);
  await page.goto("/suppliers/bp");
  await expect(page.getByRole("heading", { name: "BurgerPrints settings", exact: true })).toBeVisible();
  await page.getByLabel("Use BurgerPrints for this shop").uncheck();
  await page.getByRole("button", { name: "Save assignment", exact: true }).click();
  await expect(page.getByRole("status").first()).toContainText("Shop assignment saved");
  expect(fixture.assignment.enabled).toBe(false);
  await page.getByLabel("Use BurgerPrints for this shop").check();
  await page.getByRole("button", { name: "Save assignment", exact: true }).click();
  await expect(page.getByRole("status").first()).toContainText("Shop assignment saved");
  await page.getByLabel("Rule 1 BP SKU", { exact: true }).fill("SYNTH-UPDATED-M");
  await page.getByRole("button", { name: "Save variant rules", exact: true }).click();
  await expect(page.getByRole("status").first()).toContainText("Variant rules saved");
  await page.getByLabel("Artwork 1 Design Front URL", { exact: true }).fill("https://assets.example.test/new-artwork.png");
  await page.getByRole("button", { name: "Save artwork", exact: true }).click();
  await expect(page.getByRole("status").first()).toContainText("Artwork saved");
  expect(fixture.artwork.entries[0].code).toBe("01");
  await page.getByLabel("Sample option 1", { exact: true }).fill("Size");
  await page.getByLabel("Sample value 1", { exact: true }).fill("M");
  await page.getByRole("button", { name: "Add sample option" }).click();
  await page.getByLabel("Sample option 2", { exact: true }).fill("Color");
  await page.getByLabel("Sample value 2", { exact: true }).fill("Natural");
  await page.getByLabel("Sample Etsy SKU", { exact: true }).fill("Tee-Studio_01-BP");
  await page.getByRole("button", { name: "Preview sample match" }).click();
  await expect(page.getByRole("status").filter({ hasText: "BP SKU:" })).toContainText("SYNTH-UPDATED-M");
  await page.getByRole("button", { name: "Add variant rule", exact: true }).click();
  await page.getByLabel("Rule 2 Option:Value 1", { exact: true }).fill("Size:M");
  await page.getByRole("button", { name: "Add option to rule 2", exact: true }).click();
  await page.getByLabel("Rule 2 Option:Value 2", { exact: true }).fill("Color:Natural");
  await page.getByLabel("Rule 2 BP SKU", { exact: true }).fill("DUPLICATE");
  await page.getByRole("button", { name: "Save variant rules", exact: true }).click();
  await expect(page.getByRole("status").first()).toContainText("Duplicate variant combination"); expect(fixture.mappings.rules).toHaveLength(1);
  await page.getByRole("button", { name: "Remove rule 2", exact: true }).click();
  await page.getByLabel("Paste catalog CSV").fill("sku,product,facility,color,size\nNEW-001,Fixture tee,Test,Natural,M\nNEW-001,Duplicate,Test,Natural,M");
  await page.getByRole("button", { name: "Preview catalog import" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Duplicate SKU keys" })).toBeVisible(); await expect(page.getByRole("button", { name: "Apply catalog import" })).toBeDisabled();
  await page.getByLabel("Paste catalog CSV").fill('sku,product,facility,color,size\nNEW-001,"Fixture, tee",Test,Natural,M');
  await page.getByRole("button", { name: "Preview catalog import" }).click();
  await expect(page.getByText("Affected references: SYNTH-UPDATED-M")).toBeVisible();
  await expect(page.getByRole("button", { name: "Apply catalog import" })).toBeDisabled();
  await page.getByLabel("Paste catalog CSV").fill('sku,product,facility,color,size\nNEW-001,"Fixture, tee",Test,Natural,M\nSYNTH-UPDATED-M,Existing mapped tee,Test,Natural,M');
  await page.getByRole("button", { name: "Preview catalog import" }).click();
  await expect(page.getByText("Affected references: None")).toBeVisible();
  await page.getByRole("button", { name: "Apply catalog import" }).click();
  await expect(page.getByRole("status").first()).toContainText("Catalog applied atomically"); expect(fixture.catalog.items[0].sku).toBe("NEW-001");
  await screenshot(page, info.outputPath("settings.png"));
});

test("history reflows equal cards, shows only row counts and returns keyboard focus after details", async ({ page }, info) => {
  const fixture = await boundary(page);
  await page.goto("/fulfillment");
  const cards = page.getByRole("button", { name: /^Open export details: Etsy shop .* UTC, BurgerPrints CSV saved,/ });
  await expect(cards).toHaveCount(1);
  const refresh = page.getByRole("button", { name: "Refresh export history", exact: true });
  await expect(refresh).toHaveAttribute("title", "Refresh export history");
  await expect(refresh).toHaveText("");
  const failure = Promise.withResolvers<void>();
  await page.route("**/api/app/fulfillment/batches", async route => {
    await failure.promise;
    await route.fulfill({ status: 503, json: { code: "unavailable" } });
  }, { times: 1 });
  await refresh.press("Enter");
  try {
    await expect(refresh).toBeDisabled();
    await expect(page.getByRole("status").first()).toContainText("Checking fulfillment");
  } finally { failure.resolve(); }
  await expect(page.getByRole("status").first()).toContainText("could not be completed");
  await expect(cards).toHaveCount(1);
  fixture.seedHistory();
  await refresh.click();
  await expect(cards).toHaveCount(8);
  await expect(page.getByRole("status").first()).toBeEmpty();
  const width = page.viewportSize()!.width;
  const sizes = width >= 1280 ? [[1440, 4], [1280, 4], [1100, 3], [720, 2]] : [[width, 1]];
  for (const [viewport, columns] of sizes) {
    await page.setViewportSize({ width: viewport, height: 900 });
    await expect.poll(() => cards.evaluateAll(nodes => {
      const rects = nodes.map(node => node.getBoundingClientRect());
      return {
        columns: rects.filter(rect => rect.top === rects[0].top).length,
        equal: rects.every(rect => Math.abs(rect.width - rects[0].width) < 1),
        fits: nodes.every(node => node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight),
        separate: rects.every((rect, i) => rects.slice(i + 1).every(other => other.left >= rect.right || other.top >= rect.bottom)),
      };
    })).toEqual({ columns, equal: true, fits: true, separate: true });
    const button = (await refresh.boundingBox())!, first = (await cards.first().boundingBox())!;
    expect(button.x).toBeCloseTo(first.x, 0);
    const gap = first.y - button.y - button.height;
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(12);
    await screenshot(page, info.outputPath(`history-${viewport}.png`));
  }
  for (const [index, label] of ["1 item", "3 items", "1 item", "2 items"].entries()) {
    const card = cards.nth(index);
    await expect(card.getByText(/^\d+ (items?|orders?)$/)).toHaveText([label]);
    await expect(card).not.toContainText(/\borders?\b/i);
    await expect(card.getByText("CSV saved")).toBeVisible();
  }
  const drawer = page.getByRole("dialog", { name: "Export details" });
  for (const [index, counts] of ["1 order / 1 item", "2 orders / 3 items"].entries()) {
    const card = cards.nth(index);
    await card.focus(); await page.keyboard.press("Enter");
    await expect(drawer).toContainText(counts);
    await expect(drawer.getByRole("button", { name: "Download original CSV" })).toBeVisible();
    await page.keyboard.press("Escape"); await expect(drawer).toBeHidden(); await expect(card).toBeFocused();
  }
  const older = page.getByRole("button", { name: "Load older exports" });
  await older.click(); await expect(cards).toHaveCount(9); await expect(older).toHaveCount(0);
  await expect(cards.last()).toHaveAccessibleName(/Dec 8, 2026/);
});

test("per-item selection, shared edits, automatic restore, confirmation and byte-identical history download", async ({ page }, info) => {
  const fixture = await boundary(page);
  fixture.artwork.entries[0].mockupFrontUrl = "https://assets.example.test/file-only.png";
  await choose(page, fixture);
  await expect(page.getByLabel(`Mockup front url for item ${fixture.orders[0].items[0].transactionId}`, { exact: true })).toHaveValue("https://assets.example.test/purchased-mockup.jpg");
  const apiMethod = page.getByLabel(`Shipping method for item ${fixture.orders[0].items[0].transactionId}`, { exact: true });
  await expect(apiMethod).toHaveValue("standard");
  await expect(apiMethod.locator("..").getByText("Etsy", { exact: true })).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Confirm CSV export", exact: true })).toBeDisabled();
  await correct(page, fixture);
  const sibling = fixture.orders[0].items[1].transactionId;
  await expect(page.getByRole("textbox", { name: `Shipping Zip for item ${sibling}`, exact: true })).toHaveValue("00123");
  await expect(page.getByRole("textbox", { name: `Shipping Address1 for item ${sibling}`, exact: true })).toHaveValue("12 Test Lane, Unit 02");
  await page.getByRole("button", { name: `Use automatic Shipping Zip for item ${sibling}`, exact: true }).click();
  await page.getByRole("button", { name: "Save corrections and refresh" }).click();
  await expect(page.getByRole("textbox", { name: `Shipping Zip for item ${sibling}`, exact: true })).toHaveValue("");
  await correct(page, fixture);
  for (const label of ["Name", "Lineitem quantity", "Reference item id"]) {
    await expect(page.getByLabel(`${label} for item ${sibling}`, { exact: true })).toHaveAttribute("readonly", "");
  }
  await expect(page.getByLabel(`Lineitem quantity for item ${sibling}`, { exact: true })).toHaveValue("2");
  await expect(page.getByRole("button", { name: "Confirm CSV export", exact: true })).toBeEnabled();
  await screenshot(page, info.outputPath("preview.png"));
  await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click();
  await expect(page.getByRole("region", { name: "Confirm CSV export" })).toBeVisible();
  expect(await finalCsvGrid(page)).toEqual(parseEtsyCsv(apiGolden.toString()));
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save & download CSV" }).click();
  await expect(page.getByRole("heading", { name: "CSV export saved" })).toBeVisible();
  const steps = page.getByRole("list", { name: "Export steps" });
  await expect(steps.locator('[aria-current="step"]')).toContainText("Save CSV");
  await expect(steps.getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Confirm CSV export" })).toHaveCount(0);
  const exported = [...fixture.batches.values()].at(-1)!;
  const file = await downloaded; await file.saveAs(info.outputPath("synthetic-owner-review.csv"));
  const bytes = readFileSync((await file.path())!);
  expect(bytes).toEqual(apiGolden);
  expect(exported.detail.batch.orderCount).toBe(1); expect(exported.detail.batch.itemCount).toBe(2);
  fixture.mappings.rules[0].sku = "CHANGED-AFTER-EXPORT";
  await page.getByRole("button", { name: "Back to exports" }).click();
  await expect(page).toHaveURL("/fulfillment");
  const card = page.getByRole("button", { name: /^Open export details:.*2 items$/ });
  await card.click(); await expect(page.getByRole("dialog", { name: "Export details" })).toBeVisible();
  await screenshot(page, info.outputPath("history-drawer.png"));
  const drawer = page.getByRole("dialog", { name: "Export details" });
  await drawer.hover();
  await page.mouse.wheel(0, 400);
  await expect.poll(() => drawer.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  const original = page.waitForEvent("download"); await page.getByRole("button", { name: "Download original CSV" }).click();
  expect(readFileSync((await (await original).path())!)).toEqual(bytes);
  await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).not.toBeVisible(); await expect(card).toBeFocused();
  await screenshot(page, info.outputPath("history.png"));
});

test("API missing defaults accept direct manual confirmation, shared corrections and exact CSV download", async ({ page }, info) => {
  const fixture = await boundary(page);
  fixture.mappings.rules = []; fixture.artwork.entries = [];
  await choose(page, fixture);
  const [first, sibling] = fixture.orders[0].items;
  const field = (label: string, item = first) => page.getByLabel(`${label} for item ${item.transactionId}`, { exact: true });
  const confirm = page.getByRole("button", { name: "Confirm CSV export", exact: true });
  await page.getByRole("button", { name: "Go to first issue" }).click();
  await expect(field("Lineitem sku")).toBeFocused();
  for (const item of [first, sibling]) {
    await field("Lineitem sku", item).fill(`BP-${item.transactionId}`);
    await field("Design front url", item).fill(`https://assets.example.test/${item.transactionId}.png`);
  }
  await field("Shipping Address1").fill("12 Test Lane, Unit 02");
  await field("Shipping Zip").fill("01234");
  await expect(field("Shipping Zip", sibling)).toHaveValue("01234");
  const tracker = page.getByRole("list", { name: "Export steps" });
  await expect(tracker.locator('[aria-current="step"]')).toContainText("Review and correct");
  await tracker.getByRole("button", { name: "Select items" }).click();
  await expect(page.getByRole("region", { name: "Etsy items" }).locator("input:checked")).toHaveCount(2);
  await page.getByRole("button", { name: "Review selected items" }).click();
  await expect(field("Shipping Zip", sibling)).toHaveValue("01234");
  await expect(field("Lineitem sku")).toHaveValue(`BP-${first.transactionId}`);
  await field("Shipping Country").fill("us");
  await expect(confirm).toBeDisabled();
  await expect(field("Shipping Country", sibling)).toHaveAttribute("aria-invalid", "true");
  await field("Shipping Country", sibling).fill("US");
  await field("Mockup front url").fill("https://127.0.0.1/bad");
  await expect(confirm).toBeDisabled();
  await expect(field("Mockup front url")).toHaveAccessibleDescription(/public HTTPS/);
  await field("Mockup front url").fill("https://assets.example.test/manual.jpg");
  await expect(page.getByText(/0 fields need attention/)).toBeVisible();
  await expectReviewToolbar(page);
  await field("Lineitem name").fill("Corrected studio title");
  await expect(field("Lineitem quantity")).not.toBeEditable();
  await screenshot(page, info.outputPath("manual-api-ready.png"));
  await confirm.press("Enter");
  await expect(page.getByRole("region", { name: "Confirm CSV export" })).toBeVisible();
  await expect(tracker.locator('[aria-current="step"]')).toContainText("Save CSV");
  const orders = page.getByRole("table", { name: "Final CSV rows" });
  await expect(orders.locator("tbody tr")).toHaveCount(2);
  await expect(orders.getByText("12 Test Lane, Unit 02", { exact: true })).toHaveCount(2);
  await expect(orders.getByText("01234", { exact: true })).toHaveCount(2);
  await expect(orders.getByRole("cell", { name: "Corrected studio title" })).toBeVisible();
  await expect(orders.getByRole("cell", { name: `BP-${first.transactionId}`, exact: true })).toBeVisible();
  await expect(orders.getByText(`https://assets.example.test/${first.transactionId}.png`)).toBeVisible();
  await expect(orders.getByText("https://assets.example.test/manual.jpg")).toBeVisible();
  await expect(orders.locator("input, select, a, img")).toHaveCount(0);
  await screenshot(page, info.outputPath("api-consent.png"));
  await expect(page.getByText(/choose Confirm CSV export again/)).toHaveCount(0);
  await tracker.getByRole("button", { name: "Review and correct" }).press("Enter");
  await expect(confirm).toBeFocused();
  await expect(field("Shipping Zip")).toHaveValue("01234");
  await confirm.click();
  await tracker.getByRole("button", { name: "Select items" }).click();
  await expect(page.getByRole("button", { name: "Save & download CSV" })).toHaveCount(0);
  await page.getByRole("button", { name: "Review selected items" }).click();
  await expect(field("Shipping Zip")).toHaveValue("01234");
  await confirm.click();
  expect(fixture.exportCalls).toHaveLength(0);
  const sheet = await finalCsvGrid(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save & download CSV" }).click();
  const rows = parseEtsyCsv(readFileSync((await (await download).path())!, "utf8"));
  expect(sheet).toEqual(rows);
  for (const [index, item] of [first, sibling].entries()) {
    expect(rows[index + 1][4]).toBe(`BP-${item.transactionId}`);
    expect(rows[index + 1][10]).toBe("01234");
    expect(rows[index + 1][14]).toBe(`https://assets.example.test/${item.transactionId}.png`);
  }
  expect(rows[1][16]).toBe("https://assets.example.test/manual.jpg");
  expect(fixture.exportCalls).toHaveLength(1);
});

test("PATCH survives preview failure; retry and automatic restore never authorize unseen data", async ({ page }) => {
  const fixture = await boundary(page);
  await choose(page, fixture, false);
  const id = fixture.orders[0].items[0].transactionId;
  const zip = page.getByLabel(`Shipping Zip for item ${id}`, { exact: true });
  const confirm = page.getByRole("button", { name: "Confirm CSV export", exact: true });
  await zip.fill("00123");
  await page.getByLabel(`Shipping Address1 for item ${id}`, { exact: true }).fill("12 Test Lane, Unit 02");
  fixture.failPreviewOnce = true;
  await confirm.click();
  await expect(page.getByRole("status").first()).toContainText("could not be completed");
  await expect(confirm).toBeDisabled();
  await page.getByRole("button", { name: "Continue preview", exact: true }).click();
  await expect(zip).toHaveValue("00123");
  expect([...fixture.drafts.values()][0].revision).toBe(4);
  await page.getByRole("button", { name: `Use automatic Shipping Zip for item ${id}` }).click();
  await confirm.click();
  await expect(zip).toHaveValue("");
  await expect(confirm).toBeDisabled();
  await zip.fill("00200");
  fixture.orders[0].items[0].title = "Changed after Review";
  await confirm.click();
  await expect(page.getByLabel(`Lineitem name for item ${id}`, { exact: true })).toHaveValue("Changed after Review");
  await expect(page.getByRole("region", { name: "Confirm CSV export" })).toHaveCount(0);
  await expect(page.getByText(/choose Confirm CSV export again/)).toBeVisible();
  await confirm.click();
  await expect(page.getByRole("button", { name: "Back to review" })).toBeFocused();
  await expect(page.getByText(/1 order · 1 item\. The saved CSV cannot be changed/)).toBeVisible();
  await expect(page.getByText(/choose Confirm CSV export again/)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(confirm).toBeFocused();
  expect(fixture.exportCalls).toHaveLength(0);
});

test("API filters only the loaded page and keeps hidden selections across the UTC cutoff and Review", async ({ page }, info) => {
  const fixture = await boundary(page);
  const requests: URLSearchParams[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === "/api/app/fulfillment/etsy/orders") requests.push(url.searchParams);
  });
  await page.goto("/fulfillment");
  await page.getByRole("button", { name: "Create export" }).click();
  await page.getByRole("button", { name: "Load items", exact: true }).click();
  const panel = page.getByRole("region", { name: "Etsy items", exact: true });
  const items = panel.getByRole("checkbox");
  const review = panel.getByRole("button", { name: "Review selected items" });
  const search = panel.getByLabel("Find order, SKU or title (this page)");
  const from = panel.getByLabel("Sale date from (UTC)");
  const to = panel.getByLabel("Sale date to (UTC)");
  await expect(items).toHaveCount(6);
  await expect(review).toBeDisabled();
  await expect(panel.getByRole("button", { name: "Load items", exact: true })).toHaveCount(0);
  await from.fill("2024-03-01");
  await to.fill("2024-03-01");
  await expect(items).toHaveCount(2);
  await expect(panel.getByText("Sale date: 2024-03-01 UTC")).toHaveCount(2);
  await search.fill(" SIBLING ");
  await expect(items).toHaveCount(1);
  await items.first().check();
  await to.fill("2024-02-29");
  await expect(panel.getByRole("alert")).toContainText("end date");
  await from.clear(); await to.clear();
  await search.fill("no-suffix");
  await expect(items).toHaveAccessibleName(/studio tee 3/);
  await search.fill(fixture.orders[5].receiptId);
  await expect(items).toHaveCount(0);
  await expect(review).toBeEnabled();
  await expect(panel.getByText(/No items match/)).toBeVisible();
  expect(requests).toHaveLength(1);
  await panel.getByRole("button", { name: "Next page of items" }).click();
  await expect(items).toHaveAccessibleName(/studio tee 6/);
  expect(requests).toHaveLength(2);
  expect(requests[1].get("sort")).toBe("newest");
  expect(requests[1].get("offset")).toBe("5");
  expect(requests[1].get("maxCreated")).toBe("1796688000");
  await items.first().check();
  await search.fill("not on page");
  await expect(items).toHaveCount(0);
  await expect(page.getByText(/\d+ items? selected/)).toHaveCount(0);
  await screenshot(page, info.outputPath("filtered-api-page.png"));
  await review.click();
  await expect(page.getByText("2 items / 2 orders", { exact: true })).toBeVisible();
  const zip = page.getByLabel(`Shipping Zip for item ${fixture.orders[0].items[1].transactionId}`, { exact: true });
  await zip.fill("01234");
  await page.getByRole("button", { name: "Select items", exact: true }).click();
  await expect(panel.getByRole("checkbox", { name: /studio tee 6/ })).toBeChecked();
  await expect(page.getByRole("region", { name: "Selected items", exact: true })).toHaveCount(0);
  await review.click();
  await expect(page.getByRole("table", { name: "Editable export preview" })).toContainText(fixture.orders[5].items[0].transactionId);
  await expect(zip).toHaveValue("01234");
  expect(requests).toHaveLength(2);
});

test("API selection stops at twenty across pages and frees a slot when unchecked", async ({ page }) => {
  const fixture = await boundary(page);
  const order = fixture.orders[1];
  fixture.orders = Array.from({ length: 7 }, (_, index) => {
    const receiptId = String(80000 + index);
    return { ...order, receiptId, items: Array.from({ length: 3 }, (_, line) => ({
      ...order.items[0], receiptId, transactionId: String(90000 + index * 3 + line),
    })) };
  });
  await page.goto("/fulfillment/new");
  await page.getByRole("button", { name: "Load items", exact: true }).click();
  const panel = page.getByRole("region", { name: "Etsy items", exact: true });
  const boxes = panel.getByRole("checkbox");
  await expect(boxes).toHaveCount(15);
  for (const checkbox of await boxes.all()) await checkbox.check();
  await panel.getByRole("button", { name: "Next page of items" }).click();
  await expect(boxes).toHaveCount(6);
  for (let index = 0; index < 5; index++) await boxes.nth(index).check();
  await expect(boxes.last()).toBeDisabled();
  const review = panel.getByRole("button", { name: "Review selected items" });
  await expect(review).toBeEnabled();
  await boxes.first().uncheck();
  await boxes.last().check();
  await expect(boxes.first()).toBeDisabled();
  await review.click();
  await expect(page.getByText("20 items / 7 orders", { exact: true })).toBeVisible();
  const headers = page.getByRole("table", { name: "Editable export preview" }).getByRole("rowheader");
  await expect(headers).toHaveCount(12);
  await page.getByRole("button", { name: "Continue preview", exact: true }).click();
  await expect(headers).toHaveCount(20);
  await expect(headers.filter({ hasText: "90020" })).toHaveCount(1);
  await expect(headers.filter({ hasText: "90015" })).toHaveCount(0);
  await page.getByRole("button", { name: "Select items", exact: true }).click();
  await expect(boxes.last()).toBeChecked();
  await boxes.last().uncheck();
  await expect(boxes.first()).toBeEnabled();
});

test("seven receipts retain paged unrestricted selection and resume preview/export without changing confirmation identity", async ({ page }, info) => {
  const fixture = new FulfillmentFixture(); fixture.orders[6].items[0].previousBatchId = null;
  // Complete seven invented receipts; no real customer row is used.
  fixture.orders[2].items[0].sku = "Tee-Studio_01-BP";
  await boundary(page, fixture); await page.goto("/fulfillment/new"); await page.getByRole("button", { name: "Load items", exact: true }).click();
  await screenshot(page, info.outputPath("picker.png"));
  for (const order of fixture.orders.slice(0, 5)) await page.getByRole("checkbox", { name: `Select ${order.items[0].title} (${order.items[0].transactionId})`, exact: true }).check();
  await page.getByRole("button", { name: "Next page of items" }).click();
  for (const order of fixture.orders.slice(5)) await page.getByRole("checkbox", { name: `Select ${order.items[0].title} (${order.items[0].transactionId})`, exact: true }).check();
  await expect(page.getByRole("region", { name: "Selected items", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Review selected items" }).click();
  await expect(page.getByText("7 items / 7 orders", { exact: true })).toBeVisible();
  await expect(page.getByText(/Preparing preview: 3 receipts remaining/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm CSV export", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Continue preview", exact: true }).click(); await expect(page.locator("tbody tr")).toHaveCount(7);
  const id = fixture.orders[0].items[0].transactionId;
  await page.getByLabel(`Shipping Zip for item ${id}`, { exact: true }).fill("00123");
  await page.getByLabel(`Shipping Address1 for item ${id}`, { exact: true }).fill("12 Test Lane, Unit 02");
  await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click();
  await expect(page.getByRole("table", { name: "Final CSV rows" }).locator("tbody tr")).toHaveCount(7);
  const downloads: string[] = [];
  page.on("download", file => downloads.push(file.suggestedFilename()));
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save & download CSV" }).press("Enter");
  const bytes = readFileSync(await (await download).path(), "utf8");
  expect(bytes).toBe([...fixture.batches.values()].at(-1)!.csv);
  await expect(page.getByRole("button", { name: "Download CSV", exact: true })).toBeEnabled();
  expect(downloads).toHaveLength(1);
  expect(fixture.exportCalls).toHaveLength(3); expect(new Set(fixture.exportCalls.map(call => JSON.stringify(call))).size).toBe(1);
  expect([...fixture.batches.values()].at(-1)!.detail.batch).toMatchObject({ orderCount: 7, itemCount: 7 });
});

test("API consent distinguishes omitted original delivery details from the final CSV address", async ({ page }) => {
  const fixture = await boundary(page);
  await choose(page, fixture);
  const id = fixture.orders[0].items[0].transactionId;
  await page.getByLabel(`Shipping Zip for item ${id}`, { exact: true }).fill("00123");
  const address = page.getByLabel(`Shipping Address1 for item ${id}`, { exact: true });
  const confirm = page.getByRole("button", { name: "Confirm CSV export", exact: true });
  const order = page.getByRole("table", { name: "Final CSV rows" });
  for (const value of ["12 Test Lane, Unit 02", "12 Test Lane, uNIT   02 East"]) {
    await address.fill(value);
    await confirm.click();
    await expect(order).toBeVisible();
    await expect(page.getByRole("note")).toHaveCount(0);
    await page.getByRole("button", { name: "Back to review" }).click();
    await expect(address).toHaveValue(value);
  }
  await address.fill("12 Test Lane");
  await confirm.click();
  await expect(page.getByRole("note")).toHaveCount(1);
  await expect(page.getByRole("note")).toHaveText("Check original delivery details not in CSV Address1: Unit 02");
  await expect(order.getByText("12 Test Lane", { exact: true })).toHaveCount(2);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save & download CSV" }).click();
  const csv = parseEtsyCsv(readFileSync(await (await download).path(), "utf8"));
  expect(csv.slice(1).map(row => row[7])).toEqual(["12 Test Lane", "12 Test Lane"]);
});

test("reopen keeps corrections and requires explicit legacy clears against purchased facts", async ({ page }, info) => {
  const fixture = await boundary(page);
  await choose(page, fixture, false);
  await correct(page, fixture);
  const confirm = page.getByRole("button", { name: "Confirm CSV export", exact: true });
  await expect(confirm).toBeEnabled();
  const draft = [...fixture.drafts.values()][0];
  const { receiptId, transactionId } = draft.selection[0];
  const legacy = (["A", "C", "AS"] as const).map(field => ({ receiptId, transactionId: field === "A" ? null : transactionId, field, value: "33" }));
  draft.edits.push(...legacy);
  for (const { field } of legacy) draft.rows[0].cells[field] = { source: "manual", value: "33" };
  await page.reload();
  await page.getByRole("button", { name: "Resume saved Etsy draft" }).click();
  await expect(confirm).toBeDisabled();
  await page.getByRole("button", { name: "Refresh preview" }).click();
  await expect(page.getByLabel(`Lineitem quantity for item ${transactionId}`, { exact: true })).toHaveValue("1");
  await screenshot(page, info.outputPath("legacy-review.png"));
  for (const label of ["Name", "Lineitem quantity", "Reference item id"]) {
    await page.getByRole("button", { name: `Clear override ${label} for item ${transactionId}`, exact: true }).click();
  }
  await expect(confirm).toBeDisabled();
  const patch = page.waitForRequest(request => request.method() === "PATCH");
  await page.getByRole("button", { name: "Save corrections and refresh" }).click();
  expect((await patch).postDataJSON().edits).toEqual(legacy.map(edit => ({ ...edit, value: null })));
  await expect(confirm).toBeEnabled();
  await expect(page.getByLabel(`Shipping Zip for item ${transactionId}`, { exact: true })).toHaveValue("00123");
  expect(fixture.drafts.size).toBe(1);
});

test("stalled validation waits for explicit continuation with the original key and revision", async ({ page }) => {
  const fixture = await boundary(page);
  await choose(page, fixture, false);
  await correct(page, fixture);
  const attempts: string[] = [];
  await page.route("**/fulfillment/drafts/*/export", async route => {
    attempts.push(route.request().postData()!);
    if (attempts.length === 1) {
      await route.fulfill({ json: { state: "validating", remainingReceiptIds: [fixture.orders[0].receiptId] } });
    } else await route.fallback();
  });
  await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click();
  await page.getByRole("button", { name: "Save & download CSV" }).click();
  await expect(page.getByText(/Validation paused/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Continue export confirmation" })).toBeEnabled();
  expect(attempts).toHaveLength(1);
  expect(fixture.exportCalls).toHaveLength(0);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Continue export confirmation" }).click();
  expect(readFileSync(await (await download).path(), "utf8")).toBe([...fixture.batches.values()].at(-1)!.csv);
  expect(attempts).toEqual([attempts[0], attempts[0]]);
});

for (const source of ["api", "csv", "xlsx"]) {
  for (const failure of ["download", "lost save response"]) test(`${source} recovers ${failure} without a second batch`, async ({ page }) => {
    // The history popup must see the same saved batch, not the session-only server.
    const fixture = await boundary(page.context());
    const before = fixture.batches.size;
    if (source === "api") {
      await choose(page, fixture, false);
      await correct(page, fixture);
    } else {
      await page.goto("/fulfillment/new");
      await page.getByLabel("Import Etsy file").check();
      const rows = [syntheticFileRows[0].with(6, "Color:Natural,Size:M")];
      await page.locator("input[type=file]").setInputFiles({ name: `order.${source}`, mimeType: "application/octet-stream",
        buffer: Buffer.from(source === "csv" ? syntheticCsv(rows) : syntheticWorkbook(rows)) });
      await page.getByRole("checkbox").check();
      await page.getByRole("button", { name: "Review selected items" }).click();
      await page.getByLabel("Shipping method for item 9100000001").selectOption("standard");
    }
    const saves: string[] = [];
    let reads = 0, downloads = 0;
    page.on("download", () => { downloads++; });
    await page.route(/\/fulfillment\/(?:drafts\/[^/]+\/export|file-exports)$/, async route => {
      const request = route.request();
      saves.push(request.postData()!);
      if (failure === "lost save response" && saves.length === 1) {
        await fixture.respond(request.url(), request.method(), request.postDataJSON());
        await route.abort();
      } else await route.fallback();
    });
    await page.route("**/fulfillment/batches/*/file", async route => {
      reads++;
      if (failure === "download" && reads === 1) await route.abort();
      else await route.fallback();
    });
    await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click();
    const save = page.getByRole("button", { name: "Save & download CSV" });
    await expect(save).toBeVisible();
    expect(saves).toHaveLength(0);
    await save.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
    if (failure === "download") {
      await expect(page.getByRole("alert").filter({ hasText: "Download failed" })).toContainText("Your export is saved");
      await expect(page.getByRole("heading", { name: "CSV export saved" })).toBeVisible();
      await expect(save).toHaveCount(0);
      expect(reads).toBe(1);
    } else {
      await expect(page.getByRole("button", { name: "Continue export confirmation" })).toBeEnabled();
      await expect(page.getByRole("button", { name: "Select items", exact: true })).toBeDisabled();
      const history = page.getByRole("link", { name: "View exports in a new tab" });
      await expect(history).toHaveAttribute("target", "_blank");
      const popup = page.waitForEvent("popup");
      await history.click();
      const exportsPage = await popup;
      await expect(exportsPage.getByRole("button", { name: "Create export" })).toBeVisible();
      await exportsPage.close();
      expect(reads).toBe(0);
    }
    expect(saves).toHaveLength(1);
    expect(downloads).toBe(0);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: failure === "download" ? "Download CSV" : "Continue export confirmation", exact: true }).click();
    expect(readFileSync(await (await download).path(), "utf8")).toBe([...fixture.batches.values()].at(-1)!.csv);
    await expect(page.getByRole("button", { name: "Download CSV", exact: true })).toBeEnabled();
    expect(saves).toHaveLength(failure === "download" ? 1 : 2);
    expect(new Set(saves).size).toBe(1);
    expect(fixture.batches.size).toBe(before + 1);
    expect(reads).toBe(failure === "download" ? 2 : 1);
    expect(downloads).toBe(1);
  });
}

test("stale preview requires refresh; denied history hides private drawer contents", async ({ page }) => {
  const fixture = await boundary(page); await choose(page, fixture, false); await correct(page, fixture);
  fixture.staleOnce = true;
  await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click(); await page.getByRole("button", { name: "Save & download CSV" }).click();
  await expect(page.getByRole("status").first()).toContainText("Source information changed"); await expect(page.getByRole("table", { name: "Final CSV rows" })).toBeVisible(); await page.getByRole("button", { name: "Back to review" }).click(); await expect(page.getByRole("button", { name: "Confirm CSV export", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Continue preview", exact: true }).click();
  await expect(page.getByRole("button", { name: "Confirm CSV export", exact: true })).toBeEnabled();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Back to exports" }).click();
  await page.getByRole("button", { name: /^Open export details:/ }).click();
  fixture.deny = true; await page.getByRole("button", { name: "Download original CSV" }).click();
  await expect(page.getByText("Current access could not be confirmed. Private fulfillment details are hidden. Check your session.", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0); await expect(page.getByText("Synthetic Recipient", { exact: true })).toHaveCount(0);
});


test("first assignment can be enabled before settings exist; paged catalog remains searchable", async ({ page }) => {
  const fixture = new FulfillmentFixture();
  fixture.assignment = { supplier: "bp", enabled: false, shopId: null, revision: 1 };
  fixture.mappings.rules = []; fixture.artwork.entries = [];
  fixture.catalog.items = Array.from({ length: 101 }, (_, index) => ({ sku: `SYNTH-${String(index).padStart(3, "0")}`, product: "Catalog fixture", facility: "Test", color: "Natural", size: "M" }));
  await boundary(page, fixture); await page.goto("/fulfillment/settings");
  await page.getByRole("combobox", { name: "Connected Etsy shop", exact: true }).selectOption("12001");
  await page.getByLabel("Use BurgerPrints for this shop").check();
  await page.getByRole("button", { name: "Save assignment", exact: true }).click();
  await expect(page.getByRole("status").first()).toContainText("Shop assignment saved");
  await expect(page.getByRole("button", { name: "Add variant rule", exact: true })).toBeEnabled();
  await page.getByLabel("Find a catalog SKU").fill("SYNTH-100");
  await expect(page.locator("li").filter({ hasText: "SYNTH-100" })).toHaveCount(0);
  await page.getByRole("button", { name: "Load more catalog SKUs" }).click();
  await expect(page.locator("li").filter({ hasText: "SYNTH-100" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Load more catalog SKUs" })).toHaveCount(0);
});

test("missing settings and previous exports stay selectable and duplicate export refusal is actionable", async ({ page }) => {
  const fixture = new FulfillmentFixture(); fixture.mappings.rules = []; fixture.artwork.entries = [];
  await boundary(page, fixture); await page.goto("/fulfillment/new"); await page.getByRole("button", { name: "Load items", exact: true }).click();
  await page.getByRole("button", { name: "Next page of items" }).click();
  const item = fixture.orders[6].items[0];
  await page.getByRole("checkbox", { name: `Select ${item.title} (${item.transactionId})`, exact: true }).check();
  await expect(page.getByText("Previously exported — duplicate membership checked at export")).toBeVisible();
  await page.getByRole("button", { name: "Review selected items" }).click();
  await expect(page.getByRole("textbox", { name: `Lineitem sku for item ${item.transactionId}`, exact: true })).toHaveValue("");
  await page.getByRole("textbox", { name: `Lineitem sku for item ${item.transactionId}`, exact: true }).fill("SYNTH-MANUAL");
  await page.getByRole("textbox", { name: `Design front url for item ${item.transactionId}`, exact: true }).fill("https://assets.example.test/manual.png");
  await page.getByRole("button", { name: "Save corrections and refresh" }).click();
  await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click(); await page.getByRole("button", { name: "Save & download CSV" }).click();
  await expect(page.getByRole("status").first()).toContainText("An item already belongs to another export");
  await expect(page.getByRole("button", { name: "Download CSV", exact: true })).toHaveCount(0);
  expect(fixture.batches.size).toBe(1);
});

for (const replacement of ["file", "paste"] as const) {
  test(`latest catalog input preserves ${replacement} when an older file finishes reading`, async ({ page }) => {
    await page.addInitScript(() => {
      const original = File.prototype.text;
      File.prototype.text = function () {
        if (this.name !== "delayed-a.csv") return original.call(this);
        return new Promise<string>(resolve => {
          (window as typeof window & { releaseCatalogA?: () => Promise<void> }).releaseCatalogA = () => original.call(this).then(resolve);
        });
      };
    });
    await boundary(page); await page.goto("/fulfillment/settings");
    const file = page.getByLabel("Catalog CSV file");
    const csv = page.getByLabel("Paste catalog CSV");
    const header = "sku,product,facility,color,size\n";
    await file.setInputFiles({ name: "delayed-a.csv", mimeType: "text/csv", buffer: Buffer.from(`${header}OLDER-A,Old product,Test,Natural,M`) });
    await expect.poll(() => page.evaluate(() => typeof (window as typeof window & { releaseCatalogA?: () => Promise<void> }).releaseCatalogA)).toBe("function");
    const sku = replacement === "file" ? "LATEST-FILE-B" : "LATEST-PASTED";
    const latest = `${header}${sku},Latest product,Test,Black,L`;
    if (replacement === "file") await file.setInputFiles({ name: "latest-b.csv", mimeType: "text/csv", buffer: Buffer.from(latest) });
    else await csv.fill(latest);
    await expect(csv).toHaveValue(latest);
    await page.evaluate(async () => {
      await (window as typeof window & { releaseCatalogA?: () => Promise<void> }).releaseCatalogA!();
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    await expect(csv).toHaveValue(latest);
    await page.getByRole("button", { name: "Preview catalog import" }).click();
    await expect(page.getByRole("heading", { name: "1 catalog rows" })).toBeVisible();
    await expect(page.locator("li").filter({ hasText: sku })).toContainText("Latest product");
    await expect(page.locator("li").filter({ hasText: "OLDER-A" })).toHaveCount(0);
  });
}
});

fulfillmentLiveTests();
