import type { Item } from "./model.ts";

// The newest-order response is validated by the BFF. Never substitute the page cutoff.
export function utcSaleDate(createdAt: string | undefined): string | null {
  if (!createdAt) return null;
  const date = new Date(Number(createdAt) * 1000);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null;
}

export function filterItems<T extends Pick<Item, "receiptId" | "sku" | "title" | "saleDate">>(items: T[], query: string, from: string, to: string): T[] {
  const search = query.trim().toLocaleLowerCase();
  if (!search && !from && !to) return items;
  return items.filter(({ receiptId, sku, title, saleDate }) => {
    if ((from || to) && (!saleDate || (from && saleDate < from) || (to && saleDate > to))) return false;
    return !search || receiptId.includes(search) || sku.toLocaleLowerCase().includes(search) || title.toLocaleLowerCase().includes(search);
  });
}
