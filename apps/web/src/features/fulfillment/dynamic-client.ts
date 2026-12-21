import { endpoints, errorCode, matchRoute, validQuery, validResult, type Input, type Name } from "./dynamic-contract.ts";
import { object, text, type Value } from "./dynamic-shape.ts";
import { attachment, DynamicFailure, readJson, serialize } from "./dynamic-transport.ts";
import { scheduledRequest } from "./request-budget.ts";

export { DynamicFailure } from "./dynamic-transport.ts";
type Page = { cursor?: string; limit?: number };
type Management = Page & { status?: "active" | "archived" | "all"; q?: string };
type Args<K extends Name> = K extends "directory" ? [shopId: string | undefined, cursor?: string, limit?: number, view?: "management"]
  : K extends "productTypes" | "productTypePolicy" ? [cursor?: string, limit?: number]
  : K extends "designCatalogs" ? [query?: Management]
  : K extends "designs" ? [catalogId: string, query?: Management]
  : K extends "designAssets" ? [query?: Page & { revision?: number }]
  : K extends "putDesign" ? [catalogId: string, designId: string, body: Input<K>]
  : K extends "outputs" | "operations" ? [shopId: string, cursor?: string, limit?: number]
  : K extends "file" ? [id: string, expectedSha256?: string]
  : K extends "putAssignment" | "putTemplate" | "saveVersion" ? [supplierId: string, targetId: string, body: Input<K>]
  : K extends "closeGroup" | "closeUnseen" ? [id: string, targetId: string]
  : K extends "createRun" | "submit" | "downloadExample" | "importDesigns" ? [body: Input<K>]
  : K extends "issueKey" ? [shopId: string]
  : Input<K> extends never ? [id: string] : [id: string, body: Input<K>];
export type DynamicClient = { [K in Name]: (...args: Args<K>) => Promise<DynamicResult<K>> } & {
  preflight(body: WithoutKey<Input<"submit">>): void;
};
export type DynamicInput<K extends Name> = Input<K>;
type FileResult = { blob: Blob; filename: string; sha256: string };
export type DynamicResult<K extends Name> = K extends "testDraft" ? FileResult & { receipt: string } : K extends "file" | "downloadExample" ? FileResult : Value<(typeof endpoints)[K]["output"]>;
type WithoutKey<T> = T extends unknown ? Omit<T, "operationId"> : never;
const token = text(43, /^[A-Za-z0-9_-]{43}$/);
const context = object({ generation: token, csrf: token });
const prefix = "/api/app/fulfillment/";

function page(shopId: string | undefined, cursor?: string, limit?: number, view?: "management") {
  const params = new URLSearchParams();
  if (shopId !== undefined) params.set("shopId", shopId);
  if (cursor !== undefined) params.set("cursor", cursor);
  if (limit !== undefined) params.set("limit", String(limit));
  if (view !== undefined) params.set("view", view);
  return params;
}

function designQuery(query: Management | (Page & { revision?: number }) = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined) params.set(key, String(value));
  return params;
}

