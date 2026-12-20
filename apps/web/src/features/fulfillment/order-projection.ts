import type { FileItem } from "./etsy-file.ts";
import { isVariationField, namedVariations, type VariationField } from "./etsy-variations.ts";
import type { OrderLine } from "./order-routing.ts";
import type { CatalogMapping } from "./supplier-setup.ts";
import type { Asset } from "./design-assets.ts";

type Protected = "receiptId" | "transactionId" | "quantity";
type Field = "sku" | "title" | "product" | "size" | "color" | "recipient" | "address1" | "address2" | "city" | "region" | "postalCode" | "country" | "shipping" | "designFront" | "mockupFront" | VariationField;
type Facts = Record<Protected, string> & Partial<Record<Field, string>> & { duplicateFields?: VariationField[]; nonTextSku?: true };
type Predicate = { field: Field | Protected } & ({ op: "present" } | { op: "eq"; value: string } | { op: "in"; values: readonly string[] });
type Leaf = { op: "source"; field: Field } | { op: "fixed"; value: string } | { op: "default"; field: Field; value: string }
  | { op: "lookup"; table: string; keys: readonly Field[]; return: string } | { op: "split"; field: Field; separator: string; index: number }
  | { op: "join"; fields: readonly Field[]; separator: string } | { op: "manual" | "empty" };
type Column = {
  position: number; label: string; editable?: boolean; required?: boolean; requiredWhen?: Predicate;
  choices?: readonly string[]; maxLength?: number; type?: "url" | "text";
  map: Leaf | CatalogMapping | { op: "source"; field: Protected } | { op: "if"; when: Predicate; then: Leaf; else: Leaf };
};
export type OrderDefinition = {
  language: 1; format: "csv" | "xlsx"; columns: readonly Column[];
  lookups: Readonly<Record<string, readonly Readonly<Record<string, string>>[]>>;
};
export type Cell = { value: string; editable: boolean; issue?: string };
export type OrderVersion = { configurationRevision: number; templateRevision: number; definition: OrderDefinition };

function purchased(field: Field | Protected): field is Protected {
  return field === "receiptId" || field === "transactionId" || field === "quantity";
}

// Only an explicit purchased source binds an output cell to the original line.
export function matchesPurchase(definition: OrderVersion["definition"], line: OrderLine, values: readonly string[]) {
  return definition.columns.every(({ position, map }) => map.op !== "source" || !purchased(map.field)
    || values[position - 1] === String(line[map.field]));
}

export type Edit = { transactionId: string; versionId: string; position: number; value: string };

export function orderFacts(line: OrderLine): Facts {
  const { receiptId, transactionId, quantity, sku, title, variants } = line;
  const file = line as Partial<FileItem>;
  const shipping = file.shipping;
  const option = (pattern: RegExp) => variants.find(v => pattern.test(v.option.trim()))?.value;
  const facts: Facts = { receiptId, transactionId, quantity: String(quantity), sku, title, product: option(/^product$/i),
    size: option(/^sizes?$/i), color: option(/^colou?rs?$/i), shipping: line.shippingMethod ?? undefined,
    recipient: shipping?.name, address1: shipping?.firstLine, address2: shipping?.secondLine,
    city: shipping?.city, region: shipping?.state, postalCode: shipping?.postalCode, country: shipping?.countryCode };
  if (file.nonTextSku) facts.nonTextSku = true;
  const named = file.namedVariations ?? (variants.length ? namedVariations(variants) : undefined);
  if (named) {
    for (const pair of named.variants) facts[`variation:${pair.option}`] = pair.value;
    if (named.duplicates.length) facts.duplicateFields = named.duplicates.map<VariationField>(label => `variation:${label}`);
  }
  return facts;
}

function matches(rule: Predicate, facts: Facts) {
  const value = facts[rule.field];
  return value !== undefined && (rule.op === "present" || (rule.op === "eq" ? value === rule.value : rule.values.includes(value)));
}

function duplicate(facts: Facts, field: Field | Protected) {
  return !!facts.duplicateFields && isVariationField(field) && facts.duplicateFields.includes(field);
}

function evaluate(map: Exclude<Column["map"], { op: "if" | "designCatalog" }>, facts: Facts, definition: OrderDefinition) {
  if ("field" in map && duplicate(facts, map.field)) return undefined;
  switch (map.op) {
    case "source": return facts[map.field] ?? "";
    case "fixed": return map.value;
    case "default": return facts[map.field] || map.value;
    case "lookup": return definition.lookups[map.table].find(row => map.keys.every(key => row[key].trim() === facts[key]?.trim()))?.[map.return];
    case "split": return facts[map.field]?.split(map.separator)[map.index];
    case "join":
      if (map.fields.some(key => duplicate(facts, key))) return undefined;
      return map.fields.map(key => facts[key]).filter(Boolean).join(map.separator);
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

function catalogValue(asset: Asset | undefined, field: CatalogMapping["field"]) {
  if (!asset) return "";
  if (field === "designUrl" || field === "mockupUrl") return asset[field] ?? "";
  const name = field.slice(6);
  return asset.extraUrls?.find(entry => entry.name === name)?.url ?? "";
}

// Only normalized, published definitions enter this boundary. Edits belong to one destination.
export function projectOrder(definition: OrderDefinition, facts: Facts, edits: ReadonlyMap<number, string>, assets?: ReadonlyMap<string, Asset>): Cell[] {
  const asset = !facts.nonTextSku && facts.sku ? assets?.get(facts.sku) : undefined;
  return definition.columns.map(column => {
    const rule = column.map;
    const map = rule.op !== "if" ? rule : duplicate(facts, rule.when.field) ? undefined
      : matches(rule.when, facts) ? rule.then : rule.else;
    const editable = column.editable !== false && map?.op !== "empty" && !(map?.op === "source" && purchased(map.field));
    const override = editable ? edits.get(column.position) : undefined;
    const value = override ?? (map?.op === "designCatalog" ? catalogValue(asset, map.field) : map && evaluate(map, facts, definition));
    return { value: value ?? "", editable, issue: issue(value, column, facts, definition.format) };
  });
}
