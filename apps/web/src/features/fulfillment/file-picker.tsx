"use client";

import { Button, Input } from "@/components/ui";
import { useEffect, useRef, useState } from "react";
import { fileLimits, type EtsyFile, type FileItem } from "./etsy-file";
import styles from "./fulfillment.module.css";

import type { Rule } from "./model";

type Props = { data: EtsyFile | null; selected: Record<string, FileItem>; disabled: boolean; rules: Rule[];
  onLoaded: (data: EtsyFile | null) => void; onToggle: (item: FileItem, checked: boolean) => void; onParsing: (value: boolean) => void };
export function FilePicker({ data, selected, disabled, rules, onLoaded, onToggle, onParsing }: Props) {
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(50);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<{ worker: Worker; timer: number } | null>(null);
  useEffect(() => () => { active.current?.worker.terminate(); clearTimeout(active.current?.timer); active.current = null; }, []);
  function load(file?: File) {
    active.current?.worker.terminate(); clearTimeout(active.current?.timer); active.current = null;
    setError(""); setLoading(false); onParsing(false); onLoaded(null); setLimit(50);
    if (!file) return;
    if (!/\.(csv|xlsx)$/i.test(file.name) || !file.size || file.size > fileLimits.bytes) { setError("Choose a nonempty Etsy CSV or XLSX file no larger than 5 MB."); return; }
    setLoading(true); onParsing(true);
    const worker = new Worker(new URL("./etsy-file.worker.ts", import.meta.url), { type: "module" });
    const finish = (message?: string, result?: EtsyFile) => {
      if (active.current?.worker !== worker) return;
      clearTimeout(active.current.timer); worker.terminate(); active.current = null;
      setLoading(false); onParsing(false); setError(message ?? ""); if (result) onLoaded(result);
    };
    const timer = window.setTimeout(() => finish("The file took too long to parse. Export a smaller CSV or XLSX and try again."), 15000);
    active.current = { worker, timer };
    worker.onmessage = (event: MessageEvent<{ result?: EtsyFile; error?: string }>) => finish(event.data.error, event.data.result);
    worker.onerror = event => { event.preventDefault(); finish("The file could not be read. Try a smaller, valid CSV or XLSX export."); };
    const labels = new Set<string>();
    for (const rule of rules) {
      for (const pair of rule.variants) labels.add(pair.option);
      for (const label of rule.ignoredLabels ?? []) labels.add(label);
    }
    worker.postMessage({ file, labels });
  }
  const invalidRange = !!from && !!to && from > to;
  const search = query.trim().toLocaleLowerCase();
  const filtered = invalidRange ? [] : (data?.items ?? []).filter(item =>
    (!search || [item.receiptId, item.sku, item.title].some(value => value.toLocaleLowerCase().includes(search)))
    && (!from || (!!item.saleDate && item.saleDate >= from)) && (!to || (!!item.saleDate && item.saleDate <= to)));
  return <section aria-labelledby="file-heading">
    <h3 id="file-heading">Import Etsy file</h3>
    <p>The file, selection and corrections stay in this tab until Export. Only finalized selected rows are sent to Lovora. No Etsy requests are made for this file.</p>
    <label className={styles.field}>Etsy monthly CSV or XLSX<Input type="file" accept=".csv,.xlsx" disabled={disabled} onChange={event => { load(event.target.files?.[0]); event.target.value = ""; }} /></label>
    <p className={styles.hint}>Up to 5 MB and 5,000 rows; first worksheet only. Dates use Etsy month/day/year or ISO year-month-day. Select up to 20 items per export.</p>
    {loading && <p role="status">Reading locally… <Button onClick={() => load()}>Cancel file read</Button></p>}
    {error && <p className={styles.warning} role="alert">{error}</p>}
    {data && <>
      <p role="status">{data.items.length} items / {data.orderCount} orders loaded. {data.duplicateCount} duplicate rows combined. {data.conflictOrders} orders with conflicting facts.</p>
      <div className={styles.fileFilters}>
        <label className={styles.field}>Find order, SKU or title<Input type="search" value={query} onChange={event => { setQuery(event.target.value); setLimit(50); }} autoComplete="off" /></label>
        <label className={styles.field}>Sale date from<Input type="date" value={from} onChange={event => { setFrom(event.target.value); setLimit(50); }} /></label>
        <label className={styles.field}>Sale date to<Input type="date" value={to} min={from || undefined} onChange={event => { setTo(event.target.value); setLimit(50); }} /></label>
      </div>
      {invalidRange && <p role="alert">The end date must be on or after the start date.</p>}
      <p className={styles.hint}>{filtered.length} matching items. Picks remain selected when hidden by filters. Missing dates are excluded only while a date filter is active.</p>
      <div className={styles.items}>{filtered.slice(0, limit).map(item => <label key={item.transactionId} className={styles.item}>
        <Input type="checkbox" aria-label={`Select ${item.title} (${item.transactionId})`} checked={!!selected[item.transactionId]}
          disabled={disabled || item.blocked || (!selected[item.transactionId] && Object.keys(selected).length >= fileLimits.selected)} onChange={event => onToggle(item, event.target.checked)} />
        <span className={styles.itemContent}><strong>{item.title}</strong>
          <span className={styles.itemMeta}>Order {item.receiptId} / Item {item.transactionId} / Qty {item.quantity || "unknown"}</span>
          <span className={styles.itemMeta}>SKU {item.sku || "missing"} · Sale date {item.saleDate || "unavailable"}</span>
          {item.variants.map(pair => <span className={styles.itemMeta} key={pair.option}>{pair.option}: {pair.value}</span>)}
          {item.variantsUnavailable && <span className={styles.itemMeta}>Original variations: {item.rawVariations}</span>}
          <span className={styles.itemMeta}>{item.deliveryLocality ? `Delivery: ${item.deliveryLocality}` : "Delivery locality unavailable"}</span>
          {item.warnings.map(warning => <span className={styles.warning} key={warning}>{warning}</span>)}
        </span>
      </label>)}</div>
      {!filtered.length && <p>No items match these filters. Your selections are unchanged.</p>}
      {filtered.length > limit && <Button onClick={() => setLimit(value => value + 50)}>Show more file items</Button>}
    </>}
  </section>;
}
