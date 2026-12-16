// After both builds: SUPPLIER_BROWSER_E2E=1 node apps/api/scripts/etsy-local-check.mjs --supplier-bff
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

// Only the owned supplier-bff fixture supplies this session. Keep fulfillment and auth/context on Next.
export async function withSupplierBrowser({ origin, api, cookie, userId, workspace }, journey) {
  assert.equal(process.env.SUPPLIER_BROWSER_E2E, "1");
  assert.ok(process.env.ETSY_TEST_FIXTURE_DIRECTORY);
  assert.equal(origin, "http://127.0.0.1:34931");
  assert.equal(api, "http://127.0.0.1:4319");
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ baseURL: origin, serviceWorkers: "block" });
    context.setDefaultTimeout(6000);
    await context.addCookies(cookie.split("; ").map(pair => {
      const [name, value] = pair.split("=");
      assert.match(name, /^lovora-local-(auth-context|session)$/);
      return { name, value, url: origin, httpOnly: true, sameSite: "Lax" };
    }));
    await context.route(url => url.origin !== origin && url.protocol !== "blob:", route => route.abort());
    const profile = { userId, displayName: "Owner", revision: 1 };
    await context.route(`${origin}/api/app/me`, route => route.fulfill({ json: {
      profile, email: "owner@example.invalid", workspace: { id: workspace, displayName: "Synthetic", revision: 1 },
      membership: { ...profile, role: "owner", status: "active" }, capabilities: ["profile.read.self", "etsy.connection.read"],
    } }));
    const connection = { connectionId: randomUUID(), state: "active", revision: 1, shopId: "8", etsyUserId: "7",
      verifiedAt: null, observedAt: null, attemptPhase: null, outcome: null };
    await context.route(`${origin}/api/app/integrations/etsy`, route => route.fulfill({ json: connection }));
    await journey(await context.newPage());
  } finally {
    await browser.close();
  }
}

async function example(page, expected) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download example" }).click();
  const file = await download;
  assert.equal(file.suggestedFilename(), "sample.csv");
  assert.equal(await readFile(await file.path(), "utf8"), expected);
}

export async function publishBpMapping(page) {
  const button = name => page.getByRole("button", { name, exact: true });
  const mapping = position => page.getByRole("combobox", { name: `Mapping ${position}`, exact: true });
  const field = position => page.getByRole("row").filter({ has: mapping(position) }).getByRole("combobox", { name: "Field", exact: true });
  const fields = ["receiptId", "sku", "quantity"];
  const open = async () => {
    await page.goto("/suppliers");
    await button("BurgerPrints").click();
    await page.getByRole("tab", { name: "Templates" }).click();
  };
  const directory = page.waitForResponse(response => new URL(response.url()).pathname === "/api/app/fulfillment/directory");
  await open();
  const bp = (await (await directory).json()).suppliers.find(supplier => supplier.builtinBp);
  const [template] = bp.templates;
  assert.ok(template.currentVersionId);
  await expect(page.getByText(/No templates yet/)).toBeVisible();
  await button("New template").click();
  await expect(page.getByLabel("Template name")).toHaveValue("Template 1");
  await page.getByLabel("Template file").setInputFiles({
    name: "print.csv", mimeType: "text/csv", buffer: Buffer.from("Order,SKU,Qty,Note\r\nEXCLUDED,EXCLUDED,99,EXCLUDED"),
  });
  await expect(page.getByRole("rowheader")).toHaveCount(4);
  for (const [index, source] of fields.entries()) {
    await mapping(index + 1).selectOption("source");
    await field(index + 1).selectOption(source);
  }
  await expect(mapping(4)).toHaveValue("empty");
  await example(page, "Order,SKU,Qty,Note\r\n10001,POSTER-A3-BP,2,\r\n");
  const saving = page.waitForRequest(request => request.method() === "PUT" && request.url().endsWith("/version"));
  await button("Save").click();
  const request = await saving;
  assert.ok(request.url().endsWith(`/directory/${bp.id}/templates/${template.id}/version`));
  const { definition, baseVersionId, expectedRevision } = request.postDataJSON();
  assert.equal(baseVersionId, template.currentVersionId);
  assert.equal(expectedRevision, template.revision);
  assert.deepEqual(definition.columns.map(column => column.label), ["Order", "SKU", "Qty", "Note"]);
  assert.deepEqual(definition.columns.map(column => column.map), [...fields.map(field => ({ op: "source", field })), { op: "empty" }]);
  assert.deepEqual(definition.columns.map(column => column.editable), [false, true, false, false]);
  assert.doesNotMatch(request.postData(), /EXCLUDED|bpDefault/);
  await expect(button("Template 1 · CSV")).toBeVisible();
  await open();
  await button("Template 1 · CSV").click();
  for (const [index, source] of fields.entries()) await expect(field(index + 1)).toHaveValue(source);
  await expect(mapping(4)).toHaveValue("empty");
}

export async function publishSupplier(page) {
  const button = name => page.getByRole("button", { name, exact: true });
  const label = name => page.getByLabel(name, { exact: true });
  const creations = [];
  page.on("request", request => {
    if (request.method() === "PUT" && request.url().includes("/directory/") && request.url().includes("/templates/")) creations.push(request);
  });
  await page.goto("/suppliers");
  await button("Add supplier").click();
  await label("Supplier name").fill("Ink Studio");
  await label("Supplier code").fill("INK");
  await button("Create supplier").click();
  await button("New template").click();
  await label("Template file").setInputFiles({ name: "units.csv", mimeType: "text/csv", buffer: Buffer.from("SKU,Color,quantity,\nEXCLUDED,Blue,99,ignored") });
  await button("Use sku").click();
  await button("Use quantity").click();
  await example(page, "SKU,Color,quantity,\r\nPOSTER-A3-BP,,2,\r\n");
  assert.equal(creations.length, 0);
  await button("Save").click();
  await expect(button("Template 1 · CSV")).toBeVisible();
  assert.equal(creations.length, 1);
  assert.ok(creations[0].url().endsWith("/version"));
  const body = creations[0].postDataJSON();
  assert.equal(body.name, undefined);
  assert.equal(body.expectedRevision, 0);
  assert.equal(body.baseVersionId, null);
  assert.deepEqual(body.definition.columns.map(column => column.editable), [true, false, false, false]);
  assert.doesNotMatch(creations[0].postData(), /units\.csv|EXCLUDED/);
  const shops = page.getByRole("tab", { name: "Assigned Shops" });
  await shops.click();
  await label("Etsy shop 8").click();
  await expect(label("Etsy shop 8")).toBeChecked();
  await button("Save").click();
  await expect(page.getByText("Shop assignment saved.")).toBeVisible();
  await page.reload();
  await button("Ink Studio").click();
  await shops.click();
  await expect(label("Etsy shop 8")).toBeChecked();
  await page.getByRole("tab", { name: "Templates" }).click();
  await button("Template 1 · CSV").click();
  for (const [i, op] of ["source", "empty", "source", "empty"].entries()) {
    await expect(page.getByRole("combobox", { name: `Mapping ${i + 1}`, exact: true })).toHaveValue(op);
  }
}
