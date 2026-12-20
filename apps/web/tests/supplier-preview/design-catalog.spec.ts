import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { installSession } from "./session";
import { installProbe } from "./probe";
import { FulfillmentFixture } from "../e2e/fulfillment-fixture";
import { syntheticCsv, syntheticWorkbook } from "../e2e/etsy-file-fixture";
import type { Catalog, Design } from "../../src/features/fulfillment/design-catalog";
import type { Run } from "../../src/features/fulfillment/order-operations";

const code = "Handbag-XMAS_01-BG", second = "Handbag-Halloween-BG";
const designUrl = "https://assets.example.test/design.png", mockupUrl = "https://assets.example.test/mock.jpg";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

async function management(page: Page) {
  const auth = await installSession(page, false);
  const catalogs = new Map<string, Catalog>(), designs = new Map<string, Design>();
  let revision = 0;
  await page.route("**/api/app/fulfillment/design-catalogs**", async route => {
    const request = route.request(), url = new URL(request.url());
    const [, id, child, designId] = url.pathname.split("/fulfillment/")[1].split("/");
    if (request.method() === "GET") {
      const status = url.searchParams.get("status"), q = url.searchParams.get("q") ?? "";
      const rows = child ? [...designs.values()].filter(row => row.catalogId === id) : [...catalogs.values()];
      const items = rows.filter(row => (!status || status === "all" || row.archived === (status === "archived")) &&
        (row.name?.includes(q) || ("code" in row && row.code.includes(q)))).sort((a, b) => a.id.localeCompare(b.id));
      return route.fulfill({ json: { revision, nextCursor: null, items } });
    }
    const { generation, expectedRevision, expectedCatalogRevision, ...fields } = request.postDataJSON();
    expect(generation).toBe(auth.generation);
    expect(request.headers()["x-csrf-token"]).toBe(auth.csrf);
    expect(expectedRevision).toBe((child ? designs.get(designId) : catalogs.get(id))?.revision ?? 0);
    if (child) {
      const parent = catalogs.get(id)!;
      expect(expectedCatalogRevision).toBe(parent.revision);
      if ([...designs.values()].some(row => row.id !== designId && row.code === fields.code)) {
        return route.fulfill({ status: 409, json: { code: "revision_conflict", requestId: randomUUID() } });
      }
      designs.set(designId, { id: designId, catalogId: id, revision: expectedRevision + 1, ...fields });
      parent.activeDesignCount = [...designs.values()].filter(row => row.catalogId === id && !row.archived).length;
    } else catalogs.set(id, { id, activeDesignCount: catalogs.get(id)?.activeDesignCount ?? 0, revision: expectedRevision + 1, ...fields });
    revision++;
    return route.fulfill({ json: child ? designs.get(designId) : catalogs.get(id) });
  });
}

async function captureForm(page: Page, info: TestInfo, title: string) {
  const dialog = page.getByRole("dialog", { name: title, exact: true });
  await expect(dialog.getByRole("button", { name: `Close ${title}` })).toBeVisible();
  const width = page.viewportSize()!.width;
  const bounds = await dialog.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { center: rect.x + rect.width / 2, overflow: element.scrollWidth - element.clientWidth, width: rect.width };
  });
  expect(Math.abs(bounds.center - width / 2)).toBeLessThanOrEqual(1);
  expect(bounds.overflow).toBe(0);
  expect(bounds.width).toBeLessThanOrEqual(width - 32);
  await page.screenshot({ path: info.outputPath(`${title.toLowerCase().replaceAll(" ", "-")}-${width}.png`) });
}

for (const width of [360, 390, 1440]) test(`Product type forms fit at ${width}`, async ({ page }, info) => {
  await installSession(page, false);
  await page.setViewportSize({ width, height: 850 });
  await page.route("**/api/app/fulfillment/product-types**", route => route.fulfill({ json: {
    revision: 1, items: [{ id: randomUUID(), key: "Handbag", enabled: true, revision: 1 }], nextCursor: null,
  } }));
  await page.goto("/product-types");
  for (const [button, title] of [["Add product type", "Add product type"], ["Edit Handbag", "Edit product type"]]) {
    const trigger = page.getByRole("button", { name: button, exact: true });
    await trigger.click();
    await captureForm(page, info, title);
    await page.getByRole("button", { name: `Close ${title}` }).click();
    await expect(trigger).toBeFocused();
  }
});

