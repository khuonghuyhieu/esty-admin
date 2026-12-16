import { createHash } from "node:crypto";
import type { components } from "../../src/lib/api/generated";
import { fields } from "../../src/features/fulfillment/model.ts";
import type { PickerResponse } from "../../src/features/fulfillment/picker-response.ts";

type S = components["schemas"];
export const csvHeader = "Name,Email,Lineitem quantity,Lineitem name,Lineitem sku,Reference Sku,Shipping Name,Shipping Address1,Shipping Address2,Shipping City,Shipping Zip,Shipping Province,Shipping Country,Shipping Phone,Design front url,Design back url,Mockup front url,Mockup back url,Design left sleeve,Design right sleeve,Design front oversize,Design back oversize,Design neck,Design pouch pocket,Design hood,Design left hem,Design right hem,Design Yoke,Mockup left sleeve,Mockup right sleeve,Mockup front oversize,Mockup back oversize,Mockup neck,Mockup pouch pocket,Mockup hood,Mockup Left Hem,Mockup Right Hem,Mockup Yoke,Unit Amount,Currency,Shipping method,IOSS Number,Store name,Shipping label file,Reference item id,Production Service,Additional Services,Design Left Front Leg,Design Left Back Leg,Design Right Front Leg,Design Right Back Leg,Mockup Front Legs,Mockup Back Legs,Design Visor,Design Left Side,Design Right Side,Mockup Visor,Mockup Left Side,Mockup Right Side,Design Front Layer,Design Background Layer,Mockup Front Layer,Mockup Background Layer";
export const layout = {
  supplier: "bp", version: 1, format: "csv", headers: csvHeader.split(","),
  positions: { A: 1, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 10, K: 11, L: 12, M: 13, O: 15, Q: 17, AO: 41, AS: 45 },
};
// Frozen #60 records, already escaped. Do not derive these from preview cells or field positions.
const apiTail = 'SYNTH-NATURAL-M,Tee-Studio_01-BP,Synthetic Recipient,"12 Test Lane, Unit 02",,Sampleville,00123,CA,US,,https://assets.example.test/artwork-01.png,,https://assets.example.test/purchased-mockup.jpg';
export const apiGolden = Buffer.from([
  csvHeader,
  `9007199254741000,,1,Synthetic studio tee 1,${apiTail}${",".repeat(24)}standard,,,,9107199254741000${",".repeat(18)}`,
  `9007199254741000,,2,Synthetic sibling tote,${apiTail}${",".repeat(24)}standard,,,,9107199254741001${",".repeat(18)}`,
  "",
].join("\r\n"));

const fileTail = 'SYNTH-NATURAL-M,Tank-Studio_01-BP,Synthetic Recipient,"12 Example Lane, Unit 02",,Example City,01234,MA,US,,https://assets.example.test/artwork-01.png,,https://assets.example.test/file-only.png';
export const fileGolden = Buffer.from([
  csvHeader,
  `8100000001,,1,"Final file title, ""${"LongText".repeat(80)}""",${fileTail}${",".repeat(24)}standard,,,,9100000001${",".repeat(18)}`,
  `8100000001,,1,Synthetic pepper tank,${fileTail}${",".repeat(24)}standard,,,,9100000002${",".repeat(18)}`,
  `8100000002,,1,Synthetic pepper tank,${fileTail}${",".repeat(24)}express,,,,9100000003${",".repeat(18)}`,
  "",
].join("\r\n"));

const positions = [0, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 14, 16, 40, 44];
const id = (n: number) => `12121212-0000-4000-8000-${String(n).padStart(12, "0")}`;
const variants: S["FulfillmentVariant"][] = [{ name: "Color", value: "Natural" }, { name: "Size", value: "M" }];
const canonical = (values: S["FulfillmentVariant"][]) => JSON.stringify(values.map(pair => [pair.name.toLowerCase().trim(), pair.value.toLowerCase().trim()]).sort(([a], [b]) => a.localeCompare(b)));

