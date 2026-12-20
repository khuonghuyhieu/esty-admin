import type { TemplateAliases } from "./template-import.ts";
import type { VariationField } from "./etsy-variations.ts";
import type { Sheet, Finding } from "./template-workbook.ts";

export type Scan = Omit<Sheet, "headers">;
export type Review = { columns: { position: number; label: string; suggestion: Field | null; choices?: string[] }[]; omitted: Finding[]; omissions: string[] };
export type StandardField = keyof TemplateAliases;
export type Field = StandardField | VariationField;
export type SampleField = Exclude<Field, "receiptId" | "transactionId" | "quantity">;
export const sampleFields: Exclude<SampleField, VariationField>[] = ["sku", "title", "product", "size", "color", "recipient", "address1", "address2", "city", "region", "postalCode", "country", "shipping", "designFront", "mockupFront"];
export const fields: StandardField[] = ["receiptId", "transactionId", "quantity", ...sampleFields];

export function rangeLabel(unit: "row" | "column", first: number, last: number) {
  return first === last ? `${unit} ${first}` : `${unit}s ${first}–${last}`;
}
export type Predicate = { field: Field } & ({ op: "present" } | { op: "eq"; value: string } | { op: "in"; values: string[] });
export type Leaf = { op: "empty" } | { op: "manual" } | { op: "source"; field: SampleField } | { op: "fixed"; value: string } |
  { op: "default"; field: SampleField; value: string } | { op: "split"; field: SampleField; separator: string; index: number } |
  { op: "join"; fields: SampleField[]; separator: string } | { op: "lookup"; table: string; keys: SampleField[]; return: string };
export type CatalogMapping = { op: "designCatalog"; field: "designUrl" | "mockupUrl" | `extra:${string}` };
export type Mapping = Leaf | CatalogMapping | { op: "source"; field: Exclude<Field, SampleField> } | { op: "if"; when: Predicate; then: Leaf; else: Leaf };
export type Column = { position: number; label: string; choices?: string[]; map: Mapping; required?: boolean; requiredWhen?: Predicate; editable?: boolean; maxLength?: number; type?: "text" | "url" };
export type Definition = {
  language: 1; headerRow: number; dataStart: number; dataEnd: number;
  excludeRows: number[]; omissions: string[]; columns: Column[]; lookups: Record<string, Record<string, string>[]>;
} & ({ format: "csv"; sheet?: never } | { format: "xlsx"; sheet: string });

export function purchasedSource(map: Mapping) {
  return map.op === "source" && (map.field === "receiptId" || map.field === "transactionId" || map.field === "quantity");
}

export function usesManual(map: Mapping) {
  return map.op === "manual" || (map.op === "if" && (map.then.op === "manual" || map.else.op === "manual"));
}

export function mappingChange(rule: Partial<Column>, map: Mapping): Partial<Column> {
  if (map.op === "empty") return { map, editable: false, required: false, requiredWhen: undefined };
  if (purchasedSource(map)) return { map, editable: false };
  // Only carry an intentional lock, not a lock forced by a previous blank or purchased source.
  const locked = rule.editable === false && rule.map && rule.map.op !== "empty" && !purchasedSource(rule.map);
  return { map, editable: !locked || usesManual(map) };
}

export type Template = { id: string; name: string; active: boolean; revision: number; currentVersionId: string | null; format: Definition["format"] | null; needsUpload?: boolean };
export type Supplier = { id: string; name: string; code: string; active: boolean; revision: number; builtinBp?: boolean; assignments: Record<string, { enabled: boolean; revision: number }>; templates: Template[] };

// Orders counts all active siblings, even placeholders and hidden historical BP versions.
export function ambiguousTemplates(templates: Template[]) {
  return templates.filter(item => item.active).length > 1 &&
    templates.some(item => item.currentVersionId && !item.needsUpload);
}

// Write responses contain only the affected resource, never a directory snapshot.
export interface SetupPort {
  assetNames(): Promise<Set<string>>;
  directory(shop?: string): Promise<Supplier[]>;
  supplier(id: string, input: Pick<Supplier, "name" | "code" | "active"> & { expectedRevision: number }): Promise<Omit<Supplier, "templates" | "assignments">>;
  assign(id: string, shop: string, input: { enabled: boolean; expectedRevision: number }): Promise<{ supplierId: string; shopId: string; enabled: boolean; revision: number }>;
  version(id: string, supplierId: string, templateId: string, builtinBp: boolean): Promise<Definition>;
  activate(supplierId: string, template: Template): Promise<void>;
  saveVersion(supplier: string, id: string, input: { expectedRevision: number; baseVersionId: string | null; name?: string; definition: Definition }): Promise<{ versionId: string; revision: number; digest: string }>;
  downloadExample(definition: Definition): Promise<Blob>;
}

export function supplierIssue(directory: Supplier[], id: string, name: string, code: string) {
  if (!name.trim()) return "Enter a supplier name.";
  if (code.trim().toUpperCase() === "BP") return "BP is reserved for the built-in supplier.";
  if (!/^[A-Za-z0-9]{1,32}$/.test(code.trim())) return "Use 1–32 ASCII letters or digits for the supplier code.";
  if (directory.some(item => item.id !== id && item.code.toUpperCase() === code.trim().toUpperCase())) return "This code already belongs to another supplier, including inactive suppliers.";
}

export function lines(value: string) {
  return value.split("\n").filter(Boolean);
}
