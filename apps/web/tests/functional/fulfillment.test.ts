import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCatalog, draftView } from "../../src/features/fulfillment/adapter.ts";
import { configurationIssue, editKey, fields, pendingEdits, validateCell, type Configuration } from "../../src/features/fulfillment/model.ts";
import type { components } from "../../src/lib/api/generated.ts";

test("catalog CSV preserves quoted commas, escaped quotes, Unicode and leading zeroes", () => {
  assert.deepEqual(parseCatalog('sku,product,facility,color,size\r\n001,"Tee, \"\"été\"\"",Test,Natural,M\r\n'), [{ sku: "001", product: 'Tee, "été"', facility: "Test", color: "Natural", size: "M" }]);
  assert.throws(() => parseCatalog('sku,product,facility,color,size\n1,"unclosed,Test,Red,M'), /Close/);
  assert.throws(() => parseCatalog('sku,sku,facility,color,size\n1,Tee,Test,Red,M'), /headers/);
  assert.throws(() => parseCatalog('sku,product,facility,color,size\n1,Tee,Test,Red'), /five columns/);
});
test("variant pair order cannot bypass duplicate detection, while artwork codes retain leading zeroes", () => {
  const config: Configuration = { revision: 1, mappingRevision: 1, artworkRevision: 1, catalogRevision: 1, connectionRevision: 1, shops: [], enabled: true, shopId: "1", catalog: [], catalogNextOffset: null,
    rules: [{ variants: [{ option: "Color", value: "Natural" }, { option: "Size", value: "M" }], sku: "A" }, { variants: [{ option: "Size", value: "M" }, { option: "Color", value: "Natural" }], sku: "B" }],
    artwork: [{ code: "01", url: "https://example.test/01.png" }, { code: "1", url: "https://example.test/1.png" }] };
  assert.match(configurationIssue(config)!, /Duplicate variant/);
  config.rules.pop(); assert.equal(configurationIssue(config), null);
  config.artwork[1].code = "01"; assert.match(configurationIssue(config)!, /Duplicate artwork/);
});
test("receipt corrections share sibling keys but item corrections cannot leak to a sibling", () => {
  const first = { receiptId: "9007199254741000", transactionId: "9107199254741000" };
  const second = { ...first, transactionId: "9107199254741001" };
  const shipping = fields.find(field => field.key === "K")!, sku = fields.find(field => field.key === "E")!;
  assert.equal(editKey(first, shipping), editKey(second, shipping));
  assert.notEqual(editKey(first, sku), editKey(second, sku));
  assert.deepEqual(pendingEdits({ [editKey(first, shipping)]: "00123", [editKey(first, sku)]: null }), [
    { scope: "receipt", id: first.receiptId, field: "K", value: "00123" }, { scope: "item", id: first.transactionId, field: "E", value: null },
  ]);
  assert.equal(validateCell("K", "00123"), null);
  assert.equal(validateCell("C", "1.5"), "Enter a positive whole number.");
  assert.equal(validateCell("O", "http://example.test/file.png"), "Enter an HTTPS URL without credentials.");
});
test("incomplete enrichment cannot be mistaken for a ready preview and preserves exact pending IDs", () => {
  const draft: components["schemas"]["FulfillmentDraft"] = { id: "draft", shopId: "1", revision: 4, connectionRevision: 1, configurationRevision: 1,
    state: "reviewed", selection: [{ receiptId: "9007199254741001", transactionId: "9107199254741001" }], edits: [], rows: [], batchId: null, previewComplete: false, remainingReceiptIds: ["9007199254741001"] };
  const view = draftView(draft);
  assert.equal(view.previewComplete, false); assert.equal(view.revision, 4); assert.equal(view.state, "reviewed");
  assert.deepEqual(view.remainingReceiptIds, ["9007199254741001"]);
});
