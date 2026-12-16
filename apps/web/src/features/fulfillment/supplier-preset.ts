import { setup } from "./dynamic-setup.ts";
import { literal, object, text } from "./dynamic-shape.ts";
import { purchasedSource, supplierIssue, type Definition, type SetupPort, type Supplier } from "./supplier-setup.ts";
import { setupFailure } from "./supplier-setup-adapter.ts";
import { isOrdinaryVersion } from "./template-bp.ts";
import { lookupError } from "./template-lookups.ts";

const limit = 256 * 1024;
const name = text(100, /^[^\p{Cc}]+$/u);
const preset = object({
  schema: literal(1), supplier: object({ name, code: text(32, /^[a-zA-Z0-9]+$/) }),
  template: object({ name, definition: (value): value is Definition => {
    const body = { definition: value, expectedRevision: 0, baseVersionId: null };
    return setup.saveVersion.input(body) && isOrdinaryVersion(body.definition);
  } }),
});

function safeDefinition(definition: Definition) {
  const { columns, lookups, format, dataStart, dataEnd, excludeRows, omissions } = definition;
  if (format === "xlsx" && (!definition.sheet.trim() || /[[\]:*?/\\\p{Cc}]|^'|'$/u.test(definition.sheet))) return false;
  if (excludeRows.filter(row => row >= dataStart && row <= dataEnd).length >= dataEnd - dataStart + 1) return false;
  if (omissions.some(note => !note.trim()) || lookupError(columns, lookups)) return false;
  const safe = (value: string) => format !== "csv" || !/^[\s\p{Cc}]*[=+@-]/u.test(value);
  for (const [table, rows] of Object.entries(lookups)) {
    if (!table.trim() || table.length > 2048) return false;
    for (const row of rows) for (const [key, value] of Object.entries(row)) {
      if (!key.trim() || key.length > 2048 || !safe(value)) return false;
    }
  }
  const locked = new Set<string>(["receiptId", "transactionId", "quantity"]);
  for (const { map, editable } of columns) if (map.op === "source" && editable === false) locked.add(map.field);
  for (const { label, map, choices, required, requiredWhen, editable } of columns) {
    if (!safe(label) || (choices && !choices.every(safe)) || (requiredWhen && !locked.has(requiredWhen.field))) return false;
    if (editable && (map.op === "empty" || purchasedSource(map))) return false;
    if (map.op === "empty" && (required || requiredWhen)) return false;
    for (const leaf of map.op === "if" ? [map.then, map.else] : [map]) {
      if ("value" in leaf && !safe(leaf.value)) return false;
    }
  }
  return true;
}

async function presetText(file: File) {
  if (!file.size || file.size > limit) throw new Error("Invalid preset size");
  return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
}

function parsePreset(raw: string) {
  const unsafe = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffe\uffff]/u;
  const data: unknown = JSON.parse(raw, (key, value: unknown) => {
    if (["__proto__", "prototype", "constructor"].includes(key) || !key.isWellFormed() || unsafe.test(key) ||
      (typeof value === "string" && unsafe.test(value))) throw new Error("Unsafe preset");
    return value;
  });
  if (!preset(data) || !data.template.name.trim() || !safeDefinition(data.template.definition)) throw new Error("Invalid preset");
  const supplier = { name: data.supplier.name.trim(), code: data.supplier.code.toUpperCase() };
  return { supplier, template: { name: data.template.name.trim(), definition: data.template.definition } };
}

export async function readSupplierPreset(file: File, directory: Supplier[]) {
  const parsed = parsePreset(await presetText(file));
  const { name, code } = parsed.supplier;
  return { ...parsed, issue: supplierIssue(directory, "", name, code) };
}

export function templateJson({ name, code }: Pick<Supplier, "name" | "code">, template: PendingPreset["template"]) {
  const value = { schema: 1, supplier: { name, code }, template };
  const pretty = JSON.stringify(value, null, 2);
  return new TextEncoder().encode(pretty).length <= limit ? pretty : JSON.stringify(value);
}

export async function readTemplatePreset(input: File | string, code: string) {
  if (typeof input === "string" && (input.length > limit || new TextEncoder().encode(input).length > limit)) {
    throw new Error("Invalid preset size");
  }
  const parsed = parsePreset(typeof input === "string" ? input : await presetText(input));
  if (!parsed.supplier.name) throw new Error("Invalid supplier name");
  return parsed.supplier.code === code ? parsed.template : null;
}

export type PendingPreset = {
  created: Supplier;
  templateId: string;
  template: { name: string; definition: Definition };
};

export async function savePresetTemplate(port: Pick<SetupPort, "saveVersion" | "directory">, pending: PendingPreset, retry: boolean) {
  const { created, templateId, template } = pending;
  async function readBack() {
    const current = (await port.directory()).find(row => row.id === created.id);
    if (!current || current.builtinBp || current.code !== created.code) throw new Error("Supplier changed");
    const saved = current.templates.find(row => row.id === templateId);
    if (saved?.currentVersionId && saved.active) return { current, state: "saved" as const };
    if (current.revision !== created.revision || !current.active || current.templates.length) return { current, state: "changed" as const };
    return { current, state: "empty" as const };
  }
  if (retry) {
    const before = await readBack();
    if (before.state !== "empty") return before;
  }
  try {
    await port.saveVersion(created.id, templateId, { ...template, expectedRevision: 0, baseVersionId: null });
  } catch (error) {
    if (setupFailure(error).denied) throw error;
    // An interrupted response may still have committed the template. Never replay automatically.
    return readBack();
  }
  const after = await readBack();
  if (after.state === "empty") throw new Error("Template not visible");
  return after;
}
