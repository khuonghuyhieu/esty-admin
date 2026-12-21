import assert from "node:assert/strict";
import test from "node:test";
import { readSupplierPreset, readTemplatePreset, templateJson } from "../../src/features/fulfillment/supplier-preset.ts";
import type { Definition, Supplier } from "../../src/features/fulfillment/supplier-setup.ts";

const supplier: Supplier = { id: crypto.randomUUID(), name: "Studio", code: "ART", active: true, revision: 8, templates: [], assignments: {} };
const definition: Definition = { language: 1, format: "xlsx", sheet: "Packing", headerRow: 1, dataStart: 2, dataEnd: 3,
  excludeRows: [], omissions: [], columns: [{ position: 1, label: "Item", map: { op: "lookup", table: "Options",
    keys: ["variation:Pack", "variation:Style"], return: "variantId" }, editable: false }],
  lookups: { Options: [{ "variation:Pack": "One", "variation:Style": "Blue", variantId: "001" }] } };
const template = { name: "Sheet", definition };
const file = (value: string) => new File([value], "template.json");

test("custom URL presets preserve exact canonical names and count Unicode code points", async () => {
  const custom = (name: string): Definition => ({ ...definition, columns: [
    { position: 1, label: "Art", map: { op: "designCatalog", field: `extra:${name}` } },
  ] });
  for (const name of ["Back:É", "back:É", "𐐀".repeat(60)]) {
    const value = { ...template, definition: custom(name) };
    const json = templateJson(supplier, value);
    assert.deepEqual(await readTemplatePreset(json, "ART"), value);
    assert.deepEqual((await readSupplierPreset(file(json), [])).template, value);
  }
  for (const name of ["", " side", "side ", "e\u0301", "x\u0085y", "𐐀".repeat(61)]) {
    await assert.rejects(readTemplatePreset(templateJson(supplier, { ...template, definition: custom(name) }), "ART"));
  }
});

test("template import extracts only the matching layout and never relaxes Add supplier uniqueness", async () => {
  const json = templateJson(supplier, template);
  assert.deepEqual(JSON.parse(json), { schema: 1, supplier: { name: "Studio", code: "ART" }, template });
  assert.deepEqual(await readTemplatePreset(json, "ART"), template);
  assert.deepEqual(await readTemplatePreset(file(templateJson({ code: "art", name: "Earlier name" }, template)), "ART"), template);
  assert.equal(await readTemplatePreset(file(json), "OTHER"), null);
  assert.match((await readSupplierPreset(file(json), [supplier])).issue!, /already belongs/);
});

test("file and text imports reject foreign fields, unsafe layouts, malformed input and excess UTF-8 bytes", async () => {
  const raw = { schema: 1, supplier: { name: "Studio", code: "ART" }, template };
  const json = JSON.stringify(raw);
  const exact = json.padEnd(256 * 1024);
  assert.deepEqual(await readTemplatePreset(exact, "ART"), template);
  for (const input of ["{", exact + " ", JSON.stringify({ ...raw, supplier }), JSON.stringify({ ...raw, template: { ...template, id: supplier.id } }),
    JSON.stringify({ ...raw, template: { ...template, definition: { ...definition, lookups: {} } } }),
    JSON.stringify({ ...raw, template: { ...template, definition: { ...definition, sheet: "bad/sheet" } } }),
    exact.slice(0, -1).replace("Studio", "漢字工房")]) {
    await assert.rejects(readTemplatePreset(input, "ART"));
    await assert.rejects(readTemplatePreset(file(input), "ART"));
  }
});
