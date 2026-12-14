import type { Item } from "./model.ts";
import { routeSupplierLines, type RoutingChoice, type RoutingSupplier } from "./supplier-routing.ts";

export type OrderLine = Item & { blocked?: boolean };

const messages = {
  missing_suffix: "Missing SKU suffix. Choose a supplier.",
  unknown_supplier: "Unknown supplier. Choose a supplier.",
  inactive_supplier: "Inactive supplier. Choose another supplier.",
  unassigned_supplier: "Not assigned to this shop. Choose another supplier.",
  no_template: "No published template. Choose another supplier.",
  choose_template: "Choose a template.",
  stale_version: "Template changed. Choose a current version.",
  already_exported: "Already exported. Remove this item.",
  blocked_source: "Source conflict. Remove this item.",
};

export function reviewOrders(directory: readonly RoutingSupplier[], lines: readonly OrderLine[],
  choices: ReadonlyMap<string, RoutingChoice>, knownExports?: ReadonlySet<string>) {
  const { groups, exceptions, eligible } = routeSupplierLines(directory, lines, choices, knownExports);
  const routed = new Map(groups.flatMap(group => group.lines.map(line => [line, group] as const)));
  const issues = new Map(exceptions.map(exception => [exception.line, exception]));
  const rows = lines.map(line => {
    const group = routed.get(line);
    const exception = issues.get(line);
    const supplier = group?.supplier ?? exception?.supplier;
    return {
      line, supplier, template: group?.template, templates: supplier && eligible.get(supplier),
      message: exception && messages[exception.issue],
      locked: exception?.issue === "already_exported" || exception?.issue === "blocked_source",
    };
  });
  return { rows, groups, suppliers: [...eligible.keys()], unresolved: exceptions.length };
}
