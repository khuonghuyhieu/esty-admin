import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync, strFromU8 } from "fflate";
import { syntheticWorkbook } from "../e2e/etsy-file-fixture";
import { sheetControls } from "./sheet";

for (const width of [1440, 390, 360]) {
  test(`mixed API and local file orders at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const button = (name: string) => page.getByRole("button", { name });
    const select = (name: string) => page.getByRole("combobox", { name });
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const { routing, actions, active, switchTo, picker, assignments } = sheetControls(page);
    const shirts = "BurgerPrints / Shirts", posters = "Art House / Posters", cards = "Card Shop / Cards";
    const items = routing.getByRole("table", { name: "Etsy items" });
    await expect(items).toBeVisible();
    await expect(routing.getByRole("table")).toHaveCount(1);
    await expect(routing.getByRole("searchbox")).toHaveCount(1);
    await expect(routing.getByRole("button", { name: /Assign suppliers/ })).toHaveCount(1);
    await expect(picker).toHaveCount(0);
    await expect(button("Assign suppliers")).toBeDisabled();
    for (const name of ["Tee", "Print", "Mug", "Cap", "Pin", "Bag", "Set"]) await page.getByRole("checkbox", { name: new RegExp(name) }).check();
    await page.getByRole("searchbox").fill("Mug");
    await button("Assign suppliers").click();
    await expect(assignments).toBeVisible();
    await expect(assignments.getByText(/Inactive supplier/)).toBeVisible();
    await expect(items).not.toBeVisible();
    await expect(button("Review groups")).toBeDisabled();
    await fits();
    await page.screenshot({ path: info.outputPath(`orders-${width}.png`) });
    await expect(assignments.getByRole("combobox", { name: /Template for|Supplier for 10[123]/ })).toHaveCount(0);
    await expect(assignments.getByText(/Missing SKU suffix/)).toBeVisible();
    await expect(assignments.getByText(/Not assigned to this shop/)).toBeVisible();
    await expect(assignments.getByText(/No active template/)).toBeVisible();
    await expect(assignments.getByText(/Unknown supplier/)).toBeVisible();
    await expect(assignments.getByRole("link", { name: "Open Suppliers" })).toHaveAttribute("href", "/suppliers");
    await expect(assignments.getByRole("combobox")).toHaveCount(2);
    const unknown = select("Supplier for 104");
    await expect(unknown.getByRole("option")).toHaveText(["Choose a supplier", "BurgerPrints (BP)", "Art House (ART)", "Card Shop (CARD)"]);
    for (const id of [103, 106, 107]) await button(`Remove ${id}`).click();
    await unknown.selectOption("BP");
    await expect(assignments.getByRole("combobox")).toHaveCount(1);
    const manual = select("Supplier for 105");
    await manual.focus();
    await page.keyboard.press("b");
    await expect(assignments).not.toBeVisible();
    await switchTo(shirts, "CSV");
    await expect(picker).toHaveValue("BP-Shirts-1");
    await expect(unknown).toHaveValue("BP");
    await button("Remove 104").click();
    await expect(routing.getByRole("rowheader")).toHaveCount(2);
    await expect(unknown).toHaveCount(0);
    await expect(picker.getByRole("option")).toHaveText(["BurgerPrints / Shirts · CSV", "Art House / Posters · XLSX"]);
    await switchTo(posters, "XLSX");
    await expect(page.getByRole("textbox", { name: "SKU column 3 for 102" })).toHaveValue("PRINT-ART");
    await switchTo(shirts, "CSV");
    const correction = page.getByRole("textbox", { name: "SKU column 3 for 101" });
    await correction.focus();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Corrected");
    await switchTo(posters, "XLSX");
    await switchTo(shirts, "CSV");
    await expect(correction).toHaveValue("Corrected");
    await actions.getByRole("button", { name: "Review groups (2)" }).click();
    const shirtReview = await active(shirts, true);
    await expect(shirtReview.getByRole("cell")).toHaveText(["101", "Corrected", "5", "TEE-bp", "105", "CAP", "1", "CAP"]);
    await expect(actions).toContainText("2 groups · 3 items");
    await expect(shirtReview.getByRole("rowheader")).toHaveText([/Tee/, /Cap/]);
    await expect(shirtReview.getByRole("rowheader", { name: /Item 104/ })).toHaveCount(0);
    const posterReview = await switchTo(posters, "XLSX", true);
    await expect(posterReview.getByRole("cell")).toHaveText(["102", "PRINT-ART", "1", "PRINT-ART"]);
    await fits();
    await page.screenshot({ path: info.outputPath(`consent-${width}.png`) });
    await button("Review and correct").press("Enter");
    await active(posters);
    await switchTo(shirts, "CSV");
    await expect(correction).toHaveValue("Corrected");
    await expect(routing.getByRole("rowheader").filter({ has: manual })).toHaveCount(1);
    await expect(manual).toHaveValue("BP");
    await manual.selectOption("");
    await expect(button("Review groups")).toBeDisabled();
    await button("Remove 105").click();
    await expect(button("Review groups")).toBeEnabled();
    await button("Select items").press("Enter");
    await expect(items).toBeVisible();
    await expect(page.getByRole("searchbox")).toHaveValue("Mug");
    await expect(items.getByRole("checkbox", { name: /Mug/ })).not.toBeChecked();
    await button("Import file").click();
    const origin = new URL(page.url()).origin;
    const requests: { method: string; url: string; body: Buffer | null }[] = [];
    page.on("request", request => {
      const url = new URL(request.url());
      const method = request.method(), body = request.postDataBuffer();
      // The local parser loads its worker and chunks on demand.
      if (method === "GET" && body === null && url.origin === origin && url.pathname.startsWith("/_next/static/")
        && !url.search && !url.hash && (!["fetch", "xhr"].includes(request.resourceType())
          || /^\/_next\/static\/webpack\/[a-f0-9]{16}\.webpack\.hot-update\.json$/.test(url.pathname))) return;
      requests.push({ method, url: request.url(), body });
    });
    await page.locator('input[type=file]').setInputFiles(width === 390 ? {
      name: "sample.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from(syntheticWorkbook([
        ["09/03/2026", "Local Tee", 5, "TEE-BP", "9223372036854775807", "8042"],
        ["09/03/2026", "Local Print", 1, "PRINT-CARD", "102", "8042"],
      ])),
    } : { name: "sample.csv", mimeType: "text/csv", buffer: Buffer.from(
      "Order ID,Transaction ID,Item Name,Quantity,Sale Date,SKU\n8042,9223372036854775807,Local Tee,5,09/03/2026,TEE-BP\n8042,102,Local Print,1,09/03/2026,PRINT-CARD") });
    for (const name of [/Local Tee/, /Local Print/]) await page.getByRole("checkbox", { name }).check();
    await button("Assign suppliers").click();
    await expect(assignments).not.toBeVisible();
    await switchTo(cards, "CSV");
    await expect(picker).toHaveValue("CARD-Cards-1");
    const local = page.getByRole("textbox", { name: "SKU column 3 for 9223372036854775807" });
    const print = page.getByRole("textbox", { name: "SKU column 3 for 102" });
    await expect(print).toHaveValue("PRINT-CARD");
    await expect(routing.getByRole("textbox", { name: /Item column 2|Units column 4/ })).toHaveCount(0);
    await print.clear();
    await expect(routing.getByText("Required", { exact: true })).toBeVisible();
    await expect(button("Review groups")).toBeDisabled();
    await print.fill("Outside list");
    await expect(routing.getByText("Choose: PRINT-CARD, Print correction", { exact: true })).toBeVisible();
    await expect(button("Review groups")).toBeDisabled();
    await print.fill("Print correction");
    await switchTo(shirts, "CSV");
    await local.fill("=unsafe");
    await expect(local).toHaveAttribute("aria-invalid", "true");
    await switchTo(cards, "CSV");
    await expect(print).toHaveValue("Print correction");
    await expect(picker.getByRole("option", { name: /BurgerPrints.*Needs correction/ })).toHaveCount(1);
    await expect(button("Review groups")).toBeDisabled();
    await actions.getByRole("button", { name: "First correction" }).press("Enter");
    await expect(local).toBeFocused();
    await expect(local).toHaveValue("=unsafe");
    await local.fill("Corrected");
    await expect(picker.getByRole("option", { name: /Needs correction/ })).toHaveCount(0);
    await expect(assignments).not.toBeVisible();
    await expect(routing.getByRole("rowheader").getByRole("combobox")).toHaveCount(0);
    await switchTo(cards, "CSV");
    await expect(print).toHaveValue("Print correction");
    await button("Review groups").click();
    const cardReview = await active(cards, true);
    await expect(cardReview.getByRole("cell")).toHaveText(["102", "Print correction", "1", "PRINT-CARD"]);
    await expect(routing.getByText(/Only selected final rows/)).toBeVisible();
    await expect(cardReview.getByRole("rowheader")).toContainText("Local Print");
    await expect(cardReview.getByRole("rowheader", { name: /Local Tee/ })).toHaveCount(0);
    await expect(actions).toContainText("2 groups · 2 items");
    await page.keyboard.press("Escape");
    await active(cards);
    await expect(print).toHaveValue("Print correction");
    await button("Review groups").click();
    await active(cards, true);
    await expect(actions.getByRole("checkbox")).toHaveCount(0);
    const final = await switchTo(shirts, "CSV", true);
    const headers = final.getByRole("columnheader");
    await expect(headers).toHaveCount(5);
    await expect(headers.nth(1)).toHaveAccessibleName("Item");
    await expect(headers.nth(1)).toContainText("B");
    await expect(headers.nth(2)).toHaveAccessibleName("SKU");
    await expect(headers.nth(2)).toContainText("C");
    await expect(headers.nth(3)).toHaveAccessibleName("Units");
    await expect(headers.nth(4)).toHaveAccessibleName("SKU");
    await expect(headers.nth(4)).toContainText("E");
    await button("Show all columns").click();
    await expect(headers).toHaveCount(6);
    await expect(headers.nth(1)).toContainText("A");
    await expect(final.getByRole("cell")).toHaveText(["", "9223372036854775807", "Corrected", "5", "TEE-BP"]);
    await fits();
    expect(requests).toEqual([{ method: "GET", url: `${origin}/api/app/fulfillment/product-types/policy?limit=100`, body: null }]);
    if (width < 500) {
      const sheet = page.getByRole("region", { name: "BurgerPrints / Shirts sheet" });
      await sheet.focus();
      await page.keyboard.press("ArrowRight");
      await expect.poll(() => sheet.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);
    }
    await expect(button("Save files")).toBeEnabled();
    await actions.getByRole("button", { name: "Save files" }).click();
    const downloaded = page.waitForEvent("download");
    await button("Download all").click();
    const zip = unzipSync(await readFile(await (await downloaded).path()));
    expect(Object.values(zip).map(bytes => strFromU8(bytes))).toEqual([
      ",Item,SKU,Units,SKU\r\n,9223372036854775807,Corrected,5,TEE-BP\r\n",
      ",Item,SKU,Units,SKU\r\n,102,Print correction,1,PRINT-CARD\r\n",
    ]);
    await expect(button("Download file 1")).toBeVisible();
    await expect(button("Download file 2")).toBeVisible();
    await expect(page.getByText(/Operation |group-\d/)).toHaveCount(0);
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
    await expect(page.getByRole("combobox", { name: /Template for|Supplier for/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Review groups" }).click();
    await expect(page.getByRole("group", { name: "Sheet actions" })).toContainText("2 groups · 10 items");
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
    await expect(page.getByRole("combobox", { name: /Template for|Supplier for/ })).toHaveCount(0);
    const confirm = async () => {
      await button("Review groups").click();
      await expect(page.getByRole("group", { name: "Sheet actions" }).getByRole("checkbox")).toHaveCount(0);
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
      await button("Close pending file 1").click();
      await expect(page.getByRole("alert").filter({ hasText: "Could not save file 1." })).toBeVisible();
      await expect(button("Retry file 1")).toBeVisible();
      expect(await page.evaluate(() => Object.values(sessionStorage))).toEqual([]);
      expect(submissions).toHaveLength(1);
    } else if (mode === "corrupt") {
      await expect(page.getByText(/Download incomplete/)).toBeVisible();
      await button("Download file 1").click();
      await expect(page.getByText(/Download incomplete/)).toBeVisible();
      expect(submissions).toHaveLength(1);
    } else if (mode === "partial") {
      await expect(page.getByText("1 unsaved groups omitted.")).toBeVisible();
      await expect(page.getByRole("alert").filter({ hasText: "Could not save file 2." })).toBeVisible();
      await button("Retry file 2").click();
      await expect(page.getByRole("table", { name: "Art House / Posters sheet" })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(0);
      await expect(page.getByRole("button", { name: /New selection|Start another export/ })).toHaveCount(0);
      expect(submissions).toHaveLength(1);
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
