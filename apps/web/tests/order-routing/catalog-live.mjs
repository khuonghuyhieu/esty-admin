import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";

const code = "Handbag-XMAS_01-BG";
const designUrl = "https://assets.example.invalid/handbag.png";
const mockupUrl = "https://assets.example.invalid/mockup.png";
const backUrl = "https://assets.example.invalid/back.png";
const extraUrls = [
  ...Array.from({ length: 49 }, (_, index) => ({
    name: `Detail ${index + 1}`, url: `https://assets.example.invalid/detail-${index + 1}.png`,
  })),
  { name: "Back", url: backUrl },
];

async function importOrders(page) {
  await page.goto("/fulfillment");
  await page.getByRole("button", { name: "Create export", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Shop", exact: true })).toHaveValue("8");
  await page.getByRole("radio", { name: "Import Etsy file" }).check();
  await page.locator('input[type="file"]').setInputFiles({ name: "catalog.csv", mimeType: "text/csv", buffer: Buffer.from([
    "Order ID,Transaction ID,Item Name,Quantity,Sale Date,SKU,Ship Name,Ship Address1,Ship City,Ship Zipcode,Ship State,Ship Country",
    `8043,601,Catalog Bag,4,09/03/2026,${code},Synthetic,Test St,Boston,02108,MA,US`,
    "8043,602,Excluded Mug,9,09/03/2026,Mug-XMAS_01-BG,Synthetic,Test St,Boston,02108,MA,US",
    "8043,603,Studio Bag,3,09/03/2026,Handbag-OTHER-ART,Synthetic,Test St,Boston,02108,MA,US",
  ].join("\r\n")) });
}

export async function exportCatalogFiles(page, client, background, studio, original) {
  const product = await client.putProductType(randomUUID(), { expectedRevision: 0, key: "Handbag", enabled: true });
  const policy = await client.productTypePolicy();
  assert.equal(policy.configured, true);
  assert.deepEqual(policy.items, ["handbag"]);
  const catalog = await client.putDesignCatalog(randomUUID(), { expectedRevision: 0, name: "Winter", archived: false });
  const input = { expectedRevision: 0, expectedCatalogRevision: catalog.revision, code, name: null, designUrl, mockupUrl, extraUrls, archived: false };
  const design = await client.putDesign(catalog.id, randomUUID(), input);
  const assets = await client.designAssets();
  assert.deepEqual(design.extraUrls, extraUrls);
  assert.deepEqual(assets.items, [{ code, designUrl, mockupUrl, extraUrls }]);
  const definition = { ...background.definition, columns: [
    { position: 1, label: "Design URL", map: { op: "designCatalog", field: "designUrl" }, editable: false },
    { position: 2, label: "Mockup URL", map: { op: "designCatalog", field: "mockupUrl" }, editable: false },
    { position: 3, label: "Back URL", map: { op: "designCatalog", field: "extra:Back" }, editable: false },
  ] };
  const mapped = await client.saveVersion(background.supplierId, background.templateId, {
    expectedRevision: background.templateRevision, baseVersionId: background.versionId, definition,
  });
  assert.deepEqual((await client.version(mapped.versionId)).definition, definition);

  await importOrders(page);
  const item = name => page.getByRole("checkbox", { name });
  await item(/Catalog Bag/).check();
  await item(/Studio Bag/).check();
  await expect(item(/Excluded Mug/)).toHaveCount(0);
  await page.getByRole("button", { name: /Assign suppliers/ }).click();
  await page.getByRole("combobox", { name: "Supplier sheet" }).selectOption(mapped.versionId);
  const sheet = page.getByRole("table", { name: /Background Studio/ });
  await expect(sheet.getByRole("cell", { name: designUrl, exact: true })).toBeVisible();
  await expect(sheet.getByRole("cell", { name: mockupUrl, exact: true })).toBeVisible();
  await expect(sheet.getByRole("cell", { name: backUrl, exact: true })).toBeVisible();
  await expect(sheet.getByRole("textbox")).toHaveCount(0);
  const actions = page.getByRole("group", { name: "Sheet actions" });
  await actions.getByRole("button", { name: "Review groups (2)" }).click();
  const submitted = page.waitForResponse(response => response.request().method() === "POST"
    && new URL(response.url()).pathname === "/api/app/fulfillment/operations");
  await actions.getByRole("button", { name: "Save files", exact: true }).click();
  const response = await submitted;
  assert.equal(response.status(), 200);
  const body = response.request().postDataJSON();
  assert.doesNotMatch(JSON.stringify(body), /Handbag-|Mug-|"sku"/i);
  const { groups } = body;
  assert.equal(groups.length, 2);
  const bg = groups.find(group => group.versionId === mapped.versionId);
  const art = groups.find(group => group.versionId === studio.versionId);
  assert.equal(bg.catalogRevision, assets.revision);
  assert.equal(Object.hasOwn(art, "catalogRevision"), false);
  assert.deepEqual(bg.rows, [{ receiptId: "8043", transactionId: "601", quantity: 4, cells: [designUrl, mockupUrl, backUrl] }]);
  assert.deepEqual(art.rows, [{ receiptId: "8043", transactionId: "603", quantity: 3, cells: ["3"] }]);
  const receipt = await response.json();
  assert.deepEqual(receipt.groups.map(group => group.state), ["saved", "saved"]);
  await expect(page.getByRole("button", { name: "Download all (2)" })).toBeVisible();
  const history = await client.outputs("8");
  const outputs = [bg, art].map(group => {
    const saved = receipt.groups.find(result => result.groupId === group.groupId);
    return history.items.find(output => output.id === saved.outputId);
  });
  async function checkOriginal(output, supplier, expected) {
    const file = await client.file(output.id, output.sha256);
    assert.equal(file.filename, `${supplier}-${output.id}.csv`);
    assert.deepEqual(Buffer.from(await file.blob.arrayBuffer()), Buffer.from(expected));
  }
  const csv = `Design URL,Mockup URL,Back URL\r\n${designUrl},${mockupUrl},${backUrl}\r\n`;
  await checkOriginal(outputs[0], "BG", csv);
  await checkOriginal(outputs[1], "ART", "Units\r\n3\r\n");

  await client.putProductType(product.id, { expectedRevision: product.revision, key: product.key, enabled: false });
  const disabled = await client.productTypePolicy();
  assert.equal(disabled.configured, true);
  assert.ok(disabled.revision > policy.revision);
  assert.deepEqual(disabled.items, []);
  await importOrders(page);
  await expect(page.getByText("No product types are enabled. Enable a type and import the file again.")).toBeVisible();
  await expect(item(/Catalog Bag|Studio Bag|Excluded Mug/)).toHaveCount(0);
  await client.putDesign(catalog.id, design.id, { ...input, expectedRevision: design.revision, archived: true });
  assert.deepEqual((await client.designAssets()).items, []);
  await checkOriginal(outputs[0], "BG", csv);
  await checkOriginal(outputs[1], "ART", "Units\r\n3\r\n");
  await checkOriginal(original, "BG", "Units\r\n5\r\n");
}
