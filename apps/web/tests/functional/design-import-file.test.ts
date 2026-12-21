import assert from "node:assert/strict";
import { test } from "node:test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { DESIGN_IMPORT_TEMPLATE, parseDesignImportFile } from "../../src/features/fulfillment/design-import-file.ts";
import { readDesignImport } from "../../src/features/fulfillment/design-import-parser.ts";
import { readEtsyWorkbookRows } from "../../src/features/fulfillment/etsy-workbook.ts";
import { syntheticWorkbook } from "../e2e/etsy-file-fixture.ts";

const csv = (text: string) => readDesignImport(new File([text], "designs.csv"));

function workbook(code: string | number, formula = false) {
  const parts = unzipSync(syntheticWorkbook([["Garden", code]]));
  const path = "xl/worksheets/sheet1.xml";
  const sheet = strFromU8(parts[path]).replace(/<row r="1">.*?<\/row>/,
    '<row r="1"><c r="A1" t="inlineStr"><is><t>Catalog</t></is></c><c r="B1" t="inlineStr"><is><t>SKU</t></is></c></row>');
  parts[path] = strToU8(formula ? sheet.replace('<c r="B2">', '<c r="B2"><f>1+1</f>') : sheet);
  return new File([Buffer.from(zipSync(parts))], "designs.xlsx");
}

test("template imports named links, preserves literal codes and omits blank updates", async () => {
  const text = `\uFEFF${DESIGN_IMPORT_TEMPLATE} Garden ," 00,Á ",Rose,https://example.org/a,,https://example.org/b,\r\n\r\nOcean,001,,,,,`;
  assert.deepEqual(await csv(text), { rows: [
    { row: 2, catalog: "Garden", code: " 00,Á ", name: "Rose", designUrl: "https://example.org/a", extraUrls: [{ name: "Back", url: "https://example.org/b" }] },
    { row: 4, catalog: "Ocean", code: "001" },
  ] });
  assert.deepEqual(await csv("SKU,Catalog\n+01,Garden\n+01,Ocean"), { rows: [
    { row: 2, catalog: "Garden", code: "+01" }, { row: 3, catalog: "Ocean", code: "+01" },
  ] });
});

test("XLSX requires text codes and rejects cached formulas without changing the Etsy reader", async () => {
  assert.deepEqual(await readDesignImport(workbook(" 001 ")), { rows: [{ row: 2, catalog: "Garden", code: " 001 " }] });
  const numeric = await readDesignImport(workbook(123));
  assert.ok("error" in numeric && /Row 2, column 2:.*text/.test(numeric.error));
  const formula = workbook(2, true);
  const result = await readDesignImport(formula);
  assert.ok("error" in result && /Cell B2:.*formulas/.test(result.error));
  assert.deepEqual((await readEtsyWorkbookRows(await formula.arrayBuffer()))[1][1], { numeric: "2" });
});

test("only the first sheet in workbook order is imported and checked for formulas", async () => {
  const parts = unzipSync(new Uint8Array(await workbook(2, true).arrayBuffer()));
  const second = unzipSync(new Uint8Array(await workbook("literal").arrayBuffer()));
  parts["xl/worksheets/sheet9.xml"] = second["xl/worksheets/sheet1.xml"];
  const rels = "xl/_rels/workbook.xml.rels";
  parts[rels] = strToU8(strFromU8(parts[rels]).replace("</Relationships>",
    '<Relationship Target="/xl/worksheets/sheet9.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Id="rId4"/></Relationships>'));
  const book = "xl/workbook.xml";
  const original = strFromU8(parts[book]);
  const sheet = '<sheet name="Designs" sheetId="9" r:id="rId4"/>';
  const parse = () => readDesignImport(new File([Buffer.from(zipSync(parts))], "catalog.xlsx"));
  parts[book] = strToU8(original.replace("<sheets>", `<sheets>${sheet}`));
  assert.deepEqual(await parse(), { rows: [{ row: 2, catalog: "Garden", code: "literal" }] });
  parts[book] = strToU8(original.replace("</sheets>", `${sheet}</sheets>`));
  const result = await parse();
  assert.ok("error" in result && /formulas/.test(result.error));
});

test("invalid headers, unsafe URLs and bad cells fail the entire sheet without echoing values", async () => {
  for (const text of ["Catalog,SKU,Design Code\nA,x,x", "Catalog,SKU,URL: Café,URL: Café\nA,x", "Catalog,SKU,URL:\nA,x",
    "Catalog,SKU,Unknown\nA,x", "SKU\nx", "Catalog,SKU\nA,x,Private", "Catalog,SKU\nA,", "Catalog,SKU\n,Private",
    "Catalog,SKU\nA,=Private()", "Catalog,SKU,Design URL\nA,x,http://Private", "Catalog,SKU,Mockup URL\nA,x,https://Private@example.org",
    "Catalog,SKU,URL: Back\nA,x,https://example.org/ Private", `Catalog,SKU\n${"A".repeat(121)},Private`]) {
    const result = await csv(text);
    assert.ok("error" in result && /Row \d/.test(result.error), text);
    assert.doesNotMatch(result.error, /Private/);
  }
});

test("enforces design count, named URL width, encoded request size and file bounds", async () => {
  const batch = "Catalog,SKU\n" + "A,01\n".repeat(500);
  const accepted = await csv(batch);
  assert.ok("rows" in accepted && accepted.rows.at(-1)?.row === 501);
  const columns = "Catalog,SKU" + Array.from({ length: 50 }, (_, i) => `,URL: Side ${i}`).join("");
  assert.ok("rows" in await csv(`${columns}\nA,x`));
  for (const text of ["", DESIGN_IMPORT_TEMPLATE, batch + "A,02", `${columns},URL: Extra\nA,x`,
    "Catalog,SKU\n" + `A,${"é".repeat(1100)}\n`.repeat(250), `Catalog,SKU\n${"\n".repeat(5000)}A,x`]) {
    assert.ok("error" in await csv(text));
  }
  for (const file of [new File(["data"], "file.xls"), new File(["bad"], "file.xlsx"), new File([new Uint8Array([255])], "file.csv"),
    new File([new Uint8Array(5 * 1024 * 1024 + 1)], "file.csv")]) assert.ok("error" in await readDesignImport(file));
});

test("cancellation before parsing starts does not open a worker", async () => {
  await assert.rejects(parseDesignImportFile(new File([], "designs.csv"), AbortSignal.abort()), { name: "AbortError" });
});
