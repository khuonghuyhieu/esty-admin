import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { strFromU8, unzipSync } from "fflate";
import { installProbe, workbook } from "./probe";
import type { Definition } from "../../src/features/fulfillment/supplier-setup";

async function openSetup(page: Page) {
  await page.goto("/suppliers");
  const manage = page.getByRole("button", { name: "Manage suppliers & templates" });
  await manage.focus();
  await page.keyboard.press("Enter");
  await page.getByLabel("Connected Etsy shop").selectOption("71");
}

for (const width of [1440, 390, 360]) test(`Owner reviews and replaces a layout at ${width}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 850 });
  await installProbe(page);
  await openSetup(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const label = (name: string) => page.getByLabel(name, { exact: true });
  const select = (name: string) => page.getByRole("combobox", { name, exact: true });
  const file = page.getByLabel(/Template file/);
  const confirm = page.getByLabel(/I confirm every/), save = button("Save draft & review"), publish = button("Publish version");
  await label("Supplier name").fill("Studio"); await page.keyboard.press("Tab");
  await expect(label("Supplier code")).toBeFocused(); await page.keyboard.type("a-b"); await page.keyboard.press("Enter");
  const alert = page.getByRole("main").getByRole("alert");
  await expect(alert).toContainText("ASCII");
  await label("Supplier code").fill("art"); await button("Create supplier").click();
  await expect(label("Supplier code")).toHaveValue("ART");
  await label("Etsy shop 71").click();
  await expect(label("Etsy shop 71")).toBeChecked();
  await label("Template name").fill("Print orders"); await button("Create template").click();
  await file.setInputFiles({ name: "layout.csv", mimeType: "text/csv", buffer: Buffer.from(",SKU,SKU,quantity,\n=unsafe,,,,\n,,,,") });
  await button("Preview columns").click(); await expect(alert).toContainText("formula at row 2");
  await label("Exclude rows (comma-separated)").fill("2"); await button("Preview columns").click();
  await expect(page.getByRole("rowheader")).toHaveText(["#1 · (blank)", "#2 · SKU", "#3 · SKU", "#4 · quantity", "#5 · (blank)"]);
  await expect(button("Use sku")).toHaveCount(0);
  await page.getByText("Override synthetic fields").click();
  for (const field of ["receiptId", "transactionId", "quantity"]) await expect(label(field)).toHaveCount(0);
  await label("sku").fill("POSTER");
  await page.getByText("Override synthetic fields").click();
  const region = page.getByRole("region", { name: "Column mappings" });
  await region.focus(); await page.keyboard.press("ArrowRight");
  if (width < 500) await expect.poll(() => region.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);
  await select("Mapping 1").selectOption("empty"); await select("Mapping 2").selectOption("source");
  for (const field of ["receiptId", "transactionId", "quantity"]) await expect(select("Field").getByRole("option", { name: field, exact: true })).toHaveCount(1);
  await select("Mapping 3").selectOption("manual"); await button("Use quantity").click(); await select("Mapping 5").selectOption("empty");
  await page.getByLabel(/I approve/).check(); await confirm.check(); await save.click();
  await button("Download test").click();
  await expect(alert).toContainText("sample failed validation"); await expect(publish).toBeDisabled();
  await label("Synthetic manual value 3").fill("BLUE"); await expect(confirm).not.toBeChecked();
  await confirm.check(); await save.click(); await button("Cancel review").click(); await expect(publish).toHaveCount(0);
  await expect(confirm).toBeFocused(); await expect(save).toBeDisabled();
  await confirm.check(); await save.click();
  async function download() {
    const event = page.waitForEvent("download"); await button("Download test").click();
    return readFile(await (await event).path());
  }
  async function approve() {
    await expect(publish).toBeDisabled(); await page.getByLabel(/I checked/).check(); await expect(publish).toBeDisabled();
    await page.getByLabel(/I accept/).check(); await publish.click(); await expect(publish).toHaveCount(0);
  }
  await expect(page.getByLabel(/I checked/)).toBeDisabled();
  expect((await download()).toString()).toContain("BLUE");
  await label("Synthetic manual value 3").fill("RED"); await expect(publish).toHaveCount(0);
  await confirm.check(); await save.click(); await expect(page.getByLabel(/I checked/)).toBeDisabled();
  expect((await download()).toString()).toContain("RED"); await approve();
  await button("Inspect current version").click(); await expect(page.getByText(/CSV · No worksheet/)).toBeVisible();
  await expect(page.getByText("Published", { exact: true })).toBeVisible();
  await expect(page.getByText(/^Version ID:/)).not.toBeVisible();
  await page.getByText("Version details").click();
  await expect(page.getByText(/^Digest:/)).toBeVisible();
  await page.getByText("Version details").click();
  const first = await select("Supplier").inputValue(), layout = await select("Template").inputValue();
  await select("Supplier").selectOption("");
  await label("Supplier name").fill("North"); await label("Supplier code").fill("NORTH");
  await button("Create supplier").click();
  await expect(label("Etsy shop 71")).not.toBeChecked();
  await expect(select("Template").getByRole("option")).toHaveCount(1);
  await label("Template name").fill("North orders"); await button("Create template").click();
  await expect(page.getByText("Not published", { exact: true })).toBeVisible();
  await expect(button("Inspect current version")).toHaveCount(0);
  await select("Supplier").selectOption(first);
  await expect(label("Etsy shop 71")).toBeChecked();
  await expect(select("Template").getByRole("option", { name: "North orders" })).toHaveCount(0);
  await select("Template").selectOption(layout);
  await button("Inspect current version").click(); await expect(page.getByText(/CSV · No worksheet/)).toBeVisible();
  await file.setInputFiles({ name: "layout.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: workbook([["Color", "quantity", "SKU"]], true) });
  await expect(page.getByText(/1 row · 1 column detected/)).toBeVisible();
  await select("Worksheet").selectOption({ label: "Supplier" }); await label("Last data row").fill("3"); await button("Preview columns").click();
  await expect(page.getByText("1 workbook finding", { exact: true })).toBeVisible();
  await expect(select("Mapping 3")).toHaveValue(""); await expect(page.getByText("Allowed: Blue / Red")).toBeVisible();
  await select("Mapping 1").selectOption("fixed"); await select("Value").selectOption("Blue");
  await button("Use quantity").click(); await button("Use sku").click(); await confirm.check(); await expect(save).toBeDisabled();
  await page.getByLabel(/I approve/).check(); await confirm.check(); await save.click();
  await expect(page.getByText(/Layout changes: .*format/)).toBeVisible(); await expect(page.getByText("#5 · (blank) · Removed")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: info.outputPath(`setup-${width}.png`) });
  const parts = unzipSync(await download()); expect(strFromU8(parts["xl/worksheets/sheet1.xml"])).toContain("Blue"); await approve();
  await button("Inspect current version").click(); await expect(page.getByText(/XLSX · Supplier/)).toBeVisible();
  if (width === 1440) {
    await file.setInputFiles({ name: "rules.csv", mimeType: "text/csv", buffer: Buffer.from("Variant,Note," + ",".repeat(12)) });
    await button("Preview columns").click();
    await region.focus(); await page.keyboard.press("PageDown");
    await expect.poll(() => region.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    await select("Mapping 1").selectOption("lookup");
    await select("Mapping 2").selectOption("if");
    for (let i = 3; i <= 15; i++) await select(`Mapping ${i}`).selectOption("empty");
    const rows = page.getByLabel(/Lookup rows/);
    await rows.fill("sizes|sku=POSTER|variantId=007\nsizes|sku= POSTER|variantId=008");
    await confirm.check(); await save.click(); await expect(alert).toContainText("duplicate lookup keys");
    await rows.fill("sizes|sku=POSTER-A3-BP|variantId=007");
    await confirm.check(); await save.click();
    expect((await download()).toString()).toContain("007,POSTER-A3-BP");
  }
});

test("BP remains keyboard accessible and shop selection resets the editor", async ({ page }) => {
  await installProbe(page);
  await openSetup(page);
  await page.getByLabel("Supplier name").fill("Unsaved");
  await page.getByLabel("Connected Etsy shop").selectOption("");
  await expect(page.getByLabel("Supplier name")).toHaveCount(0);
  await page.getByLabel("Connected Etsy shop").selectOption("71");
  await expect(page.getByLabel("Supplier name")).toHaveValue("");
  await page.getByRole("button", { name: "Back to supplier list" }).click();
  const region = page.getByRole("region", { name: "Supported suppliers" });
  await expect(region.getByRole("cell", { name: "Enabled" })).toBeVisible();
  await region.focus();
  await page.keyboard.press("Tab");
  await expect(region.getByRole("link", { name: "BurgerPrints" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/suppliers\/bp$/);
  await expect(page.getByLabel("Rule 1 BP SKU")).toHaveValue("SYNTH-NATURAL-M");
  await page.getByRole("link", { name: "Back to suppliers" }).click();
  await expect(region).toBeVisible();
});

test("member and signed-out visits cannot read supplier data", async ({ page }) => {
  await installProbe(page, true);
  const reads: string[] = [];
  page.on("request", request => {
    if (request.url().includes("/api/app/fulfillment/") || request.url().endsWith("/api/app/integrations/etsy")) reads.push(request.url());
  });
  await page.goto("/suppliers");
  await expect(page.getByText(/Only an Owner/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Manage suppliers & templates" })).toHaveCount(0);
  await page.context().clearCookies();
  await page.goto("/suppliers");
  await expect(page).toHaveURL("/login?returnTo=%2Fsuppliers");
  expect(reads).toEqual([]);
});

test("disconnected shops cannot load management; checking again recovers", async ({ page }) => {
  await installProbe(page);
  await page.route("**/api/app/integrations/etsy", route => route.fulfill({ json: {
    connectionId: null, state: "unconnected", revision: 0, shopId: null, etsyUserId: null,
    verifiedAt: null, observedAt: null, attemptPhase: null, outcome: null,
  } }), { times: 1 });
  await page.goto("/suppliers");
  await page.getByRole("button", { name: "Manage suppliers & templates" }).click();
  await expect(page.getByText(/Connect an Etsy shop/)).toBeVisible();
  await expect(page.getByLabel("Connected Etsy shop")).toHaveCount(0);
  await page.getByRole("button", { name: "Check connection" }).click();
  await page.getByLabel("Connected Etsy shop").selectOption("71");
  await expect(page.getByLabel("Supplier name")).toBeVisible();
});

test("receipts cannot cross suppliers, templates or revisions", async ({ page }) => {
  const port = await installProbe(page);
  const metadata = { name: "Print", active: true, expectedRevision: 0 };
  for (const id of ["a", "b"]) await port.supplier(id, { ...metadata, code: id.toUpperCase() });
  await port.template("a", "one", metadata);
  await port.template("a", "two", metadata);
  await port.template("b", "three", metadata);
  await expect(port.template("b", "one", { ...metadata, expectedRevision: 1 })).rejects.toThrow("Wrong supplier");
  const definition: Definition = { language: 1, format: "csv", headerRow: 1, dataStart: 2, dataEnd: 2, excludeRows: [], omissions: [], lookups: {}, columns: [{ position: 1, label: "SKU", map: { op: "source", field: "sku" } }] };
  const save = { definition, expectedRevision: 0, baseVersionId: null, mappingsConfirmed: true } as const;
  const examples = { fields: {}, manual: {} };
  const sample = { expectedRevision: 1, sample: "synthetic-order", sampleValues: examples } as const;
  const a = await port.draft("one", save);
  const { receipt } = await port.download(a.draftId, sample);
  const publish = { expectedRevision: 1, expectedCurrentVersionId: null, testReceipt: receipt, acceptDiff: true, acknowledgeDownload: true } as const;
  for (const id of ["two", "three"]) {
    const other = await port.draft(id, save);
    await port.download(other.draftId, sample);
    await expect(port.publish(other.draftId, publish)).rejects.toThrow("Invalid receipt");
  }
  await expect(port.draft("one", save)).rejects.toThrow("Stale revision");
  const next = await port.draft("one", { ...save, expectedRevision: 1 });
  await expect(port.download(a.draftId, sample)).rejects.toThrow("Stale revision");
  await expect(port.publish(a.draftId, publish)).rejects.toThrow("Stale revision");
  const fresh = await port.download(next.draftId, { ...sample, expectedRevision: 2 });
  await expect(port.publish(next.draftId, { ...publish, expectedRevision: 2 })).rejects.toThrow("Invalid receipt");
  const accepted = { ...publish, expectedRevision: 2, testReceipt: fresh.receipt };
  const result = await port.publish(next.draftId, accepted);
  expect(await port.version(result.versionId)).toEqual(definition);
  await expect(port.publish(next.draftId, accepted)).rejects.toThrow("Unknown or published draft");
});

test("stale supplier edits require a fresh directory before retry", async ({ page }) => {
  const probe = await installProbe(page);
  const id = crypto.randomUUID();
  const input = { name: "Studio", code: "ART", active: true, expectedRevision: 0 };
  await probe.supplier(id, input);
  await openSetup(page);
  const supplier = page.getByRole("combobox", { name: "Supplier", exact: true });
  await supplier.selectOption(id);
  await probe.supplier(id, { ...input, expectedRevision: 1, name: "Other editor" });
  await page.getByLabel("Supplier name").fill("Local edit");
  await page.getByRole("button", { name: "Save supplier" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Settings changed");
  await page.getByRole("button", { name: "Reload settings" }).click();
  await supplier.selectOption(id);
  await expect(page.getByLabel("Supplier name")).toHaveValue("Other editor");
  await page.getByLabel("Supplier name").fill("Reviewed edit");
  await page.getByRole("button", { name: "Save supplier" }).click();
  await expect(supplier).toContainText("Reviewed edit");
});

test("stale draft cannot be tested; reload uses the new management revision", async ({ page }) => {
  const probe = await installProbe(page);
  const supplier = crypto.randomUUID(), template = crypto.randomUUID();
  const metadata = { name: "Studio", active: true, expectedRevision: 0 };
  await probe.supplier(supplier, { ...metadata, code: "ART" });
  await probe.template(supplier, template, metadata);
  await openSetup(page);
  async function prepare() {
    await page.getByRole("combobox", { name: "Supplier", exact: true }).selectOption(supplier);
    await page.getByRole("combobox", { name: "Template", exact: true }).selectOption(template);
    await page.getByLabel(/Template file/).setInputFiles({ name: "private.csv", mimeType: "text/csv", buffer: Buffer.from("SKU\nPRIVATE-ROW") });
    await page.getByRole("button", { name: "Preview columns" }).click();
    await page.getByRole("button", { name: "Use sku" }).click();
    await page.getByText("Override synthetic fields").click();
    await page.getByLabel("sku", { exact: true }).fill("TEST-ONLY");
    await page.getByLabel(/I confirm every/).check();
    const request = page.waitForRequest(req => req.url().endsWith("/draft"));
    await page.getByRole("button", { name: "Save draft & review" }).click();
    const body = (await request).postData()!;
    expect(body).not.toMatch(/private[.]csv|PRIVATE-ROW|TEST-ONLY|sampleValues/i);
    await expect(page.getByRole("button", { name: "Download test" })).toBeEnabled();
    const input = JSON.parse(body);
    delete input.generation;
    return input;
  }
  const saved = await prepare();
  await probe.draft(template, { ...saved, expectedRevision: 1 });
  await page.getByRole("button", { name: "Download test" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Settings changed");
  await expect(page.getByRole("button", { name: "Publish version" })).toBeDisabled();
  await page.getByRole("button", { name: "Reload settings" }).click();
  expect((await prepare()).expectedRevision).toBe(2);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download test" }).click();
  expect(await readFile(await (await download).path(), "utf8")).toContain("TEST-ONLY");
});

for (const [code, status] of [["forbidden", 403], ["session_changed", 409]] as const) {
  test(`${code} clears loaded settings and pending sample review`, async ({ page }) => {
    const probe = await installProbe(page);
    const supplier = crypto.randomUUID(), template = crypto.randomUUID();
    await probe.supplier(supplier, { name: "Private studio", code: "STUDIO", active: true, expectedRevision: 0 });
    await probe.template(supplier, template, { name: "Private layout", active: true, expectedRevision: 0 });
    await openSetup(page);
    const main = page.getByRole("region", { name: "Supplier setup", exact: true });
    await main.getByRole("combobox", { name: "Supplier", exact: true }).selectOption(supplier);
    await main.getByRole("combobox", { name: "Template", exact: true }).selectOption(template);
    await main.getByLabel(/Template file/).setInputFiles({ name: "private.csv", mimeType: "text/csv", buffer: Buffer.from("SKU") });
    await main.getByRole("button", { name: "Preview columns" }).click();
    await main.getByRole("button", { name: "Use sku" }).click();
    await main.getByText("Override synthetic fields").click();
    await main.getByLabel("sku", { exact: true }).fill("SAMPLE-ONLY");
    await main.getByLabel(/I confirm every/).check();
    await main.getByRole("button", { name: "Save draft & review" }).click();
    await expect(main.getByRole("button", { name: "Publish version" })).toBeVisible();
    await expect(main.getByLabel("Supplier name")).toHaveValue("Private studio");
    await expect(main.getByLabel("Template name")).toHaveValue("Private layout");
    await page.route("**/api/app/fulfillment/template-drafts/*/test", route =>
      route.fulfill({ status, json: { code, requestId: crypto.randomUUID() } }));
    await main.getByRole("button", { name: "Download test" }).click();
    await expect(main.getByRole("alert")).toContainText("Access changed");
    await expect(main.locator("input, select, textarea, table, details")).toHaveCount(0);
    await expect(main).not.toContainText(/Private studio|Private layout|private[.]csv|SAMPLE-ONLY|Etsy shop 71/i);
    await expect(main.getByRole("button")).toHaveText(["Check session"]);
    await main.getByRole("button", { name: "Check session" }).click();
    await expect(page.getByRole("link", { name: "BurgerPrints" })).toBeVisible();
    await expect(main).toHaveCount(0);
  });
}