for (const width of [360, 390, 1440]) test(`Owner manages designs without a shop at ${width}`, async ({ page }, info) => {
  await management(page);
  await page.setViewportSize({ width, height: 850 });
  await page.goto("/design-catalog");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  async function activate(name: string) {
    const control = button(name);
    await expect(control).toBeEnabled();
    await control.focus();
    await expect(control).toBeFocused();
    await page.keyboard.press("Enter");
  }
  async function captureToolbar(kind: "catalog" | "design") {
    const search = page.getByRole("searchbox", { name: `Search ${kind}s` });
    const status = page.getByRole("combobox", { name: "Status" });
    const add = button(`Add ${kind}`);
    await expect(add).toBeEnabled();
    await expect(button("Search")).toBeVisible();
    const [inputBox, statusBox, addBox] = await Promise.all([search.boundingBox(), status.boundingBox(), add.boundingBox()]);
    expect(inputBox!.width).toBeGreaterThan(statusBox!.width);
    expect(Math.abs(statusBox!.y - addBox!.y)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: info.outputPath(`${kind}s-${width}.png`) });
  }
  await activate("Add catalog");
  await page.getByLabel("Catalog name").fill("Christmas");
  await captureForm(page, info, "Add catalog");
  await button("Save").click();
  await expect(button("Christmas")).toBeVisible();
  await captureToolbar("catalog");
  await activate("Edit");
  await captureForm(page, info, "Edit catalog");
  await button("Close Edit catalog").click();
  await expect(button("Edit")).toBeFocused();
  await activate("Christmas");
  await activate("Add design");
  await page.getByLabel("Design Code").fill(code);
  await captureForm(page, info, "Add design");
  await page.getByLabel("Design URL").fill("http://assets.example.test/bad");
  await button("Save").click();
  await expect(dialog.getByRole("alert")).toContainText("HTTPS");
  await page.getByLabel("Design URL").fill(designUrl);
  await page.getByLabel("Mockup URL").fill(mockupUrl);
  await button("Save").click();
  await expect(page.getByRole("rowheader", { name: code })).toBeVisible();
  await expect(page.getByRole("button", { name: /import|export/i })).toHaveCount(0);
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  await captureToolbar("design");
  await activate("Edit");
  await captureForm(page, info, "Edit design");
  await page.getByLabel("Design Name").fill("Discard me");
  await page.keyboard.press("Escape");
  await expect(button("Edit")).toBeFocused();
  await expect(page.getByText("Discard me")).toHaveCount(0);
  await button("All catalogs").click();
  await expect(page.getByRole("cell", { name: "1", exact: true })).toBeVisible();
  await page.reload();
  await button("Christmas").click();
  await page.getByRole("searchbox").fill("XMAS");
  await button("Search").click();
  await button("Edit").click();
  await expect(page.getByLabel("Design URL")).toHaveValue(designUrl);
  await page.getByLabel("Design Name").fill("Winter");
  await button("Save").click();
  await expect(page.getByText("Winter")).toBeVisible();
  for (const action of ["Archive", "Archive", "Restore", "Restore"]) {
    await button(action).click();
    if (action === "Archive") await expect(dialog).toContainText("will stop");
    await dialog.getByRole("button", { name: action, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    if (action === "Archive" && await page.getByRole("table", { name: "Designs" }).count()) await button("All catalogs").click();
    else if (action === "Restore" && await page.getByRole("table", { name: "Catalogs" }).count()) {
      await button("Christmas").click();
      await expect(page.getByText("No designs found.")).toBeVisible();
      await page.getByRole("combobox", { name: "Status" }).selectOption("archived");
    }
  }
  await expect(page.getByText("Winter")).toBeVisible();
});

test("member cannot read design records", async ({ page }) => {
  await installSession(page, true);
  const requests: string[] = [];
  page.on("request", request => { if (request.url().includes("/design-catalogs")) requests.push(request.url()); });
  await page.goto("/design-catalog");
  await expect(page.getByText(/Only an Owner/)).toBeVisible();
  expect(requests).toEqual([]);
});

test("supplier editor shares saved fields, retries and preserves manual and missing names", async ({ page }) => {
  await installProbe(page);
  let reads = 0;
  const { promise: loading, resolve: release } = Promise.withResolvers<void>();
  await page.route("**/api/app/fulfillment/design-assets**", async route => {
    reads++;
    if (reads === 1) return route.fulfill({ status: 503, json: { code: "dependency_unavailable", requestId: randomUUID() } });
    if (reads === 2) await loading;
    const names = reads === 2 ? ["Back", "Sleeve", "back"] : ["Back", "back"];
    return route.fulfill({ json: { revision: reads, nextCursor: null, items: [
      { code, designUrl, mockupUrl, extraUrls: names.map(name => ({ name, url: designUrl })) },
    ] } });
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/suppliers");
  await button("Add supplier").click();
  await page.getByLabel("Supplier name").fill("Studio");
  await page.getByLabel("Supplier code").fill("BG");
  await button("Create supplier").click();
  await button("New template").click();
  await page.getByLabel("Template file").setInputFiles({ name: "bg.csv", mimeType: "text/csv",
    buffer: Buffer.from("Artwork,Mockup,Back,Sleeve,New\nsample,example,reverse,left,right") });
  const mapping = (position: number) => page.getByRole("combobox", { name: `Mapping ${position}`, exact: true });
  const row = (position: number) => page.getByRole("row").filter({ has: mapping(position) });
  const field = (position: number) => row(position).getByRole("combobox", { name: "Field", exact: true });
  await expect(mapping(1)).toBeVisible();
  expect(reads).toBe(0);
  await mapping(1).selectOption({ label: "Design Catalog" });
  await expect(page.getByText(/Could not load saved URL names/)).toBeVisible();
  await mapping(5).selectOption({ label: "Design Catalog" });
  await field(5).selectOption({ label: "Other URL name…" });
  const custom = row(5).getByLabel("Custom URL name");
  await custom.fill("  Cuff:E\u0301  ");
  await button("Retry URL names").click();
  await expect(page.getByText("Loading saved URL names…")).toBeVisible();
  await expect(custom).toHaveValue("Cuff:É");
  await custom.fill("Back");
  release();
  await expect(field(1).getByRole("option")).toHaveText(["Design URL", "Mockup URL", "Back", "Sleeve", "back", "Other URL name…"]);
  await expect(custom).toHaveValue("Back");
  await custom.fill("Cuff:É");
  for (const position of [2, 3, 4]) {
    await mapping(position).selectOption({ label: "Design Catalog" });
    await field(position).selectOption({ label: ["Mockup URL", "Back", "Sleeve"][position - 2] });
  }
  await expect(row(3).getByLabel("Custom URL name")).toHaveCount(0);
  await field(5).selectOption({ label: "back" });
  await field(5).selectOption({ label: "Other URL name…" });
  await expect(custom).toHaveValue("Cuff:É");
  expect(reads).toBe(2);
  await button("Save").click();
  await button("Template 1 · CSV").click();
  await expect(field(3)).toHaveValue("extra:Back");
  await expect(field(1)).toHaveValue("designUrl");
  await expect(field(2)).toHaveValue("mockupUrl");
  await expect(row(4).getByLabel("Custom URL name")).toHaveValue("Sleeve");
  await expect(custom).toHaveValue("Cuff:É");
  expect(reads).toBe(3);
});

for (const source of ["etsy", "csv", "xlsx"] as const) test(`${source}: review BG artwork, reject stale consent and replay the original`, async ({ page }) => {
  await installSession(page, false);
  const fixture = new FulfillmentFixture();
  const items = fixture.orders[0].items;
  items[0].sku = code;
  items[1].sku = second;
  const supplierId = randomUUID(), templateId = randomUUID(), versionId = randomUUID(), outputId = randomUUID();
  const columns = Array.from({ length: 17 }, (_, index) => {
    const position = index + 1;
    if (position === 6) return { position, label: "Reference SKU", map: { op: "source", field: "sku" }, editable: false };
    if (position === 16) return { position, label: "Back", map: { op: "designCatalog", field: "extra:Back" }, editable: true };
    if (position === 15 || position === 17) return { position, label: position === 15 ? "Design" : "Mockup",
      map: { op: "designCatalog", field: position === 15 ? "designUrl" : "mockupUrl" }, editable: true };
    return { position, label: "", map: { op: "empty" }, editable: false };
  });
  const definition = { language: 1, format: "csv", headerRow: 1, dataStart: 2, dataEnd: 21, excludeRows: [], omissions: [], lookups: {}, columns };
  const headers = columns.map(column => column.label);
  const backUrl = "https://assets.example.test/back.png";
  const assets = [{ code, designUrl, mockupUrl, extraUrls: [{ name: "back", url: designUrl }, { name: "Back", url: backUrl }] },
    { code: second, designUrl: "https://assets.example.test/new.png", mockupUrl: null }];
  const grid = assets.map(asset => columns.map(({ position }) => position === 6 ? asset.code : position === 15 ? asset.designUrl
    : position === 16 && asset.code === code ? backUrl : position === 17 ? asset.mockupUrl ?? "" : ""));
  const bytes = [headers, ...grid].map(row => row.join(",") + "\r\n").join("");
  const rows = items.map(({ transactionId, receiptId, quantity }, index) => ({ transactionId, receiptId, quantity: Number(quantity), cells: grid[index] }));
  const output = { id: outputId, kind: "output", supplier: "BG", exportedAt: "2026-12-01T12:00:00Z", versionId, lineCount: 2, sha256: hash(bytes) };
  let revision = 2, writes = 0, first = true;
  let run: Run;
  const privateReads: string[] = [];
  await page.route("**/api/app/integrations/etsy", route => route.fulfill({ json: {
    connectionId: randomUUID(), state: "active", revision: 1, shopId: "12001", etsyUserId: "12002",
    verifiedAt: null, observedAt: null, attemptPhase: null, outcome: null,
  } }));
  await page.route("**/api/app/fulfillment/**", async route => {
    const request = route.request(), url = new URL(request.url());
    const path = url.pathname.split("/fulfillment/")[1];
    const body = request.postDataJSON();
    const json = (value: unknown) => route.fulfill({ json: value });
    if (request.method() === "GET" && (url.href.includes("Handbag") || url.href.includes("Private"))) privateReads.push(url.href);
    if (path === "directory") return json({ suppliers: [{ id: supplierId, code: "BG", name: "Studio", active: true, builtinBp: false, revision: 1,
      assignment: { enabled: true, revision: 1 }, templates: [{ id: templateId, name: "Print", active: true, revision: 1, currentVersionId: versionId, format: "csv" }] }], nextCursor: null });
    if (path === `versions/${versionId}`) return json({ versionId, templateId, supplierId, templateRevision: 1, supplierRevision: 1,
      configurationRevision: 1, digest: hash(JSON.stringify(definition)), definition });
    if (path === "product-types/policy") return json({ configured: true, revision: 1, items: ["handbag"], nextCursor: null });
    if (path === "etsy/orders") return json(JSON.parse((await fixture.respond(url.href, "GET", {})).body));
    if (path === "design-assets") {
      expect(request.method()).toBe("GET");
      if (first) { first = false; return route.fulfill({ status: 503, json: { code: "dependency_unavailable", requestId: randomUUID() } }); }
      const next = url.searchParams.has("cursor");
      if (next) expect(url.searchParams.get("revision")).toBe(String(revision));
      return json({ revision, items: [assets[next ? 1 : 0]], nextCursor: next ? null : "page2" });
    }
    if (path === "runs") {
      run = { runId: randomUUID(), shopId: "12001", connectionRevision: 1, selection: body.selection, revision: 1, groups: [], issues: [] };
      return json(run);
    }
    if (path.startsWith("runs/")) {
      if (request.method() === "PATCH") run.groups = body.groups;
      else run.groups = run.groups.map(group => ({ ...group, code: "BG", templateId, templateRevision: 1, supplierRevision: 1,
        assignmentRevision: 1, configurationRevision: 1, catalogRevision: revision, headers, grid, gridDigest: hash(JSON.stringify([headers, grid])) }));
      run.revision++;
      return json(run);
    }
    if (path === "operation-keys") return json({ operationId: randomUUID() });
    if (path === "operations" && request.method() === "POST") {
      writes++;
      expect(body.source).toBe(source);
      expect(body.groups[0].gridDigest).toBe(hash(JSON.stringify([headers, grid])));
      if (source === "etsy") expect(body.groups[0]).not.toHaveProperty("catalogRevision");
      else {
        expect(body.groups[0].catalogRevision).toBe(revision);
        expect(body.groups[0].rows).toEqual(rows);
        expect(request.postData()).not.toContain("Private");
      }
      return json({ operationId: body.operationId, groups: [{ groupId: "group-1", state: "saved", outputId }] });
    }
    if (path === "operations" || path === "outputs") return json({ items: [], nextCursor: null });
    if (path === `outputs/${outputId}`) return json({ output, rows, membership: rows.map(({ transactionId, receiptId, quantity }) => ({ transactionId, receiptId, quantity })) });
    if (path === `outputs/${outputId}/file`) return route.fulfill({ body: bytes, headers: {
      "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="BG-${outputId}.csv"`,
      "content-length": String(Buffer.byteLength(bytes)), "x-content-sha256": hash(bytes),
    } });
    return route.abort();
  });
  await page.goto("/fulfillment/new");
  if (source === "etsy") {
    await page.getByRole("button", { name: "Load items" }).click();
    for (const name of [/Synthetic studio tee 1/, /Synthetic sibling tote/]) await page.getByRole("checkbox", { name }).check();
  } else {
    await page.getByRole("radio", { name: "Import Etsy file" }).check();
    const input = items.map(({ sku, quantity, transactionId, receiptId }, index) => ["09/03/2026", `Private ${index}`, Number(quantity), sku!, transactionId, receiptId]);
    await page.locator("input[type=file]").setInputFiles({ name: `orders.${source}`, mimeType: source === "csv" ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from(source === "csv" ? syntheticCsv(input) : syntheticWorkbook(input)) });
    for (const name of [/Private 0/, /Private 1/]) await page.getByRole("checkbox", { name }).check();
  }
  await page.getByRole("button", { name: /Assign suppliers/ }).click();
  const refresh = page.getByRole("button", { name: "Refresh suggestions" });
  await refresh.click();
  for (const [index, item] of items.entries()) {
    await expect(page.getByRole("textbox", { name: `Design column 15 for ${item.transactionId}` })).toHaveValue(assets[index].designUrl);
    await expect(page.getByRole("textbox", { name: `Back column 16 for ${item.transactionId}` })).toHaveValue(index === 0 ? backUrl : "");
    await expect(page.getByRole("textbox", { name: `Mockup column 17 for ${item.transactionId}` })).toHaveValue(assets[index].mockupUrl ?? "");
  }
  const review = page.getByRole("button", { name: /Review groups/ });
  const save = page.getByRole("button", { name: "Save files", exact: true });
  await review.click();
  await expect(save).toBeEnabled();
  revision++;
  await save.click();
  await expect(page.getByText(/Design Catalog changed/)).toBeVisible();
  expect(writes).toBe(0);
  await refresh.click();
  await review.click();
  const original = page.waitForEvent("download");
  await save.click();
  expect(await readFile(await (await original).path(), "utf8")).toBe(bytes);
  revision++;
  assets[0].designUrl = "https://assets.example.test/replaced.png";
  const replay = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download file 1" }).click();
  expect(await readFile(await (await replay).path(), "utf8")).toBe(bytes);
  expect(privateReads).toEqual([]);
  expect(writes).toBe(1);
});
