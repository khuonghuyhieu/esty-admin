"use client";

import { Button } from "@/components/ui";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useAppSession } from "../app-session/session-provider";
import { Icon } from "../application-preview/icon";
import { saveFile } from "./client";
import { fields, type Batch, type BatchDetail, type BatchPage } from "./model";
import type { SavedHistory } from "./order-history";
import type { SupplierExport } from "./export-history";
import { countLabel, Modal, Notice, useFulfillment } from "./shared";
import { DraftScreen } from "./draft-screen";
import { SupplierOrders } from "./supplier-orders";
import styles from "./fulfillment.module.css";

const exportDate = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

function ExportGrid({ batches, history, error, busy, openBatch, older }: {
  batches: BatchPage | null; history?: SavedHistory; error?: string; busy: boolean;
  openBatch: (batch: Batch, trigger: HTMLButtonElement) => void; older: () => void;
}) {
  const [limit, setLimit] = useState(8);
  const [selected, select] = useState<string>();
  const opener = useRef<HTMLButtonElement | null>(null);
  const detail = history?.exports.find(card => card.key === selected);
  const cards: (Batch | SupplierExport)[] = [...(batches?.items ?? []), ...(history?.exports ?? [])];
  cards.sort((a, b) => (b.exportedAt ? Date.parse(b.exportedAt) : Infinity) - (a.exportedAt ? Date.parse(a.exportedAt) : Infinity));
  const loading = !error && (!history || history.busy);
  return <>
    {!detail && <Notice message={error || history?.message || ""} busy={loading && !busy} />}
    {!cards.length && batches && history && !history.busy && !history.message && !busy &&
      <p>No exports yet. Choose Create export to prepare your first file.</p>}
    {!!cards.length && <div className={styles.batchGrid}>{cards.slice(0, limit).map(card => {
      const date = card.exportedAt && `${exportDate.format(new Date(card.exportedAt))} UTC`;
      if ("shopName" in card) return <Button key={card.id} className={styles.batchCard} disabled={busy} aria-haspopup="dialog"
        aria-label={`Open export details: ${card.shopName}, ${date}, BurgerPrints CSV saved, ${countLabel(card.itemCount, "item")}`}
        onClick={event => openBatch(card, event.currentTarget)}>
        <strong>BurgerPrints</strong><span className={styles.badge}>CSV saved</span>
        <time dateTime={card.exportedAt}>{date}</time>
        <span>{card.shopName}</span><span className={styles.batchCount}>{countLabel(card.itemCount, "item")}</span>
      </Button>;
      const suppliers = [...new Set(card.files.map(file => file.output?.supplier).filter(Boolean))].join(", ");
      const status = card.pending ? "Needs review" : card.failed ? card.files.length ? "Partly saved" : "Not saved" : "Saved";
      const complete = card.files.length > 0 && card.files.every(file => file.output);
      const items = card.files.reduce((sum, file) => sum + (file.output?.lineCount ?? 0), 0);
      return <Button key={card.key} data-operation-id={card.receipt?.operationId} className={styles.batchCard} disabled={history?.busy} aria-haspopup="dialog"
        aria-label={`Open supplier export: ${suppliers || "Supplier export"}, ${status}, ${countLabel(card.files.length, "file")}${date ? `, ${date}` : ""}`}
        onClick={event => { opener.current = event.currentTarget; select(card.key); }}>
        <strong>{suppliers || "Supplier export"}</strong><span className={styles.badge}>{status}</span>
        {date && <time dateTime={card.exportedAt}>{date}</time>}
        <span>{countLabel(card.files.length, "file")}</span>
        {complete && <span className={styles.batchCount}>{countLabel(items, "item")}</span>}
      </Button>;
    })}</div>}
    {(batches?.nextCursor || cards.length > limit) && <Button disabled={busy || loading} onClick={() => {
      setLimit(value => value + 8);
      if (batches?.nextCursor) older();
    }}>Load older exports</Button>}
    <Modal key={detail?.key} open={!!detail} title="Export details" drawer returnFocus={opener} onClose={() => select(undefined)}>
      {detail && history && <>
        {detail.exportedAt && <p><time dateTime={detail.exportedAt}>{exportDate.format(new Date(detail.exportedAt))} UTC</time></p>}
        {!!detail.failed && <p>{countLabel(detail.failed, "file")} not saved. Only saved originals are available.</p>}
        {!!detail.pending && <p>Saving was not confirmed. Check the result before starting another export.</p>}
        {detail.receipt && history.recovery(detail.receipt)}
        {detail.files.length > 1 && <Button className={styles.primary} disabled={history.busy}
          onClick={() => history.retrieve(detail.files.map(file => file.id))}>Download all ({detail.files.length})</Button>}
        <Notice message={history.message} busy={history.busy} />
        {detail.files.map(({ id, output }, index) => {
          const name = output?.supplier ?? `File ${index + 1}`;
          return <section key={id} data-output-id={id} className={styles.historyItem}>
            <h3>{name}</h3>
            {output && <p>{countLabel(output.lineCount, "item")}</p>}
            <Button disabled={history.busy} onClick={() => history.retrieve([id])}>Download {name} original</Button>
          </section>;
        })}
      </>}
    </Modal>
  </>;
}

