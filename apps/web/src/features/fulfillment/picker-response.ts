import type { components } from "../../lib/api/generated.ts";
import { isFulfillment } from "./contract.ts";

// BFF-only display metadata; never a mapping input or part of draft selection.
export type PickerResponse = components["schemas"]["FulfillmentOrders"] & { unavailableVariantItems: string[] };
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function pickerResponse(value: unknown, query: URLSearchParams): PickerResponse | null {
  if (!record(value) || !Array.isArray(value.orders)) return null;
  const unavailableVariantItems: string[] = [], orders: unknown[] = [];
  for (const order of value.orders) {
    if (!record(order) || !Array.isArray(order.items)) return null;
    const items: unknown[] = [];
    for (const item of order.items) {
      // Nest emits exact string pairs, but Etsy display text is not mapping configuration.
      // Refuse structural surprises; omit the entire anomalous display, never truncate or
      // manufacture a different variant combination. The canonical check below still owns
      // every other field, unknown-key refusal and the order/item/page limits.
      if (!record(item) || typeof item.transactionId !== "string" || !Array.isArray(item.variants)
        || !item.variants.every(pair => record(pair) && Object.keys(pair).length === 2
          && typeof pair.name === "string" && typeof pair.value === "string")) return null;
      if (isFulfillment(item, "FulfillmentPickerItem")) items.push(item);
      else {
        unavailableVariantItems.push(item.transactionId);
        items.push({ ...item, variants: [] });
      }
    }
    orders.push({ ...order, items });
  }
  const page = { ...value, orders };
  if (!isFulfillment(page, "FulfillmentOrders") || page.shopId !== query.get("shopId")
    || page.offset !== (query.get("offset") ?? "0")
    || (query.has("maxCreated") && page.maxCreated !== query.get("maxCreated"))) return null;

  // Validate the authenticated requested ordering; response metadata never opts a legacy request in.
  const count = BigInt(page.count), offset = BigInt(page.offset), limit = BigInt(query.get("limit") ?? "5");
  const remaining = count - offset, next = offset + BigInt(page.orders.length);
  if (remaining < BigInt(0) || BigInt(page.orders.length) !== (remaining < limit ? remaining : limit)
    || page.nextOffset !== (next === count ? null : String(next))) return null;
  const newest = query.get("sort") === "newest";
  let previous = newest ? BigInt(page.maxCreated) : BigInt(0);
  const receipts = newest ? new Set<string>() : undefined, transactions = new Set<string>();
  for (const order of page.orders) {
    const position = newest ? order.createdAt : order.receiptId;
    if (position === undefined) return null;
    const current = BigInt(position);
    if (receipts?.has(order.receiptId)
      || (newest ? current < BigInt(946684800) || current > previous : current <= previous)) return null;
    previous = current;
    receipts?.add(order.receiptId);
    for (const item of order.items) {
      if (item.receiptId !== order.receiptId || transactions.has(item.transactionId)) return null;
      if (item.details?.thumbnail) {
        const url = new URL(item.details.thumbnail.url);
        if (url.protocol !== "https:" || url.username || url.password || url.hash) return null;
      }
      transactions.add(item.transactionId);
    }
  }
  return { ...page, unavailableVariantItems };
}
