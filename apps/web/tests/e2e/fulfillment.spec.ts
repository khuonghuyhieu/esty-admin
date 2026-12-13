import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync, lstatSync } from "node:fs";
import { readSessionConfig } from "../../src/features/app-session/config.ts";
import { newContext, sealCookie } from "../../src/features/app-session/cookies.ts";
import { FulfillmentFixture, csvHeader } from "./fulfillment-fixture.ts";
import { fulfillmentLiveTests } from "./fulfillment-live";
import { syntheticCsv, syntheticFileRows, syntheticWorkbook } from "./etsy-file-fixture";
import { parseEtsyCsv } from "../../src/features/fulfillment/etsy-file.ts";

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
async function boundary(page: Page, fixture = new FulfillmentFixture()) {
  await page.route("**/api/app/fulfillment/**", async route => {
    const response = await fixture.respond(route.request().url(), route.request().method(), route.request().postDataJSON() ?? undefined);
    await route.fulfill({ ...response, headers: { "cache-control": "private, no-store" } });
  });
  await page.route("**/api/app/integrations/etsy", async route => { await route.fulfill(await fixture.respond(route.request().url(), "GET")); });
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

test("Orders tabs and supplier settings stay separate across sidebar and keyboard navigation", async ({ page }, info) => {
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
  await expect(tabs.getByRole("link")).toHaveText(["Export history", "Create export"]);
  await expect(tabs.getByText("Export history")).toHaveAttribute("aria-current", "page");
  await tabs.getByText("Create export").click();
  await expect(tabs.getByText("Create export")).toHaveAttribute("aria-current", "page");
  await openSidebar();
  await expect(active).toHaveText(["Orders"]);
  await parent.click();
  await expect(tabs.getByText("Export history")).toHaveAttribute("aria-current", "page");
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
  await expect(tabs.getByText("Export history")).toHaveAttribute("aria-current", "page");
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
  await page.getByLabel("Etsy monthly CSV or XLSX").setInputFiles({ name: `pack.${extension}`, mimeType: "application/octet-stream",
    buffer: extension === "csv" ? Buffer.from(syntheticCsv(rows)) : Buffer.from(syntheticWorkbook(rows)) });
  for (const row of rows) await page.getByLabel(`Select ${row[1]} (${row[4]})`).check();
  await page.getByRole("button", { name: "Review selected items" }).click();
  await expect(page.getByLabel("Lineitem sku for item 9100000001")).toHaveValue("USTG5000-AshGrey-S");
  await expect(page.getByLabel("Design front url for item 9100000001")).toHaveValue(fixture.artwork.entries[0].url);
  const automatic = extension === "csv" ? fixture.artwork.entries[0].url : mockup;
  const q = page.getByLabel("Mockup front url for item 9100000001", { exact: true });
  await expect(q).toHaveValue(automatic);
  await q.fill("https://assets.example.test/manual.png");
  await page.getByLabel("Use automatic Mockup front url for item 9100000001").click();
  await expect(q).toHaveValue(automatic);
  const missing = page.getByLabel("Mockup front url for item 9100000002", { exact: true });
  await expect(missing).toHaveValue("");
  await expect(missing).toHaveAttribute("aria-invalid", "true");
  await missing.fill("https://assets.example.test/manual.png");
  await expect(missing).toHaveAttribute("aria-invalid", "false");
  await expect(page.getByText("Original variations: Pack:1,Unknown:keep")).toBeVisible();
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

for (const format of ["csv", "xlsx"]) test(`${format} shipping method is shared, restorable and exported per receipt`, async ({ page }, info) => {
  await boundary(page);
  await page.goto("/fulfillment/new");
  await page.getByLabel("Import Etsy file").check();
  const first = syntheticFileRows[0].with(6, "Color:Natural,Size:M");
  const rows = [first, first.with(4, "9100000002"), first.with(4, "9100000003").with(5, "8100000002")];
  await page.getByLabel("Etsy monthly CSV or XLSX").setInputFiles({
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
  await screenshot(page, info.outputPath("shipping-review.png"));
  await submit.click();
  await page.getByRole("button", { name: "Save this export" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download CSV", exact: true }).click();
  const exported = parseEtsyCsv(readFileSync(await (await download).path(), "utf8"));
  expect(exported.slice(1).map(row => [row[44], row[40]])).toEqual([
    ["9100000001", "standard"], ["9100000002", "standard"], ["9100000003", "express"],
  ]);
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
  await page.getByRole("textbox", { name: `Lineitem quantity for item ${sibling}`, exact: true }).fill("1.5");
  await page.getByRole("button", { name: "Save corrections and refresh" }).click();
  await expect(page.getByRole("status").first()).toContainText("positive whole number");
  await page.getByRole("textbox", { name: `Lineitem quantity for item ${sibling}`, exact: true }).fill("2");
  await page.getByRole("button", { name: "Save corrections and refresh" }).click();
  await expect(page.getByRole("button", { name: "Confirm CSV export", exact: true })).toBeEnabled();
  await screenshot(page, info.outputPath("preview.png"));
  await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Confirm CSV export" })).toBeVisible();
  await page.getByRole("button", { name: "Save this export" }).click();
  await expect(page.getByRole("heading", { name: "CSV export saved" })).toBeVisible();
  const exported = [...fixture.batches.values()].at(-1)!;
  const downloaded = page.waitForEvent("download"); await page.getByRole("button", { name: "Download CSV", exact: true }).click();
  const file = await downloaded; await file.saveAs(info.outputPath("synthetic-owner-review.csv"));
  const bytes = readFileSync((await file.path())!); expect(bytes.toString()).toBe(exported.csv); expect(bytes.toString().startsWith(csvHeader + "\r\n")).toBe(true);
  expect(exported.detail.batch.orderCount).toBe(1); expect(exported.detail.batch.itemCount).toBe(2);
  fixture.mappings.rules[0].sku = "CHANGED-AFTER-EXPORT";
  await page.getByRole("link", { name: "Export history", exact: true }).click();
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
  await field("Shipping Country").fill("us");
  await expect(confirm).toBeDisabled();
  await expect(field("Shipping Country", sibling)).toHaveAttribute("aria-invalid", "true");
  await field("Shipping Country", sibling).fill("US");
  await field("Mockup front url").fill("https://127.0.0.1/bad");
  await expect(confirm).toBeDisabled();
  await expect(field("Mockup front url")).toHaveAccessibleDescription(/public HTTPS/);
  await field("Mockup front url").fill("https://assets.example.test/manual.jpg");
  await expect(page.getByText(/0 fields need attention/)).toBeVisible();
  await screenshot(page, info.outputPath("manual-api-ready.png"));
  await confirm.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(fixture.exportCalls).toHaveLength(0);
  await page.getByRole("button", { name: "Save this export" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download CSV", exact: true }).click();
  const rows = parseEtsyCsv(readFileSync((await (await download).path())!, "utf8"));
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
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await confirm.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirm).toBeFocused();
  expect(fixture.exportCalls).toHaveLength(0);
});

test("seven receipts retain paged unrestricted selection and resume preview/export without changing confirmation identity", async ({ page }, info) => {
  const fixture = new FulfillmentFixture(); fixture.orders[6].items[0].previousBatchId = null;
  // Complete seven invented receipts; no real customer row is used.
  fixture.orders[2].items[0].sku = "Tee-Studio_01-BP";
  await boundary(page, fixture); await page.goto("/fulfillment/new"); await page.getByRole("button", { name: "Load items", exact: true }).click();
  await screenshot(page, info.outputPath("picker.png"));
  for (const order of fixture.orders.slice(0, 4)) await page.getByRole("checkbox", { name: `Select ${order.items[0].title} (${order.items[0].transactionId})`, exact: true }).check();
  await page.getByRole("button", { name: "Next page of items" }).click();
  for (const order of fixture.orders.slice(4)) await page.getByRole("checkbox", { name: `Select ${order.items[0].title} (${order.items[0].transactionId})`, exact: true }).check();
  await expect(page.getByText("7 items selected", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Review selected items" }).click();
  await expect(page.getByText(/Preparing preview: 3 receipts remaining/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm CSV export", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Continue preview", exact: true }).click(); await expect(page.locator("tbody tr")).toHaveCount(7);
  const id = fixture.orders[0].items[0].transactionId;
  await page.getByLabel(`Shipping Zip for item ${id}`, { exact: true }).fill("00123");
  await page.getByLabel(`Shipping Address1 for item ${id}`, { exact: true }).fill("12 Test Lane, Unit 02");
  await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click(); await page.getByRole("button", { name: "Save this export" }).click();
  await expect(page.getByText("Validating export: 4 receipts remaining.")).toBeVisible(); await expect(page.getByRole("button", { name: "Download CSV", exact: true })).toHaveCount(0);
  await screenshot(page, info.outputPath("export-progress.png"));
  await page.getByRole("button", { name: "Continue export confirmation" }).click(); await expect(page.getByText("Validating export: 1 receipts remaining.")).toBeVisible();
  await page.getByRole("button", { name: "Continue export confirmation" }).click(); await expect(page.getByRole("button", { name: "Download CSV", exact: true })).toBeVisible();
  expect(fixture.exportCalls).toHaveLength(3); expect(new Set(fixture.exportCalls.map(call => JSON.stringify(call))).size).toBe(1);
  expect([...fixture.batches.values()].at(-1)!.detail.batch).toMatchObject({ orderCount: 7, itemCount: 7 });
});

test("stale preview requires refresh; denied history hides private drawer contents", async ({ page }) => {
  const fixture = await boundary(page); await choose(page, fixture, false); await correct(page, fixture);
  fixture.staleOnce = true;
  await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click(); await page.getByRole("button", { name: "Save this export" }).click();
  await expect(page.getByRole("status").first()).toContainText("Source information changed"); await expect(page.getByRole("button", { name: "Confirm CSV export", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Continue preview", exact: true }).click();
  await expect(page.getByRole("button", { name: "Confirm CSV export", exact: true })).toBeEnabled();
  await page.getByRole("link", { name: "Export history", exact: true }).click();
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
  await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click(); await page.getByRole("button", { name: "Save this export" }).click();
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
