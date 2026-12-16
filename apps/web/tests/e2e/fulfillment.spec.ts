import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync, lstatSync } from "node:fs";
import { readSessionConfig } from "../../src/features/app-session/config.ts";
import { newContext, sealCookie } from "../../src/features/app-session/cookies.ts";
import { FulfillmentFixture, apiGolden, orderTemplate } from "./fulfillment-fixture.ts";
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

const generations = new WeakMap<BrowserContext, string>();
async function session(context: BrowserContext, member = false) {
  const path = process.env.APP_SESSION_FIXTURE_PATH!;
  if (!path || !/bp-fe-session-[^/]+\/fixture\.json$/.test(path) || (lstatSync(path).mode & 0o777) !== 0o600) throw new Error("Owned synthetic012 session fixture required");
  const fixture = JSON.parse(readFileSync(path, "utf8"));
  if (fixture.nonce !== process.env.APP_SESSION_E2E_RUN_ID || fixture.profile !== "012") throw new Error("Mismatched synthetic012 session");
  const config = readSessionConfig(fixture.webEnv), auth = newContext();
  generations.set(context, auth.generation);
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
async function recover(page: Page, fixture: FulfillmentFixture, items: { receiptId: string; transactionId: string }[]) {
  const selection = items.map(({ receiptId, transactionId }) => ({ receiptId, transactionId }));
  const base = "http://localhost/api/app/fulfillment/drafts";
  const created = await fixture.respond(base, "POST", { shopId: "12001", expectedConnectionRevision: 1, selection });
  expect(created.status).toBe(200);
  const { id, revision } = JSON.parse(created.body);
  const prepared = await fixture.respond(base + "/" + id + "/preview", "POST", { expectedRevision: revision });
  expect(prepared.status).toBe(200);
  const generation = generations.get(page.context());
  expect(generation).toBeTruthy();
  await page.goto("/fulfillment");
  await page.evaluate(({ generation, id }) => sessionStorage.setItem(`bp-draft:${generation}`, id), { generation, id });
  await page.goto("/fulfillment/new");
  await page.getByRole("button", { name: "Resume saved Etsy draft" }).click();
  await expect(page.getByRole("region", { name: "Editable export preview" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Load items" })).toHaveCount(0);
  expect(fixture.drafts.size).toBe(1);
}
async function choose(page: Page, fixture: FulfillmentFixture, siblings = true) {
  await recover(page, fixture, fixture.orders[0].items.slice(0, siblings ? 2 : 1));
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
  for (const legacy of ["/fulfillment/settings", "/suppliers/bp"]) {
    await page.goto(legacy);
    await expect(page).toHaveURL("/suppliers");
    await expect(page.getByRole("button", { name: "BurgerPrints", exact: true })).toBeVisible();
  }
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
  await expect(page.getByRole("group", { name: "Export type" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Resume saved Etsy draft" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Load items", exact: true })).toBeEnabled();
  await expect(page.getByRole("heading", { name: "Create export", exact: true })).toBeVisible();
  await expect(back).toHaveText("");
  await expect(page.getByText(/Connected Etsy shop/)).toHaveCount(0);
  const shop = page.getByRole("combobox", { name: "Shop", exact: true });
  await expect(shop).toHaveValue("12001");
  await expect(shop.getByRole("option")).toHaveText(["Choose a shop", "Etsy shop 12001"]);
  await shop.selectOption("");
  await expect(page.getByRole("radio", { name: "Import Etsy file" })).toBeDisabled();
  await expect(page.getByRole("radio", { name: "Load from Etsy" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Load items", exact: true })).toHaveCount(0);
  await expect(page.getByRole("searchbox", { name: /Find order/ })).toHaveCount(0);
  await shop.selectOption("12001");
  await expect(page.getByRole("button", { name: "Load items", exact: true })).toBeEnabled();
  await shop.press("Tab");
  await expect(page.getByRole("radio", { name: "Load from Etsy" })).toBeFocused();
  await page.getByRole("radio", { name: "Load from Etsy" }).press("Tab");
  await expect(page.getByRole("searchbox", { name: /Find order/ })).toBeFocused();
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
  const region = page.getByRole("region", { name: "Workspace suppliers" });
  const table = region.getByRole("table", { name: "Workspace suppliers" });
  await expect(table.getByRole("row").nth(1)).toContainText("Saved");
  await expect(page.getByRole("button", { name: "Add supplier" })).toBeVisible();
  await screenshot(page, info.outputPath("suppliers.png"));
  const bp = table.getByRole("button", { name: "BurgerPrints", exact: true });
  await region.focus();
  await page.keyboard.press("Tab");
  await expect(bp).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("tab", { name: "Templates" }).press("Enter");
  await expect(page.getByRole("link", { name: "Variations and artwork settings" })).toHaveCount(0);
  await expect(page.getByRole("tabpanel", { name: "Templates" })).toBeVisible();
  await screenshot(page, info.outputPath("bp-templates.png"));
  await page.getByRole("button", { name: "Back to suppliers" }).click();
  await expect(table).toBeVisible();
  await openSidebar();
  await expect(active).toHaveText(["Suppliers"]);
  await sidebar.getByText("Orders").click();
  await expect(create).toBeVisible();
});

test("unconfigured BP prompts for setup only after selection and never loads legacy supplier settings", async ({ page }) => {
  const fixture = await boundary(page);
  fixture.published = false;
  const reads: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/app/fulfillment/") || path === "/api/app/integrations/etsy") reads.push(path);
  });
  await page.goto("/fulfillment/new");
  await expect(page.getByRole("button", { name: "Load items", exact: true })).toBeEnabled();
  await expect(page.getByText(/No published template for/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Set up a supplier template/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Load items", exact: true }).click();
  await page.getByRole("checkbox", { name: /Synthetic studio tee 1/ }).check();
  await page.getByRole("button", { name: /Assign suppliers/ }).click();
  await expect(page.getByText(/No active template\./)).toBeVisible();
  await expect(page.getByRole("link", { name: /Open Suppliers/ })).toHaveAttribute("href", "/suppliers");
  await expect(page.getByRole("combobox", { name: /Template for|Supplier for/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Review groups/ })).toBeDisabled();
  expect(reads.some(path => /\/(versions|runs|suppliers\/bp)\b/.test(path))).toBe(false);
  reads.length = 0;
  await page.goto("/suppliers");
  await expect(page.getByText("Not set", { exact: true })).toBeVisible();
  expect(reads.map(path => path.split("/")[4])).toEqual(["directory", "versions"]);
  await page.route("**/fulfillment/directory?*", route => route.fulfill({ status: 503, json: { code: "dependency_unavailable" } }));
  await page.reload();
  await expect(page.getByText(/supplier list is unavailable/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload settings" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Variations and artwork settings|BurgerPrints/ })).toHaveCount(0);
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
    await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: /Etsy shop/ })).toHaveCount(0);
  }
  expect(reads).toEqual([]);
  await context.clearCookies();
  for (const path of paths) {
    await page.goto(path);
    await expect(page).toHaveURL(`/login?returnTo=${encodeURIComponent(path)}`);
  }
});

for (const extension of ["csv", "xlsx"]) test(`Pack ${extension} uses the published template locally and allows manual correction`, async ({ page }, info) => {
  const fixture = await boundary(page);
  await page.goto("/fulfillment/new");
  await page.getByLabel("Import Etsy file").check();
  const rows = [syntheticFileRows[0].with(6, "Pack:No Box - Pack 1,Style:Heart shape &amp; Blue,Enter Your Name:Owen"), syntheticFileRows[1].with(6, "Pack:1,Unknown:keep")];
  rows[1][3] = "Patch-Studio_02-BP";
  const upload = page.getByLabel("Choose a CSV or XLSX file", { exact: true });
  await expect(upload).toHaveAccessibleDescription("Up to 5 MB · 5,000 rows · First worksheet only");
  await page.getByRole("radio", { name: "Import Etsy file" }).press("Tab");
  await expect(upload).toBeFocused();
  await expect(upload.locator("..")).toHaveCSS("text-decoration-line", "underline");
  const reviewItems = page.getByRole("button", { name: /Assign suppliers/ });
  await expect(reviewItems).toHaveCount(0);
  await screenshot(page, info.outputPath("upload-empty.png"));
  const chooser = page.waitForEvent("filechooser");
  await upload.press("Enter");
  const input = { name: `pack.${extension}`, mimeType: "application/octet-stream",
    buffer: extension === "csv" ? Buffer.from(syntheticCsv(rows)) : Buffer.from(syntheticWorkbook(rows)) };
  await (await chooser).setFiles(input);
  const panel = page.getByRole("region", { name: "Order routing", exact: true });
  const items = panel.getByRole("checkbox");
  await expect(items).toHaveCount(rows.length);
  await expect(panel.getByRole("region", { name: "Etsy items" }).locator('input[type="file"]')).toHaveCount(0);
  await expect(panel.getByRole("button", { name: /Assign suppliers/ })).toBeDisabled();
  await expect(panel.getByRole("table")).toHaveAccessibleName("Etsy items");
  await expect(panel.getByRole("row").filter({ has: page.getByRole("checkbox") })).toHaveCount(rows.length);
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
  await items.first().check();
  await reviewItems.click();
  await expect(page.getByRole("table")).toHaveAccessibleName("BurgerPrints sheet");
  await expect(page.getByRole("region", { name: "Assignments" })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Supplier sheet" })).toHaveCount(0);
  const sku = page.getByRole("textbox", { name: /SKU column 2/ });
  await expect(sku).toHaveValue(String(rows[0][3]));
  await expect(page.getByRole("textbox", { name: /Photo column 6/ })).toHaveValue("");
  await sku.fill("CORRECTED");
  await page.getByRole("button", { name: "Review groups (1)" }).click();
  await expect(page.getByRole("cell", { name: "CORRECTED", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save files" })).toBeEnabled();
  await expect(page.getByRole("group", { name: "Sheet actions" }).getByRole("checkbox")).toHaveCount(0);
  expect(fixture.drafts.size).toBe(0);
});

test("one sheet per step retains edits and finds errors across two detected suppliers", async ({ page }) => {
  const fixture = await boundary(page);
  fixture.packingSupplier = true;
  const rows = [syntheticFileRows[0], syntheticFileRows[1].with(3, "Patch-PACK")];
  await page.goto("/fulfillment/new");
  await page.getByLabel("Import Etsy file").check();
  await page.getByLabel("Choose a CSV or XLSX file", { exact: true }).setInputFiles({
    name: "orders.csv", mimeType: "text/csv", buffer: Buffer.from(syntheticCsv(rows)),
  });
  const table = page.getByRole("table");
  await expect(table).toHaveCount(1);
  const [first, second] = syntheticFileRows.map(row => row[4]);
  for (const id of [first, second]) await table.getByRole("checkbox", { name: new RegExp(`Select .*${id}`) }).check();
  await page.getByRole("button", { name: /Assign suppliers/ }).click();
  const assignments = page.getByRole("region", { name: "Assignments" });
  const standard = { label: "BurgerPrints / Default · CSV" };
  const packing = { label: "Packing / Slip · CSV" };
  await expect(page.getByRole("button", { name: "Change assignments" })).toHaveCount(0);
  await expect(assignments).toHaveCount(0);
  const sheets = page.getByRole("combobox", { name: "Supplier sheet" });
  const actions = page.getByRole("group", { name: "Sheet actions" });
  await sheets.selectOption(standard);
  await expect(table).toHaveCount(1);
  const sku = table.getByRole("textbox", { name: `SKU column 2 for ${first}` });
  await expect(table.getByRole("rowheader")).toContainText(String(first));
  await expect(table.getByRole("combobox")).toHaveCount(0);
  await expect(table.getByRole("button", { name: `Remove ${first}` })).toBeVisible();
  await sku.fill("EDITED-BP");
  await sheets.selectOption(packing);
  await expect(table).toHaveAccessibleName("Packing / Slip sheet");
  await expect(sku).toHaveCount(0);
  const zip = table.getByRole("textbox", { name: `Postal code column 4 for ${second}` });
  await zip.clear();
  await sheets.selectOption(standard);
  await expect(sku).toHaveValue("EDITED-BP");
  await expect(sheets.getByRole("option", { name: /Packing .*Needs correction/ })).toHaveCount(1);
  await actions.getByRole("button", { name: "First correction" }).click();
  await expect(zip).toBeFocused();
  await zip.fill("SW1A 1AA");
  await actions.getByRole("button", { name: "Review groups (2)" }).click();
  await expect(table).toHaveAccessibleName("Packing / Slip sheet");
  await expect(table).toHaveCount(1);
  await expect(table.getByRole("cell", { name: "SW1A 1AA" })).toBeVisible();
  await sheets.selectOption(standard);
  await expect(table.getByRole("cell", { name: "EDITED-BP" })).toBeVisible();
  await expect(table.getByRole("textbox")).toHaveCount(0);
  const save = actions.getByRole("button", { name: "Save files" });
  await expect(actions.getByRole("checkbox")).toHaveCount(0);
  await expect(actions).toContainText("2 groups · 2 items");
  await expect(save).toBeEnabled();
  await page.getByRole("button", { name: "Review and correct" }).click();
  await sheets.selectOption(standard);
  await expect(sku).toHaveValue("EDITED-BP");
  await page.keyboard.press("Escape");
  await expect(table.getByRole("checkbox", { checked: true })).toHaveCount(2);
});

test("BP refresh blocks ambiguous settings and automatically adopts the sole active version", async ({ page }) => {
  const fixture = await boundary(page);
  await page.goto("/fulfillment/new");
  await page.getByLabel("Import Etsy file").check();
  await page.getByLabel("Choose a CSV or XLSX file", { exact: true }).setInputFiles({
    name: "orders.csv", mimeType: "text/csv", buffer: Buffer.from(syntheticCsv()),
  });
  const id = String(syntheticFileRows[0][4]);
  await page.getByRole("checkbox", { name: new RegExp(`Select .*${id}`) }).check();
  await page.getByRole("button", { name: /Assign suppliers/ }).click();
  const selector = page.getByRole("combobox", { name: `Template for ${id}` });
  const sku = page.getByRole("textbox", { name: `SKU column 2 for ${id}` });
  const refresh = page.getByRole("button", { name: "Refresh supplier settings" });
  const review = page.getByRole("button", { name: /Review groups/ });
  await expect(selector).toHaveCount(0);
  await sku.fill("Original correction");

  const second = { id: crypto.randomUUID(), versionId: crypto.randomUUID(), revision: 1, name: "Packing slip", definition: orderTemplate };
  fixture.additionalTemplates.push(second);
  await refresh.click();
  await expect(page.getByText(/Multiple active templates\./)).toBeVisible();
  await expect(page.getByRole("link", { name: /Open Suppliers/ })).toHaveAttribute("href", "/suppliers");
  await expect(selector).toHaveCount(0);
  await expect(review).toBeDisabled();
  fixture.published = false;
  await refresh.click();
  await expect(sku).toHaveValue(String(syntheticFileRows[0][3]));
  await sku.fill("Packing correction");
  await refresh.click();
  await expect(sku).toHaveValue("Packing correction");
  await review.click();
  await expect(page.getByRole("button", { name: "Save files" })).toBeEnabled();

  const replacement = { ...second, versionId: crypto.randomUUID(), revision: 2, definition: {
    ...orderTemplate, columns: orderTemplate.columns.map(column => column.position === 2 ? { ...column, label: "Revised SKU" } : column),
  } };
  fixture.additionalTemplates[0] = replacement;
  await refresh.click();
  await expect(page.getByRole("textbox", { name: `Revised SKU column 2 for ${id}` })).toHaveValue(String(syntheticFileRows[0][3]));
  await expect(page.getByRole("button", { name: "Save files" })).toHaveCount(0);
  await expect(selector).toHaveCount(0);
  const old = page.getByRole("rowheader").locator("details");
  await expect(old).toHaveCount(2);
  for (const entry of await old.all()) await entry.locator("summary").click();
  await expect(old.getByText("Column 2: Original correction")).toBeVisible();
  await expect(old.getByText("Column 2: Packing correction")).toBeVisible();
  await review.click();
  await expect(page.getByRole("group", { name: "Sheet actions" }).getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save files" })).toBeEnabled();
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
  await expect(tracker.getByRole("button")).toHaveCount(0);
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
  await page.getByRole("button", { name: "Back to review" }).press("Enter");
  await expect(confirm).toBeFocused();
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
  const panel = page.getByRole("region", { name: "Order routing", exact: true });
  const items = panel.getByRole("checkbox");
  const review = panel.getByRole("button", { name: /Assign suppliers/ });
  const search = panel.getByLabel("Find order, SKU or title (this page)");
  const from = panel.getByLabel("Sale date from (UTC)");
  const to = panel.getByLabel("Sale date to (UTC)");
  await expect(items).toHaveCount(6);
  await expect(panel.getByRole("table")).toHaveAccessibleName("Etsy items");
  await expect(panel.getByRole("row").filter({ has: page.getByRole("checkbox") })).toHaveCount(6);
  await expect(review).toBeDisabled();
  await expect(panel.getByRole("button", { name: "Load items", exact: true })).toBeEnabled();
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
  await expect(page.getByRole("table").getByRole("button", { name: /^Remove \d+$/ })).toHaveCount(2);
  await expect(page.getByRole("combobox", { name: /Supplier for|Template for/ })).toHaveCount(0);
  const zip = page.getByLabel(`Postal code column 4 for ${fixture.orders[0].items[1].transactionId}`, { exact: true });
  await expect(zip).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel(`Postal code column 4 for ${fixture.orders[5].items[0].transactionId}`, { exact: true })).toHaveValue("00123");
  await zip.fill("01234");
  await page.getByRole("button", { name: "Select items" }).click();
  await search.clear();
  await expect(panel.getByRole("checkbox", { name: /studio tee 6/ })).toBeChecked();
  await expect(page.getByRole("region", { name: "Selected items", exact: true })).toHaveCount(0);
  await review.click();
  await expect(page.getByRole("button", { name: `Remove ${fixture.orders[5].items[0].transactionId}` })).toBeVisible();
  await expect(zip).toHaveValue("01234");
  await expect(zip).toHaveAttribute("aria-invalid", "false");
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
  const panel = page.getByRole("region", { name: "Order routing", exact: true });
  const boxes = panel.getByRole("checkbox");
  await expect(boxes).toHaveCount(15);
  for (const checkbox of await boxes.all()) await checkbox.check();
  await panel.getByRole("button", { name: "Next page of items" }).click();
  await expect(boxes).toHaveCount(6);
  for (let index = 0; index < 5; index++) await boxes.nth(index).check();
  await expect(boxes.last()).toBeDisabled();
  const review = panel.getByRole("button", { name: /Assign suppliers/ });
  await expect(review).toBeEnabled();
  await boxes.first().uncheck();
  await boxes.last().check();
  await expect(boxes.first()).toBeDisabled();
  await review.click();
  const sheet = page.getByRole("table", { name: "BurgerPrints sheet" });
  await expect(sheet.getByRole("button", { name: /^Remove \d+$/ })).toHaveCount(20);
  await expect(sheet.getByRole("combobox")).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Remove 90020" })).toHaveCount(1);
  await expect(sheet.getByRole("button", { name: "Remove 90015" })).toHaveCount(0);
  await expect(page.getByLabel("Postal code column 4 for 90020", { exact: true })).toHaveValue("00123");
  await page.getByRole("button", { name: "Select items" }).click();
  await expect(boxes.last()).toBeChecked();
  await boxes.last().uncheck();
  await expect(boxes.first()).toBeEnabled();
});

test("seven recovered receipts resume preview/export without changing confirmation identity", async ({ page }) => {
  const fixture = new FulfillmentFixture(); fixture.orders[6].items[0].previousBatchId = null;
  // Complete seven invented receipts; no real customer row is used.
  fixture.orders[2].items[0].sku = "Tee-Studio_01-BP";
  await boundary(page, fixture);
  await recover(page, fixture, fixture.orders.map(order => order.items[0]));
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
  await page.getByRole("button", { name: "Resume saved Etsy draft" }).click();
  await expect(page.getByRole("button", { name: "Continue export confirmation" })).toBeEnabled();
  expect(attempts).toHaveLength(1);
  expect(fixture.exportCalls).toHaveLength(0);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Continue export confirmation" }).click();
  expect(readFileSync(await (await download).path(), "utf8")).toBe([...fixture.batches.values()].at(-1)!.csv);
  expect(attempts).toEqual([attempts[0], attempts[0]]);
});

  for (const failure of ["download", "lost save response"]) test(`Saved Etsy draft recovers ${failure} without a second batch`, async ({ page }) => {
    // The history popup must see the same saved batch, not the session-only server.
    const fixture = await boundary(page.context());
    const before = fixture.batches.size;
      await choose(page, fixture, false);
      await correct(page, fixture);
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
      await expect(page.getByRole("button", { name: "Load items" })).toHaveCount(0);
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


test("a recovered draft with missing settings rejects duplicate exports", async ({ page }) => {
  const fixture = new FulfillmentFixture(); fixture.mappings.rules = []; fixture.artwork.entries = [];
  await boundary(page, fixture);
  const item = fixture.orders[6].items[0];
  await recover(page, fixture, [item]);
  await expect(page.getByRole("textbox", { name: `Lineitem sku for item ${item.transactionId}`, exact: true })).toHaveValue("");
  await page.getByRole("textbox", { name: `Lineitem sku for item ${item.transactionId}`, exact: true }).fill("SYNTH-MANUAL");
  await page.getByRole("textbox", { name: `Design front url for item ${item.transactionId}`, exact: true }).fill("https://assets.example.test/manual.png");
  await page.getByRole("button", { name: "Save corrections and refresh" }).click();
  await page.getByRole("button", { name: "Confirm CSV export", exact: true }).click(); await page.getByRole("button", { name: "Save & download CSV" }).click();
  await expect(page.getByRole("status").first()).toContainText("An item already belongs to another export");
  await expect(page.getByRole("button", { name: "Download CSV", exact: true })).toHaveCount(0);
  expect(fixture.batches.size).toBe(1);
});

});

fulfillmentLiveTests();
