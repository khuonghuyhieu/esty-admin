import schemas from "../../lib/api/fulfillment.generated.json" with { type: "json" };
import type { components } from "../../lib/api/generated.ts";
import { isFulfillment, type FulfillmentSchema } from "./contract.ts";
import { text, type Guard } from "./dynamic-shape.ts";

function schema<K extends FulfillmentSchema>(name: K): Guard<components["schemas"][K]> {
  return (value): value is components["schemas"][K] => isFulfillment(value, name);
}
const layout = schemas.FulfillmentBpLayout.properties;
function definition(d: components["schemas"]["FulfillmentVersion"]["definition"]) {
  if ("renderer" in d) return Object.values(layout.positions.properties).every(({ const: n }, i) => d.positions[i] === n)
    && layout.headers.prefixItems.every(({ const: label }, i) => d.headers[i] === label);
  return d.headerRow < d.dataStart && d.dataStart <= d.dataEnd && d.columns.every((c, i) => c.position === i + 1)
    && !d.excludeRows.includes(d.headerRow) && new Set(d.excludeRows).size === d.excludeRows.length;
}
function version(v: unknown): v is components["schemas"]["FulfillmentVersion"] {
  return isFulfillment(v, "FulfillmentVersion") && definition(v.definition);
}
function draft(v: unknown): v is components["schemas"]["FulfillmentTemplateDraftUpdate"] {
  return isFulfillment(v, "FulfillmentTemplateDraftUpdate") && definition(v.definition);
}
function supplier(v: unknown): v is components["schemas"]["FulfillmentSupplierUpdate"] {
  return isFulfillment(v, "FulfillmentSupplierUpdate") && /^[a-zA-Z0-9]{1,32}$/.test(v.code.trim()) && !!v.name.trim();
}
export const cursor = text(135, /^[A-Za-z0-9_-]{135}$/);
export const setup = {
  directory: { method: "GET", path: "directory", output: schema("FulfillmentDirectory") },
  version: { method: "GET", path: "versions/:id", output: version },
  putSupplier: { method: "PUT", path: "directory/:id", input: supplier, output: schema("FulfillmentSupplier") },
  putAssignment: { method: "PUT", path: "directory/:id/shops/:shop", input: schema("FulfillmentShopAssignmentUpdate"), output: schema("FulfillmentShopAssignment") },
  putTemplate: { method: "PUT", path: "directory/:id/templates/:template", input: schema("FulfillmentTemplateUpdate"), output: schema("FulfillmentTemplate") },
  saveDraft: { method: "PUT", path: "templates/:id/draft", input: draft, output: schema("FulfillmentTemplateDraft") },
  testDraft: { method: "POST", path: "template-drafts/:id/test", input: schema("FulfillmentTemplateTest"), output: "sample" },
  publishDraft: { method: "POST", path: "template-drafts/:id/publish", input: schema("FulfillmentTemplatePublish"), output: schema("FulfillmentPublishedVersion") },
} as const;
