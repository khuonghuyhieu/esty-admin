import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Design } from "../../src/features/fulfillment/design-catalog";
import { installSession } from "./session";

for (const width of [360, 390, 1440]) test(`Named URLs survive edits and restoration at ${width}px`, async ({ page }) => {
  await installSession(page, false);
  await page.setViewportSize({ width, height: 800 });
  const catalog = { id: randomUUID(), name: "Prints", archived: false, activeDesignCount: 0, revision: 1 };
  let design: Design | undefined;
  await page.route("**/api/app/fulfillment/design-catalogs**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET") {
      const items = path.endsWith("/designs") ? design ? [design] : [] : [catalog];
      return route.fulfill({ json: { revision: 1 + (design?.revision ?? 0), items, nextCursor: null } });
    }
    const { code, name, designUrl, mockupUrl, archived, expectedRevision, extraUrls = design?.extraUrls } = request.postDataJSON();
    expect(expectedRevision).toBe(design?.revision ?? 0);
    design = { id: path.split("/").at(-1)!, catalogId: catalog.id, revision: expectedRevision + 1,
      code, name, designUrl, mockupUrl, archived, ...(extraUrls?.length ? { extraUrls } : {}) };
    return route.fulfill({ json: design });
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const url = "https://assets.example.test/";
  await page.goto("/design-catalog");
  await button("Prints").click();
  await button("Add design").click();
  await dialog.getByLabel("Design Code").fill("SKU");
  await dialog.getByLabel("Design URL").fill(url + "design");
  await dialog.getByLabel("Mockup URL").fill(url + "mockup");
  const add = button("Add URL");
  await add.press("Enter");
  await expect(dialog.getByLabel("URL name 1")).toBeFocused();
  await dialog.getByLabel("URL name 1").fill(" Cafe\u0301 ");
  await page.keyboard.press("Tab");
  await expect(dialog.getByLabel("Extra URL 1")).toBeFocused();
  await dialog.getByLabel("Extra URL 1").fill(url + "front");
  await add.click();
  await dialog.getByLabel("URL name 2").fill("Café");
  await dialog.getByLabel("Extra URL 2").fill("http://example.test");
  await button("Save").click();
  await expect(dialog.getByText(/different name/)).toBeVisible();
  await expect(dialog.getByText(/HTTPS link/)).toBeVisible();
  await dialog.getByLabel("URL name 2").fill("Back");
  await dialog.getByLabel("Extra URL 2").fill(url + "back");
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await button("Save").click();
  await page.getByText("More URLs (2)").press("Enter");
  await expect(page.getByRole("link", { name: "Café" })).toHaveAttribute("href", url + "front");
  await expect(page.getByRole("link", { name: "Back", exact: true })).toHaveAttribute("href", url + "back");
  for (const action of ["Archive", "Restore"]) {
    await button(action).click();
    await dialog.getByRole("button", { name: action, exact: true }).click();
    await expect(dialog).toBeHidden();
  }
  await button("Edit").click();
  await expect(dialog.getByLabel("Mockup URL")).toHaveValue(url + "mockup");
  await expect(dialog.getByLabel("URL name 1")).toHaveValue("Café");
  await expect(add).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(button("Edit")).toBeFocused();
  await button("Edit").click();
  await button("Remove URL 1").press("Enter");
  await expect(dialog.getByLabel("URL name 1")).toHaveValue("Back");
  await expect(dialog.getByLabel("Extra URL 1")).toHaveValue(url + "back");
  await button("Remove URL 1").press("Enter");
  await expect(add).toBeFocused();
  await button("Save").click();
  await expect(page.getByRole("rowheader", { name: "SKU" })).toBeVisible();
  await expect(page.getByText(/More URLs/)).toHaveCount(0);
  expect(design?.extraUrls).toBeUndefined();

  // Reopen a populated record and add the last pair through the keyboard.
  const existing = Array.from({ length: 49 }, (_, i) => ({ name: `Side ${i + 1}`, url: `${url}${i + 1}` }));
  design = { ...design!, extraUrls: existing };
  await page.reload();
  await button("Prints").click();
  await page.getByText("More URLs (49)").waitFor();
  await button("Edit").click();
  await expect(add).toBeInViewport();
  await add.press("Enter");
  await expect(dialog.getByLabel("URL name 50")).toBeFocused();
  await expect(add).toBeDisabled();
  await dialog.getByLabel("URL name 50").fill("Sleeve");
  await dialog.getByLabel("Extra URL 50").fill(url + "sleeve");
  await expect(button("Save")).toBeInViewport();
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await button("Save").press("Enter");
  await expect(page.getByText("More URLs (50)")).toBeVisible();
  await button("Edit").click();
  await expect(dialog.getByLabel("Extra URL 9", { exact: true })).toHaveValue(url + "9");
  await expect(dialog.getByLabel("URL name 50")).toHaveValue("Sleeve");
  await expect(dialog.getByLabel("Extra URL 50")).toHaveValue(url + "sleeve");
  await expect(add).toBeDisabled();
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});
