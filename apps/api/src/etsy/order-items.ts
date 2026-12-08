import type { components } from '../generated/api.js';
import { EtsyFailure } from './credentials.js';

type Project = (value: unknown) => unknown;
const fail = (): never => { throw new EtsyFailure('upstream_unavailable'); };

function int64(min = -9223372036854775808n): Project {
  return value => {
    if (typeof value === 'number' && Number.isSafeInteger(value)) value = String(value);
    if (typeof value !== 'string' || !/^(0|-?[1-9]\d{0,18})$/.test(value)) return fail();
    const integer = BigInt(value);
    return integer >= min && integer <= 9223372036854775807n ? value : fail();
  };
}
const positive = int64(1n), nonnegative = int64(0n), timestamp = int64(946684800n), signed = int64();
const text: Project = value => typeof value === 'string' ? value : fail();
const flag: Project = value => typeof value === 'boolean' ? value : fail();
const float: Project = value => typeof value === 'number' && Number.isFinite(value)
  && Math.abs(value) <= 3.4028234663852886e38 ? value : fail();
const nullable = (project: Project): Project => value => value === null ? null : project(value);
const array = (project: Project): Project => value => Array.isArray(value) ? value.map(project) : fail();

// Only declared fields cross the boundary. Omitted optional fields remain omitted.
function projectObject(value: unknown, fields: Readonly<Record<string, Project>>, required: readonly string[] = []): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail();
  const input = value as Record<string, unknown>, output: Record<string, unknown> = {};
  for (const key of required) if (!Object.hasOwn(input, key)) return fail();
  for (const [key, project] of Object.entries(fields)) {
    if (Object.hasOwn(input, key)) output[key] = project(input[key]);
  }
  return output;
}
const money: Project = value => projectObject(value, { amount: signed, divisor: nonnegative, currency_code: text });
const mime: Project = value => typeof value === 'string' && ['image/jpeg', 'image/png', 'image/gif', 'image/svg+xml', 'image/heif', 'image/heic', 'application/pdf'].includes(value) ? value : fail();
const variation: Project = value => projectObject(value, {
  property_id: signed, value_id: nullable(signed), formatted_name: text, formatted_value: text,
  question_id: nullable(signed), mime_type: nullable(mime),
});
const productData: Project = value => projectObject(value, {
  property_id: positive, property_name: nullable(text), scale_id: nullable(positive), scale_name: nullable(text),
  value_ids: array(positive), values: array(text),
});
const itemFields: Readonly<Record<string, Project>> = {
  transaction_id: positive, title: nullable(text), description: nullable(text), seller_user_id: positive, buyer_user_id: positive,
  create_timestamp: timestamp, created_timestamp: timestamp, paid_timestamp: nullable(timestamp), shipped_timestamp: nullable(timestamp),
  quantity: nonnegative, listing_image_id: nullable(positive), receipt_id: positive, is_digital: flag, file_data: text,
  listing_id: nullable(nonnegative), transaction_type: text, product_id: nullable(positive), sku: nullable(text),
  price: money, shipping_cost: money, variations: array(variation), product_data: nullable(array(productData)),
  shipping_profile_id: nullable(positive), min_processing_days: nullable(nonnegative), max_processing_days: nullable(nonnegative),
  shipping_method: nullable(text), shipping_upgrade: nullable(text), expected_ship_date: nullable(timestamp), buyer_coupon: float, shop_coupon: float,
};

export function projectOrderItems(value: Record<string, unknown>, receiptId: string): Pick<components['schemas']['EtsyOrderItemsResponse'], 'count' | 'results'> {
  const count = nonnegative(value.count) as string;
  if (!Array.isArray(value.results) || BigInt(count) !== BigInt(value.results.length)) return fail();
  const ids = new Set<string>();
  const results = value.results.map((row: unknown) => {
    const item = projectObject(row, itemFields, ['transaction_id', 'receipt_id']) as components['schemas']['EtsyOrderItem'];
    if (item.receipt_id !== receiptId || ids.has(item.transaction_id)) return fail();
    ids.add(item.transaction_id);
    return item;
  });
  return { count, results };
}
