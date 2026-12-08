import type { components } from "../../lib/api/generated.ts";

type Check = (value: unknown) => boolean;
const int64Maximum = BigInt("9223372036854775807");
const integer = (min = BigInt("-9223372036854775808")): Check => value => typeof value === "string"
  && /^(0|-?[1-9]\d{0,18})$/.test(value) && BigInt(value) >= min && BigInt(value) <= int64Maximum;
const positive = integer(BigInt(1)), nonnegative = integer(BigInt(0)), timestamp = integer(BigInt(946684800)), signed = integer();
const text: Check = value => typeof value === "string";
const flag: Check = value => typeof value === "boolean";
const float: Check = value => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 3.4028234663852886e38;
const nullable = (check: Check): Check => value => value === null || check(value);
const array = (check: Check): Check => value => Array.isArray(value) && value.every(check);
function object(value: unknown, fields: Readonly<Record<string, Check>>, required: readonly string[] = []): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && required.every(key => Object.hasOwn(value, key))
    && Object.entries(value).every(([key, field]) => Object.hasOwn(fields, key) && fields[key](field));
}
const money: Check = value => object(value, { amount: signed, divisor: nonnegative, currency_code: text });
const mime: Check = value => typeof value === "string" && ["image/jpeg", "image/png", "image/gif", "image/svg+xml", "image/heif", "image/heic", "application/pdf"].includes(value);
const variation: Check = value => object(value, {
  property_id: signed, value_id: nullable(signed), formatted_name: text, formatted_value: text,
  question_id: nullable(signed), mime_type: nullable(mime),
});
const productData: Check = value => object(value, {
  property_id: positive, property_name: nullable(text), scale_id: nullable(positive), scale_name: nullable(text),
  value_ids: array(positive), values: array(text),
});
const itemFields: Readonly<Record<string, Check>> = {
  transaction_id: positive, title: nullable(text), description: nullable(text), seller_user_id: positive, buyer_user_id: positive,
  create_timestamp: timestamp, created_timestamp: timestamp, paid_timestamp: nullable(timestamp), shipped_timestamp: nullable(timestamp),
  quantity: nonnegative, listing_image_id: nullable(positive), receipt_id: positive, is_digital: flag, file_data: text,
  listing_id: nullable(nonnegative), transaction_type: text, product_id: nullable(positive), sku: nullable(text),
  price: money, shipping_cost: money, variations: array(variation), product_data: nullable(array(productData)),
  shipping_profile_id: nullable(positive), min_processing_days: nullable(nonnegative), max_processing_days: nullable(nonnegative),
  shipping_method: nullable(text), shipping_upgrade: nullable(text), expected_ship_date: nullable(timestamp), buyer_coupon: float, shop_coupon: float,
};
export function isOrderItems(value: unknown): value is components["schemas"]["EtsyOrderItemsResponse"] {
  if (!object(value, {
    shopId: positive, receiptId: positive, count: nonnegative,
    revision: field => typeof field === "number" && Number.isSafeInteger(field) && field >= 1,
    results: field => Array.isArray(field),
  }, ["shopId", "receiptId", "revision", "count", "results"])) return false;
  const results = value.results as unknown[];
  if (BigInt(value.count as string) !== BigInt(results.length)) return false;
  const ids = new Set<string>();
  return results.every(row => {
    if (!object(row, itemFields, ["transaction_id", "receipt_id"]) || row.receipt_id !== value.receiptId
      || ids.has(row.transaction_id as string)) return false;
    ids.add(row.transaction_id as string);
    return true;
  });
}
