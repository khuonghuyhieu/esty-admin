import { EtsyFileError, fileLimits } from "./etsy-file.ts";
import { rejectTemplate, templateParts } from "./template-archive.ts";
import { scanXml } from "./template-xml.ts";

export type Region = { first: number; last: number; left: number; right: number };
export type Finding = Region & { kind: "formula" | "error" | "validation" | "dropdown"; choices?: string[] };
export type Sheet = { name: string | null; width: number; rows: number; findings: Finding[]; headers: string[] };

function coordinate(address: string) {
  const match = /^\$?([A-Z]{1,3})\$?([1-9]\d{0,6})$/.exec(address);
  if (!match) rejectTemplate();
  let column = 0;
  for (const letter of match[1]) column = column * 26 + letter.charCodeAt(0) - 64;
  const row = Number(match[2]);
  if (column > fileLimits.columns || row > fileLimits.rows) throw new EtsyFileError("Remove cells beyond 5,000 rows or 100 columns.");
  return { column, row };
}

function region(reference: string): Region {
  const parts = reference.split(":");
  if (parts.length > 2) rejectTemplate();
  const { row: first, column: left } = coordinate(parts[0]);
  const { row: last, column: right } = parts.length === 1 ? { row: first, column: left } : coordinate(parts[1]);
  if (first > last || left > right) rejectTemplate();
  return { first, last, left, right };
}

function worksheet(bytes: Uint8Array, name: string, strings: string[], header?: number): Sheet {
  const sheet: Sheet = { name, width: 0, rows: 0, findings: [], headers: [] };
  let row = 0, column = 0, inCell = false, type = "", value = "", formula = false;
  let validation: { refs: string; list: boolean; expression: string } | undefined;
  const root = scanXml(bytes, {
    open(tag, attrs, parent) {
      if (/^(?:oleObjects?|externalReferences?|controls?|drawing|legacyDrawing|embeddedObject|macro|Relationship|definedName|webPublishItem)$/i.test(tag)) rejectTemplate();
      if (["extLst", "mergeCells", "conditionalFormatting", "sheetProtection", "tableParts", "hyperlinks", "AlternateContent"].includes(tag)) {
        throw new EtsyFileError("Remove unsupported controls, merged cells, links or formatting rules before import.");
      }
      if (tag === "dimension") {
        const bounds = region(attrs.ref);
        sheet.width = Math.max(sheet.width, bounds.right);
        sheet.rows = Math.max(sheet.rows, bounds.last);
      } else if (tag === "row") {
        const next = Number(attrs.r);
        if (parent !== "sheetData" || inCell || !Number.isInteger(next) || next <= row || next > fileLimits.rows) rejectTemplate();
        row = next; column = 0; sheet.rows = Math.max(sheet.rows, row);
      } else if (tag === "c") {
        const pos = coordinate(attrs.r);
        if (inCell || parent !== "row" || pos.row !== row || pos.column <= column) rejectTemplate();
        column = pos.column; inCell = true; type = attrs.t ?? "n"; value = ""; formula = false;
        sheet.width = Math.max(sheet.width, column);
        if (!["s", "str", "inlineStr", "n", "d", "b", "e"].includes(type)) rejectTemplate();
        if (type === "e") sheet.findings.push({ ...region(attrs.r), kind: "error" });
      } else if (tag === "f") {
        if (!inCell || parent !== "c") rejectTemplate();
        formula = true;
        const bounds = attrs.ref ? region(attrs.ref) : { first: row, last: row, left: column, right: column };
        if (row !== bounds.first || column !== bounds.left) rejectTemplate();
        sheet.width = Math.max(sheet.width, bounds.right);
        sheet.findings.push({ ...bounds, kind: "formula" });
      } else if (tag === "dataValidation") {
        if (validation || !attrs.sqref || attrs.sqref.length > fileLimits.cell) rejectTemplate();
        validation = { refs: attrs.sqref, list: attrs.type === "list", expression: "" };
      } else if (tag === "formula1" && !validation) rejectTemplate();
      else if (tag === "formula2" && validation) validation.list = false;
    },
    text(tag, text) {
      if (inCell && (tag === "v" || tag === "t")) value += text;
      if (validation && tag === "formula1") validation.expression += text;
      if (value.length > fileLimits.cell || (validation?.expression.length ?? 0) > fileLimits.cell || (tag === "f" && text.length > fileLimits.cell)) throw new EtsyFileError("A cell exceeds 2,048 characters.");
    },
    close(tag) {
      if (tag === "c") {
        if (!formula && type !== "e") {
          if (type === "s") {
            if (!/^\d+$/.test(value) || Number(value) >= strings.length) rejectTemplate();
            value = strings[Number(value)];
          }
          if (row === header) sheet.headers[column - 1] = value;
        }
        inCell = false;
      } else if (tag === "dataValidation" && validation) {
        const literal = validation.list && /^"([^"\r\n]+)"$/.exec(validation.expression.trim());
        const choices = literal ? literal[1].split(",") : [];
        const simple = choices.length && choices.every(choice => choice.trim()) && new Set(choices).size === choices.length;
        for (const ref of validation.refs.trim().split(/\s+/)) {
          const bounds = region(ref);
          sheet.width = Math.max(sheet.width, bounds.right);
          sheet.findings.push(simple ? { ...bounds, kind: "dropdown", choices } : { ...bounds, kind: "validation" });
        }
        validation = undefined;
      }
      if (sheet.findings.length > fileLimits.rows) throw new EtsyFileError("Simplify the workbook before reviewing more than 5,000 findings.");
    },
  });
  if (root !== "worksheet") rejectTemplate();
  return sheet;
}

