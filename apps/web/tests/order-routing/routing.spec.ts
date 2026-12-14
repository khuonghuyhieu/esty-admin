import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync, strFromU8 } from "fflate";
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
    const correction = page.getByRole("textbox", { name: "SKU column 3 for 101" });
    await correction.focus();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Corrected");
    await button("Review groups").click();
    await expect(page.getByRole("region", { name: "BurgerPrints / Shirts", exact: true })).toContainText("2 items · 6 units");
    await expect(page.getByRole("region", { name: "Art House / Posters", exact: true })).toContainText("Print × 1");
    await expect(page.getByText(/Item 104/)).toHaveCount(0);
    await fits();
    await expect(page.getByRole("cell", { name: "Corrected" })).toBeVisible();
    await page.screenshot({ path: info.outputPath(`consent-${width}.png`) });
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
    const local = page.getByRole("textbox", { name: "SKU column 3 for 9223372036854775807" });
    await local.fill("=unsafe");
    await expect(button("Review groups")).toBeDisabled();
    await button("First correction").click();
    await expect(local).toBeFocused();
    await local.fill("Corrected");
    await button("Review groups").click();
    await expect(page.getByRole("region", { name: "BurgerPrints / Shirts", exact: true })).toContainText("Item 9223372036854775807");
    await expect(page.getByRole("region", { name: "Art House / Cards", exact: true })).toContainText("Local Print");
    await fits();
    expect(requests).toEqual([]);
    if (width < 500) {
      const sheet = page.getByRole("region", { name: "BurgerPrints / Shirts sheet" });
      await sheet.focus();
      await page.keyboard.press("ArrowRight");
      await expect.poll(() => sheet.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);
    }
    await expect(button("Save files")).toBeDisabled();
    await page.getByRole("checkbox", { name: /Confirm all/ }).check();
    await button("Save files").click();
    const downloaded = page.waitForEvent("download");
    await button("Download all").click();
    const zip = unzipSync(await readFile(await (await downloaded).path()));
    expect(Object.values(zip).map(bytes => strFromU8(bytes))).toEqual([
      ",Item,SKU,Units,SKU\r\n,9223372036854775807,Corrected,5,TEE-BP\r\n",
      ",Item,SKU,Units,SKU\r\n,102,PRINT-ART,1,PRINT-ART\r\n",
    ]);
    await button("Original files").click();
    await expect(page.getByRole("table", { name: "Original exports" }).getByRole("row")).toHaveCount(3);
    await fits();
  });
}

test("five timed ten-line selections across two suppliers", async ({ page }) => {
  const times: number[] = [];
  for (let trial = 0; trial < 5; trial++) {
    await page.goto("/");
    await page.getByRole("button", { name: "Import file" }).click();
    const rows = Array.from({ length: 10 }, (_, i) => `8042,${101 + i},Piece ${i},${i + 1},09/03/2026,TEE-${i % 2 ? "ART" : "BP"}`);
    await page.locator("input[type=file]").setInputFiles({ name: "ten.csv", mimeType: "text/csv", buffer: Buffer.from(
      ["Order ID,Transaction ID,Item Name,Quantity,Sale Date,SKU", ...rows].join("\n")) });
    const boxes = page.getByRole("checkbox", { name: /Piece/ });
    await expect(boxes).toHaveCount(10);
    const start = Date.now();
    for (const box of await boxes.all()) await box.check();
    await page.getByRole("button", { name: "Assign suppliers" }).click();
    for (const select of await page.getByRole("combobox", { name: /Template for 10[2468]|Template for 110/ }).all()) await select.selectOption("ART-Cards-1");
    await page.getByRole("button", { name: "Review groups" }).click();
    await page.getByRole("checkbox", { name: "Confirm all 2 groups · 10 items" }).check();
    await page.getByRole("button", { name: "Save files" }).click();
    await expect(page.getByRole("button", { name: "Download all (2)" })).toBeVisible();
    times.push(Date.now() - start);
  }
  console.log("Synthetic ten-line trials (ms):", times);
  expect(times.filter(time => time <= 120000).length).toBeGreaterThanOrEqual(4);
});

