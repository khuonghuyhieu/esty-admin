import type { DynamicResult } from "./dynamic-client.ts";
import type { Definition } from "./supplier-setup.ts";

type StoredVersion = DynamicResult<"version">["definition"];

// Historical definitions remain readable, but cannot seed a new draft or export.
export function isOrdinaryVersion(version: StoredVersion): version is Definition {
  return !("renderer" in version) && version.columns.every(column => column.map.op !== "bpDefault");
}

export function editableVersion(version: StoredVersion, builtinBp: boolean): Definition {
  if (!isOrdinaryVersion(version)) throw new Error(builtinBp ? "Upload a supplier template" : "Unexpected legacy mapping");
  return version;
}
