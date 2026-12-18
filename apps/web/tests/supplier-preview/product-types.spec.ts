import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { ProductType } from "../../src/features/fulfillment/product-types";
import { syntheticCsv, syntheticWorkbook } from "../e2e/etsy-file-fixture";
import { installSession } from "./session";

for (const width of [360, 390, 1440]) test(`Owner manages product keys without a shop at ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 });
  const auth = await installSession(page, false);
  let saved: ProductType | undefined;
  const writes: unknown[] = [];
  await page.route("**/api/app/fulfillment/product-types**", async route => {
    const request = route.request();
    expect(request.headers()["x-session-generation"]).toBe(auth.generation);
    if (request.method() === "GET") return route.fulfill({ json: { items: saved ? [saved] : [], revision: saved?.revision ?? 0, nextCursor: null } });
    expect(request.method()).toBe("PUT");
    expect(request.headers()["x-csrf-token"]).toBe(auth.csrf);
    const body = request.postDataJSON();
    expect(body.generation).toBe(auth.generation);
    expect(body.expectedRevision).toBe(saved?.revision ?? 0);
    writes.push(body);
    saved = { id: new URL(request.url()).pathname.split("/").at(-1)!, revision: body.expectedRevision + 1, key: body.key, enabled: body.enabled };
    await route.fulfill({ json: saved });
  });
  await page.goto("/product-types");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const add = button("Add product type"), edit = button("Edit Handbag");
  const key = page.getByLabel("Product key"), enabled = page.getByRole("switch", { name: "Enabled" });
  await add.press("Enter");
  await key.fill(" Handbag ");
  await button("Save").press("Enter");
  await expect(add).toBeFocused();
  await expect(page.getByRole("cell", { name: "Enabled" })).toBeVisible();
  await edit.press("Enter");
  await enabled.press("Space");
  await button("Cancel").press("Enter");
  await expect(edit).toBeFocused();
  expect(writes).toHaveLength(1);
  await edit.press("Enter");
  await expect(enabled).toBeChecked();
  await enabled.press("Space");
  await button("Save").click();
  await expect(page.getByRole("cell", { name: "Disabled" })).toBeVisible();
  await page.reload();
  await add.click();
  await key.fill("handbag");
  await button("Save").click();
  await expect(page.getByRole("dialog", { name: "Add product type" }).getByRole("alert")).toContainText("already in use");
  await page.keyboard.press("Escape");
  await expect(add).toBeFocused();
  expect(writes).toHaveLength(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});

test("member direct visit never fetches private product types", async ({ page }) => {
  await installSession(page, true);
  const reads: string[] = [];
  page.on("request", request => { if (request.url().includes("/api/app/fulfillment/product-types")) reads.push(request.url()); });
  await page.goto("/product-types");
  await expect(page.getByText(/Only an Owner/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Add product type" })).toHaveCount(0);
  expect(reads).toEqual([]);
});

async function openOrders(page: Page) {
  await installSession(page, false);
  await page.route("**/api/app/integrations/etsy", route => route.fulfill({ json: {
    connectionId: randomUUID(), state: "active", revision: 1, shopId: "71", etsyUserId: "72",
    verifiedAt: null, observedAt: null, attemptPhase: null, outcome: null,
  } }));
  await page.route("**/api/app/fulfillment/directory?*", route => route.fulfill({ json: { suppliers: [], nextCursor: null } }));
  await page.route("**/api/app/fulfillment/operations?*", route => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto("/fulfillment/new");
  await expect(page.getByRole("button", { name: "Load items" })).toBeEnabled();
}

const policyUrl = "**/api/app/fulfillment/product-types/policy**";
test("empty Etsy page keeps continuation and snapshot; dirty cancellation preserves selection", async ({ page }) => {
  await openOrders(page);
  let reads = 0;
  await page.route(policyUrl, route => route.fulfill({ json: { configured: true, revision: ++reads, items: reads === 1 ? ["handbag"] : ["mug"], nextCursor: null } }));
  await page.route("**/api/app/fulfillment/etsy/orders?*", route => {
    const query = new URL(route.request().url()).searchParams;
    const next = query.has("offset");
    if (next) {
      expect(query.get("offset")).toBe("5");
      expect(query.get("maxCreated")).toBe("1796688000");
    }
    const orders = Array.from({ length: next ? 1 : 5 }, (_, index) => {
      const id = next ? "6" : String(index + 1);
      return { receiptId: id, createdAt: "1709251200", status: "open", isPaid: true, isShipped: false,
        items: [{ receiptId: id, transactionId: id, sku: next ? "Handbag-X-BP" : "Mug-X-BP", title: `Line ${id}`, quantity: "1", variants: [], previousBatchId: null }] };
    });
    return route.fulfill({ json: { shopId: "71", connectionRevision: 1, maxCreated: "1796688000", nextOffset: next ? null : "5", orders, unavailableVariantItems: [] } });
  });
  const load = page.getByRole("button", { name: "Load items" });
  await load.click();
  await expect(page.getByText(/Try the next page/)).toBeVisible();
  await page.getByRole("button", { name: "Next page of items" }).click();
  const line = page.getByRole("checkbox", { name: /Line 6/ });
  await line.check();
  page.once("dialog", dialog => dialog.dismiss());
  await load.click();
  await expect(line).toBeChecked();
  expect(reads).toBe(1);
  page.once("dialog", dialog => dialog.accept());
  await load.click();
  await expect(page.getByRole("checkbox")).toHaveCount(5);
  await expect(page.getByRole("button", { name: /Assign suppliers/ })).toBeDisabled();
  expect(reads).toBe(2);
});

test("failed policy pages publish nothing; fresh Etsy reads distinguish disabled and unconfigured", async ({ page }) => {
  await openOrders(page);
  let reads = 0, loads = 0;
  await page.route(policyUrl, route => {
    reads++;
    if (reads === 1) return route.fulfill({ json: { configured: true, revision: 1, items: ["handbag"], nextCursor: "more" } });
    if (reads === 2) return route.fulfill({ status: 503, json: { code: "upstream_unavailable", requestId: randomUUID() } });
    return route.fulfill({ json: { configured: reads === 3, revision: reads === 3 ? 2 : 0, items: [], nextCursor: null } });
  });
  await page.route("**/api/app/fulfillment/etsy/orders?*", route => {
    loads++;
    return route.fulfill({ json: { shopId: "71", connectionRevision: 1, maxCreated: "1796688000", nextOffset: null,
      orders: [{ receiptId: "8", createdAt: "1709251200", items: [{ receiptId: "8", transactionId: "9", title: "No prefix", sku: "", quantity: "1", variants: [], previousBatchId: null }] }],
      unavailableVariantItems: [] } });
  });
  const load = page.getByRole("button", { name: "Load items" });
  await load.click();
  const retry = page.getByRole("button", { name: "Retry product settings" });
  await expect(retry).toBeVisible();
  expect(loads).toBe(0);
  await retry.click();
  await expect(page.getByText(/No product types are enabled/)).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await load.click();
  await expect(page.getByRole("checkbox", { name: /No prefix/ })).toBeVisible();
});

for (const format of ["csv", "xlsx"]) test(`${format} withholds rows, retries locally, guards replacement and clears on denial`, async ({ page }) => {
  await openOrders(page);
  await page.getByRole("radio", { name: "Import Etsy file" }).check();
  const rows = [["08/01/26", "Bag", 1, "Handbag-X-BP", "101", "11"], ["08/01/26", "Cup", 1, "Mug-X-BP", "102", "11"]];
  let reads = 0;
  await page.route(policyUrl, route => {
    const request = route.request();
    expect(request.method()).toBe("GET");
    expect(request.postData()).toBeNull();
    expect([...new URL(request.url()).searchParams.keys()]).toEqual(["limit"]);
    reads++;
    if (reads === 1) return route.fulfill({ status: 503, json: { code: "upstream_unavailable", requestId: randomUUID() } });
    if (reads === 2) return route.fulfill({ json: { configured: true, revision: 1, items: ["handbag"], nextCursor: null } });
    return route.fulfill({ status: 403, json: { code: "forbidden", requestId: randomUUID() } });
  });
  const file = { name: `items.${format}`, mimeType: format === "csv" ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(format === "csv" ? syntheticCsv(rows) : syntheticWorkbook(rows)) };
  const upload = page.locator('input[type="file"]');
  await upload.setInputFiles(file);
  const retry = page.getByRole("button", { name: "Retry product settings" });
  await expect(retry).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await retry.click();
  const bag = page.getByRole("checkbox", { name: /Bag/ });
  await bag.check();
  await expect(page.getByText("Mug-X-BP")).toHaveCount(0);
  page.once("dialog", dialog => dialog.dismiss());
  await upload.setInputFiles(file);
  await expect(bag).toBeChecked();
  expect(reads).toBe(2);
  page.once("dialog", dialog => dialog.accept());
  await upload.setInputFiles(file);
  await expect(page.getByText(/Access changed/)).toBeVisible();
  await expect(bag).toHaveCount(0);
});
