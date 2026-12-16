import { checkRequest, gridDigest, sha256, type OrderTransport, type Output, type Receipt, type Run } from "../../src/features/fulfillment/order-operations.ts";
import type { OrderVersion } from "../../src/features/fulfillment/order-projection.ts";
import { directory, items } from "./sample.ts";
import { syntheticWorkbook } from "../e2e/etsy-file-fixture";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

function workbook(rows: string[][]) {
  const parts = unzipSync(syntheticWorkbook([headers, ...rows]));
  const path = "xl/worksheets/sheet1.xml";
  parts[path] = strToU8(strFromU8(parts[path]).replace(/<row r="1">.*?<\/row>/, "").replace(/r="([A-Z]?)(\d+)"/g, (_, letter, row) => `r="${letter}${Number(row) - 1}"`));
  return zipSync(parts);
}

const headers = ["", "Item", "SKU", "Units", "SKU"];
export const versions = new Map<string, OrderVersion>();
for (const supplier of directory) for (const template of supplier.templates) {
  versions.set(template.currentVersionId!, { configurationRevision: 1, templateRevision: 1, definition: { language: 1, format: template.format, lookups: {}, columns: [
    { position: 1, label: "", map: { op: "empty" } }, { position: 2, label: "Item", map: { op: "source", field: "transactionId" } },
    { position: 3, label: "SKU", map: { op: "source", field: "sku" }, required: true,
      ...(supplier.code === "CARD" ? { choices: ["PRINT-CARD", "Print correction"] } : {}) },
    { position: 4, label: "Units", map: { op: "source", field: "quantity" } }, { position: 5, label: "SKU", map: { op: "source", field: "sku" } },
  ] } });
}
let run: Run;
const receipts = new Map<string, Receipt>();
const files = new Map<string, { output: Output; blob: Blob; filename: string }>();
const issued = "70a2f011-543d-40c6-a9d2-70c32c67ef90";
const mode = () => new URLSearchParams(location.search).get("mode");
export const client: OrderTransport = {
  async createRun({ shopId, expectedConnectionRevision, selection }) {
    run = { runId: crypto.randomUUID(), shopId, connectionRevision: expectedConnectionRevision, revision: 1, groups: [], issues: [], selection };
    return run;
  },
  async updateRun(_, { groups }) { run = { ...run, groups, revision: 2 }; return run; },
  async previewRun() {
    const groups = await Promise.all(run.groups.map(async group => {
      const grid = group.transactionIds.map(id => {
        const item = items.find(line => line.transactionId === id)!;
        const row = ["", id, item.sku, String(item.quantity), item.sku];
        for (const edit of group.edits) if (edit.transactionId === id) row[edit.position - 1] = edit.value;
        return row;
      });
      const supplier = directory.find(option => option.id === group.supplierId)!;
      const template = supplier.templates.find(option => option.currentVersionId === group.versionId)!;
      return { ...group, headers, grid, gridDigest: await gridDigest(headers, grid), templateId: template.id,
        supplierRevision: supplier.revision, assignmentRevision: supplier.assignmentRevision!, configurationRevision: 1, templateRevision: 1 };
    }));
    run = { ...run, groups, revision: 3 };
    return run;
  },
  preflight: checkRequest,
  async issueKey() {
    const operationId = mode() === "lost" ? issued : crypto.randomUUID();
    receipts.set(operationId, { operationId, state: "issued" });
    return { operationId };
  },
  async submit(body) {
    window.dispatchEvent(new CustomEvent("fixture-submit", { detail: body }));
    if (mode() === "lost") throw new Error("Response lost");
    if (mode() === "pending") {
      receipts.set(body.operationId, { operationId: body.operationId, groups: body.groups.map(({ groupId }) => ({ groupId, state: "pending" })) });
      throw new Error("Reservation response lost");
    }
    const groups = await Promise.all(body.groups.map(async (group, i) => {
      const { groupId } = group;
      if (mode() === "partial" && i === 1) return { groupId, state: "failed" as const, code: "stale_preview" };
      const outputId = crypto.randomUUID();
      const versionId = "rows" in group ? group.versionId : run.groups[i].versionId;
      const rows = "rows" in group ? group.rows.map(row => row.cells) : run.groups[i].grid!;
      if (await gridDigest(headers, rows) !== group.gridDigest) throw new Error("Wrong digest");
      const format = versions.get(versionId)!.definition.format;
      const blob = format === "csv" ? new Blob([[headers, ...rows].map(row => row.map(value => /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value).join(",") + "\r\n").join("")], { type: "text/csv" })
        : new Blob([workbook(rows) as Uint8Array<ArrayBuffer>], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const output: Output = { kind: "output", id: outputId, supplier: versionId.split("-")[0], versionId, lineCount: rows.length, exportedAt: new Date().toISOString(), sha256: await sha256(await blob.arrayBuffer()) };
      files.set(outputId, { output, blob, filename: `${output.supplier}-${outputId}.${format}` });
      return { groupId, state: "saved" as const, outputId };
    }));
    const result = { operationId: body.operationId, groups };
    receipts.set(body.operationId, result);
    return result;
  },
  async operation(id) { const result = receipts.get(id); if (!result) throw new Error("Not found"); return result; },
  async operations() {
    if (mode() === "recover" && !receipts.has(issued)) receipts.set(issued, { operationId: issued, state: "issued" });
    return { items: [...receipts.values()], nextCursor: null };
  },
  async closeUnseen(id) {
    const result = await client.operation(id);
    if ("state" in result) receipts.set(id, { operationId: id, state: "closed" });
    return client.operation(id);
  },
  async closeGroup(id, groupId) {
    const result = await client.operation(id);
    if ("groups" in result) result.groups = result.groups.map(group => group.groupId === groupId && group.state === "pending" ? { groupId, state: "failed", code: "closed" } : group);
    return result;
  },
  async outputs() { return { items: [...files.values()].map(file => file.output), nextCursor: null }; },
  async output(id) { return { output: files.get(id)!.output }; },
  async file(id) { const file = files.get(id)!; return { ...file, sha256: mode() === "corrupt" ? "bad" : file.output.sha256 }; },
};
