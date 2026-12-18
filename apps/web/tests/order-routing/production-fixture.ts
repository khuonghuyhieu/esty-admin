import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { FulfillmentFixture } from "../e2e/fulfillment-fixture.ts";
import type { Assignment, Manifest, Output, Receipt, Run } from "../../src/features/fulfillment/order-operations.ts";

const userId = randomUUID();
const owner = { profile: { userId, displayName: "Synthetic Owner", revision: 1 }, email: "owner@example.test",
  workspace: { id: randomUUID(), displayName: "Print studio fixture", revision: 1 },
  membership: { userId, displayName: "Synthetic Owner", role: "owner", status: "active", revision: 1 },
  capabilities: ["profile.read.self", "profile.update.self", "workspace.read", "workspace.update", "etsy.connection.read", "etsy.connection.manage"] };
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const art = { language: 1, format: "csv", headerRow: 1, dataStart: 2, dataEnd: 100, excludeRows: [], omissions: [], lookups: {}, columns: [
  { position: 1, label: "", map: { op: "empty" } }, { position: 2, label: "Item", map: { op: "source", field: "transactionId" } },
  { position: 3, label: "SKU", map: { op: "source", field: "sku" }, required: true }, { position: 4, label: "Units", map: { op: "source", field: "quantity" } },
] };
const bp = { ...art, columns: [
  { position: 1, label: "Order", map: { op: "source", field: "receiptId" }, editable: false },
  { position: 2, label: "Product", map: { op: "source", field: "sku" }, editable: true },
  { position: 3, label: "Qty", map: { op: "source", field: "quantity" }, editable: false },
  ...Array.from({ length: 20 }, (_, index) => ({ position: index + 4, label: `Note ${index + 1}`, map: { op: "empty" }, editable: false })),
] };
const personalized = {
  ...bp,
  lookups: { products: [{ "variation:Pack": "No Box - Pack 1", "variation:Style": "Heart shape & Blue", result: "ORN-HEART-BLUE" }] },
  columns: bp.columns.map(column => {
    if (column.position === 2) return { ...column, required: true,
      map: { op: "lookup", table: "products", keys: ["variation:Pack", "variation:Style"], return: "result" } };
    if (column.position === 4 || column.position === 5) return { ...column, editable: true,
      map: { op: "source", field: column.position === 4 ? "variation:Enter Your Name" : "variation:Engraving script" } };
    return column;
  }),
};
const suppliers = ["BP", "ART"].map(code => ({ id: randomUUID(), name: code === "BP" ? "BurgerPrints" : "Studio", code, active: true, revision: 1,
  builtinBp: code === "BP", assignment: { enabled: true, revision: 1 }, templates: [{ id: randomUUID(), name: code === "BP" ? "Classic" : "Print", active: true, revision: 1, currentVersionId: randomUUID(), format: "csv" }] }));
const versions = suppliers.map(({ id, templates, builtinBp }) => ({ versionId: templates[0].currentVersionId, templateId: templates[0].id,
  supplierId: id, templateRevision: 1, supplierRevision: 1, configurationRevision: builtinBp ? 1 : 7, digest: hash(JSON.stringify(builtinBp ? bp : art)), definition: builtinBp ? bp : art }));
const headers = (id: string) => (id === versions[0].versionId ? bp : art).columns.map(column => column.label);
type Row = { receiptId: string; transactionId: string; quantity: number; cells: string[] };

