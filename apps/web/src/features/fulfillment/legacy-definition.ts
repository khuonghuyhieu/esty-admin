import type { DynamicResult } from "./dynamic-client.ts";
import { fields, sampleFields, type Definition } from "./supplier-setup.ts";

type Version = DynamicResult<"version">;
type Seed = Extract<Version["definition"], { renderer: "bp-v1" }>;
const known = new Set<string>(fields);
const inputs = new Set<string>(sampleFields);

// The wire contract can advance before this client's editor and evaluator do.
export function checkLegacyVersion(version: Version): asserts version is Version & { definition: Definition | Seed } {
  const { definition } = version;
  if ("renderer" in definition) return;
  const supported = definition.columns.every(({ map, requiredWhen }) => {
    if (requiredWhen && !known.has(requiredWhen.field)) return false;
    if (map.op === "source") return known.has(map.field);
    if (map.op === "if" && !known.has(map.when.field)) return false;
    for (const leaf of map.op === "if" ? [map.then, map.else] : [map]) {
      switch (leaf.op) {
        case "source": case "default": case "split": if (!inputs.has(leaf.field)) return false; break;
        case "join": if (!leaf.fields.every(field => inputs.has(field))) return false; break;
        case "lookup": if (!leaf.keys.every(key => inputs.has(key))) return false; break;
        case "fixed": case "manual": case "empty": break;
        default: return false;
      }
    }
    return true;
  });
  if (!supported) throw new Error("Unsupported template mapping");
}
