import type { components } from '../generated/api.js';
import { EtsyFailure } from './credentials.js';

type Receipt = components['schemas']['EtsyShippingReceipt'];
type Presence = components['schemas']['EtsyShippingPresence'];
type Source = components['schemas']['EtsyShippingSource'];
const fail = (): never => { throw new EtsyFailure('upstream_unavailable'); };
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
function integer(value: unknown, minimum: bigint): string | null {
  if (typeof value === 'number' && Number.isSafeInteger(value)) value = String(value);
  return typeof value === 'string' && /^(0|-?[1-9]\d{0,18})$/.test(value)
    && BigInt(value) >= minimum && BigInt(value) <= 9223372036854775807n ? value : null;
}
const id = (value: unknown): string => integer(value, 1n) ?? fail();
const money = (value: unknown): boolean => object(value) && integer(value.amount, -9223372036854775808n) !== null
  && integer(value.divisor, 0n) !== null && typeof value.currency_code === 'string' && /^[A-Z]{3}$/.test(value.currency_code);
const text = (value: unknown): boolean => typeof value === 'string' && value.isWellFormed();
function presence(row: Record<string, unknown>, key: string, valid = text): Presence {
  if (!Object.hasOwn(row, key)) return 'missing';
  const value = row[key];
  if (value === null) return 'null';
  if (typeof value === 'string' && !value.trim()) return 'blank';
  return valid(value) ? 'populated' : 'invalid';
}

export function shippingCreatedSecond(row: Record<string, unknown>): string | null {
  const value = integer(Object.hasOwn(row, 'create_timestamp') ? row.create_timestamp : row.created_timestamp, 946684800n);
  if (value === null || BigInt(value) > BigInt(Math.floor(Date.now() / 1000))) return null;
  if (Object.hasOwn(row, 'created_timestamp') && integer(row.created_timestamp, 946684800n) !== value) return null;
  return value;
}

export function projectShippingReceipt(row: Record<string, unknown>, receiptId: string): Receipt {
  if (id(row.receipt_id) !== receiptId) return fail();
  const result: Receipt = {
    receipt_id: receiptId,
    fields: {
      name: presence(row, 'name'), first_line: presence(row, 'first_line'), second_line: presence(row, 'second_line'),
      city: presence(row, 'city'), state: presence(row, 'state'), zip: presence(row, 'zip'),
      country_iso: presence(row, 'country_iso'), formatted_address: presence(row, 'formatted_address'),
      total_shipping_cost: presence(row, 'total_shipping_cost', money),
    },
    transactions: !Object.hasOwn(row, 'transactions') ? 'missing' : row.transactions === null ? 'null'
      : !Array.isArray(row.transactions) ? 'invalid' : row.transactions.length ? 'populated' : 'empty',
    items: [],
  };
  if (Array.isArray(row.transactions)) {
    const ids = new Set<string>();
    result.items = row.transactions.map((item: unknown) => {
      if (!object(item) || id(item.receipt_id) !== receiptId) return fail();
      const transactionId = id(item.transaction_id);
      if (ids.has(transactionId)) return fail();
      ids.add(transactionId);
      return { transaction_id: transactionId, receipt_id: receiptId,
        shipping_method: presence(item, 'shipping_method'), shipping_upgrade: presence(item, 'shipping_upgrade'),
        shipping_cost: presence(item, 'shipping_cost', money),
        expected_ship_date: presence(item, 'expected_ship_date', value => integer(value, 946684800n) !== null) };
    });
  }
  return result;
}

export function projectShippingWindow(value: Record<string, unknown>, receiptId: string, second: string): Source {
  const count = integer(value.count, 0n);
  if (count === null || !Array.isArray(value.results)
    || value.results.length !== Number(BigInt(count) < 5n ? BigInt(count) : 5n)) return fail();
  let previous = 0n, match: Receipt | undefined;
  for (const row of value.results as unknown[]) {
    if (!object(row)) return fail();
    const current = id(row.receipt_id);
    if (BigInt(current) <= previous || shippingCreatedSecond(row) !== second) return fail();
    previous = BigInt(current);
    if (current === receiptId) match = projectShippingReceipt(row, receiptId);
  }
  return match ? { outcome: 'found', receipt: match }
    : { outcome: BigInt(count) > 5n ? 'window_incomplete' : 'not_found' };
}
