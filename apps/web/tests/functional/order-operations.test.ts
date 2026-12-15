import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { checkRequest, gridDigest, originals, sha256, type OrderTransport } from "../../src/features/fulfillment/order-operations.ts";
import { projectBp, projectOrder, type OrderDefinition } from "../../src/features/fulfillment/order-projection.ts";
import { layout } from "../e2e/fulfillment-fixture.ts";
import { fields, type Configuration } from "../../src/features/fulfillment/model.ts";
import { normalizeEtsyRows, parseEtsyCsv } from "../../src/features/fulfillment/etsy-file.ts";
import { syntheticCsv } from "../e2e/etsy-file-fixture.ts";

test("BP descriptor preserves all positions, defaults and purchased values", () => {
  const [line] = normalizeEtsyRows("csv", parseEtsyCsv(syntheticCsv())).items;
  const config: Configuration = { revision: 1, mappingRevision: 1, artworkRevision: 1, catalogRevision: 1, connectionRevision: 1,
    shops: [], shopId: "71", enabled: true, rules: [], artwork: [], catalog: [], catalogNextOffset: null };
  const cells = projectBp({ renderer: "bp-v1", language: 1, format: "csv", headers: layout.headers, positions: fields.map(field => layout.positions[field.key]) },
    line, new Map([[3, "20"], [5, "manual"], [45, "123"]]), config);
  assert.equal(cells.length, 63);
  assert.deepEqual([0, 1, 2, 4, 40, 44, 62].map(index => cells[index].value), [line.receiptId, "", "1", "manual", "standard", line.transactionId, ""]);
  assert.ok([0, 1, 2, 44, 62].every(index => !cells[index].editable));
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