export function workbookSheets(buffer: ArrayBuffer, selected?: string | null, header?: number) {
  const parts = templateParts(buffer), targets = new Map<string, string>(), sheets = new Map<string, string>();
  const strings: string[] = [];
  for (const [path, bytes] of Object.entries(parts)) {
    if (path.endsWith("/") || /^xl\/worksheets\/[^/]+\.xml$/.test(path)) continue;
    let shared = "";
    const root = scanXml(bytes, {
      open(tag, attrs) {
        if (/^(?:oleObject|externalReference|externalLink|control|webPublishObject|definedName|drawing|legacyDrawing|connection|AlternateContent)$/i.test(tag) ||
            /macroEnabled|vbaProject|activeX|oleObject|externalLink|embeddedPackage/i.test(`${attrs.ContentType} ${attrs.Type}`)) rejectTemplate();
        if (tag === "Relationship") {
          if (!path.endsWith(".rels")) rejectTemplate();
          if (!attrs.Target || (attrs.TargetMode && attrs.TargetMode !== "Internal") || /[:\\%?#]|^\/\/|(?:^|\/)\.\.(?:\/|$)/.test(attrs.Target)) rejectTemplate();
          if (path === "xl/_rels/workbook.xml.rels" && attrs.Type?.endsWith("/worksheet")) {
            if (!attrs.Id || targets.has(attrs.Id)) rejectTemplate();
            targets.set(attrs.Id, attrs.Target.startsWith("/") ? attrs.Target.slice(1) : `xl/${attrs.Target}`);
          }
        }
        if (path === "xl/workbook.xml" && tag === "sheet") {
          if (!attrs.name || attrs.name.length > 31 || sheets.has(attrs.name) || !attrs.id) rejectTemplate();
          sheets.set(attrs.name, attrs.id);
        }
        if (tag === "si") {
          if (strings.length >= fileLimits.rows * fileLimits.columns) rejectTemplate();
          shared = "";
        }
      },
      text(tag, text) {
        if (path === "xl/sharedStrings.xml" && tag === "t") {
          shared += text;
          if (shared.length > fileLimits.cell) throw new EtsyFileError("A cell exceeds 2,048 characters.");
        }
      },
      close(tag) { if (path === "xl/sharedStrings.xml" && tag === "si") strings.push(shared); },
    });
    if ((path.endsWith(".rels") && root !== "Relationships") || (path === "xl/workbook.xml" && root !== "workbook") ||
        (path === "[Content_Types].xml" && root !== "Types")) rejectTemplate();
  }
  if (!parts["[Content_Types].xml"] || !parts["_rels/.rels"] || !sheets.size) rejectTemplate();
  const used = new Set<string>();
  const result = Array.from(sheets, ([name, id]) => {
    const path = targets.get(id);
    if (!path || !/^xl\/worksheets\/[^/]+\.xml$/.test(path) || used.has(path) || !parts[path]) rejectTemplate();
    used.add(path);
    return worksheet(parts[path], name, strings, selected === name ? header : undefined);
  });
  if (Object.keys(parts).some(path => /^xl\/worksheets\/[^/]+\.xml$/.test(path) && !used.has(path))) rejectTemplate();
  return result;
}
