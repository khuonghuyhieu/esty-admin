import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { strFromU8, unzipSync } from "fflate";
import { installProbe, workbook } from "./probe";
import { publishBpMapping } from "./live.mjs";
import type { Definition } from "../../src/features/fulfillment/supplier-setup";

async function openSetup(page: Page) {
  await page.goto("/suppliers");
  const add = page.getByRole("button", { name: "Add supplier" });
  await add.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: "Templates" })).toBeDisabled();
  await expect(page.getByRole("tab", { name: "Assigned Shops" })).toBeDisabled();
}

function controls(page: Page) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const select = (name: string) => page.getByRole("combobox", { name, exact: true });
  const file = page.getByLabel("Template file");
  const csv = (text: string) => file.setInputFiles({ name: "secret.csv", mimeType: "text/csv", buffer: Buffer.from(text) });
  const xlsx = (data: Buffer) => file.setInputFiles({ name: "layout.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: data });
  async function download() {
    const next = page.waitForEvent("download");
    await button("Download example").click();
    return readFile(await (await next).path());
  }
  return { button, select, csv, xlsx, download };
}

async function createSupplier(page: Page) {
  await openSetup(page);
  await page.getByLabel("Supplier name").fill("Studio");
  await page.getByLabel("Supplier code").fill("ART");
  await page.getByRole("button", { name: "Create supplier" }).click();
  await expect(page.getByRole("table", { name: "Supplier templates" })).toBeVisible();
}

for (const width of [1440, 390, 360]) test(`Owner saves multiple templates and replaces one at ${width}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 850 });
  await installProbe(page);
  const { button, select, csv, xlsx, download } = controls(page);
  const requests: string[] = [];
  page.on("request", request => {
    if (request.method() !== "GET" && request.url().includes("/templates")) requests.push(request.postData()!);
  });
  async function expectSingleLine(control: Locator) {
    await expect(control).toBeVisible();
    expect(await control.evaluate(element => {
      const text = document.createRange();
      text.selectNodeContents(element);
      return text.getClientRects().length;
    })).toBe(1);
  }
  async function capture(name: string) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`${name}-${width}.png`) });
  }
  await createSupplier(page);
  await button("New template").click();
  await capture("upload");
  await csv("SKU,Color,quantity,\nEXCLUDED,Blue,99,ignored");
  await button("Use sku").click();
  await button("Use quantity").click();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("rowheader")).toHaveCount(4);
  await expect(button("Add row")).toHaveCount(0);
  await expect(page.getByLabel("Template file")).toHaveCount(0);
  expect(requests).toEqual([]);
  await capture("mapping");
  await button("Save").click();
  await expect(button("Template 1 · CSV")).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0]).not.toMatch(/EXCLUDED|secret\.csv|acknowledge|mappingsConfirmed|sampleValues/);
  expect(JSON.parse(requests[0])).toMatchObject({ expectedRevision: 0, baseVersionId: null });
  await button("New template").click();
  await expect(page.getByText("Saving makes this the only active template for Orders.")).toBeVisible();
  await page.getByLabel("Template name").fill("Packing");
  await xlsx(workbook([["Color", "SKU", "quantity"], ["Blue", "EXCLUDED", "99"], ["Red", "", "1"]], true));
  await expect(select("Worksheet")).toHaveValue("-1");
  await expect(button("Save")).toHaveCount(0);
  await select("Worksheet").selectOption({ label: "Supplier" });
  await select("Mapping 1").selectOption("fixed");
  await select("Value").selectOption("Blue");
  await button("Use sku").click();
  await button("Use quantity").click();
  const archive = unzipSync(await download());
  const xml = Object.entries(archive).filter(([name]) => name.startsWith("xl/worksheets/")).map(([, bytes]) => strFromU8(bytes)).join("");
  expect(xml).toContain("Blue");
  expect(xml).toContain("POSTER-A3-BP");
  expect(xml).not.toContain("EXCLUDED");
  await select("Value").selectOption("Red");
  await button("Save").click();
  await expect(button("Packing · XLSX")).toBeVisible();
  const original = page.getByRole("row", { name: /Template 1 · CSV/ });
  await expect(original.getByRole("button", { name: "Make active" })).toBeVisible();
  await expect(original.getByRole("cell", { name: "2", exact: true })).toBeVisible();
  await expect(page.getByText("Packing is active for Orders.")).toBeVisible();
  if (width < 600) {
    await expectSingleLine(page.getByRole("columnheader", { name: "Revision" }));
    await expectSingleLine(original.getByRole("button", { name: "Make active" }));
  }
  await capture("setup");
  await page.getByRole("row", { name: /Packing/ }).getByText("Active").click();
  await expect(select("Mapping 3")).toHaveValue("source");
  await expect(page.getByLabel("Value", { exact: true })).toHaveValue("Red");
  await expect(page.getByLabel("Choices, one per line").first()).toHaveValue("Blue\nRed");
  await page.getByLabel("Template name").fill("Packing slip");
  const savedValue = page.getByRole("textbox", { name: "Value", exact: true });
  await savedValue.fill("Blue");
  await button("Replace file").click();
  await expect(page.getByLabel("Template name")).toHaveValue("Packing slip");
  await expect(button("Save")).toHaveCount(0);
  await button("Cancel replacement").click();
  await expect(savedValue).toHaveValue("Blue");
  await savedValue.fill("Red");
  const saving = page.waitForRequest(r => r.url().endsWith("/version"));
  await button("Save").click();
  const body = (await saving).postDataJSON();
  expect(body).toMatchObject({ name: "Packing slip", expectedRevision: 1, definition: { format: "xlsx", sheet: "Supplier", dataStart: 2, dataEnd: 3 } });
  expect(body.definition.columns[0]).toMatchObject({ choices: ["Blue", "Red"], map: { op: "fixed", value: "Red" } });
  await expect(page.getByRole("row", { name: /Packing slip/ }).getByRole("cell", { name: "2", exact: true })).toBeVisible();
  await button("Packing slip · XLSX").press("Enter");
  await button("Replace file").click();
  await csv("Note,SKU");
  await button("Use sku").click();
  await button("Save").click();
  await expect(button("Packing slip · CSV")).toBeVisible();
  await button("Template 1 · CSV").click();
  await expect(select("Mapping 3")).toHaveValue("source");
  await expect(select("Mapping 4")).toHaveValue("empty");
  await button("Back to templates").click();
  await page.getByRole("tab", { name: "Assigned Shops" }).click();
  await page.getByLabel("Etsy shop 71").click();
  await expect(page.getByLabel("Etsy shop 71")).toBeChecked();
  await button("Save").click();
  await expect(page.getByText("Shop assignment saved.")).toBeVisible();
  await capture("assigned");
  await button("Back to suppliers").click();
  await expect(page.getByText("2 templates")).toBeVisible();
  if (width < 600) await expectSingleLine(button("BurgerPrints"));
  await capture("workspace");
  await button("Studio").click();
  await capture("general");
});

for (const outcome of ["success", "retry", "forbidden", "session_changed"] as const) test(`local preset creates one supplier; template save: ${outcome}`, async ({ page }) => {
  const interrupted = outcome === "retry";
  await installProbe(page);
  const { button, select } = controls(page);
  await openSetup(page);
  const writes: { path: string; body: Record<string, unknown> }[] = [];
  page.on("request", request => {
    if (request.method() === "PUT") writes.push({ path: new URL(request.url()).pathname, body: request.postDataJSON() });
  });
  const input = page.getByLabel("Supplier preset (optional)", { exact: true });
  const definition: Definition = { language: 1, format: "csv", headerRow: 1, dataStart: 2, dataEnd: 21, excludeRows: [],
    omissions: [], lookups: {}, columns: [{ position: 1, label: "Item", map: { op: "source", field: "sku" }, editable: true }] };
  const upload = (code: string) => input.setInputFiles({ name: "local-only.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ schema: 1, supplier: { name: "Paper Studio", code }, template: { name: "Packing", definition } })) });
  await upload("BP");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("reserved");
  await expect(button("Create supplier")).toBeDisabled();
  await upload("PAP");
  await expect(page.getByLabel("Supplier name")).toHaveValue("Paper Studio");
  await expect(page.getByLabel("Supplier code")).toHaveValue("PAP");
  await expect(page.getByText("Template: Packing")).toBeVisible();
  expect(writes).toEqual([]);
  if (outcome === "forbidden" || outcome === "session_changed") {
    await page.route("**/templates/*/version", route => route.fulfill({
      status: outcome === "forbidden" ? 403 : 409, json: { code: outcome, requestId: crypto.randomUUID() },
    }), { times: 1 });
    const created = page.waitForResponse(response => response.request().method() === "PUT"
      && /\/directory\/[^/]+$/.test(response.url()));
    await button("Create supplier").click();
    expect((await created).status()).toBe(200);
    const setup = page.getByRole("region", { name: "Supplier setup", exact: true });
    await expect(setup.getByRole("alert")).toContainText("Access changed");
    await expect(setup.getByRole("button")).toHaveText(["Check session"]);
    await expect(setup.locator("input, select, textarea, table, details")).toHaveCount(0);
    await expect(page.getByRole("main")).not.toContainText(/Paper Studio|PAP|Packing|local-only\.json/);
    expect(writes).toHaveLength(2);
    expect(writes[1].path.startsWith(`${writes[0].path}/templates/`)).toBe(true);
    await button("Check session").click();
    const row = page.getByRole("row").filter({ has: button("Paper Studio") });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Not set");
    await button("Paper Studio").click();
    await page.getByRole("tab", { name: "Templates" }).click();
    await expect(page.getByText(/No templates yet/)).toBeVisible();
    await expect(button("Retry template")).toHaveCount(0);
    await button("Back to suppliers").click();
    await button("Add supplier").click();
    await expect(page.getByLabel("Supplier name")).toHaveValue("");
    await expect(page.getByLabel("Supplier code")).toHaveValue("");
    await expect(page.getByText("Template: Packing")).toHaveCount(0);
    await upload("PAP");
    await expect(setup.getByRole("alert")).toContainText("already belongs");
    await expect(button("Create supplier")).toBeDisabled();
    expect(writes).toHaveLength(2);
    return;
  }
  if (interrupted) await page.route("**/templates/*/version", route => route.fulfill({
    status: 503, json: { code: "dependency_unavailable", requestId: crypto.randomUUID() },
  }), { times: 1 });
  await button("Create supplier").click();
  if (interrupted) {
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Supplier created");
    await expect(button("Create supplier")).toHaveCount(0);
    expect(writes).toHaveLength(2);
    await button("Retry template").click();
  }
  await expect(button("Packing · CSV")).toBeVisible();
  expect(writes).toHaveLength(interrupted ? 3 : 2);
  expect(writes[0].body).toMatchObject({ name: "Paper Studio", code: "PAP", active: true, expectedRevision: 0 });
  expect(writes[1].path).toMatch(/^\/api\/app\/fulfillment\/directory\/[a-f0-9-]+\/templates\/[a-f0-9-]+\/version$/);
  expect(writes[1].path.startsWith(`${writes[0].path}/templates/`)).toBe(true);
  expect(writes[1].body).toMatchObject({ name: "Packing", expectedRevision: 0, baseVersionId: null, definition });
  if (interrupted) expect(writes[2]).toEqual(writes[1]);
  await button("Packing · CSV").click();
  await expect(select("Mapping 1")).toHaveValue("source");
  await page.getByRole("tab", { name: "General" }).click();
  await expect(input).toHaveCount(0);
  await button("Back to suppliers").click();
  await button("Add supplier").click();
  await upload("pap");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("already belongs");
  await expect(button("Create supplier")).toBeDisabled();
  expect(writes).toHaveLength(interrupted ? 3 : 2);
});

test("removal requires confirmation, reserves the code and restores templates and assignments", async ({ page }) => {
  await installProbe(page);
  const { button, csv } = controls(page);
  await createSupplier(page);
  await button("New template").click();
  await csv("SKU");
  await button("Use sku").click();
  const saving = page.waitForRequest(request => request.url().endsWith("/version"));
  await button("Save").click();
  expect((await saving).postDataJSON().definition).toMatchObject({ headerRow: 1, dataStart: 2, dataEnd: 21 });
  await expect(button("Template 1 · CSV")).toBeVisible();
  const shops = page.getByRole("tab", { name: "Assigned Shops" });
  await shops.click();
  await page.getByLabel("Etsy shop 71").check();
  await button("Save").click();
  await expect(page.getByText("Shop assignment saved.")).toBeVisible();
  await button("Back to suppliers").click();
  const writes: unknown[] = [];
  page.on("request", request => {
    if (request.method() === "PUT") writes.push(request.postDataJSON());
  });
  await button("Delete Studio").press("Enter");
  await expect(page.getByRole("dialog")).toContainText("export history");
  await page.keyboard.press("Escape");
  await expect(button("Delete Studio")).toBeFocused();
  expect(writes).toEqual([]);
  await button("Delete Studio").click();
  await button("Remove supplier").click();
  await expect(button("Studio")).toHaveCount(0);
  expect(writes).toEqual([{ generation: expect.any(String), code: "ART", name: "Studio", expectedRevision: 1, active: false }]);
  await page.reload();
  await button("Add supplier").click();
  await page.getByLabel("Supplier name").fill("Duplicate");
  await page.getByLabel("Supplier code").fill("art");
  await button("Create supplier").click();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await button("Back to suppliers").click();
  await button("Inactive").click();
  await button("Restore Studio").click();
  await expect(button("Restore Studio")).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual({ generation: expect.any(String), code: "ART", name: "Studio", expectedRevision: 2, active: true });
  await button("Active suppliers").click();
  await button("Studio").click();
  await shops.click();
  await expect(page.getByLabel("Etsy shop 71")).toBeChecked();
  await page.getByRole("tab", { name: "Templates" }).click();
  await expect(button("Template 1 · CSV")).toBeVisible();
});

test("assignment writes only on Save and keeps the staged checkbox after a failed request", async ({ page }) => {
  await installProbe(page);
  const { button } = controls(page);
  await createSupplier(page);
  const shops = page.getByRole("tab", { name: "Assigned Shops" });
  await shops.click();
  const box = page.getByLabel("Etsy shop 71");
  await expect(box).not.toBeChecked();
  const writes: unknown[] = [];
  page.on("request", request => {
    if (request.url().endsWith("/shops/71")) writes.push(request.postDataJSON());
  });
  await page.route("**/shops/71", route => route.fulfill({ status: 503, json: {
    code: "dependency_unavailable", requestId: crypto.randomUUID(),
  } }), { times: 1 });
  await box.check();
  await box.uncheck();
  await expect(button("Save")).toBeDisabled();
  await box.check();
  await page.getByRole("tab", { name: "General" }).click();
  await shops.click();
  await expect(box).toBeChecked();
  expect(writes).toEqual([]);
  await button("Save").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("unavailable");
  await expect(box).toBeChecked();
  await button("Save").click();
  await expect(page.getByText("Shop assignment saved.")).toBeVisible();
  await expect(button("Save")).toBeDisabled();
  const assignment = { generation: expect.any(String), enabled: true, expectedRevision: 0 };
  expect(writes).toEqual([assignment, assignment]);
});

test("BurgerPrints removal and restore preserve its identity, template and shop assignment", async ({ page }) => {
  await installProbe(page);
  const { button, select } = controls(page);
  await publishBpMapping(page);
  await button("Back to suppliers").click();
  const writes: { path: string; body: unknown }[] = [];
  page.on("request", request => {
    if (request.method() === "PUT") writes.push({ path: new URL(request.url()).pathname, body: request.postDataJSON() });
  });
  await button("Delete BurgerPrints").press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Remove BurgerPrints");
  await button("Cancel").click();
  await expect(button("BurgerPrints")).toBeVisible();
  expect(writes).toEqual([]);
  await button("Delete BurgerPrints").click();
  await button("Remove supplier").click();
  await expect(button("BurgerPrints")).toHaveCount(0);
  await page.reload();
  await button("Add supplier").click();
  await page.getByLabel("Supplier name").fill("Other shop");
  await page.getByLabel("Supplier code").fill("bp");
  await button("Create supplier").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("reserved");
  await button("Back to suppliers").click();
  await button("Inactive").click();
  await button("Restore BurgerPrints").press("Enter");
  await expect(button("Restore BurgerPrints")).toHaveCount(0);
  const identity = { name: "BurgerPrints", code: "BP", generation: expect.any(String) };
  expect(writes).toEqual([
    { path: expect.stringMatching(/\/directory\/[a-f0-9-]+$/), body: { ...identity, active: false, expectedRevision: 1 } },
    { path: writes[0].path, body: { ...identity, active: true, expectedRevision: 2 } },
  ]);
  await button("Active suppliers").click();
  await button("BurgerPrints").click();
  await expect(page.getByLabel("Supplier name")).toHaveValue("BurgerPrints");
  await expect(page.getByLabel("Supplier code")).toHaveValue("BP");
  for (const name of ["Supplier name", "Supplier code"]) await expect(page.getByLabel(name)).not.toBeEditable();
  await expect(button("Save supplier")).toHaveCount(0);
  await page.getByRole("tab", { name: "Assigned Shops" }).click();
  await expect(page.getByLabel("Etsy shop 71")).toBeChecked();
  await page.reload();
  await button("BurgerPrints").click();
  await expect(page.getByLabel("Supplier code")).not.toBeEditable();
  await page.getByRole("tab", { name: "Templates" }).click();
  await button("Template 1 · CSV").click();
  await expect(select("Mapping 2")).toHaveValue("source");
  await expect(select("Mapping 4")).toHaveValue("empty");
  expect(writes).toHaveLength(2);
});

test("BP keeps its identity and shop assignment without a separate settings screen", async ({ page }) => {
  await installProbe(page);
  await openSetup(page);
  await page.getByLabel("Supplier name").fill("Unsaved");
  await page.getByRole("button", { name: "Back to suppliers" }).click();
  const region = page.getByRole("region", { name: "Workspace suppliers" });
  await expect(region.getByRole("row", { name: /BurgerPrints/ })).toContainText("Not set");
  await region.focus();
  await page.keyboard.press("Tab");
  await expect(region.getByRole("button", { name: "BurgerPrints", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  for (const name of ["Supplier name", "Supplier code"]) await expect(page.getByLabel(name)).not.toBeEditable();
  await page.getByRole("tab", { name: "Assigned Shops" }).click();
  const assignment = page.getByLabel("Etsy shop 71");
  await expect(assignment).toBeChecked();
  await assignment.click();
  await expect(assignment).not.toBeChecked();
  const save = controls(page).button("Save");
  await save.click();
  await expect(page.getByText("Shop assignment saved.")).toBeVisible();
  await assignment.click();
  await expect(assignment).toBeChecked();
  await save.click();
  await expect(page.getByText("Shop assignment saved.")).toBeVisible();
  await page.getByRole("tab", { name: "General" }).click();
  await expect(page.locator('a[href="/suppliers/bp"], a[href="/fulfillment/settings"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Back to suppliers" }).click();
  await expect(region).toBeVisible();
});

for (const path of ["/suppliers/bp", "/fulfillment/settings"]) {
  test(`${path} retains its login guard and return path`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(url => url.pathname === "/login" && url.searchParams.get("returnTo") === path);
  });

  test(`${path} redirects admitted sessions to Suppliers`, async ({ page }) => {
    await installProbe(page);
    await page.goto(path);
    await expect(page).toHaveURL(/\/suppliers$/);
    await expect(page.getByRole("button", { name: "BurgerPrints", exact: true })).toBeVisible();
  });
}

test("BP saves without Etsy settings and adds a separate second template", async ({ page }) => {
  await installProbe(page);
  const settings: string[] = [];
  page.on("request", request => {
    if (/\/api\/app\/(integrations\/etsy|fulfillment\/suppliers\/bp\/)/.test(request.url())) settings.push(request.url());
  });
  await publishBpMapping(page);
  await expect(page.locator("option[value=bpDefault]")).toHaveCount(0);
  const { button, xlsx, select } = controls(page);
  await button("Back to templates").click();
  await button("New template").click();
  await xlsx(workbook([["SKU"]]));
  await button("Use sku").click();
  await button("Save").click();
  await expect(button("Template 2 · XLSX")).toBeVisible();
  const first = page.getByRole("row", { name: /Template 1 · CSV/ });
  const second = page.getByRole("row", { name: /Template 2 · XLSX/ });
  const activation = page.waitForRequest(request => request.method() === "PUT" && /\/templates\/[^/]+$/.test(request.url()));
  await first.getByRole("button", { name: "Make active" }).press("Enter");
  expect((await activation).postDataJSON()).toMatchObject({ name: "Template 1", expectedRevision: 3, active: true });
  await expect(first.getByRole("cell", { name: "Active", exact: true })).toBeVisible();
  await expect(first.getByRole("cell", { name: "4", exact: true })).toBeVisible();
  await expect(second.getByRole("cell", { name: "2", exact: true })).toBeVisible();
  await expect(second.getByRole("button", { name: "Make active" })).toBeVisible();
  await button("Template 1 · CSV").click();
  await expect(select("Mapping 4")).toHaveValue("empty");
  expect(settings).toEqual([]);
});

test("member and signed-out visits cannot read supplier data", async ({ page }) => {
  await installProbe(page, true);
  const reads: string[] = [];
  page.on("request", request => {
    if (request.url().includes("/api/app/fulfillment/") || request.url().endsWith("/api/app/integrations/etsy")) reads.push(request.url());
  });
  await page.goto("/suppliers");
  await expect(page.getByText(/Only an Owner/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Add supplier" })).toHaveCount(0);
  await page.context().clearCookies();
  await page.goto("/suppliers");
  await expect(page).toHaveURL("/login?returnTo=%2Fsuppliers");
  expect(reads).toEqual([]);
});

test("keyboard opening focuses the name without stealing focus from an early mapping edit", async ({ page }) => {
  await installProbe(page);
  await createSupplier(page);
  const { button, csv, select } = controls(page);
  await button("New template").press("Enter");
  const name = page.getByLabel("Template name", { exact: true });
  await expect(name).toBeFocused();
  await csv("Product");
  await select("Mapping 1").selectOption("fixed");
  const value = page.getByRole("textbox", { name: "Value", exact: true });
  await value.fill("Original");
  await button("Save").click();
  await expect(button("Template 1 · CSV")).toBeVisible();

  // Focus the saved value on mount, before the editor's deferred focus runs.
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const input = Array.from(document.querySelectorAll("input")).find(field => field.value === "Original" && field.matches(":enabled"));
      if (!input) return;
      observer.disconnect();
      input.focus();
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
  });
  await button("Template 1 · CSV").press("Enter");
  await expect(value).toBeVisible();
  await page.evaluate(() => {
    const frame = Promise.withResolvers<number>();
    requestAnimationFrame(frame.resolve);
    return frame.promise;
  });
  await expect(value).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type(" edit");
  await expect(value).toHaveValue("Original edit");
  await expect(name).toHaveValue("Template 1");
});

test("save without Etsy, preserve unsaved mappings across tabs, then connect and assign", async ({ page }) => {
  await installProbe(page);
  await page.route("**/api/app/integrations/etsy", route => route.fulfill({ json: {
    connectionId: null, state: "unconnected", revision: 0, shopId: null, etsyUserId: null,
    verifiedAt: null, observedAt: null, attemptPhase: null, outcome: null,
  } }), { times: 1 });
  const { button, csv, select, download } = controls(page);
  await createSupplier(page);
  await button("New template").click();
  await csv("Product,SKU");
  await button("Use sku").click();
  await page.getByRole("tab", { name: "General" }).click();
  await page.getByRole("tab", { name: "Templates" }).click();
  await expect(select("Mapping 2")).toHaveValue("source");
  await button("Save").click();
  await button("Template 1 · CSV").click();
  await select("Mapping 1").selectOption("fixed");
  await page.getByLabel("Value", { exact: true }).fill("UNSAVED");
  expect((await download()).toString()).toBe("Product,SKU\r\nUNSAVED,POSTER-A3-BP\r\n");
  await button("Back to templates").click();
  await button("Template 1 · CSV").click();
  await expect(select("Mapping 1")).toHaveValue("empty");
  await page.getByRole("tab", { name: "Assigned Shops" }).click();
  await expect(page.getByRole("link", { name: "Connect Etsy shop" })).toBeVisible();
  await button("Check connection").click();
  await page.getByLabel("Etsy shop 71").click();
  await expect(page.getByLabel("Etsy shop 71")).toBeChecked();
  await button("Save").click();
  await expect(page.getByText("Shop assignment saved.")).toBeVisible();
});

test("direct and conditional lookups preserve typed rows and reopen with the same example", async ({ page }) => {
  await installProbe(page);
  const { button, csv, select, download } = controls(page);
  await createSupplier(page);
  await button("New template").click();
  await csv("Variant,Conditional");
  const rows = page.getByRole("group", { name: "sizes lookup" });
  const direct = select("Mapping 1");
  await select("Mapping 2").selectOption("if");
  await expect(rows).toHaveCount(0);
  await select("Otherwise").selectOption("lookup");
  await expect(rows).toBeVisible();
  await select("Otherwise").selectOption("empty");
  await expect(rows).toHaveCount(0);
  await select("Then").selectOption("lookup");
  await button("Save").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Add a row");
  await button("Add row").click();
  const sku = rows.getByLabel("SKU row 1", { exact: true });
  const variant = rows.getByLabel("Variant ID row 1", { exact: true });
  await variant.fill("007");
  await button("Save").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Enter SKU");
  await sku.fill("POSTER-A3-BP");
  await select("Then").selectOption("empty");
  await expect(variant).toHaveValue("007");
  await direct.selectOption("lookup");
  await select("Then").selectOption("lookup");
  await button("Save").click();
  await button("Template 1 · CSV").click();
  await expect(direct).toHaveValue("lookup");
  await expect(select("Then")).toHaveValue("lookup");
  await expect(sku).toHaveValue("POSTER-A3-BP");
  await expect(variant).toHaveValue("007");
  expect((await download()).toString()).toBe("Variant,Conditional\r\n007,007\r\n");
  await direct.selectOption("empty");
  await select("Then").selectOption("source");
  await expect(variant).toHaveValue("007");
  await button("Delete row 1").click();
  await expect(rows).toHaveCount(0);
  await direct.selectOption("lookup");
  await expect(button("Add row")).toBeVisible();
  await expect(sku).toHaveCount(0);
});

test("conditional mapping keeps Pack + Style and fallback SKU matches in separate groups after Save", async ({ page }) => {
  await installProbe(page);
  const { button, select, csv } = controls(page);
  await createSupplier(page);
  await button("New template").click();
  await csv("Variant");
  await select("Mapping 1").selectOption("if");
  const group = (name: string) => page.getByRole("group", { name, exact: true });
  const predicate = group("If"), primary = group("Then"), fallback = group("Otherwise");
  const keys = primary.getByRole("combobox", { name: "Field", exact: true });
  const names = primary.getByLabel("Variation name", { exact: true });
  await predicate.getByRole("combobox", { name: "Field", exact: true }).selectOption("variation");
  await predicate.getByLabel("Variation name").fill("Style");
  for (const [branch, list] of [["Then", "Options"], ["Otherwise", "Catalog"]]) {
    const section = group(branch);
    await section.getByRole("combobox", { name: branch, exact: true }).selectOption("lookup");
    await section.getByText("Lookup list: sizes").click();
    await section.getByLabel("Table", { exact: true }).fill(list);
    await section.getByText(`Lookup list: ${list}`).click();
  }
  await keys.first().selectOption("variation");
  await names.first().fill("Pack");
  await primary.getByRole("button", { name: "Add field" }).click();
  await keys.nth(1).selectOption("variation");
  await names.nth(1).fill("Style");
  await expect(fallback.getByRole("button", { name: "Remove last" })).toBeDisabled();
  const options = group("Options lookup"), catalog = group("Catalog lookup");
  await primary.getByRole("button", { name: "Edit matches" }).press("Enter");
  await expect(options).toBeFocused();
  await options.getByRole("button", { name: "Add row" }).click();
  await options.getByLabel("Pack row 1").fill("No Box - Pack 1");
  await options.getByLabel("Style row 1").fill("Heart shape & Blue");
  await options.getByLabel("Variant ID row 1").fill("ORN-HEART-BLUE");
  await fallback.getByRole("button", { name: "Edit matches" }).click();
  await expect(catalog).toBeFocused();
  await catalog.getByRole("button", { name: "Add row" }).click();
  await catalog.getByLabel("SKU row 1").fill("POSTER-A3-BP");
  await catalog.getByLabel("Variant ID row 1").fill("POSTER-001");
  await button("Save").click();
  await button("Template 1 · CSV").click();
  await expect(predicate.getByLabel("Variation name")).toHaveValue("Style");
  await expect(predicate.getByRole("combobox", { name: "Condition" })).toHaveValue("present");
  await expect(primary.getByText("Lookup list: Options")).toBeVisible();
  await expect(names.first()).toHaveValue("Pack");
  await expect(names.nth(1)).toHaveValue("Style");
  await expect(fallback.getByText("Lookup list: Catalog")).toBeVisible();
  await expect(fallback.getByRole("combobox", { name: "Field", exact: true })).toHaveValue("sku");
  await expect(options.getByLabel("Variant ID row 1")).toHaveValue("ORN-HEART-BLUE");
  await expect(catalog.getByLabel("Variant ID row 1")).toHaveValue("POSTER-001");
});

test("optional Etsy sample suggests names only; two variations and independent personalization reopen", async ({ page }) => {
  await installProbe(page);
  const { button, select, csv } = controls(page);
  await createSupplier(page);
  await button("New template").click();
  await csv("Variant,Personalization");
  await select("Mapping 1").selectOption("lookup");
  const writes: string[] = [];
  page.on("request", request => {
    if (request.method() !== "GET") writes.push(request.postData() ?? "");
  });
  await page.getByText("Suggest variation names from an Etsy file").click();
  await page.getByLabel("Etsy variation sample", { exact: true }).setInputFiles({
    name: "private-orders.csv", mimeType: "text/csv",
    buffer: Buffer.from('Variations\r\n"Pack:No Box - Pack 1,Style:Heart shape &amp; Blue,Enter Your Name:Owen"\r\n'),
  });
  await expect(page.getByText("3 option names available.")).toBeVisible();
  const mapping = page.getByRole("table", { name: "Column mappings" });
  const first = mapping.getByRole("row").filter({ has: select("Mapping 1") });
  const second = mapping.getByRole("row").filter({ has: select("Mapping 2") });
  const fields = first.getByRole("combobox", { name: "Field", exact: true });
  const names = first.getByLabel("Variation name", { exact: true });
  await fields.first().selectOption("variation");
  expect(await names.first().evaluate((input: HTMLInputElement) => Array.from(input.list!.options, option => option.value)))
    .toEqual(expect.arrayContaining(["Pack", "Style", "Enter Your Name"]));
  await names.first().fill(" Pack ");
  await button("Add field").click();
  await fields.nth(1).selectOption("variation");
  await names.nth(1).fill("Style");
  await select("Mapping 2").selectOption("source");
  await second.getByRole("combobox", { name: "Field", exact: true }).selectOption("variation");
  const personal = second.getByLabel("Variation name", { exact: true });
  await personal.fill("Enter Your Name");
  const matches = page.getByRole("table", { name: "Matches for sizes" });
  await expect(matches.getByRole("columnheader")).toHaveText(["Pack", "Style", "Variant ID", "Actions"]);
  await expect(matches.getByRole("textbox")).toHaveCount(0);
  await button("Clear sample").click();
  await expect(personal).toHaveValue("Enter Your Name");
  expect(writes).toEqual([]);
  await button("Add row").click();
  for (const [key, value] of [["Pack", "No Box - Pack 1"], ["Style", "Heart shape & Blue"], ["Variant ID", "ORN-HEART-BLUE"]]) {
    const cell = matches.getByLabel(`${key} row 1`);
    await expect(cell).toHaveValue("");
    await cell.fill(value);
  }
  await button("Save").click();
  await expect(button("Template 1 · CSV")).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).not.toMatch(/private-orders|Owen|&amp;/);
  const definition = JSON.parse(writes[0]).definition;
  expect(definition.columns[0].map.keys).toEqual(["variation:Pack", "variation:Style"]);
  expect(definition.columns[1].map).toEqual({ op: "source", field: "variation:Enter Your Name" });
  expect(definition.lookups.sizes).toEqual([{ "variation:Pack": "No Box - Pack 1", "variation:Style": "Heart shape & Blue", variantId: "ORN-HEART-BLUE" }]);
  await page.reload();
  await button("Studio").click();
  await page.getByRole("tab", { name: "Templates" }).click();
  await button("Template 1 · CSV").click();
  await expect(names.first()).toHaveValue("Pack");
  await expect(names.nth(1)).toHaveValue("Style");
  await expect(personal).toHaveValue("Enter Your Name");
  await expect(matches.getByLabel("Variant ID row 1")).toHaveValue("ORN-HEART-BLUE");
  await expect(button("Clear sample")).toHaveCount(0);
});

test("range changes clear stale mappings; selecting a different worksheet resets its layout", async ({ page }) => {
  await installProbe(page);
  const { button, select, csv, xlsx } = controls(page);
  await createSupplier(page);
  await button("New template").click();
  await csv("Instruction\nSKU\nEXCLUDED");
  await expect(select("Mapping 1")).toBeVisible();
  await button("Range").click();
  await page.getByLabel("Header row").fill("2");
  await expect(button("Save")).toHaveCount(0);
  await page.getByLabel("First data row").fill("3");
  await button("Apply layout").click();
  await button("Use sku").click();
  await button("Replace file").click();
  await button("Cancel replacement").click();
  await expect(select("Mapping 1")).toHaveValue("source");
  await button("Replace file").click();
  await xlsx(workbook([["Color", "SKU"], ["", ""], ["", ""]], true));
  await select("Worksheet").selectOption({ label: "Supplier" });
  await expect(select("Mapping 2")).toHaveValue("empty");
  await button("Range").click();
  await select("Worksheet").selectOption({ label: "Other" });
  await expect(page.getByRole("rowheader")).toHaveCount(1);
  await expect(page.getByRole("rowheader")).toContainText("Other");
});

test("untouched suggestions stay blank; required and incomplete rules block saving", async ({ page }) => {
  await installProbe(page);
  await openSetup(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const select = (name: string) => page.getByRole("combobox", { name, exact: true });
  const alert = page.getByRole("main").getByRole("alert");
  await page.getByLabel("Supplier name").fill("Studio");
  await page.getByLabel("Supplier code").fill("ART");
  await button("Create supplier").click();
  await button("New template").click();
  await controls(page).csv("SKU,Color,quantity,");
  const saves: Definition[] = [];
  page.on("request", request => { if (request.url().endsWith("/version")) saves.push(request.postDataJSON().definition); });
  const save = () => button("Save").click();
  for (const mode of ["always", "when"]) {
    await select("Requirement 2").selectOption(mode);
    await save();
    await expect(alert).toContainText("Column 2: remove the requirement or supply a value");
  }
  await select("Requirement 2").selectOption("optional");
  await select("Mapping 2").selectOption("if");
  await select("Condition").selectOption("in");
  await save();
  await expect(page.getByLabel("Values, one per line")).toBeFocused();
  await select("Mapping 2").selectOption("fixed");
  await save();
  await expect(page.getByLabel("Value", { exact: true })).toBeFocused();
  expect(saves).toEqual([]);
  await select("Mapping 2").selectOption({ label: "Leave blank" });
  await expect(button("Use sku")).toBeVisible();
  await expect(button("Use quantity")).toBeVisible();
  expect((await controls(page).download()).toString()).toBe("SKU,Color,quantity,\r\n,,,\r\n");
  await save();
  await expect(button("Template 1 · CSV")).toBeVisible();
  expect(saves[0].columns).toMatchObject(["SKU", "Color", "quantity", ""].map((label, i) => ({
    position: i + 1, label, map: { op: "empty" }, editable: false,
  })));
});

test("retry preserves the create ID and mapping after a failed save", async ({ page }) => {
  await installProbe(page);
  const { button, csv, select } = controls(page);
  await createSupplier(page);
  await button("New template").click();
  await csv("SKU");
  await button("Use sku").click();
  const urls: string[] = [];
  page.on("request", r => { if (r.url().endsWith("/version")) urls.push(r.url()); });
  await page.route("**/templates/*/version", route => route.fulfill({ status: 503,
    json: { code: "dependency_unavailable", requestId: crypto.randomUUID() } }), { times: 1 });
  await button("Save").click();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await expect(select("Mapping 1")).toHaveValue("source");
  await button("Save").click();
  await expect(button("Template 1 · CSV")).toBeVisible();
  expect(urls).toHaveLength(2);
  expect(urls[1]).toBe(urls[0]);
});

test("duplicate labels reopen the right row after reload, even when the response order changes", async ({ page }) => {
  await installProbe(page);
  const { button, csv, select } = controls(page);
  await createSupplier(page);
  for (const field of ["SKU", "quantity"]) {
    await button("New template").click();
    await page.getByLabel("Template name").fill("Packing");
    await csv(field);
    await button(`Use ${field.toLowerCase()}`).click();
    await button("Save").click();
    await expect(button("New template")).toBeVisible();
  }
  const first = button("Packing · CSV (1)");
  await first.click();
  const field = await select("Field").inputValue();
  await button("Save").click();
  await expect(first).toBeVisible();
  await page.reload();
  await button("Studio").click();
  await page.getByRole("tab", { name: "Templates" }).click();
  await first.click();
  await expect(select("Field")).toHaveValue(field);
  await button("Back to templates").click();
  await button("Packing · CSV (2)").click();
  await expect(select("Field")).not.toHaveValue(field);
});

test("suggestions and fixed mappings allow corrections while explicit locks survive reopen", async ({ page }) => {
  await installProbe(page);
  const { button, csv, select } = controls(page);
  await createSupplier(page);
  await button("New template").click();
  await csv("SKU,Note,quantity,Blank");
  await button("Use sku").click();
  await button("Use quantity").click();
  await select("Mapping 2").selectOption("fixed");
  await page.getByLabel("Value", { exact: true }).fill("BLUE");
  const edits = select("Orders edits");
  await expect(edits).toHaveCount(2);
  await expect(edits.first()).toHaveValue("allow");
  await expect(edits.last()).toHaveValue("allow");
  await edits.first().selectOption("locked");
  await button("Save").click();
  await button("Template 1 · CSV").click();
  await expect(edits.first()).toHaveValue("locked");
  await expect(edits.last()).toHaveValue("allow");
  await select("Mapping 1").selectOption("fixed");
  await page.getByLabel("Value", { exact: true }).first().fill("SKU");
  await expect(edits.first()).toHaveValue("locked");
  await select("Mapping 3").selectOption("source");
  await page.getByRole("row", { name: /#3 · quantity/ }).getByRole("combobox", { name: "Field" }).selectOption("sku");
  await expect(edits.last()).toHaveValue("allow");
});

for (const placeholder of [false, true]) test(`resolve historical active siblings with ${placeholder ? "a placeholder" : "two saved layouts"}`, async ({ page }) => {
  const probe = await installProbe(page);
  const { button } = controls(page);
  const supplier = crypto.randomUUID();
  await probe.supplier(supplier, { name: "Studio", code: "ART", active: true, expectedRevision: 0 });
  const definition: Definition = { language: 1, format: "csv", headerRow: 1, dataStart: 2, dataEnd: 3, excludeRows: [],
    omissions: [], lookups: {}, columns: [{ position: 1, label: "SKU", map: { op: "source", field: "sku" }, editable: false }] };
  for (const name of ["Print", "Packing"]) {
    await probe.saveVersion(supplier, crypto.randomUUID(), { definition, name, expectedRevision: 0, baseVersionId: null });
  }
  probe.seedAmbiguous(supplier, placeholder);
  await page.goto("/suppliers");
  await expect(page.getByText("Choose an active template")).toBeVisible();
  await button("Studio").click();
  await page.getByRole("tab", { name: "Templates" }).click();
  await expect(page.getByText(/Multiple templates are active/)).toBeVisible();
  await expect(button("Make active")).toHaveCount(placeholder ? 1 : 2);
  const print = page.getByRole("row", { name: /Print · CSV/ });
  await print.getByRole("button", { name: "Make active" }).click();
  await expect(print.getByRole("cell", { name: "Active", exact: true })).toBeVisible();
  await expect(print.getByRole("cell", { name: "3", exact: true })).toBeVisible();
  await expect(page.getByText(/Multiple templates are active/)).toHaveCount(0);
  await expect(button("Make active")).toHaveCount(placeholder ? 0 : 1);
  await button("Print · CSV").click();
  await expect(controls(page).select("Orders edits")).toHaveValue("locked");
});

test("failed management reload after a confirmed save retries only the read", async ({ page }) => {
  await installProbe(page);
  const { button, csv } = controls(page);
  await createSupplier(page);
  await button("New template").click();
  await csv("SKU");
  await button("Use sku").click();
  const writes: string[] = [];
  page.on("request", request => { if (request.method() === "PUT") writes.push(request.url()); });
  await page.route("**/api/app/fulfillment/directory?*", route => route.fulfill({ status: 503,
    json: { code: "dependency_unavailable", requestId: crypto.randomUUID() } }), { times: 1 });
  await button("Save").click();
  await expect(button("Refresh templates")).toBeVisible();
  await expect(button("Save")).toHaveCount(0);
  await button("Refresh templates").click();
  await expect(button("Template 1 · CSV")).toBeVisible();
  expect(writes).toHaveLength(1);
});

test("stale supplier edits require a fresh directory before retry", async ({ page }) => {
  const probe = await installProbe(page);
  const id = crypto.randomUUID();
  const input = { name: "Studio", code: "ART", active: true, expectedRevision: 0 };
  await probe.supplier(id, input);
  await page.goto("/suppliers");
  await page.getByRole("button", { name: "Studio", exact: true }).click();
  await probe.supplier(id, { ...input, expectedRevision: 1, name: "Other editor" });
  await page.getByLabel("Supplier name").fill("Local edit");
  await page.getByRole("button", { name: "Save supplier" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Settings changed");
  await page.getByRole("button", { name: "Reload settings" }).click();
  await page.getByRole("button", { name: "Other editor", exact: true }).click();
  await expect(page.getByLabel("Supplier name")).toHaveValue("Other editor");
  await page.getByLabel("Supplier name").fill("Reviewed edit");
  await page.getByRole("button", { name: "Save supplier" }).click();
  await expect(page.getByRole("heading", { name: "Reviewed edit · ART" })).toBeVisible();
});

test("stale mapping cannot replace a newer version", async ({ page }) => {
  const probe = await installProbe(page);
  const { button, select } = controls(page);
  const supplier = crypto.randomUUID(), template = crypto.randomUUID();
  await probe.supplier(supplier, { name: "Studio", code: "ART", active: true, expectedRevision: 0 });
  const definition: Definition = { language: 1, format: "csv", headerRow: 1, dataStart: 2, dataEnd: 3, excludeRows: [],
    omissions: [], lookups: {}, columns: [{ position: 1, label: "Old", map: { op: "empty" }, editable: false }] };
  const first = await probe.saveVersion(supplier, template, { definition, expectedRevision: 0, baseVersionId: null });
  await page.goto("/suppliers");
  await button("Studio").click();
  await page.getByRole("tab", { name: "Templates" }).click();
  await button("Template 1 · CSV").click();
  await select("Mapping 1").selectOption("manual");
  await probe.saveVersion(supplier, template, { expectedRevision: 1, baseVersionId: first.versionId,
    definition: { ...definition, columns: [{ ...definition.columns[0], label: "Latest" }] } });
  await button("Save").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Settings changed");
  await expect(select("Mapping 1")).toHaveValue("manual");
  await button("Reload settings").click();
  await button("Studio").click();
  await page.getByRole("tab", { name: "Templates" }).click();
  await button("Template 1 · CSV").click();
  await expect(page.getByRole("rowheader")).toContainText("Latest");
  await expect(select("Mapping 1")).toHaveValue("empty");
});

for (const [code, status] of [["forbidden", 403], ["session_changed", 409]] as const) {
  test(`${code} clears loaded settings and unsaved mappings`, async ({ page }) => {
    await installProbe(page);
    await createSupplier(page);
    const main = page.getByRole("region", { name: "Supplier setup", exact: true });
    await main.getByRole("button", { name: "New template" }).click();
    await main.getByLabel("Template name").fill("Private layout");
    await main.getByLabel(/Template file/).setInputFiles({ name: "private.csv", mimeType: "text/csv", buffer: Buffer.from("SKU") });
    await main.getByRole("button", { name: "Use sku" }).click();
    await page.route("**/api/app/fulfillment/templates/example", route =>
      route.fulfill({ status, json: { code, requestId: crypto.randomUUID() } }));
    await main.getByRole("button", { name: "Download example" }).click();
    await expect(main.getByRole("alert")).toContainText("Access changed");
    await expect(main.locator("input, select, textarea, table, details")).toHaveCount(0);
    await expect(main).not.toContainText(/Private studio|Private layout|private[.]csv|SAMPLE-ONLY|Etsy shop 71/i);
    await expect(main.getByRole("button")).toHaveText(["Check session"]);
    await main.getByRole("button", { name: "Check session" }).click();
    await expect(page.getByRole("button", { name: "BurgerPrints", exact: true })).toBeVisible();
    await expect(main).toHaveCount(0);
  });
}

test("existing supplier imports and edits template JSON locally without creating another supplier", async ({ page }) => {
  await installProbe(page);
  const { button, csv, select } = controls(page);
  await createSupplier(page);
  await button("New template").click();
  await csv("SKU");
  await button("Use sku").click();
  await button("Save").click();
  await expect(button("Template 1 · CSV")).toBeVisible();
  const writes: { url: string; body: Record<string, unknown> }[] = [];
  page.on("request", request => {
    if (request.method() === "PUT") writes.push({ url: request.url(), body: request.postDataJSON() });
  });
  const dialog = page.getByRole("dialog");
  const text = dialog.getByLabel("Template JSON");
  const upload = (code: string, value: string) => dialog.getByLabel("JSON file").setInputFiles({
    name: "template.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({
      schema: 1, supplier: { name: "Previous name", code }, template: { name: "Packing", definition: {
        language: 1, format: "csv", headerRow: 1, dataStart: 2, dataEnd: 21, excludeRows: [], omissions: [], lookups: {},
        columns: [{ position: 1, label: "Item", map: { op: "fixed", value }, editable: true }],
      } },
    })),
  });
  await button("Import JSON").click();
  await upload("OTHER", "Rejected");
  await expect(dialog.getByRole("alert")).toContainText("ART");
  await expect(text).toHaveValue("");
  await expect(button("Apply")).toBeDisabled();
  await text.fill("{");
  await button("Apply").click();
  await expect(dialog.getByRole("alert")).toContainText("valid supplier preset");
  await upload("ART", "First");
  await expect(text).toHaveValue(/First/);
  await button("Apply").click();
  await expect(page.getByText("Saving makes this the only active template for Orders.")).toBeVisible();
  const value = page.getByRole("textbox", { name: "Value", exact: true });
  await expect(value).toHaveValue("First");
  expect(writes).toEqual([]);
  const response = page.waitForResponse(result => result.url().endsWith("/version") && result.request().method() === "PUT");
  await button("Save").click();
  const { versionId } = await (await response).json();
  await button("Packing · CSV").click();
  expect(writes).toHaveLength(1);
  expect(writes[0].body).toMatchObject({ expectedRevision: 0, baseVersionId: null, name: "Packing" });
  await value.fill("Unsaved");
  await page.getByLabel("Template name").fill("Draft name");
  await button("Edit JSON").click();
  const draft = JSON.parse(await text.inputValue());
  expect(draft.supplier).toEqual({ name: "Studio", code: "ART" });
  expect(draft.template.name).toBe("Draft name");
  expect(draft.template.definition.columns[0].map.value).toBe("Unsaved");
  await text.fill("{}");
  await button("Cancel").click();
  await expect(value).toHaveValue("Unsaved");
  await expect(page.getByLabel("Template name")).toHaveValue("Draft name");
  await button("Edit JSON").click();
  await upload("OTHER", "Wrong");
  await expect(dialog.getByRole("alert")).toContainText("ART");
  await expect(text).toHaveValue(/Unsaved/);
  await upload("ART", "Replacement");
  await expect(text).toHaveValue(/Replacement/);
  const replacement = JSON.parse(await text.inputValue());
  replacement.template.name = "Revised";
  await text.fill(JSON.stringify(replacement));
  await button("Apply").click();
  await expect(value).toHaveValue("Replacement");
  expect(writes).toHaveLength(1);
  await button("Save").click();
  await expect(button("Revised · CSV")).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[1].url).toBe(writes[0].url);
  expect(writes[1].body).toMatchObject({ expectedRevision: 1, baseVersionId: versionId, name: "Revised" });
  await page.reload();
  await button("Studio").click();
  await page.getByRole("tab", { name: "Templates" }).click();
  await expect(button("Template 1 · CSV")).toBeVisible();
  await button("Revised · CSV").click();
  await expect(select("Mapping 1")).toHaveValue("fixed");
  await expect(value).toHaveValue("Replacement");
  expect(writes).toHaveLength(2);
});

test("a delayed JSON file cannot overwrite newer text or reopen a cancelled import", async ({ page }) => {
  await installProbe(page);
  const { button } = controls(page);
  await createSupplier(page);
  await page.evaluate(() => {
    const original = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      const bytes = await original.call(this);
      if (this.name === "delayed.json") {
        const gate = Promise.withResolvers<void>();
        window.addEventListener("release-preset", () => gate.resolve(), { once: true });
        console.info("preset waiting");
        await gate.promise;
        console.info("preset released");
      }
      return bytes;
    };
  });
  const text = page.getByLabel("Template JSON");
  for (const cancel of [false, true]) {
    await button("Import JSON").click();
    const reading = page.waitForEvent("console", message => message.text() === "preset waiting");
    await page.getByLabel("JSON file").setInputFiles({
      name: "delayed.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({
        schema: 1, supplier: { name: "Studio", code: "ART" }, template: { name: "Late", definition: {
          language: 1, format: "csv", headerRow: 1, dataStart: 2, dataEnd: 21, excludeRows: [], omissions: [], lookups: {},
          columns: [{ position: 1, label: "Note", map: { op: "empty" }, editable: false }],
        } },
      })),
    });
    await reading;
    if (cancel) await button("Cancel").click();
    else await text.fill("Newer edit");
    const released = page.waitForEvent("console", message => message.text() === "preset released");
    await page.evaluate(() => window.dispatchEvent(new Event("release-preset")));
    await released;
    if (!cancel) {
      await expect(text).toHaveValue("Newer edit");
      await button("Cancel").click();
    }
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText(/No templates yet/)).toBeVisible();
  }
});
