import type { FileItem } from "./etsy-file.ts";
import { fileReviewRows } from "./file-review.ts";
import { fields, purchasedField, editKey, type Configuration } from "./model.ts";
import type { OrderLine } from "./order-routing.ts";

type Protected = "receiptId" | "transactionId" | "quantity";
type Field = "sku" | "title" | "product" | "size" | "color" | "recipient" | "address1" | "address2" | "city" | "region" | "postalCode" | "country" | "shipping" | "designFront" | "mockupFront";
type Facts = Record<Protected, string> & Partial<Record<Field, string>>;
type Predicate = { field: keyof Facts } & ({ op: "present" } | { op: "eq"; value: string } | { op: "in"; values: readonly string[] });
type Leaf = { op: "source"; field: Field } | { op: "fixed"; value: string } | { op: "default"; field: Field; value: string }
  | { op: "lookup"; table: string; keys: readonly Field[]; return: string } | { op: "split"; field: Field; separator: string; index: number }
  | { op: "join"; fields: readonly Field[]; separator: string } | { op: "manual" | "empty" };
type Column = {
  position: number; label: string; editable?: boolean; required?: boolean; requiredWhen?: Predicate;
  choices?: readonly string[]; maxLength?: number; type?: "url" | "text";
  map: Leaf | { op: "source"; field: Protected } | { op: "if"; when: Predicate; then: Leaf; else: Leaf };
};
export type OrderDefinition = {
  language: 1; format: "csv" | "xlsx"; columns: readonly Column[];
  lookups: Readonly<Record<string, readonly Readonly<Record<string, string>>[]>>;
};
export type Cell = { value: string; editable: boolean; issue?: string; shared?: boolean };
export type BpDefinition = { language: 1; renderer: "bp-v1"; format: "csv"; headers: readonly string[]; positions: readonly number[] };
export type OrderVersion = { configurationRevision: number; templateRevision: number; definition: OrderDefinition | BpDefinition };

export function projectBp(definition: BpDefinition, line: OrderLine, changes: ReadonlyMap<number, string>, config?: Configuration): Cell[] {
  const overrides: Record<string, string> = {};
  for (const [i, field] of fields.entries()) {
    const value = changes.get(definition.positions[i]);
    if (value !== undefined && !purchasedField(field.key)) overrides[editKey(line, field)] = value;
  }
  const local = "format" in line && config ? fileReviewRows([line as FileItem], config, overrides)[0] : undefined;
  const initial = { A: line.receiptId, C: String(line.quantity), D: line.title, F: line.sku, AS: line.transactionId };
  const cells: Cell[] = definition.headers.map(() => ({ value: "", editable: false }));
  for (const [i, field] of fields.entries()) {
    const position = definition.positions[i];
    const cell = local?.cells[field.key];
    const value = cell?.value ?? overrides[editKey(line, field)] ?? initial[field.key as keyof typeof initial] ?? "";
    cells[position - 1] = { value, editable: !purchasedField(field.key), shared: field.shared, issue: cell?.issue };
  }
  return cells;
}
export type Edit = { transactionId: string; versionId: string; position: number; value: string };

export function orderFacts(line: OrderLine): Facts {
  const { receiptId, transactionId, quantity, sku, title, variants } = line;
  const shipping = (line as Partial<FileItem>).shipping;
  const option = (pattern: RegExp) => variants.find(v => pattern.test(v.option.trim()))?.value;
  return { receiptId, transactionId, quantity: String(quantity), sku, title, product: option(/^product$/i),
    size: option(/^sizes?$/i), color: option(/^colou?rs?$/i), shipping: line.shippingMethod ?? undefined,
    recipient: shipping?.name, address1: shipping?.firstLine, address2: shipping?.secondLine,
    city: shipping?.city, region: shipping?.state, postalCode: shipping?.postalCode, country: shipping?.countryCode };
}

function matches(rule: Predicate, facts: Facts) {
  const value = facts[rule.field];
  return value !== undefined && (rule.op === "present" || (rule.op === "eq" ? value === rule.value : rule.values.includes(value)));
}

function evaluate(map: Exclude<Column["map"], { op: "if" }>, facts: Facts, definition: OrderDefinition) {
  switch (map.op) {
    case "source": return facts[map.field] ?? "";
    case "fixed": return map.value;
    case "default": return facts[map.field] || map.value;
    case "lookup": return definition.lookups[map.table].find(row => map.keys.every(key => row[key].trim() === facts[key]?.trim()))?.[map.return];
    case "split": return facts[map.field]?.split(map.separator)[map.index];
    case "join": return map.fields.map(key => facts[key]).filter(Boolean).join(map.separator);
    case "empty": return "";
    case "manual": return undefined;
  }
}

function issue(value: string | undefined, column: Column, facts: Facts, format: OrderDefinition["format"]) {
  if (value === undefined) return "Enter a value";
  if (value.length > (column.maxLength ?? 2048)) return "Too long";
  if (!value.isWellFormed() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffe\uffff]/u.test(value)
    || (format === "csv" && /^[\s\p{Cc}]*[=+@-]/u.test(value))) return "Unsafe text";
  if (!value.trim() && (column.required || (column.requiredWhen && matches(column.requiredWhen, facts)))) return "Required";
  if (!value) return;
  if (column.choices && !column.choices.includes(value)) return `Choose: ${column.choices.join(", ")}`;
  if (column.type === "url") {
    const url = URL.parse(value);
    if (!url || url.protocol !== "https:" || url.username || url.password || url.hash || url.port || !url.hostname.includes(".")
      || /^[\d.]+$/.test(url.hostname) || url.hostname.startsWith("[")) return "Enter a public HTTPS URL";
  }
}

// Only normalized, published definitions enter this boundary. Edits belong to one destination.
export function projectOrder(definition: OrderDefinition, facts: Facts, edits: ReadonlyMap<number, string>): Cell[] {
  return definition.columns.map(column => {
    const rule = column.map;
    const map = rule.op === "if" ? matches(rule.when, facts) ? rule.then : rule.else : rule;
    const editable = column.editable !== false && map.op !== "empty" && !(map.op === "source" && ["receiptId", "transactionId", "quantity"].includes(map.field));
    const value = (editable ? edits.get(column.position) : undefined) ?? evaluate(map, facts, definition);
    return { value: value ?? "", editable, issue: issue(value, column, facts, definition.format) };
  });
}
