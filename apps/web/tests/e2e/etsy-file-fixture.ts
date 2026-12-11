import { strToU8, zipSync } from "fflate";

export const etsyHeaders = ["Sale Date", "Item Name", "Quantity", "SKU", "Transaction ID", "Order ID", "Variations", "Ship Name", "Ship Address1", "Ship Address2", "Ship City", "Ship State", "Ship Zipcode", "Ship Country"];
export const syntheticFileRows: (string | number)[][] = [
  ["08/01/26", "Synthetic pepper tank", 1, "Tank-Studio_01-BP", "9100000001", "8100000001", "Colors:Pepper,Size:CC- Tank S", "Synthetic Recipient", "12 Example Lane", "Unit 02", "Example City", "MA", 1234, "United States"],
  ["2026-08-02", "Synthetic leather patch", 2, "Patch-Studio_01-BP", "9100000002", "8100000002", "Size:Medium (Recommend),Material:Twill Faux Leather,Enter Name Here !:Chas", "Synthetic Recipient Two", "3 Example Road", "", "Example Town", "", "SW1A 1AA", "United Kingdom"],
];
export function syntheticCsv(rows = syntheticFileRows): string {
  return [etsyHeaders, ...rows].map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(",")).join("\r\n");
}
function xml(value: string): string { return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"); }
export function syntheticWorkbook(rows: (string | number | { numeric: string })[][] = syntheticFileRows): Uint8Array {
  const sheet = [etsyHeaders, ...rows].map((row, index) => `<row r="${index + 1}">${row.map((value, column) => {
    const r = `${String.fromCharCode(65 + column)}${index + 1}`;
    if (typeof value === "object") return `<c r="${r}"><v>${xml(value.numeric)}</v></c>`;
    return typeof value === "number" ? `<c r="${r}"><v>${value}</v></c>` : `<c r="${r}" t="inlineStr"><is><t>${xml(value)}</t></is></c>`;
  }).join("")}</row>`).join("");
  return zipSync({
    "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    "_rels/.rels": strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    "xl/workbook.xml": strToU8('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Orders" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetData>${sheet}</sheetData></worksheet>`),
  });
}
