import { validExtraUrls } from "./design-catalog.ts";
import { integer, list, literal, object, revision, union, uuid, type Guard, type Value } from "./dynamic-shape.ts";

const flag = literal(true, false);
const counter = integer(0);
function bounded(max: number): Guard<string> {
  return (value): value is string => {
    if (typeof value !== "string" || !value.length || value.length > max * 2 || !value.isWellFormed() || value.includes("\0")) return false;
    if (value.length <= max) return true;
    let count = 0;
    for (let i = 0; i < value.length; i++, count++) if (value.codePointAt(i)! > 0xffff) i++;
    return count <= max;
  };
}
const opaque = bounded(2048);
const short = bounded(120);
const name = (v: unknown): v is string => short(v) && v.trim() === v;
const inputName = (v: unknown): v is string => typeof v === "string" && short(v.trim());
function https(v: unknown): v is string {
  if (!opaque(v) || !/^https:\/\/[^/\\?#]/i.test(v) || /[\s\\]/u.test(v)) return false;
  try {
    const url = new URL(v);
    return !url.username && !url.password && !v.slice(8).split(/[/?#]/, 1)[0].includes("@");
  } catch { return false; }
}
const pair = { code: opaque, designUrl: https, mockupUrl: union(https, literal(null)) };
const catalog = { name, archived: flag };
const design = { ...pair, name: union(name, literal(null)), archived: flag };
const display = bounded(100), comparison = bounded(400);
const cleanKey = (s: string) => s.trim() === s && !/[-\p{Cc}]/u.test(s);
const normalize = (s: string) => s.normalize("NFC").toLowerCase().normalize("NFC");
const key = (v: unknown): v is string => display(v) && cleanKey(v);
const inputKey = (v: unknown): v is string => typeof v === "string" && display(v.trim()) && !/[-\p{Cc}]/u.test(v);
const normalizedKey = (v: unknown): v is string => comparison(v) && cleanKey(v) && normalize(v) === v;
const product = { key, enabled: flag };
const record = { id: uuid, revision };
const productType = object({ ...record, ...product });
const designCatalog = object({ ...record, ...catalog, activeDesignCount: counter });
const optionalLinks = { extraUrls: validExtraUrls };
const designRow = object({ ...record, ...design, catalogId: uuid }, optionalLinks);
const page = { revision: counter, nextCursor: union(opaque, literal(null)) };
export const workspace = {
  productTypes: { method: "GET", path: "product-types", output: object({ ...page, items: list(productType, 100) }) },
  productTypePolicy: { method: "GET", path: "product-types/policy", output: object({ ...page, configured: flag, items: list(normalizedKey, 100) }) },
  putProductType: { method: "PUT", path: "product-types/:id", input: object({ key: inputKey, enabled: flag, expectedRevision: counter }), output: productType },
  designCatalogs: { method: "GET", path: "design-catalogs", output: object({ ...page, items: list(designCatalog, 50) }) },
  putDesignCatalog: { method: "PUT", path: "design-catalogs/:id", input: object({ name: inputName, archived: flag, expectedRevision: counter }), output: designCatalog },
  designs: { method: "GET", path: "design-catalogs/:id/designs", output: object({ ...page, items: list(designRow, 50) }) },
  putDesign: { method: "PUT", path: "design-catalogs/:id/designs/:id", input: object({ ...design, name: union(inputName, literal(null)), expectedRevision: counter, expectedCatalogRevision: revision }, optionalLinks), output: designRow },
  designAssets: { method: "GET", path: "design-assets", output: object({ ...page, items: list(object(pair, optionalLinks), 50) }) },
} as const;

type Name = keyof typeof workspace;
const products = (name: string) => name === "productTypes" || name === "productTypePolicy";
export function workspaceQuery(name: Name, url: URL) {
  if (workspace[name].method !== "GET") return !url.search;
  const params = url.searchParams;
  for (const [key, value] of params) {
    if (params.getAll(key).length !== 1) return false;
    if (key === "cursor" && opaque(value)) continue;
    if (key === "limit" && /^[1-9]\d{0,2}$/.test(value) && Number(value) <= (products(name) ? 100 : 50)) continue;
    if (name === "designAssets" && key === "revision" && /^(0|[1-9]\d{0,9})$/.test(value) && counter(Number(value))) continue;
    if ((name === "designs" || name === "designCatalogs") && ((key === "q" && opaque(value))
      || (key === "status" && ["all", "active", "archived"].includes(value)))) continue;
    return false;
  }
  return true;
}

type WorkspaceResult = Value<(typeof workspace)[Name]["output"]>;
export function workspaceResult(name: string, url: URL, body: unknown, value: WorkspaceResult, id: string, child: string) {
  if (!("items" in value)) {
    if ("catalogId" in value ? value.catalogId !== id || value.id !== child : value.id !== id) return false;
    if (!body || typeof body !== "object" || !("expectedRevision" in body) || typeof body.expectedRevision !== "number") return false;
    return value.revision === body.expectedRevision + 1 && Object.entries(body).every(([key, field]) => {
      if (key === "expectedRevision" || key === "expectedCatalogRevision") return true;
      if (key === "extraUrls" && "catalogId" in value) {
        const saved = value.extraUrls ?? [];
        return validExtraUrls(field) && field.length === saved.length &&
          field.every(pair => saved.some(item => item.name === pair.name && item.url === pair.url));
      }
      return Reflect.get(value, key) === ((key === "name" || key === "key") && typeof field === "string" ? field.trim() : field);
    });
  }
  const query = url.searchParams, after = query.get("cursor"), status = query.get("status");
  if (value.items.length > Number(query.get("limit") ?? (products(name) ? 50 : 25))
    || (!value.items.length && (after !== null || value.nextCursor !== null))
    || (value.nextCursor !== null && after === value.nextCursor)
    || (query.has("revision") && Number(query.get("revision")) !== value.revision)
    || (value.revision === 0 && value.items.length)) return false;
  if ("configured" in value) return value.configured === (value.revision > 0) && new Set(value.items).size === value.items.length;
  const seen = new Set<string>();
  let previous = "";
  for (const item of value.items) {
    if ("id" in item) {
      if (item.id <= previous || item.revision > value.revision) return false;
      previous = item.id;
    }
    if ("catalogId" in item && item.catalogId !== id) return false;
    if ("archived" in item && status && status !== "all" && item.archived !== (status === "archived")) return false;
    const identity = "key" in item ? normalize(item.key) : "code" in item ? item.code : item.id;
    if (seen.has(identity)) return false;
    seen.add(identity);
  }
  return name !== "productTypes" || value.items.length > 0 || value.revision === 0;
}
