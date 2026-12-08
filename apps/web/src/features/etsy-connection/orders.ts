import type { components } from "../../lib/api/generated.ts";
import { isOrderItems } from "./order-items.ts";

export type OrdersPage = components["schemas"]["EtsyOrdersResponse"];
export type OrdersInput = components["schemas"]["EtsyOrdersRequest"];
const integer = (value: unknown, min = BigInt(0)): value is string => typeof value === "string"
  && /^(0|[1-9]\d{0,18})$/.test(value) && BigInt(value) >= min && BigInt(value) <= BigInt("9223372036854775807");
const record = (value: unknown, required: string[], optional: string[] = []): value is Record<string, unknown> => !!value
  && typeof value === "object" && !Array.isArray(value) && required.every(key => Object.hasOwn(value, key))
  && Object.keys(value).every(key => required.includes(key) || optional.includes(key));

export function isOrdersInput(value: Record<string, unknown>): boolean {
  return Number.isInteger(value.limit) && Number(value.limit) >= 1 && Number(value.limit) <= 5
    && integer(value.offset) && ((value.maxCreated === null && value.offset === "0") || integer(value.maxCreated, BigInt(946684800)));
}

export function isOrdersPage(value: unknown): value is OrdersPage {
  if (!record(value, ["shopId", "revision", "count", "limit", "offset", "maxCreated", "nextOffset", "results"])
    || !integer(value.shopId, BigInt(1)) || !Number.isSafeInteger(value.revision) || Number(value.revision) < 1
    || !isOrdersInput(value) || !integer(value.maxCreated, BigInt(946684800)) || !integer(value.count) || !Array.isArray(value.results)) return false;
  const offset = BigInt(value.offset as string), count = BigInt(value.count), limit = BigInt(value.limit as number);
  const remaining = count - offset, expected = remaining < limit ? remaining : limit;
  if (remaining < BigInt(0) || BigInt(value.results.length) !== expected) return false;
  const next = offset + BigInt(value.results.length);
  if (value.nextOffset !== (next === count ? null : String(next))) return false;
  let previous = BigInt(0);
  const transactions = new Set<string>();
  return value.results.every(row => {
    if (!record(row, ["receipt_id", "create_timestamp", "transactions"], ["status", "is_paid", "is_shipped"])
      || !integer(row.receipt_id, BigInt(1)) || BigInt(row.receipt_id) <= previous
      || !integer(row.create_timestamp, BigInt(946684800)) || BigInt(row.create_timestamp) > BigInt(value.maxCreated as string)
      || (Object.hasOwn(row, "status") && !["paid", "completed", "open", "payment processing", "canceled", "fully refunded", "partially refunded"].includes(row.status as string))
      || ["is_paid", "is_shipped"].some(key => Object.hasOwn(row, key) && typeof row[key] !== "boolean")
      || !Array.isArray(row.transactions)) return false;
    previous = BigInt(row.receipt_id);
    const envelope = { shopId: value.shopId, revision: value.revision, receiptId: row.receipt_id,
      count: String(row.transactions.length), results: row.transactions };
    if (!isOrderItems(envelope)) return false;
    for (const item of envelope.results) {
      if (transactions.has(item.transaction_id)) return false;
      transactions.add(item.transaction_id);
    }
    return true;
  });
}

export function matchesOrdersInput(page: OrdersPage, input: Record<string, unknown>): boolean {
  return page.offset === input.offset && page.limit === input.limit
    && ((input.maxCreated === null && input.offset === "0") || page.maxCreated === input.maxCreated);
}
