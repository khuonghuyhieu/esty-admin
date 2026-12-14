import { randomUUID } from "node:crypto";
import { strict as assert } from "node:assert";
import type { Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { sampleFields, type Definition, type Draft, type Samples, type SetupPort, type Supplier, type Template } from "../../src/features/fulfillment/supplier-setup";

function xml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
function letter(position: number): string {
  return position > 26 ? letter(Math.floor((position - 1) / 26)) + letter((position - 1) % 26 + 1) : String.fromCharCode(64 + position);
}
export function workbook(rows: string[][], input = false, name = "Supplier") {
  const ns = "http://schemas.openxmlformats.org/", rel = `${ns}officeDocument/2006/relationships`;
  const main = `${ns}spreadsheetml/2006/main`, pkg = `${ns}package/2006`;
  const sheets = input ? ["Other", name] : [name];
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const parts: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(`<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/s${i}.xml" ContentType="${type}.worksheet+xml"/>`).join("")}</Types>`),
    "_rels/.rels": strToU8(`<Relationships xmlns="${pkg}/relationships"><Relationship Id="r1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${sheets.map((sheet, i) => `<sheet name="${xml(sheet).replaceAll('"', '&quot;')}" sheetId="${i + 1}" r:id="r${i}"/>`).join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<Relationships xmlns="${pkg}/relationships">${sheets.map((_, i) => `<Relationship Id="r${i}" Type="${rel}/worksheet" Target="worksheets/s${i}.xml"/>`).join("")}</Relationships>`),
  };
  sheets.forEach((_, i) => {
    const data = input && !i ? [["Other"]] : rows;
    const cells = data.map((row, r) => `<row r="${r + 1}">${row.map((cell, c) => `<c r="${letter(c + 1)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${xml(cell)}</t></is></c>`).join("")}</row>`).join("");
    const dropdown = input && i ? '<dataValidations count="1"><dataValidation type="list" sqref="A2:A3"><formula1>&quot;Blue,Red&quot;</formula1></dataValidation></dataValidations>' : "";
    parts[`xl/worksheets/s${i}.xml`] = strToU8(`<worksheet xmlns="${main}"><sheetData>${cells}</sheetData>${dropdown}</worksheet>`);
  });
  return Buffer.from(zipSync(parts));
}

