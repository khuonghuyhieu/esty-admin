import { randomUUID } from "node:crypto";
import { readSessionConfig } from "../app-session/config.ts";
import { readAuthCookies } from "../app-session/cookies.ts";
import { requireCsrf, requireGeneration, requireSameOrigin } from "../app-session/csrf.ts";
import { SessionFailure } from "../app-session/errors.ts";
import { isAppError } from "../app-session/model.ts";
import { boundedJson, type Fetcher } from "../app-session/transport.ts";
import { fulfillmentId, isFulfillment, type FulfillmentSchema } from "./contract.ts";
import { pickerResponse } from "./picker-response.ts";
import { purchasedField } from "./model.ts";
import { endpoints, matchRoute, validQuery, validResult } from "./dynamic-contract.ts";
import { attachment, csv, DynamicFailure, readJson, requestLimit, serialize, xlsx } from "./dynamic-transport.ts";

type Operation = { input?: FulfillmentSchema; output: FulfillmentSchema | "file" };
// Intentionally fixed: new canonical endpoints do not automatically become BFF operations.
const routes: Record<string, Partial<Record<string, Operation>>> = {
  "suppliers/bp/layout": { GET: { output: "FulfillmentBpLayout" } },
  "suppliers/bp/assignment": { GET: { output: "FulfillmentAssignment" }, PUT: { input: "FulfillmentAssignmentUpdate", output: "FulfillmentAssignment" } },
  "suppliers/bp/mappings": { GET: { output: "FulfillmentMappings" }, PUT: { input: "FulfillmentMappingsUpdate", output: "FulfillmentMappings" } },
  "suppliers/bp/artwork": { GET: { output: "FulfillmentArtwork" }, PUT: { input: "FulfillmentArtworkUpdate", output: "FulfillmentArtwork" } },
  "suppliers/bp/mappings/preview": { POST: { input: "FulfillmentMappingPreviewRequest", output: "FulfillmentMappingPreview" } },
  "suppliers/bp/catalog": { GET: { output: "FulfillmentCatalog" } },
  "suppliers/bp/catalog-imports": { POST: { input: "FulfillmentCatalogImportRequest", output: "FulfillmentCatalogImport" } },
  "suppliers/bp/catalog-imports/:id/apply": { POST: { input: "FulfillmentRevisionRequest", output: "FulfillmentCatalog" } },
  "etsy/orders": { GET: { output: "FulfillmentOrders" } },
  drafts: { POST: { input: "FulfillmentDraftCreate", output: "FulfillmentDraft" } },
  "drafts/:id": { GET: { output: "FulfillmentDraft" }, PATCH: { input: "FulfillmentDraftUpdate", output: "FulfillmentDraft" } },
  "drafts/:id/preview": { POST: { input: "FulfillmentRevisionRequest", output: "FulfillmentDraft" } },
  "drafts/:id/export": { POST: { input: "FulfillmentExportRequest", output: "FulfillmentExportResult" } },
  "file-exports": { POST: { input: "FulfillmentFileExportRequest", output: "FulfillmentBatch" } },
  batches: { GET: { output: "FulfillmentBatchList" } },
  "batches/:id": { GET: { output: "FulfillmentBatchDetail" } },
  "batches/:id/file": { GET: { output: "file" } },
};
const maximumResponse = 2 * 1024 * 1024;

function queryFor(route: string, url: URL): string {
  const query = url.searchParams, keys = [...query.keys()];
  const allowed = route === "etsy/orders" ? ["shopId", "expectedConnectionRevision", "limit", "offset", "maxCreated", "include", "sort"]
    : route === "batches" ? ["limit", "cursor"] : route === "suppliers/bp/catalog" ? ["limit", "offset"] : [];
  if (url.search.length > 1024 || /%(?![a-f0-9]{2})/i.test(url.search) || new Set(keys).size !== keys.length || keys.some(key => !allowed.includes(key))) throw new SessionFailure(400, "invalid_request");
  if (route === "etsy/orders" && (!query.has("shopId") || !query.has("expectedConnectionRevision"))) throw new SessionFailure(400, "invalid_request");
  for (const [key, value] of query) {
    const valid = key === "cursor" ? fulfillmentId(value)
      : key === "include" ? value === "picker_details"
      : key === "sort" ? value === "newest"
      : key === "shopId" || key === "maxCreated" ? isFulfillment(value, "EtsyPositiveInt64")
      : key === "offset" && route === "etsy/orders" ? isFulfillment(value, "EtsyNonnegativeInt64")
      : /^(0|[1-9]\d{0,9})$/.test(value) && Number(value) >= (key === "limit" ? 1 : 0)
        && Number(value) <= (key === "limit" ? route === "etsy/orders" ? 5 : route === "batches" ? 50 : 100 : key === "offset" ? 2000 : 2147483646);
    if (!valid) throw new SessionFailure(400, "invalid_request");
  }
  return query.size ? `?${query}` : "";
}