export class OrdersFixture {
  legacy = new FulfillmentFixture();
  shopId = "12001";
  receipts = new Map<string, Receipt>();
  outputs = new Map<string, { output: Output; rows: Row[]; bytes: string }>();
  submits: Manifest[] = [];
  paths: string[] = [];
  productPolicy = { configured: false, items: [] as string[], revision: 0, nextCursor: null };
  run?: Run;
  lose = false;
  staleQuantity = false;
  personalized = false;
  failReceipts = false;
  seedExport(names: string[], exportedAt: string) {
    const operationId = randomUUID();
    const groups = names.map((supplier, index) => {
      const id = randomUUID();
      const transactionId = String(9000 + this.outputs.size);
      const bytes = `Item,Supplier\r\n${transactionId},${supplier}\r\n`;
      const rows = [{ receiptId: "8042", transactionId, quantity: 1, cells: [transactionId, supplier] }];
      this.outputs.set(id, { rows, bytes, output: { id, kind: "output", supplier, exportedAt, versionId: randomUUID(), lineCount: 1, sha256: hash(bytes) } });
      return { groupId: `group-${index + 1}`, state: "saved" as const, outputId: id };
    });
    this.receipts.set(operationId, { operationId, groups });
    return operationId;
  }
  constructor() {
    this.legacy.orders[0].items[1].sku = "Tote-ART";
    this.legacy.orders[0].items[1].quantity = "5";
  }
  async respond(req: IncomingMessage, res: ServerResponse) {
    if (req.headers.cookie || req.headers.authorization !== "Bearer synthetic-technical" || req.headers["x-app-access-token"] !== "synthetic-caller") {
      res.writeHead(403).end(); return;
    }
    const url = new URL(req.url!, "http://127.0.0.1:34910");
    const path = url.pathname.replace("/v1/app/fulfillment/", "");
    this.paths.push(path);
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    const json = (data: unknown, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(data));
    if (path === "/v1/app/me") return json(owner);
    if (path === "/v1/app/integrations/etsy") return json({ connectionId: userId, state: "active", revision: 1, shopId: this.shopId, etsyUserId: "12002", verifiedAt: null, observedAt: null, attemptPhase: null, outcome: null });
    if (path === "product-types/policy" && req.method === "GET") return json(this.productPolicy);
    if (path === "directory") return json({ suppliers, nextCursor: null });
    if (path.startsWith("versions/")) {
      const version = versions.find(v => path.endsWith(v.versionId));
      return json(this.personalized && version === versions[0]
        ? { ...version, definition: personalized, digest: hash(JSON.stringify(personalized)) } : version);
    }
    if (path === "runs") {
      this.run = { runId: randomUUID(), shopId: this.shopId, connectionRevision: 1, revision: 1, selection: body.selection, groups: [], issues: [] };
      return json(this.run);
    }
    if (this.run && path === `runs/${this.run.runId}` && req.method === "PATCH") {
      this.run.groups = body.groups;
      this.run.revision++;
      return json(this.run);
    }
    if (this.run && path === `runs/${this.run.runId}/preview`) {
      const groups = this.run.groups.map((group: Assignment) => {
        const version = versions.find(v => v.versionId === group.versionId)!;
        const labels = headers(group.versionId);
        const grid = group.transactionIds.map(id => {
          const line = this.legacy.orders.flatMap(order => order.items).find(item => item.transactionId === id)!;
          const row = labels.map(() => "");
          if (version === versions[0]) {
            row[0] = line.receiptId; row[1] = line.sku!; row[2] = line.quantity!;
            if (this.personalized) {
              const field = (name: string) => line.variants.find(pair => pair.name === name)?.value ?? "";
              row[1] = field("Pack") === "No Box - Pack 1" && field("Style") === "Heart shape & Blue" ? "ORN-HEART-BLUE" : "";
              row[3] = field("Enter Your Name");
              row[4] = field("Engraving script");
            }
          }
          else { row[1] = id; row[2] = line.sku!; row[3] = this.staleQuantity ? "1" : line.quantity!; }
          for (const edit of group.edits) if (edit.transactionId === id) row[edit.position - 1] = edit.value;
          return row;
        });
        return { ...group, code: version === versions[0] ? "BP" : "ART", templateId: version.templateId, templateRevision: 1, supplierRevision: 1,
          assignmentRevision: 1, configurationRevision: version.configurationRevision, grid, headers: labels, gridDigest: hash(JSON.stringify([labels, grid])) };
      });
      this.run = { ...this.run, revision: this.run.revision + 1, groups };
      return json(this.run);
    }
    if (path === "operation-keys") {
      const operationId = randomUUID();
      this.receipts.set(operationId, { operationId, state: "issued" });
      return json({ operationId });
    }
    if (path === "operations" && req.method === "POST") {
      this.submits.push(body);
      if (this.lose) return json({ code: "outcome_unknown", requestId: randomUUID() }, 503);
      const manifest: Manifest = body;
      const groups = manifest.groups.map((group, i) => {
        const api = this.run?.groups[i];
        const versionId = "rows" in group ? group.versionId : api!.versionId;
        const rows = "rows" in group ? group.rows : api!.transactionIds.map((transactionId, index) => {
          const item = this.legacy.orders.flatMap(order => order.items).find(line => line.transactionId === transactionId)!;
          return { receiptId: item.receiptId, transactionId, quantity: Number(item.quantity), cells: api!.grid![index] };
        });
        const labels = headers(versionId);
        if (hash(JSON.stringify([labels, rows.map(row => row.cells)])) !== group.gridDigest) throw new Error("Grid mismatch");
        const bytes = [labels, ...rows.map(row => row.cells)].map(row => row.map(v => /[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v).join(",") + "\r\n").join("");
        const id = randomUUID();
        const output: Output = { id, kind: "output", exportedAt: new Date().toISOString(), supplier: versionId === versions[0].versionId ? "BP" : "ART", versionId, lineCount: rows.length, sha256: hash(bytes) };
        this.outputs.set(id, { output, rows, bytes });
        return { groupId: group.groupId, state: "saved" as const, outputId: id };
      });
      const receipt = { operationId: body.operationId, groups };
      this.receipts.set(body.operationId, receipt);
      return json(receipt);
    }
    const page = <T,>(all: T[], key: (value: T) => string, size: number) => {
      const cursor = url.searchParams.get("cursor");
      const start = cursor ? all.findIndex(value => key(value) === cursor) + 1 : 0;
      const items = all.slice(start, start + size);
      return json({ items, nextCursor: start + items.length < all.length ? key(items.at(-1)!) : null });
    };
    if (path === "operations") {
      if (this.failReceipts) return json({ code: "unavailable" }, 503);
      return page(url.searchParams.get("shopId") === "12001" ? [...this.receipts.values()] : [], receipt => receipt.operationId, 1);
    }
    const [, id, action] = path.split("/");
    if (path.startsWith("operations/")) {
      if (action === "close-unseen" && body.shopId === "12001") this.receipts.set(id, { operationId: id, state: "closed" });
      return json(this.receipts.get(id));
    }
    if (path === "outputs") {
      const items = [...this.outputs.values()].map(file => file.output);
      for (const [id, file] of this.legacy.batches) items.push({ kind: "legacy", id, exportedAt: file.detail.batch.exportedAt,
        versionId: null, lineCount: file.detail.batch.itemCount, supplier: "BP", sha256: hash(file.csv) });
      return page(items.sort((a, b) => b.exportedAt.localeCompare(a.exportedAt)), output => output.id, 2);
    }
    if (path.startsWith("outputs/")) {
      const { output, rows, bytes } = this.outputs.get(id)!;
      if (action === "file") return res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${output.supplier.toUpperCase()}-${id}.csv"`,
        "content-length": Buffer.byteLength(bytes), "x-content-sha256": output.sha256 }).end(bytes);
      return json({ output, rows, membership: rows.map(({ receiptId, transactionId, quantity }) => ({ receiptId, transactionId, quantity })) });
    }
    const legacy = await this.legacy.respond(url.href.replace("/v1/", "/api/"), req.method!, body);
    if (path.startsWith("batches/") && action === "file") res.setHeader("content-disposition", `attachment; filename="burgerprints-${id}.csv"`);
    if (path === "etsy/orders") {
      const data = JSON.parse(legacy.body);
      delete data.unavailableVariantItems;
      return json(data);
    }
    return res.writeHead(legacy.status, { "content-type": legacy.contentType }).end(legacy.body);
  }
}
