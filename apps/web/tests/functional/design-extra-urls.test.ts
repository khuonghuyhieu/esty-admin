import assert from "node:assert/strict";
import test from "node:test";
import { prepareExtraUrls, validExtraUrls } from "../../src/features/fulfillment/design-catalog.ts";
import { workspace, workspaceResult } from "../../src/features/fulfillment/dynamic-workspace.ts";

const url = "https://assets.example.test/front.png";
const pair = { name: "Café", url };
const asset = { code: "SKU", designUrl: url, mockupUrl: null };
const update = { ...asset, name: null, archived: false, expectedRevision: 0, expectedCatalogRevision: 1 };

test("editor normalizes names, flags canonical duplicates and retains distinct case", () => {
  const { extraUrls, errors } = prepareExtraUrls([{ name: " Cafe\u0301 ", url }, pair, { name: "café", url }, { name: "\tBack", url: "http://example.test" }]);
  assert.deepEqual(extraUrls[0], pair);
  assert.match(errors[1].name!, /different name/);
  assert.deepEqual(errors[2], {});
  assert.ok(errors[3].name && errors[3].url);
});

test("updates preserve, clear and accept 50 named URLs; reads and writes reject 51", () => {
  const extraUrls = Array.from({ length: 50 }, (_, i) => ({ name: "🧵".repeat(58) + String(i).padStart(2, "0"), url }));
  assert.ok(workspace.putDesign.input(update));
  assert.ok(workspace.putDesign.input({ ...update, extraUrls: [] }));
  assert.ok(workspace.putDesign.input({ ...update, extraUrls }));
  assert.ok(!workspace.putDesign.input({ ...update, extraUrls: [...extraUrls, pair] }));
  assert.ok(!workspace.designAssets.output({ items: [{ ...asset, extraUrls: [...extraUrls, pair] }], nextCursor: null, revision: 1 }));
  for (const item of [asset, { ...asset, extraUrls }]) {
    assert.ok(workspace.designAssets.output({ items: [item], nextCursor: null, revision: 1 }));
    assert.ok(workspace.putDesign.output({ ...item, name: null, archived: false, revision: 1,
      id: "11111111-1111-4111-8111-111111111111", catalogId: "22222222-2222-4222-8222-222222222222" }));
  }
});

test("PUT matches returned URLs by name, distinguishes omission from clear and rejects swapped targets", () => {
  const back = { name: "Back", url: url + "?side=back" };
  const row = { ...asset, id: "design", catalogId: "catalog", name: null, archived: false, revision: 1 };
  const result = (body: unknown, extraUrls?: typeof pair[]) => workspaceResult("putDesign", new URL(url), body,
    extraUrls ? { ...row, extraUrls } : row, row.catalogId, row.id);
  const body = { ...update, extraUrls: [pair, back] };
  assert.ok(result(body, [back, pair]));
  assert.ok(!result(body, [{ ...pair, url: back.url }, { ...back, url }]));
  assert.ok(!result(body));
  assert.ok(result(update, [pair]));
  assert.ok(result({ ...update, extraUrls: [] }));
  assert.ok(!result({ ...update, extraUrls: [] }, [pair]));
});

test("reject malformed pairs, noncanonical names, duplicate names and unsafe destinations", () => {
  for (const extraUrls of [null, [null], [pair, pair], [{ ...pair, other: true }], [{ url }],
    ...["", " X", "Cafe\u0301", "A\u007f", "\ud800", "🧵".repeat(61)].map(name => [{ name, url }]),
    ...["http://example.test", "https://user@example.test", "https://example.test/a b", url + "x".repeat(2049)].map(url => [{ ...pair, url }])]) {
    assert.equal(validExtraUrls(extraUrls), false);
    assert.equal(workspace.designAssets.output({ items: [{ ...asset, extraUrls }], nextCursor: null, revision: 1 }), false);
  }
});
