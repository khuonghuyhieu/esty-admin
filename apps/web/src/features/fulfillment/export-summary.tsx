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
  return <ol aria-label="Final orders" className={styles.finalOrders}>
    {Array.from(orders, ([receiptId, items]) => {
      const { A, G, H, J, K, L, M, AO } = items[0].cells;
      return <li key={receiptId}>
        <div className={styles.orderHeading}>
          <h3>Order {receiptId}</h3>
          <span className={styles.badge}>Shipping: {AO.value}</span>
        </div>
        {A.value !== receiptId && <div>Name: {A.value}</div>}
        <p className={styles.destination}><strong>{G.value}</strong> · {[H, J, L, K, M].map(cell => cell.value).filter(Boolean).join(", ")}</p>
        {deliveryNote(items, H.value)}
        <ul aria-label={`Items for order ${receiptId}`}>
          {items.map(({ transactionId, cells: { C, D, E, F, O, Q, AS } }) => <li key={transactionId}>
            <strong>{C.value} × {D.value}</strong>
            <span>SKU: {E.value}</span>
            <span>Item {transactionId}</span>
            {AS.value !== transactionId && <span>Reference item ID: {AS.value}</span>}
            <span>Reference SKU: {F.value || "—"}</span>
            <dl>
              <dt>Design front</dt><dd>{O.value || "—"}</dd>
              <dt>Mockup front</dt><dd>{Q.value || "—"}</dd>
            </dl>
          </li>)}
        </ul>
      </li>;
    })}
  </ol>;
}
