import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { checkRequest, gridDigest, originals, sha256, type OrderTransport } from "../../src/features/fulfillment/order-operations.ts";
import { matchesPurchase, orderFacts, projectOrder, type OrderDefinition } from "../../src/features/fulfillment/order-projection.ts";
import { items } from "../order-routing/sample.ts";
import { orderTemplate } from "../e2e/fulfillment-fixture.ts";
import { editableVersion } from "../../src/features/fulfillment/template-bp.ts";
import { normalizeEtsyRows, parseEtsyCsv } from "../../src/features/fulfillment/etsy-file.ts";
import { syntheticCsv } from "../e2e/etsy-file-fixture.ts";
import { readSupplierOutputs, supplierExports } from "../../src/features/fulfillment/export-history.ts";

test("custom URLs match exact names, never position, default URLs or another SKU", () => {
  const definition: OrderDefinition = { language: 1, format: "csv", lookups: {}, columns: [
    { position: 1, label: "Back", required: true, map: { op: "designCatalog", field: "extra:Back" } },
    { position: 2, label: "Front", map: { op: "designCatalog", field: "extra:Front" } },
  ] };
  const facts = { sku: "A", receiptId: "1", transactionId: "2", quantity: "1" };
  const asset = { code: "A", designUrl: "https://example.test/art", mockupUrl: null };
  const back = { name: "Back", url: "https://example.test/back" };
  const other = { name: "back", url: "https://example.test/other" };
  for (const extraUrls of [[other, back], [back, other]]) {
    const assets = new Map([["A", { ...asset, extraUrls }]]);
    assert.deepEqual(projectOrder(definition, facts, new Map(), assets).map(cell => cell.value), [back.url, ""]);
    assert.equal(projectOrder(definition, facts, new Map([[1, ""]]), assets)[0].issue, "Required");
    assert.equal(projectOrder(definition, { ...facts, sku: "a" }, new Map(), assets)[0].value, "");
  }
  for (const row of [asset, { ...asset, extraUrls: [other] }]) {
    const [cell] = projectOrder(definition, facts, new Map(), new Map([["A", row]]));
    assert.equal(cell.value, "");
    assert.equal(cell.issue, "Required");
  }
});

test("history joins only by output ID across legacy pages, retains partial saves and independent shop files", async () => {
  const file = (id: string) => ({ id, kind: "output" as const, supplier: "Print", versionId: "one", exportedAt: "2026-12-01T00:00:00Z", lineCount: 1, sha256: "a".repeat(64) });
  const outputs = await readSupplierOutputs({ async outputs(shop, cursor, limit) {
    assert.equal(shop, "71");
    assert.equal(limit, 100);
    if (!cursor) return { items: [{ ...file("legacy"), kind: "legacy", versionId: null }], nextCursor: "legacy" };
    if (cursor === "legacy") return { items: [file("b"), file("other")], nextCursor: "other" };
    return { items: [file("a")], nextCursor: null };
  } }, "71");
  const cards = supplierExports([
    { operationId: "first", groups: [{ groupId: "1", state: "saved", outputId: "a" }, { groupId: "2", state: "saved", outputId: "b" },
      { groupId: "3", state: "failed", code: "invalid_export" }, { groupId: "4", state: "pending" }] },
    { operationId: "lost", state: "issued" }, { operationId: "closed", state: "closed" },
    { operationId: "recent", groups: [{ groupId: "1", state: "saved", outputId: "not-listed-yet" }] },
  ], outputs);
  assert.deepEqual(cards.map(card => [card.files.map(file => file.id), card.failed, card.pending]), [
    [["a", "b"], 1, 1], [[], 0, 1], [["not-listed-yet"], 0, 0], [["other"], 0, 0],
  ]);
  assert.equal(cards[0].files[0].output?.supplier, "Print");
  await assert.rejects(readSupplierOutputs({ async outputs() { return { items: [], nextCursor: "loop" }; } }, "71"), /stalled/);
});

