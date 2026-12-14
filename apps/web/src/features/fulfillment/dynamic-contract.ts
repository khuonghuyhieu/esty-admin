import { cursor, setup } from "./dynamic-setup.ts";
import { groupId, orders, run, submission } from "./dynamic-orders.ts";
import { decimal, object, text, uuid, type Value } from "./dynamic-shape.ts";
import { DynamicFailure, sha256 } from "./dynamic-transport.ts";

export const endpoints = { ...setup, ...orders };
export type Name = keyof typeof endpoints;
export type Input<K extends Name> = (typeof endpoints)[K] extends { input: infer G } ? Value<G> : never;
const routes = Object.entries(endpoints).map(([key, route]) => ({ name: key as Name, ...route, parts: route.path.split("/") }));
const params: Record<string, typeof uuid> = { ":id": uuid, ":template": uuid, ":shop": decimal, ":group": groupId };
export function matchRoute(path: string, method: string) {
  const parts = path.split("/");
  const candidates = routes.filter(route => route.parts.length === parts.length && route.parts.every((part, i) => part.startsWith(":") || part === parts[i]));
  if (!candidates.length) return;
  if (!candidates[0].parts.every((part, i) => !part.startsWith(":") || params[part](parts[i]))) throw new DynamicFailure("invalid_request");
  return { name: candidates.find(route => route.method === method)?.name, allow: candidates.map(route => route.method).join(", ") };
}
export function validQuery(name: Name, url: URL) {
  if (!["directory", "operations", "outputs"].includes(name)) return !url.search;
  const q = url.searchParams, limit = q.get("limit"), after = q.get("cursor");
  return url.search.length <= 1024 && [...q.keys()].every(k => (["shopId", "cursor", "limit"].includes(k)
    || (name === "directory" && k === "view" && q.get(k) === "management")) && q.getAll(k).length === 1)
    && decimal(q.get("shopId")) && (!limit ? limit === null : /^[1-9]\d{0,2}$/.test(limit) && Number(limit) <= (name === "directory" ? 50 : 100))
    && (after === null || (name === "directory" ? cursor(after) : uuid(after)));
}
const statuses: Record<string, number> = { invalid_request: 400, unauthenticated: 401, forbidden: 403, not_found: 404,
  revision_conflict: 409, stale_preview: 409, already_exported: 409, code_taken: 409, connection_changed: 409,
  too_large: 413, invalid_export: 422, unsafe_template: 422, template_required: 422, upstream_unavailable: 503,
  dependency_unavailable: 503, outcome_unknown: 503, reconnect_required: 409, upstream_rate_limited: 429 };
const error = object({ requestId: uuid, code: text(64) });
export function errorCode(value: unknown, status: number, browser = false) {
  if (!error(value)) return;
  const code = value.code;
  if (statuses[code] === status || (code === "invalid_export" && status === 400)
    || (browser && ((code === "session_changed" && status === 409) || (code === "csrf_denied" && status === 403)))) return code;
}

// Success requires a valid shape AND the same resource, ordered groups and continuation state.
export async function validResult(name: Name, url: URL, body: unknown, status: number, value: unknown) {
  const { output } = endpoints[name];
  if (typeof output !== "function" || !output(value) || (status !== 200 && status !== 202)) return false;
  const [, id,, child] = url.pathname.split("/fulfillment/")[1].split("/");
  const limit = Number(url.searchParams.get("limit") ?? 20);
  if (name === "submit") return submission(body) && orders.submit.output(value) && value.operationId === body.operationId
    && value.groups.length === body.groups.length && value.groups.every((g, i) => g.groupId === body.groups[i].groupId)
    && (status === 202) === value.groups.some(g => g.state === "pending");
  if (status === 202) return name === "previewRun" && "remaining" in value;
  if ("remaining" in value) return false;
  if ("suppliers" in value) {
    const management = url.searchParams.get("view") === "management";
    return value.suppliers.length <= limit && value.suppliers.every(s => (management || s.active)
      && s.templates.every(t => management ? Object.hasOwn(t, "draftRevision") : !Object.hasOwn(t, "draftRevision") && t.active && t.currentVersionId && t.format));
  }
  if ("items" in value) return value.items.length <= limit && (value.nextCursor === null || value.nextCursor === value.items.map(i => "id" in i ? i.id : i.operationId).at(-1));
  if ("runId" in value && run(value)) {
    if (id && value.runId !== id) return false;
    if (orders.createRun.input(body) && (value.shopId !== body.shopId || value.connectionRevision !== body.expectedConnectionRevision)) return false;
    if (orders.updateRun.input(body) || orders.createRun.input(body)) {
      if (value.selection.length !== body.selection.length || !value.selection.every((s, i) => s.transactionId === body.selection[i].transactionId && s.receiptId === body.selection[i].receiptId)) return false;
    }
    if ((orders.updateRun.input(body) || orders.previewRun.input(body)) && value.revision !== body.expectedRevision + 1) return false;
    if (name === "previewRun" && !value.groups.length) return false;
    for (const group of value.groups) {
      if (!("grid" in group)) { if (name === "previewRun") return false; continue; }
      if (group.grid.length !== group.transactionIds.length || group.grid.some(row => row.length !== group.headers.length)
        || await sha256(new TextEncoder().encode(JSON.stringify([group.headers, group.grid]))) !== group.gridDigest) return false;
    }
    return true;
  }
  if ("operationId" in value) {
    if (id && value.operationId !== id) return false;
    if (name === "closeGroup") return orders.closeGroup.output(value) && value.groups.some(g => g.groupId === child && g.state !== "pending");
    return name !== "closeUnseen" || !("state" in value) || value.state === "closed";
  }
  if ("output" in value) return value.output.id === id;
  if ("definition" in value) return value.versionId === id;
  if ("supplierId" in value) return value.supplierId === id && ("shopId" in value ? value.shopId === child : value.id === child);
  if ("id" in value) return value.id === id;
  return true;
}
