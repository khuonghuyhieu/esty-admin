import schemas from "../../lib/api/fulfillment.generated.json" with { type: "json" };
import type { components } from "../../lib/api/generated.ts";
import { isVariationField } from "./etsy-variations.ts";
import { validExtraUrlName, validExtraUrls } from "./design-catalog.ts";

export type FulfillmentSchema = Extract<keyof typeof schemas, keyof components["schemas"]>;
type Definition = { $ref?: string; type?: string; required?: string[]; properties?: Partial<Record<string, Definition>>;
  additionalProperties?: boolean | Definition; propertyNames?: Definition; minProperties?: number; maxProperties?: number;
  items?: Definition; prefixItems?: Definition[]; anyOf?: Definition[]; oneOf?: Definition[]; enum?: unknown[]; const?: unknown;
  minItems?: number; maxItems?: number; minimum?: number; maximum?: number; minLength?: number; maxLength?: number; pattern?: string; format?: string };
const definitions: Record<string, Definition> = schemas;
const catalogField = definitions.FulfillmentMapping.oneOf?.find(branch =>
  branch.properties?.op?.const === "designCatalog")?.properties?.field;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const fulfillmentId = (value: unknown): value is string => typeof value === "string" && uuid.test(value);

function matches(value: unknown, schema: Definition, depth = 0): boolean {
  if (depth > 32) return false;
  if (schema.$ref) {
    const name = schema.$ref.replace("#/components/schemas/", "");
    if (!Object.hasOwn(definitions, name)) return false;
    // The wire limit counts Unicode code points, not JavaScript UTF-16 units.
    if (name === "FulfillmentVariationField") return typeof value === "string" && isVariationField(value);
    if (name === "FulfillmentDesignExtraUrls") return validExtraUrls(value);
    if ((name === "EtsyPositiveInt64" || name === "EtsyNonnegativeInt64") &&
      (typeof value !== "string" || !/^\d{1,19}$/.test(value) || (value.length === 19 && value > "9223372036854775807"))) return false;
    return matches(value, definitions[name], depth + 1);
  }
  if (schema === catalogField && typeof value === "string" && value.startsWith("extra:")) {
    return validExtraUrlName(value.slice(6));
  }
  if (schema.anyOf) return schema.anyOf.some(item => matches(value, item, depth + 1));
  if (schema.oneOf) return schema.oneOf.filter(item => matches(value, item, depth + 1)).length === 1;
  if (schema.enum && !schema.enum.includes(value)) return false;
  if (Object.hasOwn(schema, "const") && schema.const !== value) return false;
  if (schema.type === "null") return value === null;
  if (schema.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const entries = Object.entries(value);
    if (entries.length < (schema.minProperties ?? 0) || entries.length > (schema.maxProperties ?? Infinity)) return false;
    return (schema.required ?? []).every(key => Object.hasOwn(value, key)) && entries.every(([key, item]) => {
      if (schema.propertyNames && !matches(key, { type: "string", ...schema.propertyNames }, depth + 1)) return false;
      if (schema.properties && Object.hasOwn(schema.properties, key) && schema.properties[key]) return matches(item, schema.properties[key], depth + 1);
      return typeof schema.additionalProperties === "object" ? matches(item, schema.additionalProperties, depth + 1) : schema.additionalProperties !== false;
    });
  }
  if (schema.type === "array") return Array.isArray(value) && value.length >= (schema.minItems ?? 0)
    && value.length <= (schema.maxItems ?? Infinity) && !!schema.items
    && value.every((item, index) => matches(item, schema.prefixItems?.[index] ?? schema.items!, depth + 1));
  if (schema.type === "integer") return Number.isSafeInteger(value) && Number(value) >= (schema.minimum ?? -Infinity) && Number(value) <= (schema.maximum ?? Infinity);
  if (schema.type === "boolean") return typeof value === "boolean";
  if (schema.type === "string") {
    if (typeof value !== "string" || !value.isWellFormed() || value.length < (schema.minLength ?? 0) || value.length > (schema.maxLength ?? Infinity)
      || (schema.pattern && !new RegExp(schema.pattern).test(value))) return false;
    if (schema.format === "uuid") return fulfillmentId(value);
    if (schema.format === "date-time") return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
    if (schema.format === "uri") { try { new URL(value); } catch { return false; } }
    return true;
  }
  return false;
}

export function isFulfillment<K extends FulfillmentSchema>(value: unknown, name: K): value is components["schemas"][K] {
  return matches(value, { $ref: `#/components/schemas/${name}` });
}
