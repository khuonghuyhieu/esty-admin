import { createHash, randomUUID } from "node:crypto";
import { installSession } from "./session";
import { FulfillmentFixture } from "../e2e/fulfillment-fixture";
import type { DynamicResult } from "../../src/features/fulfillment/dynamic-client";
import { strict as assert } from "node:assert";
import type { Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import type { Definition, Draft, SetupPort, Supplier, Template } from "../../src/features/fulfillment/supplier-setup";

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

export async function installProbe(page: Page, member = false) {
  const auth = await installSession(page, member);
  const legacy = new FulfillmentFixture();
  legacy.assignment.shopId = "71";
  await page.route("**/api/app/integrations/etsy", route => route.fulfill({ json: {
    connectionId: randomUUID(), state: "active", revision: 1, shopId: "71", etsyUserId: "72",
    verifiedAt: null, observedAt: null, attemptPhase: null, outcome: null,
  } }));
  // Load in Playwright's Node runtime, not the ES2017 web compilation graph.
  const api = "../../../api/src/fulfillment";
  const { normalizedDefinition, renderSample } = await import(`${api}/management-definition.ts`);
  const { renderXlsx } = await import(`${api}/render.ts`);
  const { diffTemplateDraft, templateDigest } = await import(`${api}/template-versions.ts`);
  const suppliers = new Map<string, Supplier>();
  const templates = new Map<string, { supplierId: string; template: Template; draftId?: string }>();
  const versions = new Map<string, Definition>();
  const drafts = new Map<string, {
    supplierId: string; templateId: string; base: string | null;
    draft: Draft; definition: Definition; receipts: Set<string>;
  }>();
  function resolveDraft(id: string, revision: number) {
    const state = drafts.get(id);
    assert.ok(state, "Unknown or published draft");
    const binding = templates.get(state.templateId);
    assert.ok(binding && binding.supplierId === state.supplierId && binding.draftId === id, "Wrong template");
    const { template } = binding;
    assert.equal(template.currentVersionId, state.base, "Stale version");
    assert.equal(template.draftRevision, revision, "Stale revision");
    assert.equal(state.draft.revision, revision, "Stale draft");
    return { state, binding, template };
  }
  const probe: Omit<SetupPort, "directory" | "test" | "version"> & { version(id: string): Promise<Definition> } = {
    async supplier(id, input) {
      const old = suppliers.get(id);
      assert.equal(input.expectedRevision, old?.revision ?? 0, "Stale supplier");
      const { expectedRevision, ...fields } = input;
      const saved = { id, ...fields, revision: expectedRevision + 1 };
      suppliers.set(id, { ...saved, templates: old?.templates ?? [], assignments: old?.assignments ?? {} });
      return saved;
    },
    async assign(id, shop, input) {
      const supplier = suppliers.get(id);
      assert.ok(supplier);
      assert.equal(input.expectedRevision, supplier.assignments[shop]?.revision ?? 0);
      supplier.assignments[shop] = { enabled: input.enabled, revision: input.expectedRevision + 1 };
      return { supplierId: id, shopId: shop, ...supplier.assignments[shop] };
    },
    async template(supplierId, id, input) {
      const supplier = suppliers.get(supplierId);
      assert.ok(supplier);
      const old = templates.get(id);
      assert.ok(!old || old.supplierId === supplierId, "Wrong supplier");
      assert.equal(input.expectedRevision, old?.template.revision ?? 0);
      const { expectedRevision, ...fields } = input;
      const saved = { id, ...fields, revision: expectedRevision + 1, currentVersionId: old?.template.currentVersionId ?? null };
      const template = { ...saved, draftRevision: old?.template.draftRevision ?? 0 };
      templates.set(id, { supplierId, template, draftId: old?.draftId });
      supplier.templates = [...supplier.templates.filter(entry => entry.id !== id), template];
      return { supplierId, ...saved };
    },
    async version(id) {
      const version = versions.get(id);
      assert.ok(version);
      return version;
    },
    async draft(templateId, input) {
      const binding = templates.get(templateId);
      assert.ok(binding);
      const { template, supplierId } = binding;
      assert.equal(input.expectedRevision, template.draftRevision, "Stale revision");
      assert.equal(input.baseVersionId, template.currentVersionId, "Stale version");
      assert.equal(input.mappingsConfirmed, true);
      assert.deepEqual(Object.keys(input).sort(), ["baseVersionId", "definition", "expectedRevision", "mappingsConfirmed"]);
      const draftId = binding.draftId ?? randomUUID();
      const { definition } = normalizedDefinition(input.definition, draftId);
      const previous = template.currentVersionId ? versions.get(template.currentVersionId) : null;
      const draft: Draft = { draftId, revision: template.draftRevision + 1, digest: templateDigest(definition), diff: diffTemplateDraft(previous, definition), issues: [] };
      template.draftRevision = draft.revision;
      binding.draftId = draftId;
      drafts.set(draftId, { supplierId, templateId, base: template.currentVersionId, definition, draft, receipts: new Set() });
      return draft;
    },
    async publish(id, input) {
      const { state, binding, template } = resolveDraft(id, input.expectedRevision);
      assert.equal(input.expectedCurrentVersionId, state.base, "Stale version");
      assert.ok(state.receipts.has(input.testReceipt), "Invalid receipt");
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
  async function download(id: string, input: Parameters<SetupPort["test"]>[1]) {
    const { state } = resolveDraft(id, input.expectedRevision);
    assert.equal(input.sample, "synthetic-order");
    const attachment = renderSample(id, normalizedDefinition(state.definition, id), input.sampleValues, renderXlsx);
    const receipt = randomUUID();
    state.receipts.add(receipt);
    return { ...attachment, receipt };
  }
  await page.route("**/api/app/fulfillment/**", async route => {
    const request = route.request(), url = new URL(request.url());
    const [resource, id, action, target] = url.pathname.split("/").slice(4);
    const method = request.method();
    if (resource === "suppliers") return route.fulfill(await legacy.respond(request.url(), method, request.postDataJSON()));
    assert.equal(request.headers()["x-session-generation"], auth.generation);
    const body = request.postDataJSON();
    if (method !== "GET") {
      assert.equal(request.headers()["x-csrf-token"], auth.csrf);
      assert.equal(body.generation, auth.generation);
      delete body.generation;
    }
    const json = (value: unknown) => route.fulfill({ status: 200, json: value });
    try {
      if (method === "GET" && resource === "directory") {
        assert.equal(url.searchParams.get("shopId"), "71");
        assert.equal(url.searchParams.get("view"), "management");
        const rows = Array.from(suppliers.values(), ({ assignments, templates, ...row }) => ({
          ...row, builtinBp: false, assignment: assignments["71"] ?? { enabled: false, revision: 0 },
          templates: templates.map(({ id, name, revision, active, currentVersionId, draftRevision }) => ({
            id, name, revision, active, currentVersionId, draftRevision, format: currentVersionId ? versions.get(currentVersionId)?.format : null,
          })),
        }));
        return json({ suppliers: rows, nextCursor: null });
      }
      if (method === "GET" && resource === "versions") {
        const definition = await probe.version(id);
        const binding = [...templates.values()].find(entry => entry.template.currentVersionId === id)!;
        return json({ versionId: id, templateId: binding.template.id, supplierId: binding.supplierId,
          templateRevision: binding.template.revision, supplierRevision: suppliers.get(binding.supplierId)!.revision,
          configurationRevision: 1, digest: templateDigest(definition), definition } satisfies DynamicResult<"version">);
      }
      if (method === "PUT" && resource === "directory") {
        if (action === "shops") return json(await probe.assign(id, target, body));
        if (action === "templates") return json(await probe.template(id, target, body));
        if (!action) return json(await probe.supplier(id, body));
      }
      if (method === "PUT" && resource === "templates" && action === "draft") return json(await probe.draft(id, body));
      if (method === "POST" && resource === "template-drafts") {
        if (action === "publish") return json(await probe.publish(id, body));
        if (action === "test") {
          const result = await download(id, body);
          return route.fulfill({ status: 200, body: result.bytes, contentType: result.contentType,
            headers: { "X-Test-Receipt": result.receipt, "Content-Disposition": `attachment; filename="${result.filename}"`,
              "Content-Length": String(result.bytes.length), "X-Content-SHA256": createHash("sha256").update(result.bytes).digest("hex") } });
        }
      }
      throw new Error("Unexpected setup request");
    } catch (error) {
      if (error instanceof Error && error.name === "AppError" && "status" in error && "code" in error) {
        return route.fulfill({ status: Number(error.status), json: { code: error.code, requestId: randomUUID() } });
      }
      if (error instanceof assert.AssertionError && /Stale/.test(error.message)) {
        return route.fulfill({ status: 409, json: { code: "revision_conflict", requestId: randomUUID() } });
      }
      throw error;
    }
  });
  return { ...probe, download };
}
