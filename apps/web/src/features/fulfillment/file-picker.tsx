"use client";

import { Button, Input } from "@/components/ui";
import { ItemPickerPanel } from "./item-picker-panel";
import layout from "./order-routing.module.css";
import { Icon } from "../application-preview/icon";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { dynamicClient } from "./dynamic-client";
import { productAccessLost, readProductPolicy, visibleFile } from "./product-types";
import { fileLimits, type EtsyFile, type FileItem } from "./etsy-file";
import styles from "./fulfillment.module.css";

import type { Rule } from "./model";

export const FileAccessLost = createContext<((denied: boolean) => void) | null>(null);

type Props = { generation: string; children: ReactNode; data: EtsyFile | null; selected: Record<string, FileItem>; disabled: boolean; rules: Rule[];
  onLoaded: (data: EtsyFile | null) => void; onToggle: (item: FileItem, checked: boolean) => void; onParsing: (value: boolean) => void };
export function FilePicker({ generation, children, data, selected, disabled, rules, onLoaded, onToggle, onParsing }: Props) {
  const deny = useContext(FileAccessLost);
  const [retry, setRetry] = useState<File>();
  const [empty, setEmpty] = useState("");
  const [denied, setDenied] = useState(false);
  const policy = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<{ worker: Worker; timer: number } | null>(null);
  useEffect(() => () => {
    active.current?.worker.terminate();
    clearTimeout(active.current?.timer);
    active.current = null;
    policy.current?.abort();
  }, [generation]);

  async function applyProducts(file: File, result: EtsyFile) {
    const controller = new AbortController();
    policy.current = controller;
    const { signal } = controller;
    try {
      const snapshot = await readProductPolicy(dynamicClient(generation, signal).productTypePolicy, signal);
      if (signal.aborted) return;
      const visible = visibleFile(result, snapshot);
      if (!visible.items.length) setEmpty(snapshot.configured && !snapshot.keys.size
        ? "No product types are enabled. Enable a type and import the file again."
        : "No products in this file match the enabled types.");
      onLoaded(visible);
    } catch (error) {
      if (signal.aborted) return;
      if (productAccessLost(error)) { setDenied(true); deny?.(true); return; }
      setRetry(file);
      setError("Product settings are unavailable. Retry to import this file.");
    } finally {
      if (!signal.aborted) { setLoading(false); onParsing(false); policy.current = null; }
    }
  }

  function load(file?: File) {
    if (file && data && !window.confirm("Discard the current selection and corrections?")) return;
    policy.current?.abort();
    setRetry(undefined);
    setEmpty("");
    active.current?.worker.terminate(); clearTimeout(active.current?.timer); active.current = null;
    setError(""); setLoading(false); onParsing(false); onLoaded(null);
    if (!file) return;
    if (!/\.(csv|xlsx)$/i.test(file.name) || !file.size || file.size > fileLimits.bytes) { setError("Choose a nonempty Etsy CSV or XLSX file no larger than 5 MB."); return; }
    setLoading(true); onParsing(true);
    const worker = new Worker(new URL("./etsy-file.worker.ts", import.meta.url), { type: "module" });
    const finish = (message?: string, result?: EtsyFile) => {
      if (active.current?.worker !== worker) return;
      clearTimeout(active.current.timer); worker.terminate(); active.current = null;
      if (result && !message) { void applyProducts(file, result); return; }
      setLoading(false); onParsing(false); setError(message ?? "The file could not be read.");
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
  if (denied) return <p role="alert">Access changed. Reload to check your session.</p>;
  const atLimit = Object.keys(selected).length >= fileLimits.selected;
  return <section aria-label="File import">
    <label className={styles.upload}>
      <Input type="file" accept=".csv,.xlsx" disabled={disabled} aria-labelledby="etsy-upload-label" aria-describedby="etsy-upload-limits"
        onChange={event => { const file = event.target.files?.[0]; if (file) load(file); event.target.value = ""; }} />
      <strong id="etsy-upload-label"><Icon name="upload" size={18} />{data ? "Choose another CSV or XLSX file" : "Choose a CSV or XLSX file"}</strong>
      <span id="etsy-upload-limits" className={styles.hint}>Up to 5 MB · 5,000 rows · First worksheet only</span>
    </label>
    {loading && <p role="status">Reading locally… <Button onClick={() => load()}>Cancel file read</Button></p>}
    {error && <p className={styles.warning} role="alert">{error}</p>}
    {retry && <Button type="button" onClick={() => load(retry)}>Retry product settings</Button>}
    {data && <p role="status">{empty || `${data.items.length} items · ${data.orderCount} orders`}</p>}
    {data && data.items.length > 0 && <ItemPickerPanel source="file" items={data.items} review={children}>
      {item => <label className={layout.pick}>
        <Input type="checkbox" aria-label={`Select ${item.title} (${item.transactionId})`} checked={!!selected[item.transactionId]}
          disabled={disabled || item.blocked || (!selected[item.transactionId] && atLimit)} onChange={event => onToggle(item, event.target.checked)} />
        <span className={styles.itemContent}><strong>{item.title}</strong>
          {item.variants.map(pair => <span className={styles.itemMeta} key={pair.option}>{pair.option}: {pair.value}</span>)}
          {item.variantsUnavailable && <span className={styles.itemMeta}>Original variations: {item.rawVariations}</span>}
          {item.warnings.map(warning => <span className={styles.warning} key={warning}>{warning}</span>)}
        </span>
      </label>}
    </ItemPickerPanel>}
  </section>;
}