function csvResponse(upstream: Response, id: string, headers: Headers, signal: AbortSignal): Response {
  const fail = () => new SessionFailure(503, "upstream_unavailable");
  const length = upstream.headers.get("content-length");
  if (!/^text\/csv(?:;\s*charset=utf-8)?$/i.test(upstream.headers.get("content-type") ?? "")
    || upstream.headers.get("content-disposition") !== `attachment; filename="burgerprints-${id}.csv"`
    || (length !== null && (!/^\d+$/.test(length) || Number(length) > maximumResponse)) || !upstream.body) {
    void upstream.body?.cancel().catch(() => {}); throw fail();
  }
  headers.set("content-type", "text/csv; charset=utf-8");
  headers.set("content-disposition", `attachment; filename="burgerprints-${id}.csv"`);
  const reader = upstream.body.getReader();
  let size = 0;
  let abort: () => void;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      abort = () => { void reader.cancel().catch(() => {}); controller.error(fail()); };
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    },
    async pull(controller) {
      try {
        signal.throwIfAborted();
        const next = await reader.read();
        signal.throwIfAborted();
        if (next.done) { signal.removeEventListener("abort", abort); reader.releaseLock(); controller.close(); return; }
        size += next.value.byteLength;
        if (size > maximumResponse) throw fail();
        controller.enqueue(next.value);
      } catch {
        signal.removeEventListener("abort", abort);
        void reader.cancel().catch(() => {});
        controller.error(fail());
      }
    },
    async cancel() { signal.removeEventListener("abort", abort); await reader.cancel().catch(() => {}); },
  });
  return new Response(stream, { headers });
}

