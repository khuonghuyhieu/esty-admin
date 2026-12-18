import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeEtsyRows, parseEtsyCsv } from "../../src/features/fulfillment/etsy-file.ts";
import { parseEtsyWorkbook } from "../../src/features/fulfillment/etsy-workbook.ts";
import { reviewOrders } from "../../src/features/fulfillment/order-routing.ts";
import { directory, items } from "../order-routing/sample.ts";
import { keyError, matchesProduct, productAccessLost, readProductPolicy, readProductTypes, visibleFile, visibleProducts } from "../../src/features/fulfillment/product-types.ts";
import { syntheticCsv, syntheticWorkbook } from "../e2e/etsy-file-fixture.ts";

const enabled = { configured: true, keys: new Set(["handbag"]), revision: 2 };
const skus = ["Handbag-XMAS_01-BG", "handbag-STAR_02-BP", "Mug-XMAS_01-BG", "Ornament-XMAS_01-BG", "HandbagXL-XMAS_01-BG", "-XMAS_01-BG"];
const api = skus.map((sku, index) => ({ sku, receiptId: index === 2 ? "11" : String(index + 11), transactionId: String(index + 101), quantity: index + 1 }));
const rows = api.map(item => ["08/01/26", "Handbag", item.quantity, item.sku, item.transactionId, item.receiptId]);

test("API, validated CSV and XLSX agree on mixed receipts, exact membership, quantities and source order", async () => {
  const csv = normalizeEtsyRows("csv", parseEtsyCsv(syntheticCsv(rows)));
  const xlsx = await parseEtsyWorkbook(syntheticWorkbook(rows).slice().buffer);
  for (const source of [api, csv, xlsx]) {
    for (const [policy, count] of [
      [{ ...enabled, configured: false, keys: new Set<string>() }, 6], [enabled, 2],
      [{ ...enabled, keys: new Set(["handbag", "mug"]) }, 3], [{ ...enabled, keys: new Set<string>() }, 0],
    ] as const) {
      const result = Array.isArray(source) ? visibleProducts(source, policy) : visibleFile(source, policy);
      assert.deepEqual(result.items.map(({ sku, transactionId, receiptId, quantity }) => ({ sku, transactionId, receiptId, quantity })), api.slice(0, count));
      assert.equal(result.orderCount, count > 2 ? count - 1 : count);
    }
  }
});

test("excluded siblings do not create supplier assignments or enter output groups", () => {
  const lines = api.map(line => ({ ...items[0], ...line }));
  const suppliers = [...directory, { ...directory[0], code: "BG", id: "BG",
    templates: [{ ...directory[0].templates[0], id: "BG-Bags", currentVersionId: "BG-Bags-1" }] }];
  const review = reviewOrders(suppliers, visibleProducts(lines, enabled).items, new Map());
  assert.equal(review.unresolved, 0);
  assert.deepEqual(review.groups.flatMap(group => group.lines.map(line => [group.supplier.code, line.transactionId, line.quantity])),
    [["BG", "101", 1], ["BP", "102", 2]]);
  const prior = reviewOrders(suppliers, visibleProducts(lines, enabled).items, new Map(), new Set(["101"]));
  assert.deepEqual(prior.groups.flatMap(group => group.lines.map(line => line.transactionId)), ["102"]);
});

test("prefix comparison preserves literal code, ignores suffix and rejects missing first tokens", () => {
  const line = { ...api[0], sku: "  HaNdBag  -Ä-BG  " };
  assert.equal(visibleProducts([line], enabled).items[0], line);
  assert.equal(line.sku, "  HaNdBag  -Ä-BG  ");
  for (const sku of ["", "handbag", "-Handbag", "  -handbag", "other-handbag-BP", "HandbagXL-A", "handbag–BP"]) assert.equal(matchesProduct(enabled, sku), false);
  assert.ok(matchesProduct({ ...enabled, keys: new Set(["café"]) }, "CAFE\u0301-x"));
});

test("file validation precedes filtering: excluded duplicate blocks its visible receipt", () => {
  const conflict = [...rows[2]];
  conflict[2] = 99;
  const file = visibleFile(normalizeEtsyRows("csv", parseEtsyCsv(syntheticCsv([...rows, conflict]))), enabled);
  assert.deepEqual(file.items.map(line => [line.transactionId, line.blocked]), [["101", true], ["102", false]]);
  assert.equal(file.conflictOrders, 1);
});

const saved = { id: "a", key: "Café", enabled: false, revision: 1 };
test("disabled keys remain reserved; editing the same row and Unicode lengths", () => {
  assert.match(keyError(" CAFE\u0301 ", "b", [saved])!, /already/);
  assert.equal(keyError(" Café ", "a", [saved]), undefined);
  assert.equal(keyError("𐐀".repeat(100), "a", []), undefined);
  for (const key of [" ", "bad-key", "a\nb", "𐐀".repeat(101)]) assert.ok(keyError(key, "a", []));
});

const first = { revision: 2, configured: true, items: ["handbag"], nextCursor: "more" };
const last = { ...first, items: ["mug"], nextCursor: null };
test("reject partial, repeated, changed and inconsistent snapshots, allow a complete fresh retry", async () => {
  const { signal } = new AbortController();
  for (const invalid of [first, { ...last, items: first.items }, { ...last, revision: 3 }, { ...last, configured: false }, { ...last, items: [] }]) {
    await assert.rejects(readProductPolicy(async cursor => cursor ? invalid : first, signal));
  }
  await assert.rejects(readProductPolicy(async cursor => { if (cursor) throw new Error("offline"); return first; }, signal), /offline/);
  const policy = await readProductPolicy(async cursor => cursor ? last : first, signal);
  assert.deepEqual([...policy.keys], ["handbag", "mug"]);
  await assert.rejects(readProductTypes(async cursor => ({ items: [saved], revision: 1, nextCursor: cursor ? null : "two" }), signal));
  await assert.rejects(readProductTypes(async cursor => ({ items: [{ ...saved, id: cursor ? "b" : "a" }], revision: 1, nextCursor: cursor ? null : "two" }), signal));
});

test("late success after cancellation is never published; denial differs from transient failure", async () => {
  const controller = new AbortController();
  const deferred = Promise.withResolvers<typeof last>();
  const reading = readProductPolicy(() => deferred.promise, controller.signal);
  controller.abort();
  deferred.resolve(last);
  await assert.rejects(reading, { name: "AbortError" });
  for (const code of ["forbidden", "session_changed", "unauthenticated", "csrf_denied"]) assert.ok(productAccessLost(Object.assign(new Error(), { code })));
  assert.equal(productAccessLost(new Error("offline")), false);
});
