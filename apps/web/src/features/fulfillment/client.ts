import type { components } from "../../lib/api/generated";
import type { Batch, CatalogPreview, Configuration, Draft, Edit, ItemPage, Selection, Variant } from "./model";
import { batchView, draftView, mappingIssues, parseCatalog, previewRow } from "./adapter.ts";
import { scheduledRequest } from "./request-budget.ts";
import type { PickerResponse } from "./picker-response";
import { utcSaleDate } from "./picker-filter.ts";
import { csvColumns } from "./csv-columns.ts";
export { dynamicClient, DynamicFailure, type DynamicClient, type DynamicInput, type DynamicResult } from "./dynamic-client.ts";
type Schemas = components["schemas"];

export class FulfillmentFailure extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}
export function failureMessage(error: unknown): string {
  const code = error instanceof FulfillmentFailure ? error.code : "unavailable";
  const messages: Record<string, string> = {
    unavailable: "Fulfillment could not be completed. Try again or check your session. No supplier action was taken.",
    stale_preview: "Source information changed. Refresh the preview, review the values, then confirm again. Your saved edits are preserved.",
    connection_changed: "The Etsy connection changed. Check the connected shop and load items again.",
    revision_conflict: "This record changed. Reload the latest saved version before applying your changes.",
    already_exported: "An item already belongs to another export. Check export history for the original CSV or go back and deselect previously exported items.",
    export_rejected: "The server rejected the CSV values. Go back to review, check the item and shipping fields, then confirm again.",
    invalid_request: "Check the highlighted values before trying again.",
    invalid_export: "The file is not valid. Refresh the preview and correct the flagged fields.",
    duplicate_mapping: "Duplicate variant combination. Keep one BP SKU per combination.",
    duplicate_artwork: "Duplicate artwork code. Keep one front artwork URL per code.",
    catalog_conflict: "The catalog would leave a rule without a valid SKU. Keep all referenced SKUs or update the rules first.",
    catalog_invalid: "Check the CSV headers (sku, product, facility, color, size), quoting and five-column rows. Import 1–2,000 rows under 1 MB.",
    forbidden: "Current access could not be confirmed. Private fulfillment details are hidden. Check your session.",
    session_changed: "Your session changed. Reload this page before continuing.",
    outcome_unknown: "The export outcome is unconfirmed. Check export history or retry this exact confirmation; do not start another draft.",
    file_configuration_changed: "BP settings changed. Reload BP settings, review the local values and confirm again. Your corrections stay in this tab.",
  };
  return messages[code] ?? messages.unavailable;
}
export function accessDenied(error: unknown): boolean {
  return error instanceof FulfillmentFailure && ["forbidden", "unauthenticated", "session_changed", "csrf_denied"].includes(error.code);
}

