import type { components } from '../generated/api.js';
import { EtsyFailure } from './credentials.js';
import { projectOrderItems } from './order-items.js';

type Page = Pick<components['schemas']['EtsyOrdersRequest'], 'limit' | 'offset'> & { maxCreated: string };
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

export function projectOrders(value: Record<string, unknown>, page: Page) {
  const fail = (): never => { throw new EtsyFailure('upstream_unavailable'); };
  const decimal = (value: unknown, minimum = 0n): string => {
    if (typeof value === 'number' && Number.isSafeInteger(value)) value = String(value);
    return integer(value, minimum) ? value : fail();
  };
  const count = decimal(value.count), remaining = BigInt(count) - BigInt(page.offset);
  const expected = remaining < BigInt(page.limit) ? remaining : BigInt(page.limit);
  if (remaining < 0n || !Array.isArray(value.results) || BigInt(value.results.length) !== expected) return fail();
  let previous = 0n;
  const transactions = new Set<string>();
  const results = value.results.map((row: unknown): components['schemas']['EtsyOrderWithItems'] => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return fail();
    const fields = row as Record<string, unknown>;
    const receipt_id = decimal(fields.receipt_id, 1n);
    const create_timestamp = decimal(Object.hasOwn(fields, 'create_timestamp') ? fields.create_timestamp : fields.created_timestamp, 946684800n);
    if (Object.hasOwn(fields, 'created_timestamp') && decimal(fields.created_timestamp, 946684800n) !== create_timestamp) return fail();
    if (BigInt(receipt_id) <= previous || BigInt(create_timestamp) > BigInt(page.maxCreated) || !Array.isArray(fields.transactions)) return fail();
    previous = BigInt(receipt_id);
    const items = projectOrderItems({ count: fields.transactions.length, results: fields.transactions }, receipt_id).results;
    for (const item of items) {
      if (transactions.has(item.transaction_id)) return fail();
      transactions.add(item.transaction_id);
    }
    const result: components['schemas']['EtsyOrderWithItems'] = { receipt_id, create_timestamp, transactions: items };
    if (Object.hasOwn(fields, 'status')) {
      if (typeof fields.status !== 'string' || !['paid', 'completed', 'open', 'payment processing', 'canceled', 'fully refunded', 'partially refunded'].includes(fields.status)) return fail();
      result.status = fields.status as typeof result.status;
    }
    for (const key of ['is_paid', 'is_shipped'] as const) {
      if (Object.hasOwn(fields, key)) {
        if (typeof fields[key] !== 'boolean') return fail();
        result[key] = fields[key];
      }
    }
    return result;
  });
  const next = BigInt(page.offset) + BigInt(results.length);
  return { ...page, count, nextOffset: next === BigInt(count) ? null : String(next), results };
}
