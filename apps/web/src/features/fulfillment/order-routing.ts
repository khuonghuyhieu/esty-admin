import type { Item } from "./model.ts";
import { routeSupplierLines, type RoutingChoice, type RoutingSupplier, type RoutingTemplate } from "./supplier-routing.ts";

export type OrderLine = Item & { blocked?: boolean };

// Number only ambiguous labels, by immutable template ID rather than version or response order.
export function templateLabels(templates: readonly RoutingTemplate[]) {
  const groups = new Map<string, string[]>();
  for (const template of templates) {
    const label = `${template.name} · ${template.format.toUpperCase()}`;
    const ids = groups.get(label);
    if (ids) ids.push(template.id);
    else groups.set(label, [template.id]);
  }
  const labels = new Map<string, string>();
  for (const [label, ids] of groups) {
    if (ids.length === 1) labels.set(ids[0], label);
    else ids.sort().forEach((id, index) => labels.set(id, `${label} (${index + 1})`));
  }
  return labels;
}

const messages = {
  missing_suffix: "Missing SKU suffix. Choose a supplier.",
  unknown_supplier: "Unknown supplier. Choose a supplier.",
  inactive_supplier: "Inactive supplier.",
  unassigned_supplier: "Not assigned to this shop.",
  no_template: "No active template.",
  multiple_templates: "Multiple active templates.",
  already_exported: "Already exported. Remove this item.",
  blocked_source: "Source conflict. Remove this item.",
};

export function reviewOrders(directory: readonly RoutingSupplier[], lines: readonly OrderLine[],
  choices: ReadonlyMap<string, RoutingChoice>, knownExports?: ReadonlySet<string>) {
  const { groups, exceptions, eligible, unmatched } = routeSupplierLines(directory, lines, choices, knownExports);
  const routed = new Map(groups.flatMap(group => group.lines.map(line => [line, group] as const)));
  const issues = new Map(exceptions.map(exception => [exception.line, exception]));
  const rows = lines.map(line => {
    const group = routed.get(line);
    const exception = issues.get(line);
    const supplier = group?.supplier ?? exception?.supplier;
    const locked = exception?.issue === "already_exported" || exception?.issue === "blocked_source";
    return {
      line, supplier, template: group?.template, canAssign: unmatched.has(line) && !locked,
      message: exception && messages[exception.issue],
      needsSetup: !!exception && !locked && !unmatched.has(line),
    };
  });
  const suppliers = [...eligible.keys()].filter(supplier => eligible.get(supplier)!.length === 1);
  return { rows, groups, suppliers, unresolved: exceptions.length };
}
