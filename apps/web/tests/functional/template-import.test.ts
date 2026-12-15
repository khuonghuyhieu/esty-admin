import assert from "node:assert/strict";
import test from "node:test";
import { strToU8, zipSync } from "fflate";
import { importTemplate, type TemplateSelection } from "../../src/features/fulfillment/template-import.ts";

const selection: TemplateSelection = { sheet: null, header: 1, first: 2, last: 3, excluded: [], width: 5, approveOmissions: false };
const xlsx = { ...selection, sheet: "Supplier" };
const csv = (text: string) => new File([text], "supplier.CSV");
const header = '<row r="1"><c r="B1" t="s"><v>0</v></c><c r="D1" t="inlineStr"><is><t> A &amp; B </t></is></c><c r="E1"/></row>';
const list = '<dataValidations><dataValidation type="list" sqref="C2:C3"><formula1>&quot;Blue,Red &amp; gold&quot;</formula1></dataValidation></dataValidations>';
function parts(rows = header, extra = list): Record<string, Uint8Array> {
  return {
    "[Content_Types].xml": strToU8('<Types><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>'),
    "_rels/.rels": strToU8('<Relationships><Relationship Id="r1" Type="officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    "xl/workbook.xml": strToU8('<workbook xmlns:r="urn:r"><sheets><sheet name="Supplier" r:id="r2"/><sheet name="Other" r:id="r1"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Id="r1" Type="urn:test/worksheet" Target="worksheets/a.xml"/><Relationship Id="r2" Type="urn:test/worksheet" Target="/xl/worksheets/b.xml"/></Relationships>'),
    "xl/sharedStrings.xml": strToU8('<sst><si><r><t>S</t></r><r><t>KU</t></r></si></sst>'),
    "xl/worksheets/a.xml": strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="str"><v>Other</v></c></row></sheetData></worksheet>'),
    "xl/worksheets/b.xml": strToU8(`<worksheet><sheetData>${rows}</sheetData>${extra}</worksheet>`),
  };
}
const workbook = (entries = parts()) => new File([Uint8Array.from(zipSync(entries))], "template.xlsx");

test("CSV preserves repeated, quoted and trailing blank positions; only exact unambiguous aliases suggest", async () => {
  const file = csv('\ufeff, SKU ,sku,"First, last",Ship,Title,ID,\r\nprivate example');
  const { review } = await importTemplate(file, { ...selection, width: 8 }, { shipping: ["ship"], transactionId: ["id"], receiptId: ["ID"] });
  assert.deepEqual(review?.columns.map(c => [c.position, c.label, c.suggestion]), [
    [1, "", null], [2, " SKU ", null], [3, "sku", null], [4, "First, last", null], [5, "Ship", "shipping"], [6, "Title", "title"], [7, "ID", null], [8, "", null],
  ]);
  assert.doesNotMatch(JSON.stringify(review), /private example/);
  await assert.rejects(importTemplate(file, selection), /width/);
  await assert.rejects(importTemplate(file, xlsx), /worksheet/);
  await assert.rejects(importTemplate(csv('"bad'), selection), /quoted/);
  for (const prefix of ["=", "@", "+", "-"]) await assert.rejects(importTemplate(csv(` \t${prefix}secret`), selection), /formula at row 1, column 1/);
});

test("selects a sheet by relationship, not order; translates dropdown and discloses omissions", async () => {
  const file = workbook();
  const { sheets } = await importTemplate(file);
  assert.deepEqual(sheets?.map(s => [s.name, s.width]), [["Supplier", 5], ["Other", 1]]);
  const { review } = await importTemplate(file, xlsx);
  assert.deepEqual(review?.columns.map(c => c.label), ["", "SKU", "", " A & B ", ""]);
  assert.deepEqual(review?.columns[2].choices, ["Blue", "Red & gold"]);
  assert.equal(review?.needsApproval, true);
  assert.equal((await importTemplate(file, { ...xlsx, approveOmissions: true })).review?.needsApproval, false);
  await assert.rejects(importTemplate(file, selection), /worksheet/);
  for (const change of [{ first: 1 }, { excluded: [1] }, { excluded: [2, 3] }, { last: 5001 }]) await assert.rejects(importTemplate(file, { ...xlsx, ...change }));
});

test("cached values never leave the parser, excluded formulas require review, retained errors block", async () => {
  const file = workbook(parts(header + '<row r="2"><c r="B2"><x:f xmlns:x="urn:x">secret()</x:f><v>cached</v></c></row><row r="3"><c r="C3" t="e"><v>#REF!</v></c></row>', ""));
  assert.doesNotMatch(JSON.stringify(await importTemplate(file)), /cached|secret|#REF/);
  await assert.rejects(importTemplate(file, { ...xlsx, approveOmissions: true }), /formula at row 2, column 2/);
  await assert.rejects(importTemplate(file, { ...xlsx, excluded: [2] }), /error at row 3, column 3/);
  const { review } = await importTemplate(file, { ...xlsx, last: 4, excluded: [2, 3] });
  assert.deepEqual(review?.omitted.map(issue => issue.kind), ["formula", "error"]);
  assert.equal(review?.needsApproval, true);
  for (const rule of [list.replace(/&quot;.*&quot;/, "Table!$A$1"), list.replace("C2:C3", "C2"), list + list]) {
    await assert.rejects(importTemplate(workbook(parts(header, rule)), xlsx), /at row 2, column 3/);
  }
});

test("rejects unsafe packages, external content and malformed XML without echoing values", async () => {
  for (const [path, text] of Object.entries({
    "../private.xml": "<secret/>", "xl/vbaProject.bin": "secret", "xl/embeddings/item.xml": "<secret/>",
    "xl/WORKBOOK.xml": "<secret/>", "xl/styles.xml": '<!DOCTYPE secret><styleSheet/>',
    "_rels/.rels": '<Relationships><Relationship TargetMode="Ext&#101;rnal" Target="secret"/></Relationships>',
    "[Content_Types].xml": '<Types><Override ContentType="application/vnd.ms-excel.sheet.macroEnabled.main+xml"/></Types>',
    "xl/worksheets/a.xml": "<worksheet><oleObjects/></worksheet>", "xl/sharedStrings.xml": "<sst><secret></sst>",
  })) await assert.rejects(importTemplate(workbook({ ...parts(), [path]: strToU8(text) })), { message: /^Malformed or unsupported template\.(?!.*secret)/ });
  const encrypted = Uint8Array.from(zipSync(parts()));
  const directory = new DataView(encrypted.buffer).getUint32(encrypted.length - 6, true);
  encrypted[6] |= 1;
  encrypted[directory + 8] |= 1;
  await assert.rejects(importTemplate(new File([encrypted], "encrypted.xlsx")));
  const corrupt = Uint8Array.from(zipSync(parts(), { level: 0 }));
  corrupt[30 + "[Content_Types].xml".length + 30] ^= 1;
  await assert.rejects(importTemplate(new File([corrupt], "corrupt.xlsx")));
  for (const index of [0, 6, 14, 30]) {
    const bytes = Uint8Array.from(zipSync(parts())); bytes[index] ^= 1;
    await assert.rejects(importTemplate(new File([bytes], "file.xlsx")));
  }
});

test("exact and excessive file, grid, cell, archive entry and expanded limits", async () => {
  const max = 5 * 1024 * 1024;
  const exact = ("a".repeat(2047) + "\n").repeat(max / 2048);
  assert.equal((await importTemplate(csv(exact))).sheets?.[0].rows, 2560);
  await assert.rejects(importTemplate(csv(exact + "x")), /5 MiB/);
  const row = "x".repeat(2048) + ",".repeat(99);
  assert.equal((await importTemplate(csv(row + "\n".repeat(5000)))).sheets?.[0].width, 100);
  for (const bad of [row + ",", "x" + row, "\n".repeat(5001)]) await assert.rejects(importTemplate(csv(bad)));
  for (const address of ["CV5000", "CW5000", "CV5001"]) {
    const result = importTemplate(workbook(parts(header, `<dimension ref="A1:${address}"/>`)));
    if (address === "CV5000") assert.equal((await result).sheets?.[0].width, 100);
    else await assert.rejects(result, /5,000 rows/);
  }
  for (const length of [2048, 2049]) {
    const result = importTemplate(workbook(parts(`<row r="1"><c r="A1" t="str"><v>${"x".repeat(length)}</v></c></row>`, "")), xlsx);
    if (length === 2048) assert.equal((await result).review?.columns[0].label.length, length);
    else await assert.rejects(result, /2,048/);
  }
  const entries = parts();
  for (let i = Object.keys(entries).length; i < 200; i++) entries[`p${i}.xml`] = strToU8("<p/>");
  assert.equal((await importTemplate(workbook(entries))).sheets?.[0].name, "Supplier");
  await assert.rejects(importTemplate(workbook({ ...entries, "more.xml": strToU8("<p/>") })));
  const remaining = 20 * 1024 * 1024 - Object.values(entries).reduce((n, b) => n + b.length, 0);
  entries["p199.xml"] = strToU8("<p/>" + " ".repeat(remaining));
  assert.equal((await importTemplate(workbook(entries))).sheets?.[0].name, "Supplier");
  entries["p199.xml"] = strToU8("<p/>" + " ".repeat(remaining + 1));
  await assert.rejects(importTemplate(workbook(entries)), /archive limits/);
});
