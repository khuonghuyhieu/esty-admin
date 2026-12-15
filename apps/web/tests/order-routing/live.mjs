import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";

// The supplier-preview journey publishes INK in this same disposable workspace.
export async function exportSupplierFiles(page) {
  const button = name => page.getByRole("button", { name, exact: true });
  const field = name => page.getByRole("textbox", { name, exact: true });
  await page.goto("/fulfillment");
  await button("Create export").click();
  const supplierFiles = page.getByRole("radio", { name: "Supplier files" });
  await expect(supplierFiles).toBeEnabled();
  await expect(page.getByRole("radio", { name: "BurgerPrints CSV" })).toBeChecked();
  // Switching editors replaces the radio node. Assert the new editor's selection.
  await supplierFiles.click();
  await expect(page.getByText("Connected Etsy shop 8", { exact: true })).toBeVisible();
  await expect(supplierFiles).toBeChecked();
  const importFile = page.getByRole("radio", { name: "Import Etsy file" });
  await expect(importFile).toBeEnabled();
  await importFile.check();
  await page.locator('input[type="file"]').setInputFiles({ name: "mixed.csv", mimeType: "text/csv", buffer: Buffer.from([
    "Order ID,Transaction ID,Item Name,Quantity,Sale Date,SKU,Ship Name,Ship Address1,Ship City,Ship Zipcode,Ship State,Ship Country",
    "8042,501,Local Tee,5,09/03/2026,TEE-BP,Synthetic,Test St,Boston,02108,MA,US",
    "8042,502,Local Print,2,09/03/2026,PRINT-INK,Synthetic,Test St,Boston,02108,MA,US",
  ].join("\r\n")) });
  for (const name of [/Local Tee/, /Local Print/]) await page.getByRole("checkbox", { name }).check();
  await page.getByRole("button", { name: /Assign suppliers/ }).click();
  await expect(page.getByText(/Suffix: BurgerPrints/)).toBeVisible();
  await expect(page.getByText(/Suffix: Ink Studio/)).toBeVisible();
  await field("Lineitem sku column 5 for 501").fill("TEE-XL");
  await field("Design front url column 15 for 501").fill("https://example.invalid/design");
  await field("Mockup front url column 17 for 501").fill("https://example.invalid/mockup");
  await button("Review groups (2)").click();
  await expect(page.getByRole("cell", { name: "TEE-XL", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "PRINT-INK", exact: true })).toBeVisible();
  await expect(button("Save files")).toBeDisabled();
  await page.getByRole("checkbox", { name: "Confirm all 2 groups · 2 items" }).check();
  const submitted = page.waitForResponse(response => response.request().method() === "POST"
    && new URL(response.url()).pathname === "/api/app/fulfillment/operations");
  await button("Save files").click();
  const receipt = await (await submitted).json();
  assert.deepEqual(receipt.groups.map(group => group.state), ["saved", "saved"]);
  await expect(page.getByRole("region", { name: `Operation ${receipt.operationId}` }).getByRole("button", { name: "Download all (2)" })).toBeVisible();

  // Reopen history so previous exports cannot satisfy the download assertions.
  await page.goto("/fulfillment");
  for (const [index, supplier] of ["BurgerPrints", "Ink Studio"].entries()) {
    const id = receipt.groups[index].outputId;
    const [download] = await Promise.all([page.waitForEvent("download"), button(`Download ${supplier} original ${id}`).click()]);
    const csv = await readFile(await download.path(), "utf8");
    if (supplier === "Ink Studio") assert.equal(csv, "SKU,quantity\r\nPRINT-INK,2\r\n");
    else {
      const [header, row, end] = csv.split("\r\n");
      assert.equal(header.split(",").length, 63);
      const cells = row.split(",");
      assert.equal(cells.length, 63);
      assert.deepEqual(cells.filter(Boolean), ["8042", "5", "Local Tee", "TEE-XL", "TEE-BP", "Synthetic", "Test St", "Boston",
        "02108", "MA", "US", "https://example.invalid/design", "https://example.invalid/mockup", "standard", "501"]);
      assert.equal(end, "");
    }
  }
}
