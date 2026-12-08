import type { components } from '../generated/api.js';
import { EtsyFailure } from './credentials.js';
import { ordersDiagnostic } from './orders-diagnostics.js';

type Project = (value: unknown) => unknown;
const fail = (reason: 'invalid_value' | 'object_required' | 'array_required' | 'missing_field' | 'count_mismatch'
  | 'receipt_mismatch' | 'duplicate_transaction' = 'invalid_value'): never => {
  ordersDiagnostic.getStore()?.reject(reason);
  throw new EtsyFailure('upstream_unavailable');
};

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
const array = (project: Project): Project => value => {
  if (!Array.isArray(value)) return fail('array_required');
  const diagnostic = ordersDiagnostic.getStore(), field = diagnostic?.currentField();
  if (!diagnostic) return value.map(project);
  return value.map(entry => {
    diagnostic.enter('transaction', 'invalid_value', field);
    return project(entry);
  });
};

// Only declared fields cross the boundary. Omitted optional fields remain omitted.
function projectObject(value: unknown, fields: Readonly<Record<string, Project>>, required: readonly string[] = []): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('object_required');
  const input = value as Record<string, unknown>, output: Record<string, unknown> = {};
  const diagnostic = ordersDiagnostic.getStore();
  for (const key of required) {
    diagnostic?.enter('transaction', 'missing_field', key);
    if (!Object.hasOwn(input, key)) return fail('missing_field');
  }
  for (const [key, project] of Object.entries(fields)) {
    if (Object.hasOwn(input, key)) {
      diagnostic?.enter('transaction', 'invalid_value', key);
      output[key] = project(input[key]);
    }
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
  const diagnostic = ordersDiagnostic.getStore();
  diagnostic?.enter('transaction', 'invalid_value', 'count');
  const count = nonnegative(value.count) as string;
  diagnostic?.enter('transaction', 'array_required', 'results');
  if (!Array.isArray(value.results)) return fail('array_required');
  if (BigInt(count) !== BigInt(value.results.length)) return fail('count_mismatch');
  const ids = new Set<string>();
  const results = value.results.map((row: unknown) => {
    diagnostic?.enter('transaction', 'object_required', 'transactions');
    const item = projectObject(row, itemFields, ['transaction_id', 'receipt_id']) as components['schemas']['EtsyOrderItem'];
    diagnostic?.enter('transaction', 'receipt_mismatch', 'receipt_id');
    if (item.receipt_id !== receiptId) return fail('receipt_mismatch');
    diagnostic?.enter('transaction', 'duplicate_transaction', 'transaction_id');
    if (ids.has(item.transaction_id)) return fail('duplicate_transaction');
    ids.add(item.transaction_id);
    return item;
  });
  return { count, results };
}
