import { expect, type Page } from "@playwright/test";
import { csvHeader } from "./fulfillment-fixture.ts";

const alphabet = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
const letters = [...alphabet, ...alphabet.map(c => `A${c}`), ...alphabet.slice(0, 11).map(c => `B${c}`)];

export async function finalCsvGrid(page: Page) {
  const table = page.getByRole("table", { name: "Final CSV rows" });
  const headers = csvHeader.split(",");
  await expect(table.getByRole("columnheader")).toHaveText(headers.map((name, i) => `${letters[i]} ${name}`));
  const rows = await table.locator("tbody tr").evaluateAll(items => items.map(item =>
    Array.from(item.querySelectorAll("td"), cell => cell.textContent)));
  return [headers, ...rows];
}
