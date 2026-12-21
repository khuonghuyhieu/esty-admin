import { isAppError } from "../app-session/model.ts";
import { cursor, setup } from "./dynamic-setup.ts";
import { groupId, orders, run, submission } from "./dynamic-orders.ts";
import { decimal, object, text, uuid, type Value } from "./dynamic-shape.ts";
import { DynamicFailure, sha256 } from "./dynamic-transport.ts";
import { workspace, workspaceQuery, workspaceResult } from "./dynamic-workspace.ts";

export const endpoints = { ...setup, ...orders, ...workspace };
export type Name = keyof typeof endpoints;
export type Input<K extends Name> = (typeof endpoints)[K] extends { input: infer G } ? Value<G> : never;
const routes = Object.entries(endpoints).map(([key, route]) => ({ name: key as Name, ...route, parts: route.path.split("/") }));
const params: Record<string, typeof uuid> = { ":id": uuid, ":template": uuid, ":shop": decimal, ":group": groupId };
export function matchRoute(path: string, method: string) {
  const parts = path.split("/");
  const literal = path === workspace.productTypePolicy.path || path === workspace.importDesigns.path;
  const candidates = routes.filter(route => route.parts.length === parts.length && route.parts.every((part, i) =>
    part === parts[i] || (part.startsWith(":") && !literal)));
  if (!candidates.length) return;
  if (!candidates[0].parts.every((part, i) => !part.startsWith(":") || params[part](parts[i]))) throw new DynamicFailure("invalid_request");
  return { name: candidates.find(route => route.method === method)?.name, allow: candidates.map(route => route.method).join(", ") };
}
export function validQuery(name: Name, url: URL) {
  if (Object.hasOwn(workspace, name)) return workspaceQuery(name as keyof typeof workspace, url);
  if (!["directory", "operations", "outputs"].includes(name)) return !url.search;
  const q = url.searchParams, limit = q.get("limit"), after = q.get("cursor");
  return url.search.length <= 1024 && [...q.keys()].every(k => (["shopId", "cursor", "limit"].includes(k)
    || (name === "directory" && k === "view" && q.get(k) === "management")) && q.getAll(k).length === 1)
    && (q.has("shopId") ? decimal(q.get("shopId")) : name === "directory" && q.get("view") === "management")
    && (!limit ? limit === null : /^[1-9]\d{0,2}$/.test(limit) && Number(limit) <= (name === "directory" ? 50 : 100))
    && (after === null || (name === "directory" ? cursor(after) : uuid(after)));
}
const localError = object({ requestId: uuid, code: text(64) });
export function errorCode(value: unknown, status: number) {
  if (isAppError(value, status)) return value.code;
  if (localError(value) && ((value.code === "session_changed" && status === 409)
    || (value.code === "csrf_denied" && status === 403))) return value.code;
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
  if ("catalogsCreated" in value || ("items" in value && "revision" in value) || ("id" in value && ("enabled" in value && "key" in value || "archived" in value)))
    return workspaceResult(name, url, body, value, id, child);
  if ("suppliers" in value) {
    const management = url.searchParams.get("view") === "management";
    if (value.nextCursor !== null && (!value.suppliers.length || value.nextCursor === url.searchParams.get("cursor"))) return false;
    return value.suppliers.length <= limit && new Set(value.suppliers.map(s => s.id)).size === value.suppliers.length
      && value.suppliers.every(s => (management || s.active) && s.templates.every(t =>
        (t.currentVersionId === null) === (t.format === null) && (management ? Object.hasOwn(t, "draftRevision")
          : !Object.hasOwn(t, "draftRevision") && t.active && t.currentVersionId !== null)));
  }
  if ("items" in value) {
    const ids = value.items.map(i => "id" in i ? i.id : i.operationId);
    const after = url.searchParams.get("cursor");
    return ids.length <= limit && new Set(ids).size === ids.length && (!after || !ids.includes(after))
      && (value.nextCursor === null || value.nextCursor === ids.at(-1));
  }
  if ("runId" in value && run(value)) {
    if (id && value.runId !== id) return false;
    if (orders.createRun.input(body) && (value.shopId !== body.shopId || value.connectionRevision !== body.expectedConnectionRevision
      || value.revision !== 1 || value.groups.length || value.issues.length)) return false;
    if (orders.updateRun.input(body) && (value.issues.length || value.groups.length !== body.groups.length || value.groups.some((group, i) => {
      const sent = body.groups[i];
      return "grid" in group || group.groupId !== sent.groupId || group.supplierId !== sent.supplierId || group.versionId !== sent.versionId
        || group.transactionIds.length !== sent.transactionIds.length || group.transactionIds.some((tx, j) => tx !== sent.transactionIds[j])
        || group.edits.length !== sent.edits.length || group.edits.some((edit, j) => edit.position !== sent.edits[j].position
          || edit.transactionId !== sent.edits[j].transactionId || edit.value !== sent.edits[j].value);
    }))) return false;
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
  if (name === "putSupplier" || name === "putAssignment" || name === "putTemplate" || name === "saveDraft" || name === "saveVersion") {
    if (!body || typeof body !== "object" || !("expectedRevision" in body) || typeof body.expectedRevision !== "number"
      || !("revision" in value) || value.revision !== body.expectedRevision + 1) return false;
    if (name === "saveVersion" && "baseVersionId" in body && "versionId" in value && body.baseVersionId === value.versionId) return false;
  }
  if ("supplierId" in value) return value.supplierId === id && ("shopId" in value ? value.shopId === child : value.id === child);
  if ("id" in value) return value.id === id;
  return true;
}
