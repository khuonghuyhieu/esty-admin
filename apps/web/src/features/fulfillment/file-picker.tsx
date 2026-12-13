"use client";

import { Button, Input } from "@/components/ui";
import { ItemPickerPanel } from "./item-picker-panel";
import { Icon } from "../application-preview/icon";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fileLimits, type EtsyFile, type FileItem } from "./etsy-file";
import styles from "./fulfillment.module.css";

import type { Rule } from "./model";

type Props = { children: ReactNode; data: EtsyFile | null; selected: Record<string, FileItem>; disabled: boolean; rules: Rule[];
  onLoaded: (data: EtsyFile | null) => void; onToggle: (item: FileItem, checked: boolean) => void; onParsing: (value: boolean) => void };
export function FilePicker({ children, data, selected, disabled, rules, onLoaded, onToggle, onParsing }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<{ worker: Worker; timer: number } | null>(null);
  useEffect(() => () => { active.current?.worker.terminate(); clearTimeout(active.current?.timer); active.current = null; }, []);
  function load(file?: File) {
    active.current?.worker.terminate(); clearTimeout(active.current?.timer); active.current = null;
    setError(""); setLoading(false); onParsing(false); onLoaded(null);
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
  const atLimit = Object.keys(selected).length >= fileLimits.selected;
  return <section aria-label="File import">
    <label className={styles.upload}>
      <Input type="file" accept=".csv,.xlsx" disabled={disabled} aria-labelledby="etsy-upload-label" aria-describedby="etsy-upload-limits"
        onChange={event => { load(event.target.files?.[0]); event.target.value = ""; }} />
      <strong id="etsy-upload-label"><Icon name="upload" size={18} />{data ? "Choose another CSV or XLSX file" : "Choose a CSV or XLSX file"}</strong>
      <span id="etsy-upload-limits" className={styles.hint}>Up to 5 MB · 5,000 rows · First worksheet only</span>
    </label>
    {loading && <p role="status">Reading locally… <Button onClick={() => load()}>Cancel file read</Button></p>}
    {error && <p className={styles.warning} role="alert">{error}</p>}
    {data && <ItemPickerPanel source="file" items={data.items} review={children}>
      {item => <label key={item.transactionId} className={styles.item}>
        <Input type="checkbox" aria-label={`Select ${item.title} (${item.transactionId})`} checked={!!selected[item.transactionId]}
          disabled={disabled || item.blocked || (!selected[item.transactionId] && atLimit)} onChange={event => onToggle(item, event.target.checked)} />
        <span className={styles.itemContent}><strong>{item.title}</strong>
          <span className={styles.itemMeta}>Order {item.receiptId} / Item {item.transactionId} / Qty {item.quantity || "unknown"}</span>
          <span className={styles.itemMeta}>SKU {item.sku || "missing"} · Sale date {item.saleDate || "unavailable"}</span>
          {item.variants.map(pair => <span className={styles.itemMeta} key={pair.option}>{pair.option}: {pair.value}</span>)}
          {item.variantsUnavailable && <span className={styles.itemMeta}>Original variations: {item.rawVariations}</span>}
          <span className={styles.itemMeta}>{item.deliveryLocality ? `Delivery: ${item.deliveryLocality}` : "Delivery locality unavailable"}</span>
          {item.warnings.map(warning => <span className={styles.warning} key={warning}>{warning}</span>)}
        </span>
      </label>}
    </ItemPickerPanel>}
  </section>;
}
