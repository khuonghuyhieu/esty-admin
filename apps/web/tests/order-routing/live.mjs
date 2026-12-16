import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";

// The supplier-preview journey saves one template per supplier in this disposable workspace.
export async function exportSupplierFiles(page) {
  const button = name => page.getByRole("button", { name, exact: true });
  await page.goto("/fulfillment");
  await button("Create export").click();
  await expect(page.getByRole("heading", { name: "Create export", exact: true })).toBeVisible();
  const shop = page.getByRole("combobox", { name: "Shop", exact: true });
  await expect(shop).toHaveValue("8");
  await expect(shop.getByRole("option")).toHaveText(["Choose a shop", "Etsy shop 8"]);
  await expect(page.getByRole("group", { name: "Export type" })).toHaveCount(0);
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
  const picker = page.getByRole("combobox", { name: "Supplier sheet", exact: true });
  const actions = page.getByRole("group", { name: "Sheet actions" });
  const assignments = page.getByRole("region", { name: "Assignments", exact: true });
  const bp = page.getByRole("table", { name: "BurgerPrints / Template 1 sheet" });
  const ink = page.getByRole("table", { name: "Ink Studio / Template 1 sheet" });
  await expect(bp).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(1);
  await expect(assignments).not.toBeVisible();
  await expect(button("Change assignments")).toHaveCount(0);
  await expect(bp.getByRole("rowheader")).toContainText("Local Tee");
  await expect(bp.getByRole("combobox")).toHaveCount(0);
  await expect(bp.getByRole("columnheader")).toHaveCount(5);
  await expect(bp.getByRole("columnheader", { name: "Note" })).toHaveCount(0);
  await expect(bp.getByRole("button", { name: "Remove 501" })).toBeVisible();
  const tee = bp.getByRole("textbox", { name: "SKU column 2 for 501" });
  await expect(bp.getByRole("textbox")).toHaveCount(1);
  await expect(tee).toHaveValue("TEE-BP");
  await tee.fill("TEE-CORRECTED");
  await picker.selectOption({ label: "Ink Studio / Template 1 · CSV" });
  await expect(ink.getByRole("rowheader")).toContainText("Local Print");
  await expect(ink.getByRole("columnheader")).toHaveCount(4);
  await expect(ink.getByRole("columnheader", { name: "quantity", exact: true })).toContainText("C");
  await expect(ink.getByRole("button", { name: "Remove 502" })).toBeVisible();
  const print = ink.getByRole("textbox", { name: "SKU column 1 for 502" });
  await expect(print).toHaveValue("PRINT-INK");
  await expect(ink.getByRole("textbox")).toHaveCount(1);
  await print.fill("PRINT-CORRECTED");
  await expect(bp).not.toBeVisible();
  await actions.getByRole("button", { name: "Review groups (2)" }).click();
  await expect(ink.getByRole("cell")).toHaveText(["PRINT-CORRECTED", "2"]);
  await button("Show all columns").click();
  await expect(ink.getByRole("cell")).toHaveText(["PRINT-CORRECTED", "", "2", ""]);
  await picker.selectOption({ label: "BurgerPrints / Template 1 · CSV" });
  await expect(bp.getByRole("cell")).toHaveText(["8042", "TEE-CORRECTED", "5", ""]);
  await expect(page.getByRole("table")).toHaveCount(1);
  await expect(actions.getByRole("button", { name: "Save files" })).toBeEnabled();
  await expect(actions.getByRole("checkbox")).toHaveCount(0);
  await expect(actions).toContainText("2 groups · 2 items");
  const submitted = page.waitForResponse(response => response.request().method() === "POST"
    && new URL(response.url()).pathname === "/api/app/fulfillment/operations");
  await button("Save files").click();
  const response = await submitted;
  const purchase = response.request().postDataJSON().groups[0].rows[0];
  assert.deepEqual([purchase.receiptId, purchase.transactionId, purchase.quantity], ["8042", "501", 5]);
  const receipt = await response.json();
  assert.deepEqual(receipt.groups.map(group => group.state), ["saved", "saved"]);
  await expect(button("Download all (2)")).toBeVisible();

  // Reopen history so previous exports cannot satisfy the download assertions.
  await page.goto("/fulfillment");
  await page.locator(`[data-operation-id="${receipt.operationId}"]`).click();
  const drawer = page.getByRole("dialog", { name: "Export details" });
  await expect(drawer.getByRole("button", { name: "Download all (2)" })).toBeVisible();
  for (const [index, supplier] of ["BurgerPrints", "Ink Studio"].entries()) {
    const id = receipt.groups[index].outputId;
    const original = drawer.locator(`[data-output-id="${id}"]`).getByRole("button", { name: `Download ${supplier} original` });
    const [download] = await Promise.all([page.waitForEvent("download"), original.click()]);
    const csv = await readFile(await download.path(), "utf8");
    if (supplier === "Ink Studio") assert.equal(csv, "SKU,Color,quantity,\r\nPRINT-CORRECTED,,2,\r\n");
    else assert.equal(csv, "Order,SKU,Qty,Note\r\n8042,TEE-CORRECTED,5,\r\n");
  }
}