test("BP uses only the uploaded columns and file facts, not old artwork, variant or shipping defaults", () => {
  const [line] = normalizeEtsyRows("csv", parseEtsyCsv(syntheticCsv())).items;
  const template = editableVersion(orderTemplate, true);
  for (const format of ["csv", "xlsx"] as const) {
    const cells = projectOrder({ ...template, format }, orderFacts(line), new Map([[1, "other"], [3, "2"], [7, "other"]]));
    assert.deepEqual(cells.map(cell => cell.value), [line.receiptId, line.sku, "1", line.shipping.postalCode, "Synthetic Recipient", "", ""]);
    assert.ok(cells.every(cell => !cell.issue));
    assert.ok([0, 2, 6].every(index => !cells[index].editable));
    const edits = projectOrder({ ...template, format }, orderFacts(line), new Map([[2, "Custom"], [4, ""]]));
    assert.equal(edits[1].value, "Custom");
    assert.equal(edits[3].issue, "Required");
  }
});

test("API previews verify all directly mapped purchased facts independently of output references", () => {
  const line = items[0];
  const definition: OrderDefinition = { ...orderTemplate, columns: [
    { position: 1, label: "Reference", map: { op: "fixed", value: "REF-TEST" } },
    { position: 2, label: "Total", map: { op: "fixed", value: "3" } },
    { position: 3, label: "Item", map: { op: "source", field: "transactionId" } },
    { position: 4, label: "Order", map: { op: "source", field: "receiptId" } },
    { position: 5, label: "Qty", map: { op: "source", field: "quantity" } },
    { position: 6, label: "Qty", map: { op: "source", field: "quantity" } },
  ] };
  const grid = projectOrder(definition, orderFacts(line), new Map([[5, "3"]])).map(cell => cell.value);
  assert.deepEqual(grid, ["REF-TEST", "3", "101", "8042", "5", "5"]);
  assert.ok(matchesPurchase(definition, line, grid));
  for (const index of [2, 3, 4, 5]) assert.ok(!matchesPurchase(definition, line, grid.with(index, "wrong")));
});

