"use client";

import { Button } from "@/components/ui";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useAppSession } from "../app-session/session-provider";
import { Icon } from "../application-preview/icon";
import { saveFile } from "./client";
import { fields, type BatchDetail, type BatchPage } from "./model";
import { countLabel, Modal, Notice, useFulfillment } from "./shared";
import { DraftScreen } from "./draft-screen";
import styles from "./fulfillment.module.css";

const exportDate = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

function History({ generation, onCreate }: { generation: string; onCreate: () => void }) {
  const { run, busy, message, denied } = useFulfillment(generation);
  const [batches, setBatches] = useState<BatchPage | null>(null);
  const [detail, setDetail] = useState<BatchDetail | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const load = useEffectEvent(() => { void run(client => client.batches(), setBatches); });
  useEffect(() => { load(); }, []);
  if (denied) return <Notice message={message} />;
  return <>
    <div className={styles.historyActions}>
      <Button type="button" className={styles.refreshHistory} aria-label="Refresh export history" title="Refresh export history"
        disabled={busy} onClick={() => void run(client => client.batches(), setBatches)}>
        <Icon name="cycle" size={17} />
      </Button>
      <Button type="button" className={styles.primary} onClick={onCreate}>Create export</Button>
    </div>
    <Notice message={message} busy={busy} />
    {batches?.items.length === 0 && <section className={styles.empty}><h3>No exports yet</h3><p>Choose Create export to select Etsy items, correct the preview and save your first CSV.</p></section>}
    <div className={styles.batchGrid}>{batches?.items.map(batch => {
      const date = `${exportDate.format(new Date(batch.exportedAt))} UTC`;
      const items = countLabel(batch.itemCount, "item");
      return <Button key={batch.id} className={styles.batchCard} disabled={busy} aria-haspopup="dialog"
        aria-label={`Open export details: ${batch.shopName}, ${date}, BurgerPrints CSV saved, ${items}`}
        onClick={event => { opener.current = event.currentTarget; void run(client => client.batch(batch.id), setDetail); }}>
        <strong>BurgerPrints</strong><span className={styles.badge}>CSV saved</span>
        <time dateTime={batch.exportedAt}>{date}</time>
        <span>{batch.shopName}</span><span className={styles.batchCount}>{items}</span>
      </Button>;
    })}</div>
    {batches?.nextCursor && <Button disabled={busy} onClick={() => void run(client => client.batches(batches.nextCursor!), next => setBatches({ ...next, items: [...batches.items, ...next.items.filter(item => !batches.items.some(existing => existing.id === item.id))] }))}>Load older exports</Button>}
    <Modal open={!!detail} title="Export details" drawer returnFocus={opener} onClose={() => setDetail(null)}>{detail && <>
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
