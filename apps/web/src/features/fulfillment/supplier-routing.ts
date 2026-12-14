import type { Item } from "./model.ts";

export interface RoutingTemplate {
  id: string;
  name: string;
  active: boolean;
  currentVersionId: string | null;
  format: "csv" | "xlsx";
}

export interface RoutingSupplier {
  id: string;
  name: string;
  code: string;
  active: boolean;
  assigned: boolean;
  revision: number;
  assignmentRevision: number | null;
  templates: readonly RoutingTemplate[];
}

type Line = Readonly<Pick<Item, "receiptId" | "transactionId" | "quantity" | "sku" | "priorExport"> & { blocked?: boolean }>;
type CurrentTemplate = RoutingTemplate & { currentVersionId: string };
export interface RoutingChoice {
  supplierId?: string;
  versionId?: string;
}

export interface RoutingGroup<T extends Line> {
  supplier: RoutingSupplier;
  template: CurrentTemplate;
  lines: T[];
}

type Issue = "missing_suffix" | "unknown_supplier" | "inactive_supplier" | "unassigned_supplier"
  | "no_template" | "choose_template" | "stale_version" | "already_exported" | "blocked_source";

function exactId(id: string) {
  return typeof id === "string" && /^[1-9]\d{0,18}$/.test(id) && (id.length < 19 || id <= "9223372036854775807");
}

function suffix(sku: string) {
  const delimiter = sku.lastIndexOf("-");
  if (delimiter < 0) return null;
  const token = sku.slice(delimiter + 1).trim();
  // Do not fold non-ASCII characters into a valid code (e.g. ß into SS).
  return /^[a-zA-Z0-9]{1,32}$/.test(token) ? token.toUpperCase() : token || null;
}

// One workspace/shop snapshot per invocation. Only pass selected, parsed lines;
// choices and known membership belong to this run, never to the source items.
export function routeSupplierLines<T extends Line>(
  directory: readonly RoutingSupplier[],
  selected: readonly T[],
  choices?: ReadonlyMap<string, RoutingChoice>,
  knownExports?: ReadonlySet<string>,
) {
  if (selected.length > 20) throw new RangeError("Select at most 20 lines.");
  const seen = new Set<string>();
  for (const line of selected) {
    if (!exactId(line.receiptId) || !exactId(line.transactionId)) throw new Error("Invalid Etsy identity.");
    if (seen.has(line.transactionId)) throw new Error("Repeated transaction ID.");
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) throw new Error("Invalid purchased quantity.");
    seen.add(line.transactionId);
  }

  const byCode = new Map<string, RoutingSupplier>();
  const byId = new Map<string, RoutingSupplier>();
  const eligible = new Map<RoutingSupplier, CurrentTemplate[]>();
  for (const supplier of directory) {
    byCode.set(supplier.code.trim().toUpperCase(), supplier);
    byId.set(supplier.id, supplier);
    if (supplier.active && supplier.assigned) {
      eligible.set(supplier, supplier.templates.filter((template): template is CurrentTemplate =>
        template.active && !!template.currentVersionId));
    }
  }

  const groups = new Map<CurrentTemplate, RoutingGroup<T>>();
  const exceptions: { line: T; issue: Issue; code: string | null; supplier?: RoutingSupplier }[] = [];
  for (const line of selected) {
    const code = suffix(line.sku);
    const choice = choices?.get(line.transactionId);
    const supplier = choice?.supplierId !== undefined ? byId.get(choice.supplierId) : code ? byCode.get(code) : undefined;
    const block = (issue: Issue) => exceptions.push({ line, issue, code, supplier });
    if (line.blocked) block("blocked_source");
    else if (line.priorExport !== null || knownExports?.has(line.transactionId)) block("already_exported");
    else if (!supplier) block(!code && choice?.supplierId === undefined ? "missing_suffix" : "unknown_supplier");
    else if (!supplier.active) block("inactive_supplier");
    else if (!supplier.assigned) block("unassigned_supplier");
    else {
      const templates = eligible.get(supplier)!;
      const template = choice?.versionId !== undefined
        ? templates.find(candidate => candidate.currentVersionId === choice.versionId)
        : templates.length === 1 ? templates[0] : undefined;
      if (!template) {
        block(!templates.length ? "no_template" : choice?.versionId === undefined ? "choose_template" : "stale_version");
        continue;
      }
      const group = groups.get(template);
      if (group) group.lines.push(line);
      else groups.set(template, { supplier, template, lines: [line] });
    }
  }
  return { eligible, exceptions, groups: [...groups.values()] };
}
