import type { components } from "../../lib/api/generated.ts";

export type NamePatch = components["schemas"]["AppNamePatch"];
export type ProfileResult = components["schemas"]["AppProfileResult"];
export type WorkspaceResult = components["schemas"]["AppWorkspaceResult"];
export type SettingsTarget = "profile" | "workspace";

export function validName(value: unknown): value is string {
  return typeof value === "string" && value.isWellFormed() && !/[\x00-\x1f\x7f]/.test(value)
    && [...value.trim()].length >= 1 && [...value.trim()].length <= 100;
}
export function validRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 2147483646;
}
export function isSettingsResult(value: unknown, target: "profile"): value is ProfileResult;
export function isSettingsResult(value: unknown, target: "workspace"): value is WorkspaceResult;
export function isSettingsResult(value: unknown, target: SettingsTarget): value is ProfileResult | WorkspaceResult;
export function isSettingsResult(value: unknown, target: SettingsTarget): value is ProfileResult | WorkspaceResult {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 1 || !(target in value)) return false;
  const entity = (value as Record<string, unknown>)[target];
  if (!entity || typeof entity !== "object" || Array.isArray(entity)) return false;
  const row = entity as Record<string, unknown>, id = target === "profile" ? "userId" : "id";
  return Object.keys(row).length === 3 && Object.hasOwn(row, id) && Object.hasOwn(row, "displayName") && Object.hasOwn(row, "revision")
    && typeof row[id] === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row[id])
    && validName(row.displayName) && row.displayName === row.displayName.trim()
    && typeof row.revision === "number" && Number.isInteger(row.revision) && row.revision >= 1 && row.revision <= 2147483647;
}
