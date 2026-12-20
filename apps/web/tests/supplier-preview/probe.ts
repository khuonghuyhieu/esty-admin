import { createHash, randomUUID } from "node:crypto";
import { installSession } from "./session";
import { layout } from "../e2e/fulfillment-fixture";
import type { DynamicResult } from "../../src/features/fulfillment/dynamic-client";
import { strict as assert } from "node:assert";
import type { Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import type { Definition, SetupPort, Supplier, Template } from "../../src/features/fulfillment/supplier-setup";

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
  const builtinId = randomUUID(), builtinTemplate = randomUUID(), seed = randomUUID();
  await page.route("**/api/app/integrations/etsy", route => route.fulfill({ json: {
    connectionId: randomUUID(), state: "active", revision: 1, shopId: "71", etsyUserId: "72",
    verifiedAt: null, observedAt: null, attemptPhase: null, outcome: null,
  } }));
  // Load in Playwright's Node runtime, not the ES2017 web compilation graph.
  const api = "../../../api/src/fulfillment";
  const { normalizedDefinition, renderExample } = await import(`${api}/management-definition.ts`);
  const { renderXlsx } = await import(`${api}/render.ts`);
  const { templateDigest } = await import(`${api}/template-versions.ts`);
  const suppliers = new Map<string, Supplier>();
  const templates = new Map<string, { supplierId: string; template: Template }>();
  const versions = new Map<string, Definition>();
  const classic: Template = { id: builtinTemplate, name: "Classic", active: true, revision: 1, currentVersionId: seed, format: "csv" };
  templates.set(builtinTemplate, { supplierId: builtinId, template: classic });
  suppliers.set(builtinId, { id: builtinId, name: "BurgerPrints", code: "BP", active: true, revision: 1,
    builtinBp: true, assignments: { "71": { enabled: true, revision: 1 } }, templates: [classic] });
  function deactivateOthers(supplier: Supplier, id: string) {
    for (const item of supplier.templates) if (item.id !== id && item.active) {
      item.active = false;
      item.revision++;
    }
  }
  const probe: Omit<SetupPort, "directory" | "downloadExample" | "version" | "assetNames"> & { version(id: string): Promise<Definition> } = {
    async supplier(id, input) {
      const old = suppliers.get(id);
      assert.equal(input.expectedRevision, old?.revision ?? 0, "Stale supplier");
      const { expectedRevision, ...fields } = input;
      const saved = { id, ...fields, revision: expectedRevision + 1 };
      suppliers.set(id, { ...saved, builtinBp: old?.builtinBp ?? false, templates: old?.templates ?? [], assignments: old?.assignments ?? {} });
      return saved;
    },
    async assign(id, shop, input) {
      const supplier = suppliers.get(id);
      assert.ok(supplier);
      assert.equal(input.expectedRevision, supplier.assignments[shop]?.revision ?? 0);
      supplier.assignments[shop] = { enabled: input.enabled, revision: input.expectedRevision + 1 };
      return { supplierId: id, shopId: shop, ...supplier.assignments[shop] };
    },
    async activate(supplierId, input) {
      const supplier = suppliers.get(supplierId);
      const template = supplier?.templates.find(item => item.id === input.id);
      assert.ok(supplier && template?.currentVersionId && template.currentVersionId !== seed);
      assert.equal(input.revision, template.revision, "Stale revision");
      assert.equal(input.name, template.name);
      deactivateOthers(supplier, input.id);
      template.active = true;
      template.revision++;
    },
    async saveVersion(supplierId, id, input) {
      const supplier = suppliers.get(supplierId);
      assert.ok(supplier);
      const old = templates.get(id);
      assert.ok(!old || old.supplierId === supplierId, "Wrong supplier");
      assert.equal(input.expectedRevision, old?.template.revision ?? 0, "Stale revision");
      assert.equal(input.baseVersionId, old?.template.currentVersionId ?? null, "Stale version");
      const versionId = randomUUID();
      const { definition } = normalizedDefinition(input.definition, versionId);
      const template: Template = {
        id, name: input.name ?? old?.template.name ?? `Template ${supplier.templates.length + 1}`,
        revision: input.expectedRevision + 1, active: true, currentVersionId: versionId, format: definition.format,
      };
      deactivateOthers(supplier, id);
      versions.set(versionId, definition);
      templates.set(id, { supplierId, template });
      supplier.templates = [...supplier.templates.filter(entry => entry.id !== id), template];
      return { versionId, revision: template.revision, digest: templateDigest(definition) };
    },
    async version(id) {
      const version = versions.get(id);
      assert.ok(version);
      return version;
    },
  };
  await page.route("**/api/app/fulfillment/**", async route => {
    const request = route.request(), url = new URL(request.url());
    const [resource, id, action, target] = url.pathname.split("/").slice(4);
    const method = request.method();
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
        const shop = url.searchParams.get("shopId");
        assert.ok(shop === null || shop === "71");
        assert.equal(url.searchParams.get("view"), "management");
        const rows = Array.from(suppliers.values(), ({ assignments, templates, ...row }) => ({
          ...row, builtinBp: !!row.builtinBp, assignment: (shop ? assignments[shop] : undefined) ?? { enabled: false, revision: 0 },
          templates: templates.map(template => ({ ...template, draftRevision: 0 })),
        }));
        return json({ suppliers: rows, nextCursor: null });
      }
      if (method === "GET" && resource === "versions") {
        if (id === seed) return json({ versionId: seed, templateId: builtinTemplate, supplierId: builtinId,
          templateRevision: 1, supplierRevision: 1, configurationRevision: 0, digest: "a".repeat(64),
          definition: { language: 1, format: "csv", renderer: "bp-v1", headers: layout.headers, positions: Object.values(layout.positions) },
        } satisfies DynamicResult<"version">);
        const definition = await probe.version(id);
        const binding = [...templates.values()].find(entry => entry.template.currentVersionId === id)!;
        return json({ versionId: id, templateId: binding.template.id, supplierId: binding.supplierId,
          templateRevision: binding.template.revision, supplierRevision: suppliers.get(binding.supplierId)!.revision,
          configurationRevision: 1, digest: templateDigest(definition), definition } satisfies DynamicResult<"version">);
      }
      if (method === "PUT" && resource === "directory") {
        if (action === "shops") return json(await probe.assign(id, target, body));
        if (action === "templates" && url.pathname.endsWith("/version")) return json(await probe.saveVersion(id, target, body));
        if (action === "templates") {
          const binding = templates.get(target);
          assert.ok(binding && binding.supplierId === id);
          const template = binding.template;
          assert.deepEqual(body, { name: template.name, active: true, expectedRevision: body.expectedRevision });
          await probe.activate(id, { ...template, revision: body.expectedRevision });
          const { name, active, revision, currentVersionId } = template;
          return json({ supplierId: id, id: target, name, active, revision, currentVersionId });
        }
        if (!action) return json(await probe.supplier(id, body));
      }
      if (method === "POST" && resource === "templates" && id === "example") {
        assert.deepEqual(Object.keys(body), ["definition"]);
        const result = renderExample(body.definition, renderXlsx);
        return route.fulfill({ status: 200, body: result.bytes, contentType: result.contentType,
          headers: { "Content-Disposition": `attachment; filename="${result.filename}"`,
            "Content-Length": String(result.bytes.length), "X-Content-SHA256": createHash("sha256").update(result.bytes).digest("hex") } });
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
  return { ...probe, seedAmbiguous(supplierId: string, placeholder: boolean) {
    const supplier = suppliers.get(supplierId);
    assert.ok(supplier && supplier.templates.length > 1);
    for (const item of supplier.templates) item.active = true;
    if (placeholder) {
      supplier.templates[1].currentVersionId = null;
      supplier.templates[1].format = null;
    }
  } };
}
