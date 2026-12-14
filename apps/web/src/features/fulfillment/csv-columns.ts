import { fields } from "./model.ts";

// BP's fixed output sheet includes reserved columns that must stay empty.
const headers = [
  "Name", "Email", "Lineitem quantity", "Lineitem name",
  "Lineitem sku", "Reference Sku", "Shipping Name", "Shipping Address1",
  "Shipping Address2", "Shipping City", "Shipping Zip", "Shipping Province",
  "Shipping Country", "Shipping Phone", "Design front url", "Design back url",
  "Mockup front url", "Mockup back url", "Design left sleeve", "Design right sleeve",
  "Design front oversize", "Design back oversize", "Design neck", "Design pouch pocket",
  "Design hood", "Design left hem", "Design right hem", "Design Yoke",
  "Mockup left sleeve", "Mockup right sleeve", "Mockup front oversize", "Mockup back oversize",
  "Mockup neck", "Mockup pouch pocket", "Mockup hood", "Mockup Left Hem",
  "Mockup Right Hem", "Mockup Yoke", "Unit Amount", "Currency",
  "Shipping method", "IOSS Number", "Store name", "Shipping label file",
  "Reference item id", "Production Service", "Additional Services", "Design Left Front Leg",
  "Design Left Back Leg", "Design Right Front Leg", "Design Right Back Leg", "Mockup Front Legs",
  "Mockup Back Legs", "Design Visor", "Design Left Side", "Design Right Side",
  "Mockup Visor", "Mockup Left Side", "Mockup Right Side", "Design Front Layer",
  "Design Background Layer", "Mockup Front Layer", "Mockup Background Layer",
];

export const csvColumns = headers.map((label, index) => {
  const prefix = index < 26 ? "" : String.fromCharCode(64 + Math.floor(index / 26));
  const letter = prefix + String.fromCharCode(65 + index % 26);
  return { letter, label, field: fields.find(field => field.key === letter)?.key };
});
