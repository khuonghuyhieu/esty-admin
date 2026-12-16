import type { Column, Definition, Field, Mapping, StandardField } from "./supplier-setup.ts";
import { isVariationField, type VariationField } from "./etsy-variations.ts";

export function isVariation(field: string): field is VariationField {
  return field.startsWith("variation:");
}

// Labels from the local sample are already decoded. Treat manually entered names literally too.
export function variationField(label: string): VariationField {
  return `variation:${label.trim().normalize("NFC")}`;
}

export function variationName(field: VariationField) {
  return field.slice("variation:".length);
}

export function validField(field: string) {
  return !isVariation(field) || isVariationField(field);
}

export const fieldNames = {
  receiptId: "Order ID", transactionId: "Transaction ID", quantity: "Quantity", sku: "SKU", title: "Item title",
  product: "Product", size: "Size", color: "Color", recipient: "Recipient", address1: "Address line 1",
  address2: "Address line 2", city: "City", region: "State or region", postalCode: "Postal code", country: "Country code",
  shipping: "Shipping method", designFront: "Front design URL", mockupFront: "Front mockup URL",
} satisfies Record<StandardField, string>;

export const resultNames = { variantId: "Variant ID", design: "Design URL", mockup: "Mockup URL", price: "Price" };
export function lookupLabel(key: string) {
  if (isVariation(key)) return variationName(key) || "Variation";
  if (Object.hasOwn(fieldNames, key)) return fieldNames[key as StandardField];
  if (Object.hasOwn(resultNames, key)) return resultNames[key as keyof typeof resultNames];
  return key;
}

export function fieldOrigin(field: Field) {
  if (isVariation(field)) return "Match the Etsy option name exactly, including capitals.";
  switch (field) {
    case "designFront": return "Neither Etsy nor its order file supplies a design. Use Lookup or Manual entry.";
    case "mockupFront": return "Etsy API image when available. Order files have no mockup URL.";
    case "shipping": return "Etsy API shipping upgrade or method. Not available in order files.";
    case "product": case "size": case "color": return `From the ${fieldNames[field]} variation in Etsy or the order file, when present.`;
    case "receiptId": case "transactionId": case "quantity": return "Exact purchase value from Etsy or the order file.";
    case "sku": case "title": return "From the Etsy item or its row in the order file.";
    default: return "From the Etsy delivery address or order file, when provided.";
  }
}

type Lookup = Extract<Mapping, { op: "lookup" }>;
type Tables = Definition["lookups"];
export function lookupGroups(rules: Partial<Column>[], tables: Tables) {
  const groups = new Map<string, { keys: Set<string>; results: Set<string> }>();
  function group(name: string) {
    let value = groups.get(name);
    if (!value) {
      value = { keys: new Set(), results: new Set() };
      groups.set(name, value);
    }
    return value;
  }
  for (const { map } of rules) {
    for (const leaf of map?.op === "if" ? [map.then, map.else] : [map]) {
      if (leaf?.op !== "lookup" || !leaf.table.trim()) continue;
      const entry = group(leaf.table);
      for (const key of leaf.keys) entry.keys.add(key);
      if (leaf.return.trim()) entry.results.add(leaf.return);
    }
  }
  // Keep unused rows editable when switching a branch or reopening an older definition.
  for (const [name, rows] of Object.entries(tables)) {
    const entry = group(name);
    for (const row of rows) for (const key of Object.keys(row)) entry.results.add(key);
  }
  return Array.from(groups, ([name, { keys, results }]) => ({ name, fields: [...new Set([...keys, ...results])] }));
}

export function replaceRows(tables: Tables, name: string, rows: Tables[string]) {
  if (rows.length) return { ...tables, [name]: rows };
  const next = { ...tables };
  delete next[name];
  return next;
}

function lookupIssue(map: Lookup, tables: Tables) {
  if (!map.table.trim() || !map.return.trim()) return "Choose a lookup list and result.";
  if (!map.keys.every(validField)) return "Enter a variation name of 1–100 characters without controls.";
  if (!map.keys.length || new Set(map.keys).size !== map.keys.length) return "Choose distinct fields to match.";
  if (!Object.hasOwn(tables, map.table) || !tables[map.table].length) return "Add a row to the lookup list.";
  const seen = new Set<string>();
  const required = [...map.keys, map.return];
  for (const [index, row] of tables[map.table].entries()) {
    for (const key of required) {
      if (!Object.hasOwn(row, key) || !row[key].trim()) return `Enter ${lookupLabel(key)} in row ${index + 1} of ${map.table}.`;
    }
    const tuple = JSON.stringify(map.keys.map(key => row[key].trim()));
    if (seen.has(tuple)) return `Remove the duplicate match in row ${index + 1} of ${map.table}.`;
    seen.add(tuple);
  }
}

export function lookupError(columns: Pick<Column, "position" | "map">[], tables: Tables) {
  for (const { map, position } of columns) {
    for (const leaf of map.op === "if" ? [map.then, map.else] : [map]) {
      if (leaf.op !== "lookup") continue;
      const issue = lookupIssue(leaf, tables);
      if (issue) return `Column ${position}: ${issue}`;
    }
  }
}
