import type { PreviewRow } from "./model";
import styles from "./fulfillment.module.css";

function normalizedAddress(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function deliveryNote(items: PreviewRow[], address: string) {
  const shippingLine = normalizedAddress(address);
  const omitted = new Map<string, string>();
  for (const { additionalAddress } of items) {
    if (!additionalAddress) continue;
    const key = normalizedAddress(additionalAddress);
    if (key && !shippingLine.includes(key) && !omitted.has(key)) omitted.set(key, additionalAddress.trim());
  }
  if (!omitted.size) return null;
  return <p role="note" className={styles.warning}>Check original delivery details not in CSV Address1: <strong>{Array.from(omitted.values()).join(" · ")}</strong></p>;
}

export function ExportSummary({ rows }: { rows: PreviewRow[] }) {
  const orders = new Map<string, PreviewRow[]>();
  for (const row of rows) {
    const items = orders.get(row.receiptId);
    if (items) items.push(row);
    else orders.set(row.receiptId, [row]);
  }
  return Array.from(orders, ([receiptId, items]) => {
    const note = deliveryNote(items, items[0].cells.H.value);
    return note && <div key={receiptId}>Order {receiptId}{note}</div>;
  });
}
