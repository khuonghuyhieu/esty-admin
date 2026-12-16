import type { Item } from "../../src/features/fulfillment/model.ts";
import type { RoutingSupplier } from "../../src/features/fulfillment/supplier-routing.ts";

export const directory: RoutingSupplier[] = ["BP", "ART", "CARD", "OLD", "OFF", "EMPTY"].map(code => ({
  id: code, code, name: code === "BP" ? "BurgerPrints" : code === "ART" ? "Art House" : code === "CARD" ? "Card Shop" : code,
  active: code !== "OLD", assigned: code !== "OFF", revision: 1, assignmentRevision: 1,
  templates: (code === "EMPTY" ? [] : code === "ART" ? ["Posters"] : code === "CARD" ? ["Cards"] : ["Shirts"]).map(name => ({
    id: `${code}-${name}`, name, active: true, currentVersionId: `${code}-${name}-1`, format: name === "Posters" ? "xlsx" : "csv",
  })),
}));

export const items: Item[] = ["TEE-bp", "PRINT-ART", "MUG-OLD", "PIN-?", "CAP", "BAG-OFF", "SET-EMPTY"].map((sku, index) => ({
  receiptId: "8042", transactionId: String(101 + index), title: ["Tee", "Print", "Mug", "Pin", "Cap", "Bag", "Set"][index],
  sku, quantity: index ? 1 : 5, saleDate: "2026-09-03", status: "Paid", priorExport: null,
  variants: [], variantsUnavailable: false, deliveryLocality: null, shippingMethod: null, shippingUpgrade: null, thumbnail: null,
}));