export async function handleFulfillmentRequest(request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env, transport: Fetcher = fetch): Promise<Response> {
  const requestId = randomUUID();
  const headers = new Headers({ "cache-control": "private, no-store", pragma: "no-cache", vary: "Cookie", "x-request-id": requestId,
    "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" });
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8000)]);
  try {
    const url = new URL(request.url), prefix = "/api/app/fulfillment/";
    if (!url.pathname.startsWith(prefix) || url.hash) throw new SessionFailure(404, "not_found");
    const path = url.pathname.slice(prefix.length);
    if (!/^[a-z0-9/-]{1,160}$/.test(path)) throw new SessionFailure(400, "invalid_request");
    const parts = path.split("/");
    const index = parts[0] === "drafts" || parts[0] === "batches" ? 1 : parts.slice(0, 3).join("/") === "suppliers/bp/catalog-imports" ? 3 : -1;
    const id = index >= 0 ? parts[index] : undefined;
    if (id !== undefined) { if (!fulfillmentId(id)) throw new SessionFailure(400, "invalid_request"); parts[index] = ":id"; }
    const route = parts.join("/");
    const matched = matchRoute(path, request.method);
    const name = matched?.name;
    const dynamic = name && endpoints[name];
    if (!matched && !Object.hasOwn(routes, route)) throw new SessionFailure(404, "not_found");
    const operation = !matched && Object.hasOwn(routes[route], request.method) ? routes[route][request.method] : undefined;
    if (!dynamic && !operation) { headers.set("allow", matched?.allow ?? Object.keys(routes[route]).join(", ")); throw new SessionFailure(405, "invalid_request"); }
    const config = readSessionConfig(environment);
    requireSameOrigin(request, config);
    const { context, session } = readAuthCookies(config, request.headers.get("cookie"));
    if (!context || !session) throw new SessionFailure(401, "unauthenticated");
    if (name && !validQuery(name, url)) throw new SessionFailure(400, "invalid_request");
    const query = name ? url.search : queryFor(route, url);
    let body: Record<string, unknown> | undefined;
    if (request.method === "GET") {
      requireGeneration(context, request.headers.get("x-session-generation"));
      if (request.body !== null || request.headers.has("transfer-encoding") || ![null, "0"].includes(request.headers.get("content-length"))) throw new SessionFailure(400, "invalid_request");
    } else {
      if (url.search) throw new SessionFailure(400, "invalid_request");
      requireCsrf(request, config, context);
      requireGeneration(context, request.headers.get("x-session-generation"));
      const input = dynamic ? await readJson(request, signal, requestLimit).catch(error => {
        if (error instanceof DynamicFailure && error.code === "too_large") throw new SessionFailure(413, "too_large");
        throw new SessionFailure(400, "invalid_request");
      }) : await boundedJson(request, route === "suppliers/bp/catalog-imports" ? maximumResponse : requestLimit, signal, true);
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new SessionFailure(400, "invalid_request");
      const { generation, ...payload } = input as Record<string, unknown>;
      requireGeneration(context, generation);
      if (dynamic ? !("input" in dynamic && dynamic.input(payload)) : !operation?.input || !isFulfillment(payload, operation.input)) throw new SessionFailure(400, "invalid_request");
      if ((route === "drafts" || route === "drafts/:id") && Object.hasOwn(payload, "importedFacts")) throw new SessionFailure(400, "invalid_request");
      if (route === "drafts/:id" && isFulfillment(payload, "FulfillmentDraftUpdate")
        && payload.edits?.some(edit => purchasedField(edit.field) && edit.value !== null)) throw new SessionFailure(400, "invalid_request");
      body = payload;
    }
    // Nest rechecks current Owner membership, workspace and shop on every operation.
    // Never forward browser bearer/cookies, arbitrary headers, URLs or a synthetic fallback.
    const upstream = await transport(`${config.apiOrigin}/v1/app/fulfillment/${path}${query}`, {
      method: request.method, cache: "no-store", redirect: "manual", credentials: "omit", signal,
      headers: { accept: operation?.output === "file" ? "text/csv" : typeof dynamic?.output === "string" ? `${csv}, ${xlsx}` : "application/json", authorization: `Bearer ${config.technicalKey}`,
        "x-app-access-token": session.accessToken, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: dynamic ? serialize(body) : JSON.stringify(body) } : {}),
    });
    if (name && dynamic) {
      if (upstream.redirected || (upstream.status >= 300 && upstream.status < 400)) {
        void upstream.body?.cancel().catch(() => {});
        throw new SessionFailure(503, "upstream_unavailable");
      }
      if (upstream.status === 200 && typeof dynamic.output === "string") {
        const file = await attachment(upstream, signal, name === "file" ? parts[1] : undefined);
        headers.set("content-disposition", `attachment; filename="${file.filename}"`);
        headers.set("cache-control", "private, no-store, no-transform");
        headers.set("content-type", file.type);
        headers.set("content-length", String(file.data.length));
        headers.set("x-fulfillment-length", String(file.data.length));
        headers.set("x-content-sha256", file.sha256);
        if (file.receipt) headers.set("x-test-receipt", file.receipt);
        return new Response(file.data, { headers });
      }
      const result = await readJson(upstream, signal);
      const status = upstream.status;
      if (isAppError(result, status)) throw new SessionFailure(status, result.code, result.requestId, result.retryAfterSeconds);
      if (!await validResult(name, url, body, status, result)) throw new SessionFailure(503, "upstream_unavailable");
      signal.throwIfAborted();
      const json = JSON.stringify(result);
      if (Buffer.byteLength(json) > maximumResponse) throw new SessionFailure(503, "upstream_unavailable");
      headers.set("content-type", "application/json");
      return new Response(json, { headers, status });
    }
    if (!operation) throw new SessionFailure(503, "upstream_unavailable");
    if (upstream.status === 200 && operation.output === "file") return csvResponse(upstream, id!, headers, signal);
    const result = await boundedJson(upstream, maximumResponse, signal);
    if (upstream.status === 200 && operation.output === "FulfillmentOrders") {
      const page = pickerResponse(result, url.searchParams);
      if (!page) throw new SessionFailure(503, "upstream_unavailable");
      if (page.connectionRevision !== Number(url.searchParams.get("expectedConnectionRevision"))) throw new SessionFailure(409, "connection_changed");
      return Response.json(page, { headers });
    }
    if (upstream.status === 200 && operation.output !== "file" && isFulfillment(result, operation.output)) {
      if (operation.output === "FulfillmentDraft" && (!isFulfillment(result, "FulfillmentDraft") || (id && result.id !== id) || (body?.shopId && result.shopId !== body.shopId))) throw new SessionFailure(503, "upstream_unavailable");
      if (operation.output === "FulfillmentBatchDetail" && (!isFulfillment(result, "FulfillmentBatchDetail") || result.batch.id !== id)) throw new SessionFailure(503, "upstream_unavailable");
      if (operation.output === "FulfillmentExportResult" && (!isFulfillment(result, "FulfillmentExportResult") || (result.state === "exported" && result.batch.draftId !== id))) throw new SessionFailure(503, "upstream_unavailable");
      if (operation.output === "FulfillmentBatch" && (!isFulfillment(result, "FulfillmentBatch") || !isFulfillment(body, "FulfillmentFileExportRequest")
        || result.shopId !== body.shopId || result.itemCount !== body.rows.length || result.orderCount !== new Set(body.rows.map(row => row.receiptId)).size)) throw new SessionFailure(503, "upstream_unavailable");
      return Response.json(result, { headers });
    }
    if (isAppError(result, upstream.status)) throw new SessionFailure(upstream.status, result.code, result.requestId, result.retryAfterSeconds);
    throw new SessionFailure(503, "upstream_unavailable");
  } catch (error) {
    const failure = error instanceof SessionFailure ? error : error instanceof DynamicFailure && error.code === "invalid_request"
      ? new SessionFailure(400, "invalid_request") : new SessionFailure(503, "upstream_unavailable");
    headers.set("x-request-id", failure.requestId ?? requestId);
    if (failure.retryAfterSeconds !== undefined) headers.set("retry-after", String(failure.retryAfterSeconds));
    return Response.json({ code: failure.code, requestId: failure.requestId ?? requestId,
      ...(failure.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: failure.retryAfterSeconds }) }, { status: failure.status, headers });
  }
}
