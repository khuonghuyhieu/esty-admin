import type { DynamicClient, DynamicResult } from "./dynamic-client.ts";
import type { OrderVersion } from "./order-projection.ts";
import { isOrdinaryVersion } from "./template-bp.ts";
import type { RoutingSupplier, RoutingTemplate } from "./supplier-routing.ts";

export type OrderDirectory = { directory: RoutingSupplier[]; versions: Map<string, OrderVersion> };

export class OrderSettingsChanged extends Error {}

export function settingsFailure(error: unknown) {
  const changed = error instanceof OrderSettingsChanged || (error instanceof Error && "code" in error
    && (error.code === "revision_conflict" || error.code === "connection_changed"));
  return changed ? "Supplier settings or the connected shop changed. Refresh settings or return to exports."
    : "Could not load supplier settings. Refresh settings or return to exports.";
}

export async function loadOrderDirectory(client: Pick<DynamicClient, "directory" | "version">, shopId: string): Promise<OrderDirectory> {
  const directory: RoutingSupplier[] = [];
  const versions = new Map<string, OrderVersion>();
  const seen = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const page: DynamicResult<"directory"> = await client.directory(shopId, cursor, 50);
    const reads: (() => Promise<void>)[] = [];
    for (const supplier of page.suppliers) {
      if (seen.has(supplier.id)) throw new OrderSettingsChanged("Directory changed");
      seen.add(supplier.id);
      const assigned = supplier.assignment.enabled && supplier.assignment.revision > 0;
      const templates: RoutingTemplate[] = supplier.templates.flatMap(template => {
        const versionId = template.currentVersionId;
        if (!template.active || !versionId || !template.format) return [];
        if (supplier.active && assigned) reads.push(async () => {
          const version = await client.version(versionId);
          if (version.versionId !== versionId || version.supplierId !== supplier.id || version.templateId !== template.id
            || version.supplierRevision !== supplier.revision || version.templateRevision !== template.revision
            || version.definition.format !== template.format || versions.has(versionId)) throw new OrderSettingsChanged("Published version changed");
          if (version.configurationRevision < 1) throw new OrderSettingsChanged("Disconnected publication");
          if (!isOrdinaryVersion(version.definition)) {
            if (!supplier.builtinBp) throw new OrderSettingsChanged("Invalid publication");
            const index = templates.findIndex(entry => entry.currentVersionId === versionId);
            if (index >= 0) templates.splice(index, 1);
            return;
          }
          versions.set(versionId, { ...version, definition: version.definition });
        });
        return [{ id: template.id, name: template.name, active: true, currentVersionId: versionId, format: template.format }];
      });
      directory.push({ id: supplier.id, name: supplier.name, code: supplier.code, active: supplier.active, revision: supplier.revision,
        assigned, assignmentRevision: supplier.assignment.revision, templates });
    }
    for (let i = 0; i < reads.length; i += 2) await Promise.all([reads[i](), reads[i + 1]?.()]);
    cursor = page.nextCursor ?? undefined;
    if (cursor && cursors.has(cursor)) throw new Error("Directory stalled");
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return { directory, versions };
}
