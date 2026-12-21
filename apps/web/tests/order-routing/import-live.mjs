import assert from "node:assert/strict";
import { expect } from "@playwright/test";

export async function importCatalogSheet(page, client) {
  const designUrl = "https://assets.example.invalid/spring.png";
  const summerUrl = "https://assets.example.invalid/summer.png";
  const back = "https://assets.example.invalid/back.png";
  const sleeve = "https://assets.example.invalid/sleeve.png";
  const dialog = page.getByRole("dialog", { name: "Import sheet" });
  async function save(rows, counts) {
    await page.getByRole("button", { name: "Import sheet", exact: true }).click();
    await dialog.getByLabel("Design sheet").setInputFiles({
      name: "designs.csv", mimeType: "text/csv",
      buffer: Buffer.from(["Catalog,Design Code,Design URL,URL: Back,URL: Sleeve", ...rows].join("\r\n")),
    });
    await expect(dialog.getByRole("status")).toHaveText(`Preview: ${counts} · 0 unchanged`);
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Import saved.", { exact: true })).toBeVisible();
    await page.reload();
  }

  await page.goto("/design-catalog");
  await save([`Spring,001A,${designUrl},${back},`, `Summer,001a,${summerUrl},,`],
    "2 new catalogs · 2 new designs · 0 updated");
  const first = await client.designAssets();
  assert.equal(first.items.find(item => item.code === "001a")?.designUrl, summerUrl);
  await save([`Spring,001A,,,${sleeve}`], "0 new catalogs · 0 new designs · 1 updated");
  const saved = await client.designAssets();
  assert.deepEqual(saved.items.find(item => item.code === "001A"), {
    code: "001A", designUrl, mockupUrl: null,
    extraUrls: [{ name: "Back", url: back }, { name: "Sleeve", url: sleeve }],
  });
  const rows = [{ row: 2, catalog: "Autumn", code: "002", designUrl }];
  await assert.rejects(client.importDesigns({ mode: "apply", expectedRevision: first.revision, rows }),
    { code: "revision_conflict" });
  const rejected = await client.importDesigns({ mode: "apply", expectedRevision: saved.revision,
    rows: [...rows, { row: 3, catalog: "Autumn", code: "003" }] });
  assert.equal(rejected.applied, false);
  assert.deepEqual(rejected.issues, [{ row: 3, code: "missing_design_url" }]);
  assert.deepEqual(await client.designAssets(), saved);
}
