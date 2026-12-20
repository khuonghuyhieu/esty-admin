import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { workbook } from "./probe";
import { installSession } from "./session";

const designUrl = "https://assets.example.test/art.png";
const sheet = [["Catalog", "SKU", "Design URL"], ["Winter", "001A", designUrl]];
const csv = { name: "designs.csv", mimeType: "text/csv", buffer: Buffer.from(sheet.map(row => row.join(",")).join("\n")) };

async function openImport(page: Page, outcome: "saved" | "stale" | "unknown" = "saved") {
  const auth = await installSession(page, false);
  const modes: string[] = [];
  let saved = false;
  await page.route("**/api/app/fulfillment/design-catalogs**", async route => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: {
      revision: saved ? 8 : 7, nextCursor: null,
      items: saved ? [{ id: randomUUID(), revision: 1, name: "Winter", archived: false, activeDesignCount: 1 }] : [],
    } });
    expect(request.method()).toBe("POST");
    expect(new URL(request.url()).pathname).toBe("/api/app/fulfillment/design-catalogs/import");
    expect(request.headers()["x-csrf-token"]).toBe(auth.csrf);
    const body = request.postDataJSON();
    modes.push(body.mode);
    const apply = body.mode === "apply";
    const missing = !body.rows[0].designUrl;
    expect(body).toEqual({ generation: auth.generation, mode: apply ? "apply" : "preview", ...(apply ? { expectedRevision: 7 } : {}),
      rows: [{ row: 2, catalog: "Winter", code: "001A", ...(!missing ? { designUrl } : {}) }] });
    if (apply && outcome === "stale") return route.fulfill({ status: 409, json: { code: "revision_conflict", requestId: randomUUID() } });
    if (apply && outcome === "unknown") return route.abort();
    saved = apply && !missing;
    return route.fulfill({ json: { revision: saved ? 8 : 7, applied: saved, created: missing ? 0 : 1, catalogsCreated: missing ? 0 : 1,
      updated: 0, unchanged: 0, issues: missing ? [{ row: 2, code: "missing_design_url" }] : [] } });
  });
  await page.goto("/design-catalog");
  const trigger = page.getByRole("button", { name: "Import sheet", exact: true });
  await expect(trigger).toBeEnabled();
  await trigger.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Import sheet" });
  return { modes, trigger, dialog, file: dialog.getByLabel("Design sheet"), save: dialog.getByRole("button", { name: "Save", exact: true }) };
}

for (const width of [360, 1440]) test(`Owner reviews and saves ${width === 360 ? "XLSX" : "CSV"} at ${width}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 800 });
  const { modes, trigger, dialog, file, save } = await openImport(page);
  const download = page.waitForEvent("download");
  await dialog.getByRole("link", { name: "Download CSV template" }).click();
  expect(await readFile(await (await download).path(), "utf8")).toContain("Catalog,Design Code");
  await expect(save).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await file.setInputFiles({ ...csv, buffer: Buffer.from("Catalog,Design Code\nWinter,001A") });
  await expect(dialog.getByText(/Row 2: Add a Design URL/)).toBeVisible();
  await expect(save).toBeDisabled();
  await file.setInputFiles(width === 360 ? { name: "designs.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: workbook(sheet) } : csv);
  await expect(dialog.getByRole("status")).toContainText("1 new catalog · 1 new design · 0 updated · 0 unchanged");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(modes).toEqual(["preview", "preview"]);
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth && document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath(`import-${width}.png`) });
  await save.press("Enter");
  await expect(page.getByText("Import saved.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Winter" })).toBeVisible();
  expect(modes).toEqual(["preview", "preview", "apply"]);
});

for (const outcome of ["stale", "unknown"] as const) test(`${outcome} save requires reload without replay`, async ({ page }) => {
  const { modes, dialog, file, save } = await openImport(page, outcome);
  await file.setInputFiles(csv);
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText(outcome === "stale" ? "Catalogs changed" : "Save unconfirmed");
  await expect(save).toBeDisabled();
  await dialog.getByRole("button", { name: "Reload catalogs" }).click();
  await expect(page.getByText("No catalogs found.")).toBeVisible();
  expect(modes).toEqual(["preview", "apply"]);
});

test("Members cannot start a catalog import", async ({ page }) => {
  await installSession(page, true);
  await page.goto("/design-catalog");
  await expect(page.getByText(/Only an Owner/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Import sheet" })).toHaveCount(0);
});
