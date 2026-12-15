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

export async function publishSupplier(page) {
  const button = name => page.getByRole("button", { name, exact: true });
  const label = name => page.getByLabel(name, { exact: true });
  const select = name => page.getByRole("combobox", { name, exact: true });
  await page.goto("/suppliers");
  await button("Manage suppliers & templates").click();
  await select("Connected Etsy shop").selectOption("8");
  await label("Supplier name").fill("Ink Studio");
  await label("Supplier code").fill("INK");
  await button("Create supplier").click();
  await label("Etsy shop 8").click();
  await expect(label("Etsy shop 8")).toBeChecked();
  await label("Template name").fill("Ink units");
  await button("Create template").click();
  await label("Template file").setInputFiles({ name: "units.csv", mimeType: "text/csv", buffer: Buffer.from("SKU,quantity\nEXCLUDED,99") });
  await button("Preview columns").click();
  await button("Use sku").click();
  await button("Use quantity").click();
  await page.getByLabel(/I confirm every/).check();
  await button("Save draft & review").click();
  await expect(button("Publish version")).toBeDisabled();
  const download = page.waitForEvent("download");
  await button("Download test").click();
  assert.equal(await readFile(await (await download).path(), "utf8"), "SKU,quantity\r\nPOSTER-A3-BP,2\r\n");
  await page.getByLabel(/I checked/).check();
  await page.getByLabel(/I accept/).check();
  await button("Publish version").click();
  await expect(page.getByText("Published", { exact: true })).toBeVisible();
  await button("Reload settings").click();
  await select("Supplier").selectOption({ label: "Ink Studio · INK" });
  await expect(label("Etsy shop 8")).toBeChecked();
  await select("Template").selectOption({ label: "Ink units" });
  await button("Inspect current version").click();
  await expect(page.getByText("SKU · source", { exact: true })).toBeVisible();
  await expect(page.getByText("quantity · source", { exact: true })).toBeVisible();
}
