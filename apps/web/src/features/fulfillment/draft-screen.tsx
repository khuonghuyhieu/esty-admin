"use client";

import { Button, Input, Panel, Select, Table } from "@/components/ui";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useAppSession } from "../app-session/session-provider";
import { FulfillmentFailure, saveFile } from "./client";
import type { CsvColumn } from "./csv-columns";
import { draftView } from "./adapter";
import { ExportSummary } from "./export-summary";
import { ExportMethod, SupplierOrders } from "./supplier-orders";
import { validateExport, type ExportIntent } from "./export-validation";
import { apiReviewRows, completeReview, editKey, exportCellIssue, fields, matchesReview, pendingEdits, purchasedField, type Batch, type Configuration, type Draft, type ItemPage, type Selection } from "./model";
import { countLabel, Notice, useFulfillment, useUnsavedWarning } from "./shared";
import { FilePicker } from "./file-picker";
import { ItemPickerPanel } from "./item-picker-panel";
import { fileLimits, type EtsyFile, type FileItem } from "./etsy-file";
import { fileReviewRows, finalizedFileRows, type FileExportRequest } from "./file-review";
import styles from "./fulfillment.module.css";

function PickerThumbnail({ thumbnail, title }: { thumbnail: { url: string } | null; title: string }) {
  const [failed, setFailed] = useState(false);
  if (!thumbnail || failed) return null;
  return <span className={styles.thumbnail}>
    <Image src={thumbnail.url} alt={`Purchased item: ${title}`} width={80} height={80}
      unoptimized loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  </span>;
}

