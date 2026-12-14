import type { components } from "../../lib/api/generated.ts";
import { fields, type Field } from "./model.ts";

export interface CsvColumn { letter: string; label: string; field?: Field }

export function csvColumns({ headers, positions }: components["schemas"]["FulfillmentBpLayout"]) {
  return headers.map((label, index) => {
    const prefix = index < 26 ? "" : String.fromCharCode(64 + Math.floor(index / 26));
    const letter = prefix + String.fromCharCode(65 + index % 26);
    return { letter, label, field: fields.find(({ key }) => positions[key] === index + 1)?.key };
  });
}
