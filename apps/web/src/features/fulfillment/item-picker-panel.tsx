import { useMemo, useState, type ReactNode } from "react";
import { Button, Input, Table } from "@/components/ui";
import layout from "./order-routing.module.css";
import type { Item } from "./model";
import { filterItems } from "./picker-filter";
import styles from "./fulfillment.module.css";

type Props<T extends Item> = {
  items: T[];
  source: "api" | "file";
  review: ReactNode;
  pagination?: ReactNode;
  children: (item: T) => ReactNode;
};

export function ItemPickerPanel<T extends Item>({ items, source, review, pagination, children }: Props<T>) {
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(50);
  const api = source === "api";
  const invalidRange = !!from && !!to && from > to;
  const filtered = useMemo(() => invalidRange ? [] : filterItems(items, query, from, to), [items, query, from, to, invalidRange]);
  const more = !api && filtered.length > limit;
  return <div className={styles.items}>
    <Table regionLabel="Etsy items" className={layout.picker} filters={<>
      <div className={styles.pickerFilters}>
      <label className={styles.field}>Find order, SKU or title{api && " (this page)"}<Input type="search" value={query} onChange={event => { setQuery(event.target.value); setLimit(50); }} autoComplete="off" /></label>
      <label className={styles.field}>Sale date from{api && " (UTC)"}<Input type="date" value={from} onChange={event => { setFrom(event.target.value); setLimit(50); }} /></label>
      <label className={styles.field}>Sale date to{api && " (UTC)"}<Input type="date" value={to} min={from || undefined} onChange={event => { setTo(event.target.value); setLimit(50); }} /></label>
      {review}
    </div>
    {invalidRange ? <p role="alert">The end date must be on or after the start date.</p> : !filtered.length &&
      <p>{items.length ? "No items match these filters. Your selections are unchanged." : "No items on this page."}</p>}
    </>} pagination={more ? <Button onClick={() => setLimit(value => value + 50)}>Show more file items</Button> : pagination}>
      {!!filtered.length && <>
        <thead><tr><th scope="col">Item</th><th scope="col">SKU</th><th scope="col">Qty</th>
          <th scope="col">Order</th><th scope="col">Delivery</th></tr></thead>
        <tbody>{(more ? filtered.slice(0, limit) : filtered).map(item => <tr key={item.transactionId}>
          <th scope="row">{children(item)}</th>
          <td>{item.sku || "missing"}</td>
          <td>{item.quantity || "unknown"}</td>
          <td>Order {item.receiptId}<span className={styles.itemMeta}>Item {item.transactionId}</span>
            <span className={styles.itemMeta}>{item.saleDate ? `Sale date: ${item.saleDate}${api ? " UTC" : ""}` : "Sale date unavailable"}</span>
            {api && <span className={styles.itemMeta}>{item.status}</span>}
          </td>
          <td>{item.deliveryLocality ? `Delivery: ${item.deliveryLocality}` : "Delivery locality unavailable"}
            {api && <span className={styles.itemMeta}>{item.shippingMethod ? `Shipping: ${item.shippingMethod}` : "Shipping method unavailable"}{item.shippingUpgrade ? ` · Upgrade: ${item.shippingUpgrade}` : ""}</span>}
          </td>
        </tr>)}</tbody>
      </>}
    </Table>
  </div>;
}
