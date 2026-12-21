import type { DynamicClient } from "./dynamic-client.ts";
import type { SetupPort, Supplier } from "./supplier-setup.ts";
import { editableVersion, isOrdinaryVersion } from "./template-bp.ts";
import { fulfillmentEnabled } from "./navigation.ts";
import { readAssetNames, usesCatalog } from "./design-assets.ts";

export type SetupClient = Pick<DynamicClient, "directory" | "version" | "putSupplier" | "putAssignment" | "putTemplate" | "saveVersion" | "downloadExample" | "designAssets">;

const messages: Record<string, string> = {
  catalog_disabled: "Design Catalog mappings are not available yet. Remove those mappings before saving.",
  revision_conflict: "Settings changed or the supplier code is taken. Reload settings before editing again.",
  not_found: "This record is no longer available. Reload settings.",
  invalid_request: "Check the name, layout and mapping rules before retrying.",
  too_large: "The request is too large. Reduce the layout or lookup rows.",
  invalid_export: "The example could not satisfy the mapping rules. Check required fields and allowed choices.",
  reconnect_required: "Reconnect the Etsy shop before changing assignments.",
  connection_changed: "The Etsy connection changed. Return to the supplier list and check the connected shop again.",
  code_taken: "This supplier code is already in use. Choose another code.",
  unsafe_template: "Remove unsafe content from the layout before saving.",
  dependency_unavailable: "The service is unavailable. Check settings before retrying.",
};
export function setupFailure(error: unknown) {
  const code = error && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : "";
  const denied = ["unauthenticated", "forbidden", "session_changed", "csrf_denied"].includes(code);
  return { denied, message: denied ? "Access changed. Check your session and reload settings." : Object.hasOwn(messages, code) ? messages[code] : "Result unconfirmed. Reload settings before retrying." };
}

export function setupAdapter(client: SetupClient): SetupPort {
  async function readVersion(id: string, supplierId: string, templateId: string) {
    const version = await client.version(id);
    if (version.versionId !== id || version.supplierId !== supplierId || version.templateId !== templateId) throw new Error("Invalid version");
    return version.definition;
  }
  return {
    assetNames: () => readAssetNames(client.designAssets),
    async directory(shop) {
      const rows: Supplier[] = [];
      const seen = new Set<string>();
      let cursor: string | undefined;
      do {
        const page = await client.directory(shop, cursor, 20, "management");
        for (const { assignment, templates, ...supplier } of page.suppliers) {
          const layouts: Supplier["templates"] = [];
          for (const { draftRevision, ...template } of templates) {
            if (draftRevision === undefined) throw new Error("Expected management directory");
            // Management keeps historical BP IDs for optimistic writes, even when Orders cannot use them.
            const needsUpload = supplier.builtinBp && shop === undefined && !!template.currentVersionId &&
              !isOrdinaryVersion(await readVersion(template.currentVersionId, supplier.id, template.id));
            layouts.push({ ...template, needsUpload });
          }
          rows.push({ ...supplier, templates: layouts, assignments: shop === undefined ? {} : { [shop]: assignment } });
        }
        if (page.nextCursor === null) break;
        if (!/^[A-Za-z0-9_-]{135}$/.test(page.nextCursor) || seen.has(page.nextCursor)) throw new Error("Invalid directory cursor");
        cursor = page.nextCursor;
        seen.add(cursor);
      } while (true);
      return rows;
    },
    async supplier(id, body) {
      const saved = await client.putSupplier(id, body);
      if (saved.id !== id || saved.active !== body.active || saved.revision !== body.expectedRevision + 1) throw new Error("Invalid supplier");
      return saved;
    },
    async assign(id, shop, body) {
      const saved = await client.putAssignment(id, shop, body);
      if (saved.supplierId !== id || saved.shopId !== shop || saved.enabled !== body.enabled || saved.revision !== body.expectedRevision + 1) throw new Error("Invalid assignment");
      return saved;
    },
    async version(id, supplierId, templateId, builtinBp) {
      return editableVersion(await readVersion(id, supplierId, templateId), builtinBp);
    },
    async activate(supplierId, template) {
      if (!template.currentVersionId || template.needsUpload) throw new Error("Missing saved template");
      const { id, name, revision, currentVersionId } = template;
      const saved = await client.putTemplate(supplierId, id, { name, active: true, expectedRevision: revision });
      if (saved.supplierId !== supplierId || saved.id !== id || saved.name !== name || !saved.active ||
        saved.currentVersionId !== currentVersionId || saved.revision !== revision + 1) throw new Error("Unconfirmed activation");
    },
    async saveVersion(supplier, id, body) {
      if (!fulfillmentEnabled("/design-catalog") && usesCatalog(body.definition)) {
        throw Object.assign(new Error("Design Catalog unavailable"), { code: "catalog_disabled" });
      }
      const saved = await client.saveVersion(supplier, id, body);
      if (saved.revision !== body.expectedRevision + 1) throw new Error("Unconfirmed save");
      return saved;
    },
    async downloadExample(definition) {
      const { blob, filename } = await client.downloadExample({ definition });
      const { format } = definition;
      const mime = format === "csv" ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      if (filename !== `sample.${format}` || blob.type.split(";")[0] !== mime || !blob.size || blob.size > 2 * 1024 * 1024) throw new Error("Invalid example");
      return blob;
    },
  };
}
