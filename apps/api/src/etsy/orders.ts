import type { components } from '../generated/api.js';
import { EtsyFailure } from './credentials.js';
import { projectOrderItems } from './order-items.js';
import { ordersDiagnostic } from './orders-diagnostics.js';

type Page = Pick<components['schemas']['EtsyOrdersRequest'], 'limit' | 'offset'> & { maxCreated: string };
type PickerOrder = components['schemas']['EtsyOrderWithItems'] & {
  deliveryLocality?: components['schemas']['FulfillmentDeliveryLocality'];
};

export const pickerText = (value: unknown): string | null =>
  typeof value === 'string' && value.isWellFormed() && value.trim().length > 0 && value.length <= 256 ? value : null;
const integer = (value: unknown, minimum = 0n): value is string => typeof value === 'string'
  && /^(0|[1-9]\d{0,18})$/.test(value) && BigInt(value) >= minimum && BigInt(value) <= 9223372036854775807n;

export function ordersPage(input: Record<string, unknown>): Page {
  const now = BigInt(Math.floor(Date.now() / 1000));
  const maxCreated = input.maxCreated === null && input.offset === '0' ? String(now) : input.maxCreated;
  if (typeof input.limit !== 'number' || !Number.isInteger(input.limit) || input.limit < 1 || input.limit > 5
    || !integer(input.offset) || !integer(maxCreated, 946684800n)
    || BigInt(maxCreated) > now) throw new EtsyFailure('invalid_request');
  return { limit: input.limit, offset: input.offset, maxCreated };
}

export function projectOrders(value: Record<string, unknown>, page: Page, pickerDetails = false, newest = false) {
  const diagnostic = ordersDiagnostic.getStore();
  const fail = (): never => { throw new EtsyFailure('upstream_unavailable'); };
  const decimal = (value: unknown, field: 'count' | 'receipt_id' | 'create_timestamp' | 'created_timestamp', minimum = 0n): string => {
    diagnostic?.enter(field === 'count' ? 'pagination' : 'receipt', 'invalid_value', field);
    if (typeof value === 'number' && Number.isSafeInteger(value)) value = String(value);
    return integer(value, minimum) ? value : fail();
  };
  const count = decimal(value.count, 'count'), remaining = BigInt(count) - BigInt(page.offset);
  const expected = remaining < BigInt(page.limit) ? remaining : BigInt(page.limit);
  diagnostic?.enter('pagination', 'offset_exceeds_count', 'count');
  if (remaining < 0n) return fail();
  diagnostic?.enter('pagination', 'array_required', 'results');
  if (!Array.isArray(value.results)) return fail();
  diagnostic?.enter('pagination', 'count_mismatch', 'results');
  if (BigInt(value.results.length) !== expected) return fail();
  let previous = newest ? BigInt(page.maxCreated) : 0n;
  const receipts = newest ? new Set<string>() : undefined, transactions = new Set<string>();
  const results = value.results.map((row: unknown): PickerOrder => {
    diagnostic?.enter('receipt', 'object_required', 'results');
    if (!row || typeof row !== 'object' || Array.isArray(row)) return fail();
    const fields = row as Record<string, unknown>;
    const receipt_id = decimal(fields.receipt_id, 'receipt_id', 1n);
    const create_timestamp = decimal(Object.hasOwn(fields, 'create_timestamp') ? fields.create_timestamp : fields.created_timestamp, 'create_timestamp', 946684800n);
    if (Object.hasOwn(fields, 'created_timestamp')) {
      const alias = decimal(fields.created_timestamp, 'created_timestamp', 946684800n);
      diagnostic?.enter('receipt', 'timestamp_conflict', 'created_timestamp');
      if (alias !== create_timestamp) return fail();
    }
    diagnostic?.enter('receipt', 'invalid_value', 'receipt_id');
    if (receipts?.has(receipt_id)) return fail();
    diagnostic?.enter('receipt', newest ? 'invalid_value' : 'not_ascending', newest ? 'create_timestamp' : 'receipt_id');
    if (newest ? BigInt(create_timestamp) > previous : BigInt(receipt_id) <= previous) return fail();
    diagnostic?.enter('receipt', 'after_cutoff', 'create_timestamp');
    if (BigInt(create_timestamp) > BigInt(page.maxCreated)) return fail();
    diagnostic?.enter('receipt', 'array_required', 'transactions');
    if (!Array.isArray(fields.transactions)) return fail();
    previous = BigInt(newest ? create_timestamp : receipt_id);
    receipts?.add(receipt_id);
    const items = projectOrderItems({ count: fields.transactions.length, results: fields.transactions }, receipt_id).results;
    for (const item of items) {
      diagnostic?.enter('transaction', 'duplicate_transaction', 'transaction_id');
      if (transactions.has(item.transaction_id)) return fail();
      transactions.add(item.transaction_id);
    }
    const result: PickerOrder = { receipt_id, create_timestamp, transactions: items };
    if (pickerDetails) result.deliveryLocality = {
      city: pickerText(fields.city), state: pickerText(fields.state), country: pickerText(fields.country_iso),
    };
    if (Object.hasOwn(fields, 'status') && typeof fields.status === 'string'
      && ['paid', 'completed', 'open', 'payment processing', 'canceled', 'fully refunded', 'partially refunded'].includes(fields.status)) {
      result.status = fields.status as typeof result.status;
    }
    for (const key of ['is_paid', 'is_shipped'] as const) {
      if (Object.hasOwn(fields, key)) {
        diagnostic?.enter('receipt', 'invalid_value', key);
        if (typeof fields[key] !== 'boolean') return fail();
        result[key] = fields[key];
      }
    }
    return result;
  });
  const next = BigInt(page.offset) + BigInt(results.length);
  return { ...page, count, nextOffset: next === BigInt(count) ? null : String(next), results };
}