function DraftEditor({ generation, onBack, onSupplier }: { generation: string; onBack: () => void; onSupplier: () => void }) {
  const { run, busy, message, setMessage, denied } = useFulfillment(generation);
  const [config, setConfig] = useState<Configuration | null>(null);
  const [shopId, setShopId] = useState("");
  const [page, setPage] = useState<ItemPage | null>(null);
  const [selected, setSelected] = useState<Record<string, Selection>>({});
  const [columns, setColumns] = useState<CsvColumn[]>([]);
  const recoveryKey = `bp-draft:${generation}`;
  const [resumeId, setResumeId] = useState("");
  const [source, setSource] = useState<"api" | "file">("api");
  const [file, setFile] = useState<EtsyFile | null>(null);
  const [parsing, setParsing] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [edits, setEdits] = useState<Record<string, string | null>>({});
  const [review, setReview] = useState(false);
  const [confirm, setConfirm] = useState<false | true | "rejected" | "duplicate">(false);
  const [intent, setIntent] = useState<ExportIntent | null>(null);
  const [downloadStarted, setDownloadStarted] = useState(false);
  const [fileIntent, setFileIntent] = useState<FileExportRequest | null>(null);
  const [fileSettingsStale, setFileSettingsStale] = useState(false);
  const [batch, setBatch] = useState<Batch | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const tracker = useRef<HTMLOListElement>(null);
  const locked = !!intent || !!fileIntent;
  const step = batch || confirm || locked ? 2 : review ? 1 : 0;
  const previousStep = useRef(step);
  useEffect(() => {
    if (previousStep.current === step) return;
    const target = confirm ? backButton.current : previousStep.current === 2 && review ? confirmButton.current : null;
    previousStep.current = step;
    (target ?? tracker.current)?.focus();
  }, [step, confirm, review]);
  useEffect(() => {
    if (!confirm) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape" && !busy && !locked) setConfirm(false);
      const viewport = grid.current;
      if (viewport && event.target === viewport && (event.key === "Home" || event.key === "End")) {
        event.preventDefault();
        viewport.scrollLeft = event.key === "Home" ? 0 : viewport.scrollWidth;
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [confirm, busy, locked]);
  const dirty = Object.keys(edits).length > 0;
  useUnsavedWarning(!batch && (locked || dirty || (source === "file" && !!file)));
  function openDraft(current: Draft) {
    setDraft(current);
    setSelected(Object.fromEntries(current.selection.map(item => [item.transactionId, item])));
    setReview(true);
    setResumeId("");
  }
  function loadEditor() {
    void run(async client => {
      const [settings, layout] = await Promise.all([client.configuration(), client.columns()]);
      // Only opaque Etsy draft/confirmation references survive a reload. Never store file data.
      const [id, key, revision] = sessionStorage.getItem(recoveryKey)?.split(":") ?? [];
      if (key) {
        const saved = await client.readDraft(id);
        if (saved.shopId !== settings.shopId) throw new FulfillmentFailure("connection_changed");
        if (saved.batchId) {
          const original = await client.batch(saved.batchId);
          setBatch(original);
          setDownloadStarted(true);
          sessionStorage.removeItem(recoveryKey);
        } else {
          const current = draftView(saved);
          openDraft(current);
          if (current.revision === Number(revision) && current.state === "ready" && completeReview(current)) {
            setIntent({ draft: current, key, remaining: null });
            setConfirm(true);
          } else {
            sessionStorage.setItem(recoveryKey, id);
          }
        }
      } else if (id) setResumeId(id);
      return { settings, layout };
    }, ({ settings, layout }) => {
      setConfig(settings); setColumns(layout); setShopId(settings.shopId ?? "");
    });
  }
  const load = useEffectEvent(loadEditor);
  useEffect(() => { load(); }, []);
  const selection: Selection[] = Object.values(selected).map(({ receiptId, transactionId }) => ({ receiptId, transactionId }));
  const orderCount = new Set(selection.map(row => row.receiptId)).size;
  const localRows = useMemo(() => source === "file" && config ? fileReviewRows(Object.values(selected) as FileItem[], config, edits) : [], [source, config, selected, edits]);
  const apiRows = useMemo(() => draft ? apiReviewRows(draft.rows, edits) : [], [draft, edits]);
  const rows = source === "file" ? localRows : apiRows;
  const reviewSelection = source === "file" ? selection : draft?.selection ?? [];
  const issueCount = rows.reduce((count, row) => count + fields.filter(field => row.cells[field.key].issue).length, 0);
  const ready = source === "file"
    ? !!config?.enabled && config.shopId === shopId && !fileSettingsStale && rows.length > 0 && rows.length <= fileLimits.selected && issueCount === 0 && !Object.values(selected).some(item => (item as FileItem).blocked)
    : draft?.state === "ready" && completeReview(draft) && !dirty && !issueCount;
  const canConfirm = ready || (source === "api" && draft && completeReview(draft) && dirty && !issueCount);
  const firstIssue = source === "api" && issueCount ? rows.find(row => fields.some(({ key }) => row.cells[key].issue)) : undefined;
  const firstField = firstIssue && fields.find(({ key }) => firstIssue.cells[key].issue);
  const reason = source === "file" ? null
    : firstIssue && firstField ? `${firstField.label} for item ${firstIssue.transactionId}: ${firstIssue.cells[firstField.key].issue}`
    : draft && !draft.previewComplete ? "Continue preview to check all selected items before export."
    : "Refresh the preview to obtain a complete, validated review.";
  function correctionsFor(next: Selection[]) {
    return pendingEdits(edits).filter(edit => next.some(item =>
      edit.scope === "receipt" ? item.receiptId === edit.id : item.transactionId === edit.id));
  }
  function toggleItem(item: Selection, checked: boolean) {
    setSelected(values => { const next = { ...values }; if (checked) next[item.transactionId] = item; else delete next[item.transactionId]; return next; });
  }
  function changeSource(next: "api" | "file") {
    if (next === source || ((draft || selection.length) && !window.confirm("Change source and clear this selection and draft corrections? Saved exports are unchanged."))) return;
    setSource(next); setSelected({}); setDraft(null); setEdits({}); setFile(null); setParsing(false); setMessage(""); setReview(false); setFileIntent(null); setFileSettingsStale(false);
  }
  async function loadItems(cursor?: string, maxCreated?: string) {
    if (!config) return;
    await run(async client => {
      try { return await client.items(shopId, config.connectionRevision, cursor, maxCreated); }
      catch (error) {
        if (!(error instanceof FulfillmentFailure) || error.code !== "connection_changed") throw error;
        // Never reuse a page, selection, draft or cursor from the old connection revision.
        // Clear the old configuration even if its refresh fails; availability must be rechecked.
        setPage(null); setSelected({}); setDraft(null); setEdits({}); setConfig(null); setShopId("");
        const fresh = await client.configuration();
        setConfig(fresh); setShopId(fresh.shopId ?? "");
        throw error; // Explicit Load items retry only, including after a continuation failure.
      }
    }, setPage);
  }
  async function refreshPreview(forConfirmation = false) {
    if (!draft || intent || busy) return;
    const pending = pendingEdits(edits);
    for (const edit of pending) {
      if (edit.value !== null) {
        const issue = exportCellIssue(edit.field, edit.value);
        if (issue) { setMessage(`${fields.find(field => field.key === edit.field)!.label}: ${issue}`); grid.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus(); return; }
      }
    }
    await run(async client => {
      let current = draft;
      if (dirty) {
        current = await client.patchDraft(current, pending);
        // Checkpoint each acknowledged revision. A failed preview must never replay PATCH.
        setDraft(current); setEdits({});
      } else if (current.previewComplete) {
        // Never offer the old ready revision if a requested refresh fails.
        setDraft({ ...current, state: "editing", previewComplete: false });
      }
      const limit = forConfirmation ? Math.ceil(current.selection.length / 4) : 1;
      for (let step = 0; step < limit; step++) {
        const next = await client.preview(current);
        if (next.id !== current.id || next.revision <= current.revision) throw new FulfillmentFailure("revision_conflict");
        setDraft(next);
        if (next.previewComplete || next.rows.length <= current.rows.length) return next;
        current = next;
      }
      return current;
    }, current => {
      if (!forConfirmation) return;
      if (matchesReview(rows, current)) setConfirm(true);
      else setMessage("Corrections saved. Review the updated preview and choose Confirm CSV export again.");
    }, forConfirmation ? "" : "Preview updated. Review sources and delivery details before export.");
  }
  function download(result: { file: Blob; id: string } | null) {
    if (!result) {
      setMessage("Validation paused. Continue with the same confirmation or check export history.");
      return;
    }
    saveFile(result.file, result.id);
    setDownloadStarted(true);
  }
  async function exportConfirmed() {
    if (busy || batch || (!locked && (confirm !== true || !ready)) || !config) return;
    await run(async client => {
      let saved: Batch | null;
      try {
        if (source === "file") {
          const confirmation = fileIntent ?? { shopId, expectedConfigurationRevision: config.revision, idempotencyKey: crypto.randomUUID(), rows: finalizedFileRows(rows) };
          setFileIntent(confirmation);
          saved = await client.exportFile(confirmation);
        } else {
          const confirmation = intent ?? { draft: draft!, key: crypto.randomUUID(), remaining: null };
          sessionStorage.setItem(recoveryKey, `${confirmation.draft.id}:${confirmation.key}:${confirmation.draft.revision}`);
          setIntent(confirmation);
          saved = await validateExport(confirmation, client.export, setIntent);
          if (!saved) return null;
        }
      } catch (error) {
        if (error instanceof FulfillmentFailure && ["stale_preview", "already_exported", "revision_conflict", "invalid_request", "invalid_export"].includes(error.code)) {
          setConfirm(error.code === "already_exported" ? "duplicate" : "rejected");
          setFileIntent(null); setIntent(null);
          if (source === "api") {
            sessionStorage.setItem(recoveryKey, draft!.id);
            setDraft(value => value ? { ...value, state: "editing", previewComplete: false } : value);
          }
          else if (error.code === "stale_preview") { setFileSettingsStale(true); throw new FulfillmentFailure("file_configuration_changed"); }
          if (error.code === "invalid_export" || error.code === "invalid_request") throw new FulfillmentFailure("export_rejected");
        }
        throw error;
      }
      // A failed file GET must never restore the save action or replay the export.
      setConfirm(false); setBatch(saved); setFileIntent(null); setIntent(null);
      setDraft(null); setEdits({}); setFile(null); setSelected({});
      if (source === "api") sessionStorage.removeItem(recoveryKey);
      return { file: await client.file(saved.id), id: saved.id };
    }, download);
  }
  if (denied) return <Notice message={message} />;
  function changeSelection() {
    setConfirm(false);
    setReview(false);
    setMessage("");
  }
  function reviewItems() {
    if (!config) return;
    if (source === "file" || (draft && selection.length === draft.selection.length &&
      draft.selection.every(item => selected[item.transactionId]?.receiptId === item.receiptId))) {
      setReview(true); setMessage(""); return;
    }
    void run(async client => {
      const current = draft ? await client.patchDraft(draft, correctionsFor(selection), selection) : await client.createDraft(shopId, config.connectionRevision, selection);
      sessionStorage.setItem(recoveryKey, current.id);
      setResumeId("");
      setDraft(current); setEdits({}); setReview(true);
      return client.preview(current);
    }, setDraft);
  }
  const reviewButton = <Button className={styles.primary} disabled={busy || parsing || !selection.length || selection.length > fileLimits.selected} onClick={reviewItems}>Review selected items</Button>;
  return <>
    {locked ? <Link href="/fulfillment" prefetch={false} target="_blank" rel="noopener noreferrer">View exports in a new tab</Link> :
    <Button disabled={busy || parsing} onClick={() => {
      if (batch || (!dirty && !file && !selection.length && !draft) || window.confirm("Leave this export and discard the current selection and corrections?")) onBack();
    }}>Back to exports</Button>}
    <ol className={styles.steps} aria-label="Export steps" ref={tracker} tabIndex={-1}>
      {["Select items", "Review and correct", "Save CSV"].map((label, index) => {
        const complete = index < step;
        const content = <><span aria-hidden="true">{complete ? "✓" : index + 1}</span>{label}</>;
        return <li key={label} aria-current={index === step ? "step" : undefined} className={complete ? styles.complete : undefined}>
          {complete && !batch ? <Button disabled={busy || locked} onClick={index === 0 ? changeSelection : () => setConfirm(false)}>{content}</Button> : <span>{content}</span>}
        </li>;
      })}
    </ol>
    <Notice message={message} busy={busy} />
    {step === 0 && <ExportMethod supplier={false} disabled={busy || parsing || !!selection.length || !!file || !!draft} onSwitch={onSupplier} />}
    {!config && <Button disabled={busy} onClick={loadEditor}>Check availability</Button>}
    {config && !batch && !review && <>
      <div className={styles.pickerControls}>
        <fieldset className={styles.sourceChoices} disabled={busy || parsing}><legend>Item source</legend>
          <label><Input type="radio" name="item-source" value="api" checked={source === "api"} onChange={() => changeSource("api")} />Load from Etsy</label>
          <label><Input type="radio" name="item-source" value="file" checked={source === "file"} onChange={() => changeSource("file")} />Import Etsy file</label>
        </fieldset>
        <label className={styles.field}>Etsy shop<Select name="picker-shop" disabled={busy || parsing || !!draft} value={shopId} onChange={event => { setShopId(event.target.value); setPage(null); setSelected({}); setFile(null); setEdits({}); }}><option value="">Choose a shop</option>{config.shops.map(shop => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</Select></label>
      </div>
      {!config.enabled && <p>Ask an Owner to enable the BurgerPrints shop assignment first.</p>}
      {source === "file" ? <FilePicker data={file} rules={config.rules} selected={selected as Record<string, FileItem>} disabled={busy || !shopId || !config.enabled || shopId !== config.shopId}
          onLoaded={value => { setFile(value); setSelected({}); setEdits({}); }} onToggle={toggleItem} onParsing={setParsing}>{reviewButton}</FilePicker> : <>
        {resumeId && !selection.length && <Button disabled={busy || !config.enabled} onClick={() => void run(async client => {
          const saved = await client.readDraft(resumeId);
          if (saved.shopId !== shopId) throw new FulfillmentFailure("connection_changed");
          if (saved.batchId) return client.batch(saved.batchId);
          return draftView(saved);
        }, saved => {
          if ("selection" in saved) openDraft(saved);
          else { setBatch(saved); setDownloadStarted(true); sessionStorage.removeItem(recoveryKey); }
        })}>Resume saved Etsy draft</Button>}
        <Button disabled={busy || !shopId || !config.enabled || shopId !== config.shopId} onClick={() => void loadItems()}>Load items</Button>
        {page && <ItemPickerPanel source="api" items={page.items} review={reviewButton}
          pagination={page.nextCursor && <Button disabled={busy} onClick={() => void loadItems(page.nextCursor!, page.maxCreated)}>Next page of items</Button>}>
          {item => <label key={item.transactionId} className={styles.item}>
          <Input type="checkbox" name={`item-${item.transactionId}`} aria-label={`Select ${item.title} (${item.transactionId})`} disabled={busy || (!selected[item.transactionId] && selection.length >= fileLimits.selected)} checked={!!selected[item.transactionId]} onChange={event => toggleItem(item, event.target.checked)} />
          <PickerThumbnail key={item.thumbnail?.url ?? "unavailable"} thumbnail={item.thumbnail} title={item.title} />
          <span className={styles.itemContent}><strong>{item.title}</strong><span className={styles.itemMeta}>Order {item.receiptId} / Item {item.transactionId} / Qty {item.quantity || "unknown"}</span><span className={styles.itemMeta}>{item.variants.map(pair => `${pair.option}: ${pair.value}`).join(" / ")} · SKU {item.sku || "missing"}</span>{item.variantsUnavailable && <span className={styles.warning}>Variation details unavailable here. Review this item before export.</span>}<span className={styles.itemMeta}>{item.status}</span>
            <span className={styles.itemMeta}>{item.saleDate ? `Sale date: ${item.saleDate} UTC` : "Sale date unavailable"}</span>
            <span className={styles.itemMeta}>{item.deliveryLocality ? `Delivery: ${item.deliveryLocality}` : "Delivery locality unavailable"}</span>
            <span className={styles.itemMeta}>{item.shippingMethod ? `Shipping: ${item.shippingMethod}` : "Shipping method unavailable"}{item.shippingUpgrade ? ` · Upgrade: ${item.shippingUpgrade}` : ""}</span>
            {item.priorExport && <span className={styles.warning}>Previously exported — duplicate membership checked at export</span>}</span>
          </label>}
        </ItemPickerPanel>}
      </>}
    </>}
    {(source === "file" || draft) && review && !batch && <>
      {confirm ? <section aria-labelledby="export-consent">
        <h2 id="export-consent">Confirm CSV export</h2>
        <p>{countLabel(orderCount, "order")} · {countLabel(rows.length, "item")}. The saved CSV cannot be changed. Nothing is sent to BurgerPrints.</p>
        {confirm === "duplicate" && <Link href="/fulfillment" prefetch={false} target="_blank" rel="noopener noreferrer">Open export history in a new tab</Link>}
        {source === "file" && <p>Only the selected final values and IDs are saved. Check quantities against your file; they cannot be verified with Etsy.</p>}
        <ExportSummary rows={rows} />
        {locked && <p role="status">{busy ? "Saving CSV…" : "The result is unconfirmed. Continue with the same confirmation or check export history."}</p>}
      </section> : <>
      <div className={styles.summary}><div><strong>{countLabel(reviewSelection.length, "item")} / {countLabel(orderCount, "order")}</strong>
        <p aria-live="polite">{issueCount === 1 ? "1 field needs attention" : `${issueCount} fields need attention`} · {source === "file" ? "Local review; not saved" : `Draft revision ${draft!.revision}${dirty ? " · Confirm CSV export saves and checks corrections first." : ""}`}</p>
      </div><div className={styles.actions}>{source === "file" ? <Button disabled={busy || locked} onClick={() => void run(client => client.configuration(), value => { setConfig(value); setFileSettingsStale(false); }, "BP settings reloaded. Review the local values before export.")}>Reload BP settings</Button> : <Button disabled={busy || locked} onClick={() => void refreshPreview()}>{dirty ? "Save corrections and refresh" : draft!.previewComplete ? "Refresh preview" : "Continue preview"}</Button>}</div></div>
      {source === "file" && config && (!config.enabled || config.shopId !== shopId) && <p role="alert">The BP shop assignment changed. Change selection and choose the currently assigned shop before export.</p>}
      {source === "api" && draft && !draft.previewComplete && <p className={styles.progress} role="status">
        {draft.remainingReceiptIds.length ? `Preparing preview: ${draft.remainingReceiptIds.length} receipts remaining. ` : "Preview needs refreshing. "}
        {busy ? `Checking items (${draft.rows.length}/${draft.selection.length}).` : "Continue preview to load current values. Saved corrections are preserved."}
      </p>}
      {rows.map(row => row.additionalAddress ? <p className={styles.warning} key={row.transactionId}>Order {row.receiptId} additional delivery details: <strong>{row.additionalAddress}</strong>. Include these in Shipping Address1 before export.</p> : null)}
      </>}
      <Table key={step} regionLabel={confirm ? "Final CSV rows" : "Editable export preview"} scrollRef={grid} className={confirm ? `${styles.previewTable} ${styles.finalSheet}` : styles.previewTable}
        toolbar={confirm ? <>
          <Button ref={backButton} disabled={busy || locked} onClick={() => setConfirm(false)}>Back to review</Button>
          <Button className={`${styles.primary} ${styles.confirmExport}`} disabled={busy || (!locked && (!ready || confirm !== true))} onClick={() => void exportConfirmed()}>
            {locked ? "Continue export confirmation" : "Save & download CSV"}
          </Button>
        </> : <>
          {!canConfirm && reason && <span className={styles.reviewReason}>{reason}</span>}
          {firstIssue && <Button disabled={busy} onClick={() => grid.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()}>Go to first issue</Button>}
          <Button ref={confirmButton} className={`${styles.primary} ${styles.confirmExport}`} disabled={busy || !canConfirm} onClick={() => {
            if (ready) { setMessage(""); setConfirm(true); }
            else void refreshPreview(true);
          }}>Confirm CSV export</Button>
        </>}>
        {confirm ? <>
          <thead><tr>{columns.map(({ letter, label }) => <th key={letter} scope="col"><span className={styles.column}>{letter}</span> {label}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr key={row.transactionId}>
            {columns.map(({ letter, field }) => <td key={letter} data-field={field}>{field ? row.cells[field].value : null}</td>)}
          </tr>)}</tbody>
        </> : <>
          <thead><tr><th scope="col">Etsy item</th>{fields.map(field => <th scope="col" key={field.key}><span className={styles.column}>{field.key}</span> {field.label}{field.shared && <span className={styles.itemMeta}>Shared order field</span>}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr key={row.transactionId}><th scope="row"><strong>{row.title || "Untitled item"}</strong><span className={styles.itemMeta}>Order {row.receiptId}</span><span className={styles.itemMeta}>Item {row.transactionId}</span>
            {source === "file" && (selected[row.transactionId] as FileItem).variantsUnavailable && <span className={styles.itemMeta}>Original variations: {(selected[row.transactionId] as FileItem).rawVariations}</span>}
            <Button disabled={busy || locked || reviewSelection.length === 1} onClick={() => {
            if (source === "file") { toggleItem(selected[row.transactionId], false); return; }
            void run(async client => {
              const next = draft!.selection.filter(item => item.transactionId !== row.transactionId);
              const current = await client.patchDraft(draft!, correctionsFor(next), next);
              setDraft(current); setEdits({}); setSelected(values => { const result = { ...values }; delete result[row.transactionId]; return result; });
              return client.preview(current);
            }, setDraft);
          }}>Remove item {row.transactionId}</Button></th>{fields.map(field => {
            const key = editKey(row, field), cell = row.cells[field.key], changed = source === "api" && Object.hasOwn(edits, key), pending = edits[key];
            const { value, issue } = cell;
            const readOnly = purchasedField(field.key) && (source === "api" || field.key !== "C");
            const label = `${field.label} for item ${row.transactionId}`;
            const issueId = `issue-${row.transactionId}-${field.key}`;
            const control = { name: `${field.key}-${row.transactionId}`, 'aria-label': label, 'aria-invalid': !!issue, 'aria-describedby': issue ? issueId : undefined,
              value, disabled: busy || locked, onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setEdits(values => ({ ...values, [key]: event.target.value })) };
            return <td key={field.key} data-field={field.key} className={issue ? styles.invalidCell : undefined}>{field.key === "AO" ? <Select {...control}><option value="">Choose service</option><option value="standard">standard</option><option value="express">express</option></Select> : <Input {...control} readOnly={readOnly} autoComplete="off" spellCheck={false} inputMode={field.key === "C" ? "numeric" : undefined} />}
              <span className={styles.source}>{changed ? pending === null ? "Automatic after refresh" : "Manual · unsaved" : cell.source}</span>
              {issue && <span id={issueId} className={styles.fieldIssue}>{issue}</span>}
              {cell.legacyOverride !== undefined && <span className={styles.itemMeta}>Previous override: {cell.legacyOverride}</span>}
              {(readOnly ? !changed && (cell.legacyOverride !== undefined || cell.source === "Manual") : cell.source === "Manual" || changed) && <Button disabled={busy || locked} aria-label={`${readOnly ? "Clear override" : "Use automatic"} ${label}`} onClick={() => setEdits(values => ({ ...values, [key]: null }))}>{readOnly ? "Clear override" : "Use automatic"}</Button>}
            </td>;
          })}</tr>)}</tbody>
        </>}
      </Table>
    </>}
    {batch && <Panel className={styles.panel}><h2>CSV export saved</h2><p>{countLabel(batch.orderCount, "order")} / {countLabel(batch.itemCount, "item")}. BurgerPrints has not received this file.</p>
      {!busy && !downloadStarted && <p role="alert">Download failed. Your export is saved. Download the original without saving again.</p>}
      <Button className={styles.primary} disabled={busy} onClick={() => void run(client => client.file(batch.id), file => download({ file, id: batch.id }))}>Download CSV</Button>
      <p>The original file is also available in Export history.</p></Panel>}
  </>;
}
function DraftChoice({ generation, onBack }: { generation: string; onBack: () => void }) {
  const [supplier, setSupplier] = useState(false);
  return supplier ? <SupplierOrders generation={generation} onBack={onBack} onLegacy={() => setSupplier(false)} /> :
    <DraftEditor generation={generation} onBack={onBack} onSupplier={() => setSupplier(true)} />;
}

export function DraftScreen({ onBack }: { onBack?: () => void }) {
  const { view, navigate } = useAppSession();
  if (view.phase !== "ready" || !view.me || !view.generation) return null;
  if (view.me.membership.role !== "owner") return <p>Fulfillment is currently available to workspace Owners only.</p>;
  return <div className={styles.root}><DraftChoice key={`${view.generation}:${view.me.workspace.id}`} generation={view.generation} onBack={onBack ?? (() => navigate("/fulfillment"))} /></div>;
}
