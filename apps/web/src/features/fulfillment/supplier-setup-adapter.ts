import type { Definition, SetupPort, Supplier, Template } from "./supplier-setup.ts";

type DirectoryEntry = Omit<Supplier, "assignments" | "templates"> & {
  builtinBp: boolean;
  assignment: { enabled: boolean; revision: number };
  templates: (Omit<Template, "digest" | "draftRevision"> & { format: Definition["format"] | null; draftRevision?: number })[];
};

// Structural subset of the authenticated dynamic client. The host owns session and CSRF handling.
export interface SetupClient {
  directory(shopId: string, cursor?: string, limit?: number, view?: "management"): Promise<{ suppliers: DirectoryEntry[]; nextCursor: string | null }>;
  version(id: string): Promise<{ versionId: string; supplierId: string; templateId: string; supplierRevision: number; templateRevision: number; digest: string; definition: unknown }>;
  putSupplier: SetupPort["supplier"];
  putAssignment: SetupPort["assign"];
  putTemplate: SetupPort["template"];
  saveDraft: SetupPort["draft"];
  testDraft(id: string, body: Parameters<SetupPort["test"]>[1]): Promise<{ blob: Blob; filename: string; sha256: string; receipt: string }>;
  publishDraft: SetupPort["publish"];
}

const messages: Record<string, string> = {
  revision_conflict: "Settings changed or the supplier code is taken. Reload settings before editing again.",
  not_found: "This record is no longer available. Reload settings.",
  invalid_request: "Check the input, layout, mapping rules and synthetic values before retrying.",
  too_large: "The request is too large. Reduce the layout, lookup rows or synthetic values.",
  invalid_export: "The sample failed validation. Check required fields, manual values and allowed choices.",
  reconnect_required: "Reconnect the Etsy shop before changing assignments.",
  dependency_unavailable: "The service is unavailable. Check settings before retrying.",
};
export function setupFailure(error: unknown) {
  const code = error && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : "";
  const denied = ["unauthenticated", "forbidden", "session_changed", "csrf_denied"].includes(code);
  return { denied, message: denied ? "Access changed. Check your session and reload settings." : Object.hasOwn(messages, code) ? messages[code] : "Result unconfirmed. Reload settings before retrying." };
}

export function setupAdapter(client: SetupClient): SetupPort {
  return {
    async directory(shop) {
      const rows: Supplier[] = [];
      const seen = new Set<string>();
      let cursor: string | undefined;
      do {
        const page = await client.directory(shop, cursor, 20, "management");
        for (const { assignment, templates, ...supplier } of page.suppliers) {
          const layouts = templates.map(template => {
            const revision = template.draftRevision;
            if (revision === undefined || !Number.isSafeInteger(revision) || revision < 0) throw new Error("Missing management revision");
            return { ...template, draftRevision: revision };
          });
          rows.push({ ...supplier, templates: layouts, assignments: { [shop]: assignment } });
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
      if (saved.id !== id || saved.revision !== body.expectedRevision + 1) throw new Error("Invalid supplier");
      return saved;
    },
    async assign(id, shop, body) {
      const saved = await client.putAssignment(id, shop, body);
      if (saved.supplierId !== id || saved.shopId !== shop || saved.revision !== body.expectedRevision + 1) throw new Error("Invalid assignment");
      return saved;
    },
    async template(supplier, id, body) {
      const saved = await client.putTemplate(supplier, id, body);
      if (saved.supplierId !== supplier || saved.id !== id || saved.revision !== body.expectedRevision + 1) throw new Error("Invalid template");
      return saved;
    },
    async version(id, supplierId, templateId) {
      const version = await client.version(id);
      if (version.versionId !== id || version.supplierId !== supplierId || version.templateId !== templateId) throw new Error("Invalid version");
      const definition = version.definition as Definition;
      if (definition.language !== 1 || !Array.isArray(definition.columns)) throw new Error("Invalid layout");
      return definition;
    },
    async draft(id, { expectedRevision, baseVersionId, definition, mappingsConfirmed }) {
      const saved = await client.saveDraft(id, { expectedRevision, baseVersionId, definition, mappingsConfirmed });
      if (saved.revision !== expectedRevision + 1) throw new Error("Invalid draft revision");
      return saved;
    },
    async test(id, body, format) {
      const { blob, filename, receipt } = await client.testDraft(id, body);
      const mime = format === "csv" ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      if (!receipt || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(receipt)
        || filename !== `sample.${format}` || blob.type.split(";")[0] !== mime || !blob.size || blob.size > 2 * 1024 * 1024) throw new Error("Invalid test attachment");
      return { file: blob, receipt };
    },
    publish: (id, body) => client.publishDraft(id, body),
  };
}
