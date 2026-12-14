import type { TemplateAliases } from "./template-import.ts";
import type { Sheet, Finding } from "./template-workbook.ts";

export type Scan = Omit<Sheet, "headers">;
export type Review = { columns: { position: number; label: string; suggestion: Field | null; choices?: string[] }[]; omitted: Finding[]; omissions: string[]; needsApproval: boolean };
export type Field = keyof TemplateAliases;
type SampleField = Exclude<Field, "receiptId" | "transactionId" | "quantity">;
export const sampleFields: SampleField[] = ["sku", "title", "product", "size", "color", "recipient", "address1", "address2", "city", "region", "postalCode", "country", "shipping", "designFront", "mockupFront"];
export const fields: Field[] = ["receiptId", "transactionId", "quantity", ...sampleFields];

export function rangeLabel(unit: "row" | "column", first: number, last: number) {
  return first === last ? `${unit} ${first}` : `${unit}s ${first}–${last}`;
}
export type Predicate = { field: Field } & ({ op: "present" } | { op: "eq"; value: string } | { op: "in"; values: string[] });
export type Leaf = { op: "empty" | "manual" } | { op: "source"; field: Field } | { op: "fixed"; value: string } |
  { op: "default"; field: Field; value: string } | { op: "split"; field: Field; separator: string; index: number } |
  { op: "join"; fields: Field[]; separator: string } | { op: "lookup"; table: string; keys: Field[]; return: string };
export type Mapping = Leaf | { op: "if"; when: Predicate; then: Leaf; else: Leaf };
export type Column = { position: number; label: string; choices?: string[]; map: Mapping; required?: boolean; requiredWhen?: Predicate; editable?: boolean; maxLength?: number; type?: "text" | "url" };
export type Definition = {
  language: 1; format: "csv" | "xlsx"; sheet?: string; headerRow: number; dataStart: number; dataEnd: number;
  excludeRows: number[]; omissions: string[]; columns: Column[]; lookups: Record<string, Record<string, string>[]>;
};
export type Template = { id: string; name: string; active: boolean; revision: number; currentVersionId: string | null; digest?: string; draftRevision: number };
export type Supplier = { id: string; name: string; code: string; active: boolean; revision: number; assignments: Record<string, { enabled: boolean; revision: number }>; templates: Template[] };
export type Draft = { draftId: string; revision: number; digest: string; issues: string[]; diff: string[]; sample: string[] };
export type Samples = { fields: Partial<Record<SampleField, string>>; manual: Record<number, string> };

// The host supplies an owner-scoped snapshot and translates transport diagnostics into safe copy.
export interface SetupPort {
  supplier(id: string, input: Pick<Supplier, "name" | "code" | "active"> & { expectedRevision: number }): Promise<Supplier>;
  assign(id: string, shop: string, input: { enabled: boolean; expectedRevision: number }): Promise<Supplier>;
  template(supplier: string, id: string, input: { name: string; active: boolean; expectedRevision: number }): Promise<Template>;
  version(id: string): Promise<Definition>;
  draft(id: string, input: { expectedRevision: number; baseVersionId: string | null; definition: Definition; mappingsConfirmed: true }, examples: Samples): Promise<Draft>;
  test(id: string, input: { expectedRevision: number; sample: "synthetic-order"; sampleValues: Samples }): Promise<{ file: Blob; receipt: string }>;
  publish(id: string, input: { expectedRevision: number; expectedCurrentVersionId: string | null; testReceipt: string; acknowledgeDownload: true; acceptDiff: true }): Promise<{ versionId: string; revision: number; digest: string }>;
}

export function supplierIssue(directory: Supplier[], id: string, name: string, code: string) {
  if (!name.trim()) return "Enter a supplier name.";
  if (!/^[A-Za-z0-9]{1,32}$/.test(code.trim())) return "Use 1–32 ASCII letters or digits for the supplier code.";
  if (directory.some(item => item.id !== id && item.code.toUpperCase() === code.trim().toUpperCase())) return "This code already belongs to another supplier, including inactive suppliers.";
}

export function lines(value: string) {
  return value.split("\n").filter(Boolean);
}

export function lookupTables(text: string): Definition["lookups"] {
  const tables = Object.create(null);
  for (const line of lines(text)) {
    const [name, ...pairs] = line.split("|");
    if (!name.trim() || !pairs.length || pairs.some(pair => pair.indexOf("=") < 1)) throw new Error("Enter a table name and pipe-separated key=value pairs per row.");
    const row = Object.fromEntries(pairs.map(pair => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]));
    if (Object.keys(row).length !== pairs.length) throw new Error("Use each lookup field only once per row.");
    (tables[name] ??= []).push(row);
  }
  return tables;
}