const facts = { receiptId: "71", transactionId: "9223372036854775807", quantity: "5", size: " L ", sku: "Zero--ART", title: "0" };
const definition: OrderDefinition = { language: 1, format: "csv", lookups: { sizes: [{ size: "L", id: "07" }] }, columns: [
  { position: 1, label: "", map: { op: "empty" } },
  { position: 2, label: "ID", map: { op: "source", field: "transactionId" } },
  { position: 3, label: "Units", map: { op: "source", field: "quantity" } },
  { position: 4, label: "ID", map: { op: "lookup", table: "sizes", keys: ["size"], return: "id" } },
  { position: 5, label: "Part", map: { op: "split", field: "sku", index: 1, separator: "-" } },
  { position: 6, label: "Value", map: { op: "default", field: "title", value: "fallback" } },
  { position: 7, label: "Join", map: { op: "join", fields: ["sku", "color", "title"], separator: ":" } },
  { position: 8, label: "Side", map: { op: "if", when: { op: "present", field: "color" }, then: { op: "empty" }, else: { op: "fixed", value: "A" } }, choices: ["A", "B"] },
  { position: 9, label: "URL", map: { op: "manual" }, type: "url", requiredWhen: { op: "in", field: "quantity", values: ["5"] } },
] };
test("positional language preserves protected text, blank positions, conditional branches and exact tuple lookup", async () => {
  const cells = projectOrder(definition, facts, new Map([[1, "x"], [2, "x"], [3, "1"], [9, "https://example.com/a"]]));
  const values = cells.map(cell => cell.value);
  assert.deepEqual(values, ["", facts.transactionId, "5", "07", "", "0", "Zero--ART:0", "A", "https://example.com/a"]);
  assert.ok(cells.every(cell => !cell.issue));
  const headers = definition.columns.map(column => column.label);
  assert.equal(await gridDigest(headers, [values]), createHash("sha256").update(JSON.stringify([headers, [values]])).digest("hex"));
  const invalid = projectOrder(definition, { ...facts, size: "l", color: "" }, new Map([[6, "  =1"], [8, "B"], [9, "http://example.com"]]));
  assert.equal(invalid[3].issue, "Enter a value");
  assert.equal(invalid[5].issue, "Unsafe text");
  assert.deepEqual(invalid[7], { editable: false, value: "", issue: undefined });
  assert.match(invalid[8].issue!, /HTTPS/);
  assert.equal(projectOrder(definition, facts, new Map([[9, ""]]))[8].issue, "Required");
});
test("editable suggestions remain validated and do not unlock purchased or explicitly locked cells", () => {
  const columns: OrderDefinition["columns"] = [
    { position: 1, label: "SKU", map: { op: "source", field: "sku" }, editable: true, required: true, maxLength: 12 },
    { position: 2, label: "Color", map: { op: "fixed", value: "Blue" }, editable: true, choices: ["Blue", "Red"] },
    { position: 3, label: "Order", map: { op: "source", field: "receiptId" }, editable: true },
    { position: 4, label: "Item", map: { op: "source", field: "transactionId" }, editable: true },
    { position: 5, label: "Qty", map: { op: "source", field: "quantity" }, editable: true },
    { position: 6, label: "Note", map: { op: "empty" }, editable: true },
    { position: 7, label: "Locked", map: { op: "fixed", value: "Keep" }, editable: false },
  ];
  const project = (sku: string, color: string) => projectOrder({ ...definition, columns }, facts,
    new Map([[1, sku], [2, color], [3, "0"], [4, "0"], [5, "0"], [6, "x"], [7, "x"]]));
  const corrected = project("Custom", "Red");
  assert.deepEqual(corrected.map(cell => cell.value), ["Custom", "Red", facts.receiptId, facts.transactionId, "5", "", "Keep"]);
  assert.deepEqual(corrected.map(cell => cell.editable), [true, true, false, false, false, false, false]);
  assert.ok(corrected.every(cell => !cell.issue));
  assert.deepEqual(project("", "Green").slice(0, 2).map(cell => cell.issue), ["Required", "Choose: Blue, Red"]);
  assert.equal(project("=1", "Blue")[0].issue, "Unsafe text");
  assert.equal(project("1234567890123", "Blue")[0].issue, "Too long");
});
test("unmapped dropdowns and trailing blanks never request input or accept stale edits", () => {
  const columns: OrderDefinition["columns"] = [
    { position: 1, label: "SKU", map: { op: "source", field: "sku" }, editable: false },
    { position: 2, label: "Color", map: { op: "empty" }, editable: false, choices: ["Blue", "Red"] },
    { position: 3, label: "quantity", map: { op: "source", field: "quantity" } },
    { position: 4, label: "", map: { op: "empty" }, editable: false },
  ];
  for (const format of ["csv", "xlsx"] as const) {
    const cells = projectOrder({ ...definition, format, columns }, facts, new Map([[2, "Blue"], [4, "stale"]]));
    assert.deepEqual(cells.map(cell => cell.value), [facts.sku, "", "5", ""]);
    assert.ok(cells.every(cell => !cell.editable && !cell.issue));
  }
});
test("combined request counts UTF-8, escaping and envelope before issuance", () => {
  const body = { groups: ["é".repeat(100000), "\"\n"] };
  body.groups[1] += "x".repeat(512 * 1024 - Buffer.byteLength(JSON.stringify(body)));
  checkRequest(body);
  body.groups[1] += "x";
  assert.throws(() => checkRequest(body), /512 KiB/);
});
test("verified originals enforce count, file and stored ZIP overhead bounds", async () => {
  const ids = Array.from({ length: 20 }, (_, i) => String(i));
  const limit = 2 * 1024 * 1024;
  const overhead = ids.reduce((sum, id) => sum + 76 + 2 * (id.length + 4), 22);
  let delta = 0;
  const digest = await sha256(new Uint8Array(limit));
  const client = {
    async output(id: string) { return { output: { id, sha256: id === "19" ? await sha256(new Uint8Array(limit - overhead + delta)) : digest } }; },
    async file(id: string) { return { blob: new Blob([new Uint8Array(id === "19" ? limit - overhead + delta : id === "big" ? limit + 1 : limit)], { type: "text/csv" }), filename: "item.csv", sha256: (await this.output(id)).output.sha256 }; },
  };
  const transport = client as unknown as OrderTransport;
  const zip = await originals(transport, ids, true, () => {});
  assert.equal(zip.blob.size, 40 * 1024 * 1024);
  delta++;
  await assert.rejects(originals(transport, ids, true, () => {}), /40 MiB/);
  await assert.rejects(originals(transport, [...ids, "21"], true, () => {}), /count/);
  await assert.rejects(originals(transport, ["big"], false, () => {}), /Invalid original/);
});