export async function installProbe(page: Page) {
  // Load in Playwright's Node runtime, not the ES2017 web compilation graph.
  const api = "../../../api/src/fulfillment";
  const { compileProjection } = await import(`${api}/projection.ts`);
  const { renderCsv } = await import(`${api}/render.ts`);
  const suppliers = new Map<string, Supplier>();
  const templates = new Map<string, { supplierId: string; template: Template; draftId?: string }>();
  const versions = new Map<string, Definition>();
  const drafts = new Map<string, {
    supplierId: string; templateId: string; templateRevision: number; base: string | null;
    draft: Draft; definition: Definition; examples: Samples; receipt?: string;
  }>();
  function resolveDraft(id: string, revision: number) {
    const state = drafts.get(id);
    assert.ok(state, "Unknown or published draft");
    const binding = templates.get(state.templateId);
    assert.ok(binding && binding.supplierId === state.supplierId && binding.draftId === id, "Wrong template");
    const { template } = binding;
    assert.equal(template.revision, state.templateRevision, "Stale template");
    assert.equal(template.currentVersionId, state.base, "Stale version");
    assert.equal(template.draftRevision, revision, "Stale revision");
    assert.equal(state.draft.revision, revision, "Stale draft");
    return { state, binding, template };
  }
  const probe: Omit<SetupPort, "test"> = {
    async supplier(id, input) {
      const old = suppliers.get(id);
      assert.equal(input.expectedRevision, old?.revision ?? 0);
      const supplier = { id, ...input, revision: input.expectedRevision + 1, templates: old?.templates ?? [], assignments: old?.assignments ?? {} };
      suppliers.set(id, supplier);
      return supplier;
    },
    async assign(id, shop, input) {
      const supplier = suppliers.get(id);
      assert.ok(supplier);
      assert.equal(input.expectedRevision, supplier.assignments[shop]?.revision ?? 0);
      supplier.assignments[shop] = { enabled: input.enabled, revision: input.expectedRevision + 1 };
      return supplier;
    },
    async template(supplierId, id, input) {
      const supplier = suppliers.get(supplierId);
      assert.ok(supplier);
      const old = templates.get(id);
      assert.ok(!old || old.supplierId === supplierId, "Wrong supplier");
      assert.equal(input.expectedRevision, old?.template.revision ?? 0);
      const template = { id, ...input, revision: input.expectedRevision + 1, currentVersionId: old?.template.currentVersionId ?? null, digest: old?.template.digest, draftRevision: old?.template.draftRevision ?? 0 };
      templates.set(id, { supplierId, template, draftId: old?.draftId });
      supplier.templates = [...supplier.templates.filter(entry => entry.id !== id), template];
      return template;
    },
    async version(id) {
      const version = versions.get(id);
      assert.ok(version);
      return version;
    },
    async draft(templateId, input, examples) {
      const binding = templates.get(templateId);
      assert.ok(binding);
      const { template, supplierId } = binding;
      assert.equal(input.expectedRevision, template.draftRevision, "Stale revision");
      assert.equal(input.baseVersionId, template.currentVersionId, "Stale version");
      assert.equal(input.mappingsConfirmed, true);
      assert.ok(Object.keys(examples.fields).every(key => sampleFields.some(field => key === field)), "Invalid override");
      const definition = structuredClone(input.definition);
      const previous = template.currentVersionId && versions.get(template.currentVersionId);
      const diff: string[] = [];
      if (previous && previous.format !== definition.format) diff.push(`${previous.format} → ${definition.format}`);
      for (let i = 0; i < Math.max(previous ? previous.columns.length : 0, definition.columns.length); i++) {
        const before = previous ? previous.columns[i] : undefined, after = definition.columns[i];
        if (JSON.stringify(before) !== JSON.stringify(after)) diff.push(`#${i + 1} ${!before ? "Added" : !after ? "Removed" : "Changed"}: ${before?.label || "(blank)"} → ${after?.label || "(blank)"}`);
      }
      const facts = { transactionId: "100", receiptId: "200", quantity: "1", sku: "POSTER", ...examples.fields };
      const edits = Object.entries(examples.manual).map(([position, value]) => ({ transactionId: facts.transactionId, position: Number(position), versionId: "sample", value }));
      const { grid, issues } = compileProjection("sample", definition)([facts], edits);
      const draftId = binding.draftId ?? randomUUID();
      const draft: Draft = { draftId, revision: template.draftRevision + 1, digest: randomUUID(), sample: grid[0], diff, issues: issues.map((issue: { transactionId: string; position: number; code: string }) => `Item ${issue.transactionId}, column ${issue.position}: ${issue.code}. Correct the mapping or synthetic value.`) };
      template.draftRevision = draft.revision;
      binding.draftId = draftId;
      drafts.set(draftId, { supplierId, templateId, templateRevision: template.revision, base: template.currentVersionId, definition, draft, examples: structuredClone(examples) });
      return draft;
    },
    async publish(id, input) {
      const { state, binding, template } = resolveDraft(id, input.expectedRevision);
      assert.equal(input.expectedCurrentVersionId, state.base, "Stale version");
      assert.ok(state.receipt && input.testReceipt === state.receipt, "Invalid receipt");
      assert.ok(input.acceptDiff && input.acknowledgeDownload);
      const versionId = randomUUID();
      versions.set(versionId, state.definition);
      template.currentVersionId = versionId;
      template.digest = state.draft.digest;
      template.draftRevision = 0;
      template.revision++;
      drafts.delete(id);
      delete binding.draftId;
      return { versionId, revision: template.revision, digest: state.draft.digest };
    },
  };
  for (const [key, fn] of Object.entries(probe)) await page.exposeFunction(`probe_${key}`, fn);
  await page.addInitScript(keys => Object.assign(window, { setupProbe: Object.fromEntries(keys.map(key => [key, Reflect.get(window, `probe_${key}`)])) }), Object.keys(probe));
  async function download(id: string, input: Parameters<SetupPort["test"]>[1]) {
    const { state } = resolveDraft(id, input.expectedRevision);
    assert.equal(input.sample, "synthetic-order");
    assert.deepEqual(input.sampleValues, state.examples);
    assert.equal(state.draft.issues.length, 0);
    const { definition, draft: { sample } } = state;
    const headers = definition.columns.map(c => c.label);
    const bytes = definition.format === "csv" ? renderCsv(headers, [sample]) : workbook([headers, sample], false, definition.sheet);
    state.receipt = randomUUID();
    return { bytes: [...bytes], receipt: state.receipt };
  }
  await page.exposeFunction("downloadProbe", download);
  return { ...probe, download };
}