function History({ generation, onCreate }: { generation: string; onCreate: () => void }) {
  const { run, busy, message, denied } = useFulfillment(generation);
  const [batches, setBatches] = useState<BatchPage | null>(null);
  const [refresh, reload] = useState(0);
  const [detail, setDetail] = useState<BatchDetail | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const load = useEffectEvent(() => { void run(client => client.batches(), setBatches); });
  useEffect(() => { load(); }, []);
  if (denied) return <Notice message={message} />;
  return <>
    <div className={styles.historyActions}>
      <Button type="button" className={styles.refreshHistory} aria-label="Refresh export history" title="Refresh export history"
        disabled={busy} onClick={() => { reload(refresh + 1); void run(client => client.batches(), setBatches); }}>
        <Icon name="cycle" size={17} />
      </Button>
      <Button type="button" className={styles.primary} onClick={onCreate}>Create export</Button>
    </div>
    <Notice message={message} busy={busy} />
    <SupplierOrders key={refresh} generation={generation} renderHistory={(history, error) =>
      <ExportGrid {...{ batches, history, error, busy }} openBatch={(batch, trigger) => {
        opener.current = trigger;
        void run(client => client.batch(batch.id), setDetail);
      }} older={() => {
        if (!batches?.nextCursor) return;
        void run(client => client.batches(batches.nextCursor!), next => setBatches({
          ...next, items: [...batches.items, ...next.items.filter(item => !batches.items.some(existing => existing.id === item.id))],
        }));
      }} />} />
    <Modal key={detail?.id} open={!!detail} title="Export details" drawer returnFocus={opener} onClose={() => setDetail(null)}>{detail && <>
      <p className={styles.badge}>BurgerPrints · CSV saved</p>
      <p>{detail.shopName} / {countLabel(detail.orderCount, "order")} / {countLabel(detail.itemCount, "item")}</p>
      <p><time dateTime={detail.exportedAt}>{exportDate.format(new Date(detail.exportedAt))} UTC</time></p>
      <p className={styles.hint}>This snapshot does not change when mappings or Etsy records change. No supplier processing status is implied.</p>
      <Button disabled={busy} className={styles.primary} onClick={() => void run(client => client.file(detail.id), file => saveFile(file, detail.id), "Original CSV downloaded.")}>Download original CSV</Button>
      <Notice message={message} busy={busy} />
      {detail.rows.map(row => <section className={styles.historyItem} key={row.transactionId}><h3>{row.title || "Exported item"}</h3><p>Original Etsy order {row.receiptId} / item {row.transactionId}</p><dl>{fields.map(field => <div key={field.key}><dt>{field.key} · {field.label}</dt><dd>{row.cells[field.key].value || "Empty"}<span className={styles.source}>{row.cells[field.key].source}</span></dd></div>)}</dl></section>)}
    </>}</Modal>
  </>;
}
function Orders({ generation }: { generation: string }) {
  const [creating, setCreating] = useState(false);
  return creating ? <DraftScreen onBack={() => setCreating(false)} /> :
    <div className={styles.root}><History generation={generation} onCreate={() => setCreating(true)} /></div>;
}

export function HistoryScreen() {
  const { view, navigationId } = useAppSession();
  if (view.phase !== "ready" || !view.me || !view.generation) return null;
  if (view.me.membership.role !== "owner") return <p>Fulfillment is currently available to workspace Owners only.</p>;
  return <Orders key={`${view.generation}:${view.me.workspace.id}:${navigationId}`} generation={view.generation} />;
}
