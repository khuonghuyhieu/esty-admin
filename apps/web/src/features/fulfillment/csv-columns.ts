import schemas from "../../lib/api/fulfillment.generated.json" with { type: "json" };
import { fields } from "./model.ts";

const headers = schemas.FulfillmentBpLayout.properties.headers.prefixItems;
export const csvColumns = headers.map(({ const: label }, index) => {
  const prefix = index < 26 ? "" : String.fromCharCode(64 + Math.floor(index / 26));
  const letter = prefix + String.fromCharCode(65 + index % 26);
  return { letter, label, field: fields.find(field => field.key === letter)?.key };
});
