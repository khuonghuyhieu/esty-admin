import type { components } from "../../lib/api/generated.ts";

type ShippingCheck = components["schemas"]["EtsyShippingCheckResponse"];
const receiptFields = ["name", "first_line", "second_line", "city", "state", "zip", "country_iso", "formatted_address", "total_shipping_cost"] as const;
const itemFields = ["shipping_method", "shipping_upgrade", "shipping_cost", "expected_ship_date"] as const;
function record(value: unknown, required: readonly string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === required.length && required.every(key => Object.hasOwn(value, key));
}
const id = (value: unknown): value is string => typeof value === "string" && /^[1-9]\d{0,18}$/.test(value)
  && (value.length < 19 || value <= "9223372036854775807");
const presence = (value: unknown): boolean => typeof value === "string" && ["populated", "null", "blank", "missing", "invalid"].includes(value);
function source(value: unknown, receiptId: string): value is components["schemas"]["EtsyShippingSource"] {
  if (record(value, ["outcome"])) return value.outcome === "not_found" || value.outcome === "window_incomplete";
  if (record(value, ["outcome", "reason"])) return value.outcome === "not_attempted"
    && (value.reason === "single_not_found" || value.reason === "created_timestamp_unavailable");
  if (!record(value, ["outcome", "receipt"]) || value.outcome !== "found") return false;
  const receipt = value.receipt;
  if (!record(receipt, ["receipt_id", "fields", "transactions", "items"]) || receipt.receipt_id !== receiptId
    || !record(receipt.fields, receiptFields) || !Object.values(receipt.fields).every(presence)
    || !Array.isArray(receipt.items) || typeof receipt.transactions !== "string"
    || !["populated", "empty", "null", "missing", "invalid"].includes(receipt.transactions)
    || (receipt.transactions === "populated" ? receipt.items.length === 0 : receipt.items.length !== 0)) return false;
  const ids = new Set<string>();
  return receipt.items.every(item => {
    if (!record(item, ["transaction_id", "receipt_id", ...itemFields]) || !id(item.transaction_id)
      || item.receipt_id !== receiptId || ids.has(item.transaction_id) || !itemFields.every(key => presence(item[key]))) return false;
    ids.add(item.transaction_id);
    return true;
  });
}
export function isShippingCheck(value: unknown): value is ShippingCheck {
  if (!record(value, ["shopId", "receiptId", "revision", "getShopReceipt", "getShopReceipts"])
    || !id(value.shopId) || !id(value.receiptId) || typeof value.revision !== "number"
    || !Number.isSafeInteger(value.revision) || value.revision < 1
    || !source(value.getShopReceipt, value.receiptId) || !source(value.getShopReceipts, value.receiptId)) return false;
  const single = value.getShopReceipt, list = value.getShopReceipts;
  if (single.outcome === "not_found") return list.outcome === "not_attempted" && list.reason === "single_not_found";
  return single.outcome === "found" && (list.outcome !== "not_attempted" || list.reason === "created_timestamp_unavailable");
}