for (const mode of ["partial", "lost", "pending", "corrupt", "mixed"]) {
  test(`API ${mode} recovery and original bytes`, async ({ page }) => {
    await page.goto(`/?mode=${mode}`);
    const button = (name: string) => page.getByRole("button", { name });
    const submissions: string[] = [];
    await page.exposeFunction("submitted", (body: string) => submissions.push(body));
    await page.evaluate(() => window.addEventListener("fixture-submit", event => {
      (window as Window & typeof globalThis & { submitted: (value: string) => void }).submitted(JSON.stringify((event as CustomEvent).detail));
    }));
    await page.getByRole("checkbox", { name: /Tee/ }).check();
    const mixed = mode === "partial" || mode === "mixed";
    if (mixed) await page.getByRole("checkbox", { name: /Print/ }).check();
    await button("Assign suppliers").click();
    if (mixed) await page.getByRole("combobox", { name: "Template for 102" }).selectOption("ART-Posters-1");
    const confirm = async () => {
      await button("Review groups").click();
      await page.getByRole("checkbox", { name: /Confirm all/ }).check();
      await button("Save files").click();
    };
    await confirm();
    await expect.poll(() => submissions.length).toBe(1);
    expect(JSON.parse(submissions[0]).groups[0]).toEqual({ groupId: "group-1", gridDigest: expect.stringMatching(/^[0-9a-f]{64}$/) });
    if (mode === "lost") {
      await expect(page.getByText(/Unable to verify/)).toBeVisible();
      expect(await page.evaluate(() => Object.values(sessionStorage))).toEqual([JSON.parse(submissions[0]).operationId]);
      await page.goto("/?mode=recover");
      await expect(button("Close unseen save")).toBeVisible();
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await button("Close unseen save").click();
      await expect(page.getByText(/Closed without saving/)).toBeVisible();
    } else if (mode === "pending") {
      await button("Check status").click();
      await expect(button("Continue same save")).toBeVisible();
      await button("Close pending group-1").click();
      await expect(button("Review failed group-1")).toBeVisible();
      expect(await page.evaluate(() => Object.values(sessionStorage))).toEqual([]);
      expect(submissions).toHaveLength(1);
    } else if (mode === "corrupt") {
      await expect(page.getByText(/Download incomplete/)).toBeVisible();
      await button("Download group-1").click();
      await expect(page.getByText(/Download incomplete/)).toBeVisible();
      expect(submissions).toHaveLength(1);
    } else if (mode === "partial") {
      await expect(page.getByText("1 unsaved groups omitted.")).toBeVisible();
      await button("Review failed group-2").click();
      const downloaded = page.waitForEvent("download");
      await confirm();
      expect((await downloaded).suggestedFilename()).toMatch(/\.xlsx$/);
      const next = JSON.parse(submissions[1]);
      expect(next.groups).toHaveLength(1);
      expect(next.groups[0].retryOf).toEqual({ operationId: JSON.parse(submissions[0]).operationId, groupId: "group-2" });
    } else {
      const downloaded = page.waitForEvent("download");
      await button("Download all").click();
      const [csv, xlsx] = Object.values(unzipSync(await readFile(await (await downloaded).path())));
      expect(strFromU8(csv)).toBe(",Item,SKU,Units,SKU\r\n,101,TEE-bp,5,TEE-bp\r\n");
      const sheet = strFromU8(unzipSync(xlsx)["xl/worksheets/sheet1.xml"]);
      expect([...sheet.matchAll(/<t>(.*?)<\/t>/g)].map(match => match[1])).toEqual(["", "Item", "SKU", "Units", "SKU", "", "102", "PRINT-ART", "1", "PRINT-ART"]);
    }
  });
}