export function fulfillmentClient(generation: string, lifetime: AbortSignal) {
  async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
    const signal = AbortSignal.any([lifetime, AbortSignal.timeout(10000)]);
    const perform = async () => {
      let csrf: string | undefined;
      if (method !== "GET") {
        const response = await fetch("/api/auth/context", { cache: "no-store", credentials: "same-origin", redirect: "error", signal });
        const context = await response.json();
        if (!response.ok || typeof context.csrf !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(context.csrf)) throw new FulfillmentFailure("unavailable");
        if (context.generation !== generation) throw new FulfillmentFailure("session_changed");
        csrf = context.csrf;
      }
      const response = await fetch(path.startsWith("/") ? path : `/api/app/fulfillment/${path}`, {
        method, signal, credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { "x-session-generation": generation, ...(csrf ? { "content-type": "application/json", "x-csrf-token": csrf } : {}) },
        ...(method !== "GET" ? { body: JSON.stringify({ ...body as object, generation }) } : {}),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new FulfillmentFailure(typeof error?.code === "string" ? error.code : "unavailable");
      }
      const result = path.endsWith("/file") ? await response.blob() : await response.json();
      signal.throwIfAborted();
      return result as T;
    };
    if (method === "GET") return scheduledRequest(signal, perform);
    if (!navigator.locks) throw new FulfillmentFailure("unavailable");
    return navigator.locks.request("lovora-app-session", { mode: "exclusive", signal }, () => scheduledRequest(signal, perform));
  }
  const readAssignment = (supplier: Schemas["FulfillmentAssignment"]["supplier"]) =>
    request<Schemas["FulfillmentAssignment"]>(`suppliers/${supplier}/assignment`);
  async function configuration(): Promise<Configuration> {
    const assignment = await readAssignment("bp");
    const connection = await request<Schemas["EtsyConnection"]>("/api/app/integrations/etsy");
    const active = assignment.enabled && !!assignment.shopId && connection.state === "active" && connection.shopId === assignment.shopId;
    const [mappings, artwork, catalog] = active ? await Promise.all([
      request<Schemas["FulfillmentMappings"]>("suppliers/bp/mappings"),
      request<Schemas["FulfillmentArtwork"]>("suppliers/bp/artwork"),
      request<Schemas["FulfillmentCatalog"]>("suppliers/bp/catalog"),
    ]) : [{ revision: assignment.revision, rules: [] }, { revision: assignment.revision, entries: [] }, { revision: assignment.revision, items: [], nextOffset: null }];
    if ([mappings.revision, artwork.revision, catalog.revision].some(revision => revision !== assignment.revision)) throw new FulfillmentFailure("revision_conflict");
    return { revision: assignment.revision, mappingRevision: mappings.revision, artworkRevision: artwork.revision,
      catalogRevision: catalog.revision, connectionRevision: connection.revision,
      shopId: assignment.shopId, enabled: assignment.enabled,
      shops: connection.state === "active" && connection.shopId ? [{ id: connection.shopId, name: `Etsy shop ${connection.shopId}` }] : [],
      rules: mappings.rules.map(rule => ({ ...rule, variants: rule.variants.map(pair => ({ option: pair.name, value: pair.value })) })),
      artwork: artwork.entries, catalog: catalog.items, catalogNextOffset: catalog.nextOffset };
  }
  return {
    configuration,
    columns: async () => csvColumns(await request<Schemas["FulfillmentBpLayout"]>("suppliers/bp/layout")),
    readDraft: (id: string) => request<Schemas["FulfillmentDraft"]>(`drafts/${encodeURIComponent(id)}`),
    readAssignment,
    catalogPage: (offset: number) => request<Schemas["FulfillmentCatalog"]>(`suppliers/bp/catalog?offset=${offset}&limit=100`),
    saveConfiguration: async (config: Configuration, section: "assignment" | "rules" | "artwork") => {
      if (section === "assignment") {
        if (!config.shopId) throw new FulfillmentFailure("invalid_request");
        await request<Schemas["FulfillmentAssignment"]>("suppliers/bp/assignment", "PUT", { shopId: config.shopId, enabled: config.enabled, expectedRevision: config.revision } satisfies Schemas["FulfillmentAssignmentUpdate"]);
      } else if (section === "rules") {
        await request<Schemas["FulfillmentMappings"]>("suppliers/bp/mappings", "PUT", {
          expectedRevision: config.mappingRevision, rules: config.rules.map(rule => ({ ...rule, variants: rule.variants.map(pair => ({ name: pair.option, value: pair.value })) })),
        } satisfies Schemas["FulfillmentMappingsUpdate"]);
      } else await request<Schemas["FulfillmentArtwork"]>("suppliers/bp/artwork", "PUT", { expectedRevision: config.artworkRevision, entries: config.artwork } satisfies Schemas["FulfillmentArtworkUpdate"]);
      return configuration();
    },
    previewMapping: async (variants: Variant[], etsySku: string) => {
      const result = await request<Schemas["FulfillmentMappingPreview"]>("suppliers/bp/mappings/preview", "POST", {
        variants: variants.map(pair => ({ name: pair.option, value: pair.value })), etsySku,
      } satisfies Schemas["FulfillmentMappingPreviewRequest"]);
      return { sku: result.sku, artworkUrl: result.artworkUrl, issues: mappingIssues(result.issues) };
    },
    previewCatalog: async (csv: string, expectedRevision: number): Promise<CatalogPreview> => {
      let rows: Schemas["FulfillmentCatalogRow"][];
      try { rows = parseCatalog(csv); } catch { throw new FulfillmentFailure("catalog_invalid"); }
      const result = await request<Schemas["FulfillmentCatalogImport"]>("suppliers/bp/catalog-imports", "POST", { rows, expectedRevision } satisfies Schemas["FulfillmentCatalogImportRequest"]);
      return { id: result.id, revision: result.revision, items: rows, affectedReferences: result.affectedSkus,
        issues: result.canApply ? [] : [result.duplicateSkus.length ? `Duplicate SKU keys: ${result.duplicateSkus.join(", ")}` : "The import removes referenced SKUs. Keep these SKUs or update the rules before applying."] };
    },
    applyCatalog: async (id: string, expectedRevision: number) => {
      await request<Schemas["FulfillmentCatalog"]>(`suppliers/bp/catalog-imports/${encodeURIComponent(id)}/apply`, "POST", { expectedRevision } satisfies Schemas["FulfillmentRevisionRequest"]);
      return configuration();
    },
    items: async (shopId: string, expectedConnectionRevision: number, cursor?: string, maxCreated?: string): Promise<ItemPage> => {
      const result = await request<PickerResponse>(`etsy/orders?${new URLSearchParams({
        shopId, expectedConnectionRevision: String(expectedConnectionRevision), limit: "5", include: "picker_details", sort: "newest", ...(cursor ? { offset: cursor } : {}), ...(maxCreated ? { maxCreated } : {}),
      })}`);
      if (result.shopId !== shopId || result.connectionRevision !== expectedConnectionRevision) throw new FulfillmentFailure("revision_conflict");
      return { nextCursor: result.nextOffset, maxCreated: result.maxCreated, connectionRevision: result.connectionRevision,
        items: result.orders.flatMap(order => {
          const saleDate = utcSaleDate(order.createdAt);
          return order.items.map(item => ({
            saleDate, receiptId: item.receiptId, transactionId: item.transactionId,
            title: item.title || "Untitled Etsy item", quantity: Number(item.quantity ?? 0), sku: item.sku ?? "",
            variants: item.variants.map(pair => ({ option: pair.name, value: pair.value })), priorExport: item.previousBatchId,
            variantsUnavailable: result.unavailableVariantItems.includes(item.transactionId),
            thumbnail: item.details?.thumbnail ?? null,
            deliveryLocality: [order.deliveryLocality?.city, order.deliveryLocality?.state, order.deliveryLocality?.country].filter(Boolean).join(", ") || null,
            shippingMethod: item.details?.shippingMethod ?? null, shippingUpgrade: item.details?.shippingUpgrade ?? null,
            status: `${order.status ?? "Unknown status"} · ${order.isPaid ? "Paid" : "Not paid"} · ${order.isShipped ? "Shipped" : "Not shipped"}`,
          }));
        }) };
    },
    createDraft: async (shopId: string, expectedConnectionRevision: number, selection: Selection[]) => draftView(await request<Schemas["FulfillmentDraft"]>("drafts", "POST", { shopId, expectedConnectionRevision, selection } satisfies Schemas["FulfillmentDraftCreate"])),
    patchDraft: async (draft: Draft, edits: Edit[], selection?: Selection[]) => {
      const mapped = edits.map(edit => {
        const row = draft.selection.find(row => edit.scope === "receipt" ? row.receiptId === edit.id : row.transactionId === edit.id);
        if (!row) throw new FulfillmentFailure("invalid_request");
        return { receiptId: row.receiptId, transactionId: edit.scope === "receipt" ? null : row.transactionId, field: edit.field, value: edit.value };
      });
      return draftView(await request<Schemas["FulfillmentDraft"]>(`drafts/${encodeURIComponent(draft.id)}`, "PATCH", {
        expectedRevision: draft.revision, edits: mapped, ...(selection ? { selection } : {}),
      } satisfies Schemas["FulfillmentDraftUpdate"]));
    },
    preview: async (draft: Draft) => draftView(await request<Schemas["FulfillmentDraft"]>(`drafts/${encodeURIComponent(draft.id)}/preview`, "POST", { expectedRevision: draft.revision } satisfies Schemas["FulfillmentRevisionRequest"])),
    export: async (draft: Draft, idempotencyKey: string): Promise<{ state: "validating"; remainingReceiptIds: string[] } | { state: "exported"; batch: Batch }> => {
      const result = await request<Schemas["FulfillmentExportResult"]>(`drafts/${encodeURIComponent(draft.id)}/export`, "POST", { expectedRevision: draft.revision, idempotencyKey } satisfies Schemas["FulfillmentExportRequest"]);
      return result.state === "exported" ? { state: "exported", batch: batchView(result.batch) } : result;
    },
    exportFile: async (payload: Schemas["FulfillmentFileExportRequest"]): Promise<Batch> => batchView(await request<Schemas["FulfillmentBatch"]>("file-exports", "POST", payload)),
    batches: async (cursor?: string) => {
      const result = await request<Schemas["FulfillmentBatchList"]>(`batches${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
      return { items: result.items.map(batchView), nextCursor: result.nextCursor };
    },
    batch: async (id: string) => {
      const result = await request<Schemas["FulfillmentBatchDetail"]>(`batches/${encodeURIComponent(id)}`);
      return { ...batchView(result.batch), rows: result.rows.map(previewRow) };
    },
    file: (id: string) => request<Blob>(`batches/${encodeURIComponent(id)}/file`),
  };
}
export function saveFile(file: Blob, batchId: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url; link.download = `burgerprints-${batchId.replace(/[^a-zA-Z0-9-]/g, "")}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