export function dynamicClient(generation: string, lifetime: AbortSignal): DynamicClient {
  function encode(name: Name, body: unknown) {
    const route = endpoints[name];
    if (!("input" in route) || !route.input(body)) throw new DynamicFailure("invalid_request");
    return serialize({ ...body, generation });
  }
  async function request<K extends Name>(name: K, ids: string[] = [], body?: Input<K>, query?: URLSearchParams, expectedHash?: string): Promise<DynamicResult<K>> {
    const route = endpoints[name];
    let index = 0;
    const path = route.path.replace(/:[a-z]+/g, () => ids[index++]);
    const url = new URL(prefix + path, "https://local.invalid");
    if (query) url.search = query.toString();
    if (matchRoute(path, route.method)?.name !== name || !validQuery(name, url)) throw new DynamicFailure("invalid_request");
    const wire = route.method === "GET" ? undefined : encode(name, body);
    const signal = AbortSignal.any([lifetime, AbortSignal.timeout(10000)]);
    const options = { credentials: "same-origin", cache: "no-store", redirect: "error", signal } as const;
    const perform = async () => {
      signal.throwIfAborted();
      const headers = new Headers({ "x-session-generation": generation });
      if (wire) {
        const auth = await fetch("/api/auth/context", options);
        const value = await readJson(auth, signal, 4096);
        if (auth.status !== 200 || auth.redirected || !context(value)) throw new DynamicFailure();
        if (value.generation !== generation) throw new DynamicFailure("session_changed");
        headers.set("content-type", "application/json");
        headers.set("x-csrf-token", value.csrf);
      }
      const response = await fetch(url.pathname + url.search, { ...options, method: route.method, headers, body: wire });
      if (response.redirected) throw new DynamicFailure();
      if (response.status === 200 && typeof route.output === "string") {
        const file = await attachment(response, signal, route.output, ids[0], body, "browser");
        if (expectedHash !== undefined && expectedHash !== file.sha256) throw new DynamicFailure();
        return { blob: new Blob([file.data], { type: file.type }), filename: file.filename, sha256: file.sha256,
          ...(file.receipt ? { receipt: file.receipt } : {}) } as DynamicResult<K>;
      }
      const result = await readJson(response, signal);
      if (!response.ok) throw new DynamicFailure(errorCode(result, response.status));
      if (!await validResult(name, url, body, response.status, result)) throw new DynamicFailure();
      signal.throwIfAborted();
      return result as DynamicResult<K>;
    };
    try {
      if (!wire) return await scheduledRequest(signal, perform);
      if (!navigator.locks) throw new DynamicFailure();
      return await navigator.locks.request("lovora-app-session", { mode: "exclusive", signal }, () => scheduledRequest(signal, perform));
    } catch (error) {
      if (error instanceof DynamicFailure) throw error;
      throw new DynamicFailure();
    }
  }
  return {
    productTypes: (cursor, limit) => request("productTypes", [], undefined, page(undefined, cursor, limit)),
    productTypePolicy: (cursor, limit) => request("productTypePolicy", [], undefined, page(undefined, cursor, limit)),
    putProductType: (id, body) => request("putProductType", [id], body),
    designCatalogs: query => request("designCatalogs", [], undefined, designQuery(query)),
    importDesigns: body => request("importDesigns", [], body),
    designs: (id, query) => request("designs", [id], undefined, designQuery(query)),
    designAssets: query => request("designAssets", [], undefined, designQuery(query)),
    putDesignCatalog: (id, body) => request("putDesignCatalog", [id], body),
    putDesign: (id, child, body) => request("putDesign", [id, child], body),
    directory: (shopId, cursor, limit, view) => request("directory", [], undefined, page(shopId, cursor, limit, view)),
    version: (id: string) => request("version", [id]),
    putSupplier: (id: string, body: Input<"putSupplier">) => request("putSupplier", [id], body),
    putAssignment: (id: string, shopId: string, body: Input<"putAssignment">) => request("putAssignment", [id, shopId], body),
    putTemplate: (supplierId: string, id: string, body: Input<"putTemplate">) => request("putTemplate", [supplierId, id], body),
    saveVersion: (supplierId, templateId, body) => request("saveVersion", [supplierId, templateId], body),
    downloadExample: body => request("downloadExample", [], body),
    saveDraft: (templateId: string, body: Input<"saveDraft">) => request("saveDraft", [templateId], body),
    testDraft: (id: string, body: Input<"testDraft">) => request("testDraft", [id], body),
    publishDraft: (id: string, body: Input<"publishDraft">) => request("publishDraft", [id], body),
    createRun: (body: Input<"createRun">) => request("createRun", [], body),
    run: (id: string) => request("run", [id]),
    updateRun: (id: string, body: Input<"updateRun">) => request("updateRun", [id], body),
    previewRun: (id: string, body: Input<"previewRun">) => request("previewRun", [id], body),
    preflight: (body: WithoutKey<Input<"submit">>) => { encode("submit", { ...body, operationId: "00000000-0000-4000-8000-000000000000" }); },
    issueKey: (shopId: string) => request("issueKey", [], { shopId }),
    submit: (body: Input<"submit">) => request("submit", [], body),
    operation: (id: string) => request("operation", [id]),
    operations: (shopId: string, cursor?: string, limit?: number) => request("operations", [], undefined, page(shopId, cursor, limit)),
    closeUnseen: (id: string, shopId: string) => request("closeUnseen", [id], { shopId }),
    closeGroup: (id: string, groupId: string) => request("closeGroup", [id, groupId], { expectedState: "pending" }),
    outputs: (shopId: string, cursor?: string, limit?: number) => request("outputs", [], undefined, page(shopId, cursor, limit)),
    output: (id: string) => request("output", [id]),
    file: (id: string, expectedSha256?: string) => request("file", [id], undefined, undefined, expectedSha256),
  };
}
