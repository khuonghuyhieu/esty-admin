"use client";

import { Button, Input, Panel, Select, Table } from "@/components/ui";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { OrderBack } from "./order-back";
import { FulfillmentFailure, saveFile } from "./client";
import type { CsvColumn } from "./csv-columns";
import { draftView } from "./adapter";
import { ExportSummary } from "./export-summary";
import { validateExport, type ExportIntent } from "./export-validation";
import { apiReviewRows, completeReview, editKey, exportCellIssue, fields, matchesReview, pendingEdits, purchasedField, type Batch, type Draft, type Selection } from "./model";
import { countLabel, Notice, useFulfillment, useUnsavedWarning } from "./shared";
import styles from "./fulfillment.module.css";

export default function OrderRecovery({ generation, reference, onBack }: { generation: string; reference: string; onBack: () => void }) {
  const { run, busy, message, setMessage, denied } = useFulfillment(generation);
  const recoveryKey = `bp-draft:${generation}`;
  const [columns, setColumns] = useState<CsvColumn[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [edits, setEdits] = useState<Record<string, string | null>>({});
  const [confirm, setConfirm] = useState<false | true | "rejected" | "duplicate">(false);
  const [intent, setIntent] = useState<ExportIntent | null>(null);
  const [downloadStarted, setDownloadStarted] = useState(false);
  const [batch, setBatch] = useState<Batch | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const tracker = useRef<HTMLOListElement>(null);
  const locked = !!intent;
  const step = batch || confirm || locked ? 2 : 1;
  const previousStep = useRef(step);
  useEffect(() => {
    if (previousStep.current === step) return;
    const target = confirm ? backButton.current : previousStep.current === 2 ? confirmButton.current : null;
    previousStep.current = step;
    (target ?? tracker.current)?.focus();
  }, [step, confirm]);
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
  useUnsavedWarning(!batch && (locked || dirty));
  function loadEditor() {
    void run(async client => {
      if (sessionStorage.getItem(recoveryKey) !== reference) throw new FulfillmentFailure("revision_conflict");
      const [id, key, revision] = reference.split(":");
      const saved = await client.readDraft(id);
      if (saved.id !== id) throw new FulfillmentFailure("revision_conflict");
      const assignment = await client.readAssignment("bp");
      if (saved.shopId !== assignment.shopId) throw new FulfillmentFailure("connection_changed");
      if (saved.batchId) return { batch: await client.batch(saved.batchId) };
      const current = draftView(saved);
      const pending = key && current.revision === Number(revision) && current.state === "ready" && completeReview(current)
        ? { draft: current, key, remaining: null } : null;
      return { current, pending, columns: await client.columns() };
    }, result => {
      if (result.batch !== undefined) {
        setBatch(result.batch); setDownloadStarted(true); sessionStorage.removeItem(recoveryKey);
      } else {
        setDraft(result.current); setColumns(result.columns); setIntent(result.pending); setConfirm(!!result.pending);
        if (!result.pending) sessionStorage.setItem(recoveryKey, result.current.id);
      }
    });
  }
  const load = useEffectEvent(loadEditor);
  useEffect(() => { load(); }, []);
  const rows = useMemo(() => draft ? apiReviewRows(draft.rows, edits) : [], [draft, edits]);
  const reviewSelection = draft?.selection ?? [];
  const orderCount = new Set(reviewSelection.map(item => item.receiptId)).size;
  const issueCount = rows.reduce((count, row) => count + fields.filter(field => row.cells[field.key].issue).length, 0);
  const ready = draft?.state === "ready" && completeReview(draft) && !dirty && !issueCount;
  const canConfirm = ready || (draft && completeReview(draft) && dirty && !issueCount);
  const firstIssue = issueCount ? rows.find(row => fields.some(({ key }) => row.cells[key].issue)) : undefined;
  const firstField = firstIssue && fields.find(({ key }) => firstIssue.cells[key].issue);
  const reason = firstIssue && firstField ? `${firstField.label} for item ${firstIssue.transactionId}: ${firstIssue.cells[firstField.key].issue}`
    : draft && !draft.previewComplete ? "Continue preview to check all selected items before export."
    : "Refresh the preview to obtain a complete, validated review.";
  function correctionsFor(next: Selection[]) {
    return pendingEdits(edits).filter(edit => next.some(item =>
      edit.scope === "receipt" ? item.receiptId === edit.id : item.transactionId === edit.id));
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
    if (busy || batch || !draft || (!locked && (confirm !== true || !ready))) return;
    await run(async client => {
      const confirmation = intent ?? { draft, key: crypto.randomUUID(), remaining: null };
      sessionStorage.setItem(recoveryKey, `${draft.id}:${confirmation.key}:${draft.revision}`);
      setIntent(confirmation);
      let saved: Batch | null;
      try {
        saved = await validateExport(confirmation, client.export, setIntent);
        if (!saved) return null;
      } catch (error) {
        if (error instanceof FulfillmentFailure && ["stale_preview", "already_exported", "revision_conflict", "invalid_request", "invalid_export"].includes(error.code)) {
          setConfirm(error.code === "already_exported" ? "duplicate" : "rejected");
          setIntent(null); sessionStorage.setItem(recoveryKey, draft.id);
          setDraft({ ...draft, state: "editing", previewComplete: false });
          if (error.code === "invalid_export" || error.code === "invalid_request") throw new FulfillmentFailure("export_rejected");
        }
        throw error;
      }
      setConfirm(false); setBatch(saved); setIntent(null); setDraft(null); setEdits({});
      sessionStorage.removeItem(recoveryKey);
      return { file: await client.file(saved.id), id: saved.id };
    }, download);
  }
  if (denied) return <Notice message={message} />;
  return <>
    {locked ? <Link href="/fulfillment" prefetch={false} target="_blank" rel="noopener noreferrer">View exports in a new tab</Link> :
      <OrderBack disabled={busy} onBack={() => { if (!dirty || window.confirm("Discard unsaved corrections?")) onBack(); }} />}
    <ol className={styles.steps} aria-label="Export steps" ref={tracker} tabIndex={-1}>
      <li aria-current={step === 1 ? "step" : undefined}>Review and correct</li>
      <li aria-current={step === 2 ? "step" : undefined}>Save CSV</li>
    </ol>
    <Notice message={message} busy={busy} />
    {!draft && !batch && !busy && message && <Button onClick={loadEditor}>Retry recovery</Button>}
    {draft && !batch && <>
      {confirm ? <section aria-labelledby="export-consent">
        <h2 id="export-consent">Confirm CSV export</h2>
        <p>{countLabel(orderCount, "order")} · {countLabel(rows.length, "item")}. The saved CSV cannot be changed. Nothing is sent to BurgerPrints.</p>
        {confirm === "duplicate" && <Link href="/fulfillment" prefetch={false} target="_blank" rel="noopener noreferrer">Open export history in a new tab</Link>}
        <ExportSummary rows={rows} />
        {locked && <p role="status">{busy ? "Saving CSV…" : "The result is unconfirmed. Continue with the same confirmation or check export history."}</p>}
      </section> : <>
      <div className={styles.summary}><div><strong>{countLabel(reviewSelection.length, "item")} / {countLabel(orderCount, "order")}</strong>
        <p aria-live="polite">{issueCount === 1 ? "1 field needs attention" : `${issueCount} fields need attention`} · {`Draft revision ${draft.revision}${dirty ? " · Confirm CSV export saves and checks corrections first." : ""}`}</p>
      </div><div className={styles.actions}><Button disabled={busy || locked} onClick={() => void refreshPreview()}>{dirty ? "Save corrections and refresh" : draft.previewComplete ? "Refresh preview" : "Continue preview"}</Button></div></div>
      {draft && !draft.previewComplete && <p className={styles.progress} role="status">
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
            <Button disabled={busy || locked || reviewSelection.length === 1} onClick={() => {
            void run(async client => {
              const next = draft.selection.filter(item => item.transactionId !== row.transactionId);
              const current = await client.patchDraft(draft, correctionsFor(next), next);
              setDraft(current); setEdits({});
              return client.preview(current);
            }, setDraft);
          }}>Remove item {row.transactionId}</Button></th>{fields.map(field => {
            const key = editKey(row, field), cell = row.cells[field.key], changed = Object.hasOwn(edits, key), pending = edits[key];
            const { value, issue } = cell;
            const readOnly = purchasedField(field.key);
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