// Every customer, URL, item and identifier below is invented for this test boundary.
// Nothing in src/ imports this module or selects fixture data at runtime.
export const orderTemplate = {
  language: 1, format: "csv", headerRow: 1, dataStart: 2, dataEnd: 21, excludeRows: [], omissions: [], lookups: {},
  columns: [
    { position: 1, label: "Order", map: { op: "source", field: "receiptId" }, editable: false },
    { position: 2, label: "SKU", map: { op: "source", field: "sku" }, editable: true },
    { position: 3, label: "Qty", map: { op: "source", field: "quantity" }, editable: false },
    { position: 4, label: "Postal code", map: { op: "source", field: "postalCode" }, editable: true, required: true },
    { position: 5, label: "Recipient", map: { op: "source", field: "recipient" }, editable: true },
    { position: 6, label: "Photo", map: { op: "source", field: "mockupFront" }, editable: true },
    { position: 7, label: "Note", map: { op: "empty" }, editable: false },
  ],
} satisfies S["FulfillmentDefinition"];

export class FulfillmentFixture {
  assignment: S["FulfillmentAssignment"] = { supplier: "bp", shopId: "12001", enabled: true, revision: 1 };
  mappings: S["FulfillmentMappings"] = { revision: 1, rules: [{ variants, sku: "SYNTH-NATURAL-M" }] };
  artwork: S["FulfillmentArtwork"] = { revision: 1, entries: [{ code: "01", url: "https://assets.example.test/artwork-01.png" }] };
  catalog: S["FulfillmentCatalog"] = { revision: 1, items: ["SYNTH-NATURAL-M", "SYNTH-UPDATED-M"].map(sku => ({ sku, product: "Synthetic cotton tee", facility: "Fixture facility", color: "Natural", size: "M" })), nextOffset: null };
  orders: S["FulfillmentPickerOrder"][] = Array.from({ length: 7 }, (_, i) => ({ receiptId: String(BigInt("9007199254741000") + BigInt(i)), status: i === 2 ? "cancelled" : "open", isPaid: i % 2 === 0, isShipped: i === 1,
    createdAt: String(1709251200 - i * 86400),
    items: Array.from({ length: i === 0 ? 2 : 1 }, (_, j) => ({ receiptId: String(BigInt("9007199254741000") + BigInt(i)), transactionId: String(BigInt("9107199254741000") + BigInt(i * 10 + j)),
      title: j === 1 ? "Synthetic sibling tote" : `Synthetic studio tee ${i + 1}`, sku: i === 2 ? "NO-SUFFIX" : "Tee-Studio_01-BP", quantity: j === 1 ? "2" : "1", variants, previousBatchId: i === 6 ? id(500) : null })) }));
  published = true;
  additionalTemplates: { id: string; name: string; versionId: string; revision: number; definition: S["FulfillmentDefinition"] }[] = [];
  packingSupplier = false;
  private runs = new Map<string, { view: S["FulfillmentRun"]; remaining: number }>();
  drafts = new Map<string, S["FulfillmentDraft"]>();
  batches = new Map<string, { detail: S["FulfillmentBatchDetail"]; csv: string }>();
  imports = new Map<string, S["FulfillmentCatalogImportRequest"]>();
  exportCalls: { expectedRevision: number; idempotencyKey: string }[] = [];
  validation = new Map<string, string[]>();
  confirmations = new Map<string, S["FulfillmentBatch"]>();
  deny = false;
  staleOnce = false;
  failPreviewOnce = false;
  constructor() {
    const row = this.row(this.orders[3].items[0], []);
    const batch: S["FulfillmentBatch"] = { id: id(400), draftId: id(300), shopId: "12001", supplier: "bp", exportedAt: "2026-12-08T10:00:00.000Z", orderCount: 1, itemCount: 1, csvSha256: "a".repeat(64) };
    this.batches.set(batch.id, { detail: { batch, rows: [row] }, csv: this.csv([row]) });
  }
  seedHistory() {
    const template = this.orders[3].items[0];
    for (const [index, itemCount] of [2, 5, 1, 4, 2, 1, 3, 1].entries()) {
      const rows = Array.from({ length: itemCount }, (_, i) => this.row({ ...template,
        receiptId: String(80000 + index * 10 + Math.floor(i / 2)), transactionId: String(81000 + index * 10 + i) }, []));
      const batch: S["FulfillmentBatch"] = {
        id: id(410 + index), draftId: id(310 + index), shopId: index === 6 ? "9223372036854775807" : "12001",
        supplier: "bp", exportedAt: `2026-12-09T${10 + index}:30:00.000Z`, orderCount: new Set(rows.map(row => row.receiptId)).size,
        itemCount, csvSha256: "a".repeat(64),
      };
      this.batches.set(batch.id, { detail: { batch, rows }, csv: this.csv(rows) });
    }
  }
  csv(rows: S["FulfillmentPreviewRow"][]): string {
    const quote = (value: string) => /[",\r\n]/u.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
    return [csvHeader, ...rows.map(row => {
      const values = Array<string>(63).fill("");
      fields.forEach((field, index) => { values[positions[index]] = row.cells[field.key].value; });
      return values.map(quote).join(",");
    })].join("\r\n") + "\r\n";
  }
  row(item: S["FulfillmentPickerItem"], edits: S["FulfillmentEdit"][]): S["FulfillmentPreviewRow"] {
    const rule = this.mappings.rules.find(rule => canonical(rule.variants) === canonical(item.variants));
    const code = /_([A-Za-z0-9_]+)-BP$/.exec(item.sku ?? "")?.[1];
    const artwork = this.artwork.entries.find(entry => entry.code === code);
    const values = { A: item.receiptId, C: item.quantity ?? "", D: item.title ?? "", E: rule?.sku ?? "", F: item.sku ?? "", G: "Synthetic Recipient", H: "12 Test Lane", J: "Sampleville", K: item.receiptId === this.orders[0].receiptId ? "" : "00123", L: "CA", M: "US", O: artwork?.url ?? "", Q: "https://assets.example.test/purchased-mockup.jpg", AO: "standard", AS: item.transactionId };
    const row: S["FulfillmentPreviewRow"] = { receiptId: item.receiptId, transactionId: item.transactionId, additionalAddress: item.receiptId === this.orders[0].receiptId ? "Unit 02" : "", issues: [], cells: {} as S["FulfillmentPreviewRow"]["cells"] };
    for (const field of fields) {
      const edit = edits.find(edit => edit.receiptId === item.receiptId && edit.field === field.key && (field.shared ? edit.transactionId === null : edit.transactionId === item.transactionId));
      const purchased = ["A", "C", "AS"].includes(field.key);
      const value = purchased ? values[field.key] : edit?.value ?? values[field.key];
      if (purchased && edit?.value != null && edit.value !== value) row.issues.push({ field: field.key, code: "invalid_value" });
      row.cells[field.key] = { value, source: !purchased && edit?.value != null ? "manual" : field.key === "E" || field.key === "O" ? "configuration" : "etsy" };
      if (!value) row.issues.push({ field: field.key, code: field.key === "E" ? "missing_variant_rule" : field.key === "O" ? "missing_artwork" : "missing_etsy_shipping" });
      if (field.key === "H" && row.additionalAddress && !edit) row.issues.push({ field: "H", code: "additional_address" });
      if (field.key === "C" && !/^[1-9]\d*$/.test(value)) row.issues.push({ field: "C", code: "invalid_value" });
      if (field.key === "AO" && !["standard", "express"].includes(value)) row.issues.push({ field: "AO", code: "unknown_shipping_service" });
    }
    return row;
  }
  bumpRevision() {
    this.assignment.revision++;
    this.mappings.revision = this.assignment.revision;
    this.artwork.revision = this.assignment.revision;
    this.catalog.revision = this.assignment.revision;
  }
  async respond(url: string, method: string, input?: Record<string, unknown>): Promise<{ status: number; contentType: string; body: string }> {
    const parsed = new URL(url), path = parsed.pathname.replace("/api/app/fulfillment/", "");
    const ok = (value: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(value) });
    const error = (code: string, status = 409) => ({ status, contentType: "application/json", body: JSON.stringify({ code, requestId: id(999) }) });
    if (this.deny) return error("forbidden", 403);
    const body = input ?? {};
    if (method === "GET" && (path === "operations" || path === "outputs")) return ok({ items: [], nextCursor: null });
    if (parsed.pathname === "/api/app/integrations/etsy") return ok({ connectionId: id(1), state: "active", revision: 1, shopId: "12001", etsyUserId: "12002", verifiedAt: null, observedAt: null, attemptPhase: null, outcome: null } satisfies S["EtsyConnection"]);
    if (path === "directory" && method === "GET" && parsed.searchParams.get("view") === "management" && !parsed.searchParams.has("shopId")) {
      return ok({ suppliers: [{ id: id(5), code: "BP", name: "BurgerPrints", active: true, builtinBp: true, revision: 1,
        assignment: { enabled: false, revision: 0 }, templates: [{ id: id(6), name: "Default", active: true, revision: 1,
          currentVersionId: id(7), format: "csv", draftRevision: 0 }] }], nextCursor: null });
    }
    if (path === "directory" && parsed.searchParams.get("shopId") === "12001") return ok({
      suppliers: [{ id: id(5), code: "BP", name: "BurgerPrints", active: true, builtinBp: true, revision: 1,
        assignment: { enabled: this.assignment.enabled, revision: this.assignment.revision },
        templates: [
          ...(this.published ? [{ id: id(6), name: "Default", active: true, revision: 1, currentVersionId: id(7), format: "csv" }] : []),
          ...this.additionalTemplates.map(({ id, name, versionId, revision, definition }) => ({
            id, name, revision, active: true, currentVersionId: versionId, format: definition.format,
          })),
        ] }, ...(this.packingSupplier ? [{ id: id(8), code: "PACK", name: "Packing", active: true, builtinBp: false, revision: 1,
          assignment: { enabled: true, revision: 1 }, templates: [{ id: id(9), name: "Slip", active: true, revision: 1,
            currentVersionId: id(10), format: "csv" }] }] : [])], nextCursor: null,
    });
    if (path === `versions/${id(7)}`) return ok({ versionId: id(7), templateId: id(6), supplierId: id(5), supplierRevision: 1,
      templateRevision: 1, configurationRevision: this.assignment.revision, digest: "a".repeat(64),
      definition: this.published ? orderTemplate : { language: 1, renderer: "bp-v1", format: "csv", headers: layout.headers, positions: Object.values(layout.positions) } });
    if (this.packingSupplier && path === `versions/${id(10)}`) return ok({ versionId: id(10), templateId: id(9), supplierId: id(8),
      supplierRevision: 1, templateRevision: 1, configurationRevision: 1, digest: "b".repeat(64), definition: orderTemplate });
    const extra = this.additionalTemplates.find(template => path === `versions/${template.versionId}`);
    if (extra) return ok({ versionId: extra.versionId, templateId: extra.id, supplierId: id(5), supplierRevision: 1,
      templateRevision: extra.revision, configurationRevision: this.assignment.revision,
      digest: createHash("sha256").update(JSON.stringify(extra.definition)).digest("hex"), definition: extra.definition });
    if (path === "runs" && method === "POST") {
      const { shopId, expectedConnectionRevision, selection } = body as S["FulfillmentRunCreate"];
      if (shopId !== this.assignment.shopId || expectedConnectionRevision !== 1) return error("connection_changed");
      const view: S["FulfillmentRun"] = { runId: id(2000 + this.runs.size), shopId, connectionRevision: 1,
        revision: 1, selection, groups: [], issues: [] };
      this.runs.set(view.runId, { view, remaining: selection.length });
      return ok(view);
    }
    const runPath = /^runs\/([^/]+)(\/preview)?$/.exec(path);
    if (runPath) {
      const run = this.runs.get(runPath[1]);
      if (!run) return error("not_found", 404);
      const { view } = run;
      if (body.expectedRevision !== view.revision) return error("revision_conflict");
      if (!runPath[2] && method === "PATCH") {
        const { selection, groups } = body as S["FulfillmentRunUpdate"];
        if (groups.some(group => group.versionId !== id(7) || group.supplierId !== id(5))) return error("stale_preview");
        run.remaining = selection.length;
        Object.assign(view, { selection, groups, issues: [], revision: view.revision + 1 });
        return ok(view);
      }
      if (runPath[2] && method === "POST" && run.remaining && view.groups.length) {
        run.remaining = Math.max(0, run.remaining - 4);
        if (run.remaining) return { ...ok({ remaining: run.remaining }), status: 202 };
        const items = this.orders.flatMap(order => order.items);
        view.groups = view.groups.map((group): S["FulfillmentRunProjectedGroup"] => {
          const grid = group.transactionIds.map(transactionId => {
            const item = items.find(item => item.transactionId === transactionId)!;
            const cells = [item.receiptId, item.sku ?? "", item.quantity ?? "", item.receiptId === this.orders[0].receiptId ? "" : "00123",
              "Synthetic Recipient", "https://assets.example.test/purchased-mockup.jpg", ""];
            for (const edit of group.edits) {
              if (edit.transactionId === transactionId && orderTemplate.columns[edit.position - 1].editable) cells[edit.position - 1] = edit.value;
            }
            if (!cells[3]) view.issues.push({ transactionId, position: 4, code: "required" });
            return cells;
          });
          const headers = orderTemplate.columns.map(column => column.label);
          return { ...group, code: "BP", templateId: id(6), templateRevision: 1, supplierRevision: 1,
            assignmentRevision: this.assignment.revision, configurationRevision: this.assignment.revision, headers, grid,
            gridDigest: createHash("sha256").update(JSON.stringify([headers, grid])).digest("hex") };
        });
        view.revision++;
        return ok(view);
      }
      return error("revision_conflict");
    }
    if (path === "suppliers/bp/layout" && method === "GET" && !parsed.search) return ok(layout);
    if (path === "suppliers/bp/assignment") {
      if (method === "PUT") { if (body.expectedRevision !== this.assignment.revision) return error("revision_conflict"); this.assignment = { ...this.assignment, shopId: body.shopId as string, enabled: body.enabled as boolean }; this.bumpRevision(); }
      return ok(this.assignment);
    }
    if (path.startsWith("suppliers/") && (!this.assignment.enabled || !this.assignment.shopId)) return error("forbidden", 403);
    if (path === "suppliers/bp/mappings") {
      if (method === "PUT") {
        const value = body as S["FulfillmentMappingsUpdate"];
        if (value.expectedRevision !== this.mappings.revision) return error("revision_conflict");
        const keys = value.rules.map(rule => canonical(rule.variants));
        if (new Set(keys).size !== keys.length) return error("invalid_request", 400);
        if (this.catalog.items.length && value.rules.some(rule => !this.catalog.items.some(row => row.sku === rule.sku))) return error("catalog_conflict");
        this.mappings.rules = value.rules; this.bumpRevision();
      }
      return ok(this.mappings);
    }
    if (path === "suppliers/bp/artwork") {
      if (method === "PUT") {
        const value = body as S["FulfillmentArtworkUpdate"];
        if (value.expectedRevision !== this.artwork.revision) return error("revision_conflict");
        if (new Set(value.entries.map(entry => entry.code)).size !== value.entries.length) return error("invalid_request", 400);
        this.artwork.entries = value.entries; this.bumpRevision();
      }
      return ok(this.artwork);
    }
    if (path === "suppliers/bp/mappings/preview") {
      const value = body as S["FulfillmentMappingPreviewRequest"];
      const rules = this.mappings.rules.filter(rule => canonical(rule.variants) === canonical(value.variants));
      const code = /_([A-Za-z0-9_]+)-BP$/.exec(value.etsySku)?.[1] ?? null;
      const url = this.artwork.entries.find(entry => entry.code === code)?.url ?? "";
      return ok({ revision: this.mappings.revision, sku: rules.length === 1 ? rules[0].sku : "", artworkUrl: url, designCode: code,
        issues: [...(rules.length !== 1 ? [{ field: "E", code: rules.length ? "ambiguous_variant_rule" : "missing_variant_rule" }] : []), ...(!url ? [{ field: "O", code: "missing_artwork" }] : [])] } as S["FulfillmentMappingPreview"]);
    }
    if (path === "suppliers/bp/catalog") {
      const offset = Number(parsed.searchParams.get("offset") ?? 0);
      return ok({ ...this.catalog, items: this.catalog.items.slice(offset, offset + 100), nextOffset: offset + 100 < this.catalog.items.length ? offset + 100 : null });
    }
    if (path === "suppliers/bp/catalog-imports") {
      const value = body as S["FulfillmentCatalogImportRequest"];
      const duplicateSkus = value.rows.filter((row, i, all) => all.findIndex(candidate => candidate.sku === row.sku) !== i).map(row => row.sku);
      const importId = id(600 + this.imports.size); this.imports.set(importId, value);
      const affectedSkus = this.mappings.rules.filter(rule => !value.rows.some(row => row.sku === rule.sku)).map(rule => rule.sku);
      return ok({ id: importId, revision: this.catalog.revision, rowCount: value.rows.length, affectedSkus, duplicateSkus, canApply: !duplicateSkus.length && !affectedSkus.length } satisfies S["FulfillmentCatalogImport"]);
    }
    if (/^suppliers\/bp\/catalog-imports\/[^/]+\/apply$/.test(path)) {
      const value = this.imports.get(path.split("/")[3]);
      if (!value || body.expectedRevision !== this.catalog.revision) return error("revision_conflict");
      if (this.mappings.rules.some(rule => !value.rows.some(row => row.sku === rule.sku))) return error("catalog_conflict");
      this.catalog.items = value.rows; this.bumpRevision(); return ok(this.catalog);
    }
    if (path === "etsy/orders") {
      const offset = Number(parsed.searchParams.get("offset") ?? 0);
      const orders = this.orders.slice(offset, offset + Number(parsed.searchParams.get("limit") ?? 5));
      const next = offset + orders.length;
      return ok({ shopId: "12001", connectionRevision: 1, count: String(this.orders.length), offset: String(offset), maxCreated: "1796688000", nextOffset: next < this.orders.length ? String(next) : null, orders, unavailableVariantItems: [] } satisfies PickerResponse);
    }
    if (path === "file-exports" && method === "POST") {
      const value = body as S["FulfillmentFileExportRequest"];
      const prior = this.confirmations.get(value.idempotencyKey);
      if (prior) return ok(prior);
      if (value.expectedConfigurationRevision !== this.assignment.revision) return error("stale_preview");
      const rows = value.rows.map(({ receiptId, transactionId, values }) => ({
        receiptId, transactionId, additionalAddress: "", issues: [],
        cells: Object.fromEntries(fields.map(({ key }) => [key, { value: values[key], source: "manual" }])) as S["FulfillmentPreviewRow"]["cells"],
      }));
      const batch: S["FulfillmentBatch"] = {
        id: id(700 + this.batches.size), draftId: id(500 + this.batches.size), shopId: value.shopId, supplier: "bp",
        exportedAt: "2026-12-10T10:30:00.000Z", orderCount: new Set(rows.map(row => row.receiptId)).size,
        itemCount: rows.length, csvSha256: "c".repeat(64),
      };
      this.batches.set(batch.id, { detail: { batch, rows }, csv: this.csv(rows) });
      this.confirmations.set(value.idempotencyKey, batch);
      return ok(batch);
    }
    if (path === "drafts") {
      const value = body as S["FulfillmentDraftCreate"];
      const draft: S["FulfillmentDraft"] = { id: id(100 + this.drafts.size), shopId: value.shopId, revision: 1, connectionRevision: 1, configurationRevision: 1, state: "editing", selection: value.selection, edits: [], rows: [], batchId: null, previewComplete: false, remainingReceiptIds: [...new Set(value.selection.map(row => row.receiptId))] };
      this.drafts.set(draft.id, draft); return ok(draft);
    }
    const match = /^drafts\/([^/]+)(?:\/(preview|export))?$/.exec(path);
    if (match) {
      const draft = this.drafts.get(match[1]); if (!draft) return error("not_found", 404);
      if (method === "GET") return ok(draft);
      if (body.expectedRevision !== draft.revision) return error("revision_conflict");
      if (method === "PATCH") {
        const value = body as S["FulfillmentDraftUpdate"];
        if (value.selection) draft.selection = value.selection;
        for (const edit of value.edits ?? []) { draft.edits = draft.edits.filter(old => !(old.receiptId === edit.receiptId && old.transactionId === edit.transactionId && old.field === edit.field)); if (edit.value !== null) draft.edits.push(edit); }
        draft.revision++; draft.previewComplete = false; draft.state = "editing"; draft.remainingReceiptIds = [...new Set(draft.selection.map(row => row.receiptId))]; draft.rows = []; return ok(draft);
      }
      if (match[2] === "preview") {
        if (draft.previewComplete) { draft.rows = []; draft.remainingReceiptIds = [...new Set(draft.selection.map(row => row.receiptId))]; }
        if (this.failPreviewOnce) { this.failPreviewOnce = false; return error("unavailable", 503); }
        const receipts = new Set(draft.remainingReceiptIds.splice(0, 4));
        const items = this.orders.flatMap(order => order.items);
        draft.rows.push(...draft.selection.filter(selected => receipts.has(selected.receiptId)).map(selected =>
          this.row(items.find(item => item.transactionId === selected.transactionId)!, draft.edits)));
        draft.revision++; draft.previewComplete = draft.remainingReceiptIds.length === 0;
        draft.state = !draft.previewComplete ? "editing" : draft.rows.every(row => !row.issues.length) ? "ready" : "reviewed";
        return ok(draft);
      }
      if (match[2] === "export") {
        const value = body as S["FulfillmentExportRequest"]; this.exportCalls.push({ expectedRevision: value.expectedRevision, idempotencyKey: value.idempotencyKey });
        if (this.staleOnce) { this.staleOnce = false; return error("stale_preview"); }
        const previous = this.confirmations.get(value.idempotencyKey); if (previous) return ok({ state: "exported", batch: previous } satisfies S["FulfillmentExportResult"]);
        if (!draft.previewComplete || draft.state !== "ready") return error("invalid_request", 400);
        if (draft.selection.some(row => this.orders.flatMap(order => order.items).some(item => item.transactionId === row.transactionId && item.previousBatchId))) return error("already_exported");
        const remaining = this.validation.get(value.idempotencyKey) ?? [...new Set(draft.selection.map(row => row.receiptId))];
        remaining.splice(0, 3); this.validation.set(value.idempotencyKey, remaining);
        if (remaining.length) return ok({ state: "validating", remainingReceiptIds: remaining } satisfies S["FulfillmentExportResult"]);
        const batch: S["FulfillmentBatch"] = { id: id(700 + this.batches.size), draftId: draft.id, shopId: draft.shopId, supplier: "bp", exportedAt: "2026-12-10T10:30:00.000Z", orderCount: new Set(draft.selection.map(row => row.receiptId)).size, itemCount: draft.selection.length, csvSha256: "b".repeat(64) };
        this.batches.set(batch.id, { detail: structuredClone({ batch, rows: draft.rows }), csv: this.csv(draft.rows) }); this.confirmations.set(value.idempotencyKey, batch); draft.batchId = batch.id; draft.state = "exported";
        return ok({ state: "exported", batch } satisfies S["FulfillmentExportResult"]);
      }
    }
    if (path === "batches") {
      const batches = [...this.batches.values()].map(value => value.detail.batch).reverse();
      const cursor = parsed.searchParams.get("cursor");
      const start = cursor ? batches.findIndex(batch => batch.id === cursor) + 1 : 0;
      const items = batches.slice(start, start + 8);
      return ok({ items, nextCursor: start + items.length < batches.length ? items.at(-1)!.id : null } satisfies S["FulfillmentBatchList"]);
    }
    const batchMatch = /^batches\/([^/]+)(\/file)?$/.exec(path);
    if (batchMatch) {
      const stored = this.batches.get(batchMatch[1]); if (!stored) return error("not_found", 404);
      return batchMatch[2] ? { status: 200, contentType: "text/csv; charset=utf-8", body: stored.csv } : ok(stored.detail);
    }
    return error("not_found", 404);
  }
}
