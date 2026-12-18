import type { DynamicClient, DynamicResult } from "./dynamic-client.ts";

type Reader = Pick<DynamicClient, "designCatalogs" | "designs">;
export type Catalog = DynamicResult<"putDesignCatalog">;
export type Design = DynamicResult<"putDesign">;
export type RecordRow = Catalog | Design;
export type Status = "all" | "active" | "archived";
export type Fields = { name: string; code: string; designUrl: string; mockupUrl: string };

function validLink(value: string) {
  const url = URL.parse(value);
  return /^https:\/\/[^/\\?#]/i.test(value) && !/[\s\\\p{Cc}]/u.test(value) && !value.slice(8).split(/[/?#]/, 1)[0].includes("@") && url && !url.username && !url.password &&
    value.isWellFormed() && [...value].length <= 2048;
}

export function catalogIssues(fields: Fields, design: boolean) {
  const issues: Partial<Fields> = {};
  const name = fields.name.trim();
  if ((!design && !name) || [...name].length > 120 || /\p{Cc}/u.test(name)) issues.name = "Enter a name of 1–120 characters.";
  if (design) {
    if (!fields.code || !fields.code.isWellFormed() || fields.code.includes("\0") || [...fields.code].length > 2048) {
      issues.code = "Enter the exact Etsy SKU (1–2,048 characters).";
    }
    for (const key of ["designUrl", "mockupUrl"] as const) {
      if ((key === "designUrl" || fields[key]) && !validLink(fields[key])) issues[key] = "Enter an HTTPS image link without spaces or credentials (up to 2,048 characters).";
    }
  }
  return issues;
}

// A partial or mixed snapshot must not be mistaken for an absent record.
export async function* recordPages(client: Reader, parent?: Catalog, status: Status = "all", q = "", revision?: number) {
  const cursors = new Set<string>();
  let previous = "";
  let cursor: string | undefined;
  do {
    const query = { status, ...(q && { q }), ...(cursor && { cursor }), limit: 50 };
    const page: DynamicResult<"designs"> | DynamicResult<"designCatalogs"> = parent
      ? await client.designs(parent.id, query) : await client.designCatalogs(query);
    revision ??= page.revision;
    if (revision !== page.revision || (page.nextCursor && cursors.has(page.nextCursor))) throw new Error("Catalog changed");
    for (const item of page.items) {
      if (item.id <= previous) throw new Error("Catalog order changed");
      previous = item.id;
    }
    yield page;
    cursor = page.nextCursor ?? undefined;
    if (cursor) cursors.add(cursor);
  } while (cursor);
}

export async function findDesign(client: Reader, code: string) {
  for await (const page of recordPages(client)) {
    for (const catalog of page.items) {
      if (!("activeDesignCount" in catalog)) continue;
      for await (const designs of recordPages(client, catalog, "all", code, page.revision)) {
        const design = designs.items.find(row => "code" in row && row.code === code);
        if (design && "code" in design) return { catalog, design };
      }
    }
  }
}
