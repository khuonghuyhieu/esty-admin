import type { DynamicClient, DynamicResult } from "./dynamic-client.ts";
import type { OrderVersion } from "./order-projection.ts";
import { checkLegacyVersion } from "./legacy-definition.ts";
import type { RoutingSupplier } from "./supplier-routing.ts";

export type OrderDirectory = { directory: RoutingSupplier[]; versions: Map<string, OrderVersion>; needsBp: boolean };

export async function loadOrderDirectory(client: Pick<DynamicClient, "directory" | "version">, shopId: string): Promise<OrderDirectory> {
  const directory: RoutingSupplier[] = [];
  const versions = new Map<string, OrderVersion>();
  const seen = new Set<string>();
  const cursors = new Set<string>();
  let needsBp = false;
  let cursor: string | undefined;
  do {
    const page: DynamicResult<"directory"> = await client.directory(shopId, cursor, 50);
    const reads: (() => Promise<void>)[] = [];
    for (const supplier of page.suppliers) {
      if (seen.has(supplier.id)) throw new Error("Directory changed");
      seen.add(supplier.id);
      const assigned = supplier.assignment.enabled && supplier.assignment.revision > 0;
      const templates = supplier.templates.flatMap(template => {
        const versionId = template.currentVersionId;
        if (!template.active || !versionId || !template.format) return [];
        if (supplier.active && assigned) reads.push(async () => {
          const version = await client.version(versionId);
          if (version.versionId !== versionId || version.supplierId !== supplier.id || version.templateId !== template.id
            || version.supplierRevision !== supplier.revision || version.templateRevision !== template.revision
            || version.definition.format !== template.format || versions.has(versionId)) throw new Error("Published version changed");
          checkLegacyVersion(version);
          if ("renderer" in version.definition) {
            if (!supplier.builtinBp) throw new Error("Invalid built-in supplier");
            needsBp = true;
          }
          versions.set(versionId, version);
        });
        return [{ id: template.id, name: template.name, active: true, currentVersionId: versionId, format: template.format }];
      });
      directory.push({ id: supplier.id, name: supplier.name, code: supplier.code, active: supplier.active, revision: supplier.revision,
        assigned, assignmentRevision: supplier.assignment.revision, templates });
    }
    for (let i = 0; i < reads.length; i += 4) await Promise.all(reads.slice(i, i + 4).map(read => read()));
    cursor = page.nextCursor ?? undefined;
    if (cursor && cursors.has(cursor)) throw new Error("Directory stalled");
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return { directory, versions, needsBp };
}
