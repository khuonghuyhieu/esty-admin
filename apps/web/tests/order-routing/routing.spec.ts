import { expect, test } from "@playwright/test";
import { syntheticWorkbook } from "../e2e/etsy-file-fixture";

for (const width of [1440, 390, 360]) {
  test(`mixed API and local file orders at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const button = (name: string) => page.getByRole("button", { name });
    const select = (name: string) => page.getByRole("combobox", { name });
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(button("Assign suppliers")).toBeDisabled();
    for (const name of ["Tee", "Print", "Mug"]) await page.getByRole("checkbox", { name: new RegExp(name) }).check();
    await page.getByRole("searchbox").fill("Mug");
    await button("Assign suppliers").click();
    await expect(page.getByText(/Inactive supplier/)).toBeVisible();
    await expect(button("Review groups")).toBeDisabled();
    await fits();
    await page.screenshot({ path: info.outputPath(`orders-${width}.png`) });
    const template = select("Template for 102");
    await template.focus();
    await page.keyboard.press("p");
    await expect(template).toHaveValue("ART-Posters-1");
    await page.keyboard.press("Tab");
    await expect(button("Remove 102")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(select("Supplier for 103")).toBeFocused();
    await page.keyboard.press("b");
    await expect(select("Supplier for 103")).toHaveValue("BP");
    await button("Review groups").click();
    await expect(page.getByRole("region", { name: "BurgerPrints / Shirts" })).toContainText("2 items · 6 units");
    await expect(page.getByRole("region", { name: "Art House / Posters" })).toContainText("Print × 1");
    await expect(page.getByText(/Item 104/)).toHaveCount(0);
    await fits();
    await button("Back to assignments").click();
    await select("Supplier for 103").selectOption("");
    await expect(button("Review groups")).toBeDisabled();
    await button("Remove 103").click();
    await expect(button("Review groups")).toBeEnabled();
    await button("Import file").click();
    const requests: string[] = [];
    page.on("request", request => { if (request.method() !== "GET" || request.url().includes("/api/")) requests.push(request.url()); });
    await page.locator('input[type=file]').setInputFiles(width === 390 ? {
      name: "sample.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from(syntheticWorkbook([
        ["09/03/2026", "Local Tee", 5, "TEE-BP", "9223372036854775807", "8042"],
        ["09/03/2026", "Local Print", 1, "PRINT-ART", "102", "8042"],
      ])),
    } : { name: "sample.csv", mimeType: "text/csv", buffer: Buffer.from(
      "Order ID,Transaction ID,Item Name,Quantity,Sale Date,SKU\n8042,9223372036854775807,Local Tee,5,09/03/2026,TEE-BP\n8042,102,Local Print,1,09/03/2026,PRINT-ART") });
    for (const name of [/Local Tee/, /Local Print/]) await page.getByRole("checkbox", { name }).check();
    await button("Assign suppliers").click();
    await expect(template).toHaveValue("");
    await template.selectOption("ART-Cards-1");
    await button("Review groups").click();
    await expect(page.getByRole("region", { name: "BurgerPrints / Shirts" })).toContainText("Item 9223372036854775807");
    await expect(page.getByRole("region", { name: "Art House / Cards" })).toContainText("Local Print");
    await fits();
    expect(requests).toEqual([]);
  });
}
