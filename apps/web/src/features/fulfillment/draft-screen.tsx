"use client";

import { Button, Input, Panel, Select, Table } from "@/components/ui";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useAppSession } from "../app-session/session-provider";
import { FulfillmentFailure, saveFile } from "./client";
import { apiReviewRows, completeReview, editKey, exportCellIssue, fields, matchesReview, pendingEdits, type Batch, type Configuration, type Draft, type Item, type ItemPage, type Selection } from "./model";
import { FulfillmentFrame, Modal, Notice, useFulfillment, useUnsavedWarning } from "./shared";
import { FilePicker } from "./file-picker";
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

function DraftEditor({ generation }: { generation: string }) {
  const { run, busy, message, setMessage, denied } = useFulfillment(generation);
  const [config, setConfig] = useState<Configuration | null>(null);
  const [shopId, setShopId] = useState("");
  const [page, setPage] = useState<ItemPage | null>(null);
  const [selected, setSelected] = useState<Record<string, Item>>({});
  const [source, setSource] = useState<"api" | "file">("api");
  const [file, setFile] = useState<EtsyFile | null>(null);
  const [parsing, setParsing] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [edits, setEdits] = useState<Record<string, string | null>>({});
  const [review, setReview] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [intent, setIntent] = useState<{ draft: Draft; key: string; remaining: string[] | null } | null>(null);
  const [fileIntent, setFileIntent] = useState<FileExportRequest | null>(null);
  const [fileSettingsStale, setFileSettingsStale] = useState(false);
  const [batch, setBatch] = useState<Batch | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const dirty = Object.keys(edits).length > 0;
  useUnsavedWarning(!batch && (dirty || (source === "file" && !!file)));
  const load = useEffectEvent(() => { void run(client => client.configuration(), value => { setConfig(value); setShopId(value.shopId ?? ""); }); });
  useEffect(() => { load(); }, []);
  const selection: Selection[] = Object.values(selected).map(({ receiptId, transactionId }) => ({ receiptId, transactionId }));
  const orderCount = new Set(selection.map(row => row.receiptId)).size;
  const localRows = useMemo(() => source === "file" && config ? fileReviewRows(Object.values(selected) as FileItem[], config, edits) : [], [source, config, selected, edits]);
  const apiRows = useMemo(() => draft ? apiReviewRows(draft.rows, edits) : [], [draft, edits]);
  const rows = source === "file" ? localRows : apiRows;
  const reviewSelection = source === "file" ? selection : draft?.selection ?? [];
  const issueCount = rows.reduce((count, row) => count + fields.filter(field => row.cells[field.key].issue).length, 0);
  const locked = !!intent || !!fileIntent;
  const ready = source === "file"
    ? !!config?.enabled && config.shopId === shopId && !fileSettingsStale && rows.length > 0 && rows.length <= fileLimits.selected && issueCount === 0 && !Object.values(selected).some(item => (item as FileItem).blocked)
    : draft?.state === "ready" && completeReview(draft) && !dirty && !issueCount;
  const canConfirm = ready || (source === "api" && draft && completeReview(draft) && dirty && !issueCount);
  const firstIssue = source === "api" && issueCount ? rows.find(row => fields.some(({ key }) => row.cells[key].issue)) : undefined;
  const firstField = firstIssue && fields.find(({ key }) => firstIssue.cells[key].issue);
  const reason = source === "file" ? "Resolve all field issues and review current BP settings before export."
    : firstIssue && firstField ? `${firstField.label} for item ${firstIssue.transactionId}: ${firstIssue.cells[firstField.key].issue}`
    : draft && !draft.previewComplete ? "Continue preview to check all selected items before export."
    : "Refresh the preview to obtain a complete, validated review.";
  function correctionsFor(next: Selection[]) {
    return pendingEdits(edits).filter(edit => next.some(item =>
      edit.scope === "receipt" ? item.receiptId === edit.id : item.transactionId === edit.id));
  }
  function toggleItem(item: Item, checked: boolean) {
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
      if (forConfirmation && matchesReview(rows, current)) setConfirm(true);
    }, forConfirmation ? "Corrections saved. If values changed, review them and choose Confirm CSV export again." : "Preview updated. Review sources and delivery details before export.");
  }
  async function exportConfirmed() {
    if (source === "file") {
      if (!config || (!ready && !fileIntent)) return;
      setConfirm(false);
      await run(async client => {
        const confirmation = fileIntent ?? { shopId, expectedConfigurationRevision: config.revision, idempotencyKey: crypto.randomUUID(), rows: finalizedFileRows(rows) };
        setFileIntent(confirmation);
        try { return await client.exportFile(confirmation); }
        catch (error) {
          if (error instanceof FulfillmentFailure && ["stale_preview", "already_exported", "revision_conflict", "invalid_request", "invalid_export"].includes(error.code)) {
            setFileIntent(null);
            if (error.code === "stale_preview") { setFileSettingsStale(true); throw new FulfillmentFailure("file_configuration_changed"); }
          }
          throw error;
        }
      }, result => { setBatch(result); setFileIntent(null); setEdits({}); setFile(null); setSelected({}); });
      return;
    }
    if (!draft || (!ready && !intent)) return;
    const confirmation = intent ?? { draft: structuredClone(draft), key: crypto.randomUUID(), remaining: null };
    setIntent(confirmation); setConfirm(false);
    await run(async client => { try { return await client.export(confirmation.draft, confirmation.key); }
    catch (error) {
      if (error instanceof FulfillmentFailure && ["stale_preview", "already_exported", "revision_conflict", "invalid_request", "invalid_export"].includes(error.code)) {
        setIntent(null); setDraft(value => value ? { ...value, state: "editing", previewComplete: false } : value);
      }
      throw error;
    } }, result => {
      if (result.state === "validating") setIntent({ ...confirmation, remaining: result.remainingReceiptIds });
      else { setBatch(result.batch); setIntent(null); setDraft(value => value ? { ...value, state: "exported" } : value); }
    });
  }
  if (denied) return <Notice message={message} />;
  return <>
    <div className={styles.intro}><div><h2>{batch ? "CSV export saved" : review ? "Review your export" : "Choose Etsy items"}</h2><p>One shop per export. One CSV row per purchased item. Upload and processing happen separately in BurgerPrints.</p></div><span className={styles.badge}>BurgerPrints</span></div>
    <ol className={styles.steps} aria-label="Export steps"><li aria-current={!review ? "step" : undefined}>Select items</li><li aria-current={review && !batch ? "step" : undefined}>Review and correct</li><li aria-current={batch ? "step" : undefined}>Save CSV</li></ol>
    <Notice message={message} busy={busy} />
    {!config && <Button disabled={busy} onClick={() => void run(client => client.configuration(), value => { setConfig(value); setShopId(value.shopId ?? ""); })}>Check availability</Button>}
    {config && !batch && !review && <>
      <Panel className={styles.panel} aria-labelledby="picker-heading"><h3 id="picker-heading">Connected shop</h3>
        <div className={styles.actions}><label className={styles.field}>Etsy shop<Select name="picker-shop" disabled={busy || parsing || !!draft} value={shopId} onChange={event => { setShopId(event.target.value); setPage(null); setSelected({}); setFile(null); setEdits({}); }}><option value="">Choose a shop</option>{config.shops.map(shop => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</Select></label>{source === "api" && <Button disabled={busy || !shopId || !config.enabled || shopId !== config.shopId} onClick={() => void loadItems()}>Load items</Button>}</div>
        {!config.enabled && <p>Ask an Owner to enable the BurgerPrints shop assignment first.</p>}
        <fieldset className={styles.sourceChoices} disabled={busy}><legend>Item source</legend>
          <label><Input type="radio" name="item-source" value="api" checked={source === "api"} onChange={() => changeSource("api")} />Load from Etsy</label>
          <label><Input type="radio" name="item-source" value="file" checked={source === "file"} onChange={() => changeSource("file")} />Import Etsy file</label>
        </fieldset>
        {source === "file" ? <FilePicker data={file} rules={config.rules} selected={selected as Record<string, FileItem>} disabled={busy || !shopId || !config.enabled || shopId !== config.shopId}
          onLoaded={value => { setFile(value); setSelected({}); setEdits({}); }} onToggle={toggleItem} onParsing={setParsing} /> : <>
        <p className={styles.hint}>Payment, shipment, cancellation, SKU format and previous exports do not restrict selection. Export validation happens after review.</p>
        {page && <div className={styles.items}>{page.items.length ? page.items.map(item => <label key={item.transactionId} className={styles.item}>
          <Input type="checkbox" name={`item-${item.transactionId}`} aria-label={`Select ${item.title} (${item.transactionId})`} disabled={busy} checked={!!selected[item.transactionId]} onChange={event => setSelected(values => { const next = { ...values }; if (event.target.checked) next[item.transactionId] = item; else delete next[item.transactionId]; return next; })} />
          <PickerThumbnail key={item.thumbnail?.url ?? "unavailable"} thumbnail={item.thumbnail} title={item.title} />
          <span className={styles.itemContent}><strong>{item.title}</strong><span className={styles.itemMeta}>Order {item.receiptId} / Item {item.transactionId} / Qty {item.quantity || "unknown"}</span><span className={styles.itemMeta}>{item.variants.map(pair => `${pair.option}: ${pair.value}`).join(" / ")} · SKU {item.sku || "missing"}</span>{item.variantsUnavailable && <span className={styles.warning}>Variation details unavailable here. Review this item before export.</span>}<span className={styles.itemMeta}>{item.status}</span>
            <span className={styles.itemMeta}>{item.deliveryLocality ? `Delivery: ${item.deliveryLocality}` : "Delivery locality unavailable"}</span>
            <span className={styles.itemMeta}>{item.shippingMethod ? `Shipping: ${item.shippingMethod}` : "Shipping method unavailable"}{item.shippingUpgrade ? ` · Upgrade: ${item.shippingUpgrade}` : ""}</span>
            {item.priorExport && <span className={styles.warning}>Previously exported — duplicate membership checked at export</span>}</span>
        </label>) : <p>No items on this page.</p>}</div>}
        {page?.nextCursor && <Button disabled={busy} onClick={() => void loadItems(page.nextCursor!, page.maxCreated)}>Next page of items</Button>}
        </>}
      </Panel>
      <div className={styles.summary}><div><strong>{selection.length} items selected</strong><p>{orderCount} distinct orders. Selection is kept across pages and filters.</p></div><Button className={styles.primary} disabled={busy || parsing || !selection.length || selection.length > fileLimits.selected} onClick={() => {
        if (source === "file") { setReview(true); setMessage(""); return; }
        void run(async client => {
          const current = draft ? await client.patchDraft(draft, correctionsFor(selection), selection) : await client.createDraft(shopId, config.connectionRevision, selection);
          setDraft(current); setEdits({}); setReview(true);
          return client.preview(current);
        }, setDraft);
      }}>Review selected items</Button></div>
      {selection.length > fileLimits.selected && <p role="alert">Select no more than 20 items per export.</p>}
      {selection.length > 0 && <Panel className={styles.panel} aria-label="Selected items"><h3>Selected items from all pages and filters</h3>{Object.values(selected).map(item => <div key={item.transactionId} className={styles.selectedItem}>
        <PickerThumbnail thumbnail={item.thumbnail} title={item.title} /><div className={styles.itemContent}><strong>{item.title}</strong><span className={styles.itemMeta}>Order {item.receiptId} / Item {item.transactionId} / Qty {item.quantity || "unknown"} / SKU {item.sku || "missing"}</span>
          {item.variants.map(pair => <span className={styles.itemMeta} key={pair.option}>{pair.option}: {pair.value}</span>)}
          {"rawVariations" in item && item.variantsUnavailable && <span className={styles.itemMeta}>Original variations: {(item as FileItem).rawVariations}</span>}
        </div><Button disabled={busy} onClick={() => toggleItem(item, false)}>Deselect {item.transactionId}</Button></div>)}</Panel>}
    </>}
    {(source === "file" || draft) && review && !batch && <>
      <div className={styles.summary}><div><strong>{reviewSelection.length} items / {new Set(reviewSelection.map(row => row.receiptId)).size} orders</strong>
        <p aria-live="polite">{issueCount} fields need attention · {source === "file" ? "Local review; not saved" : `Draft revision ${draft!.revision}${dirty ? " · Confirm CSV export saves and checks corrections first." : ""}`}</p>
      </div><div className={styles.actions}><Button disabled={busy || locked} onClick={() => setReview(false)}>Change selection</Button>{source === "file" ? <Button disabled={busy || locked} onClick={() => void run(client => client.configuration(), value => { setConfig(value); setFileSettingsStale(false); }, "BP settings reloaded. Review the local values before export.")}>Reload BP settings</Button> : <Button disabled={busy || locked} onClick={() => void refreshPreview()}>{dirty ? "Save corrections and refresh" : draft!.previewComplete ? "Refresh preview" : "Continue preview"}</Button>}</div></div>
      {source === "file" && config && (!config.enabled || config.shopId !== shopId) && <p role="alert">The BP shop assignment changed. Change selection and choose the currently assigned shop before export.</p>}
      <Panel className={styles.panel} aria-label="Selected items for review"><h3>Selected items</h3>{reviewSelection.map(identity => {
        const item = selected[identity.transactionId], thumbnail = source === "file" ? null : item?.thumbnail ?? null;
        return <div className={styles.selectedItem} key={identity.transactionId}><PickerThumbnail key={thumbnail?.url ?? "unavailable"} thumbnail={thumbnail} title={item?.title ?? "Selected item"} /><div className={styles.itemContent}>
          <strong>{item?.title || "Selected Etsy item"}</strong><span className={styles.itemMeta}>Order {identity.receiptId} / Item {identity.transactionId} / Qty {item?.quantity || "unknown"} / SKU {item?.sku || "missing"}</span>
          {item?.variants.map(pair => <span className={styles.itemMeta} key={pair.option}>{pair.option}: {pair.value}</span>)}
          {item && "rawVariations" in item && item.variantsUnavailable && <span className={styles.itemMeta}>Original variations: {(item as FileItem).rawVariations}</span>}
        </div></div>;
      })}</Panel>
      {source === "api" && draft && !draft.previewComplete && <p className={styles.progress} role="status">
        {draft.remainingReceiptIds.length ? `Preparing preview: ${draft.remainingReceiptIds.length} receipts remaining. ` : "Preview needs refreshing. "}
        {busy ? `Checking items (${draft.rows.length}/${draft.selection.length}).` : "Continue preview to load current values. Saved corrections are preserved."}
      </p>}
      {rows.map(row => row.additionalAddress ? <p className={styles.warning} key={row.transactionId}>Order {row.receiptId} additional delivery details: <strong>{row.additionalAddress}</strong>. Include these in Shipping Address1 before export.</p> : null)}
      <Table regionLabel="Editable export preview" scrollRef={grid} className={styles.previewTable}><thead><tr><th scope="col">Etsy item</th>{fields.map(field => <th scope="col" key={field.key}><span className={styles.column}>{field.key}</span> {field.label}{field.shared && <span className={styles.itemMeta}>Shared order field</span>}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr key={row.transactionId}><th scope="row"><strong>{row.title || "Untitled item"}</strong><span className={styles.itemMeta}>Order {row.receiptId}</span><span className={styles.itemMeta}>Item {row.transactionId}</span><Button disabled={busy || locked || reviewSelection.length === 1} onClick={() => {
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
            const label = `${field.label} for item ${row.transactionId}`;
            const issueId = `issue-${row.transactionId}-${field.key}`;
            const control = { name: `${field.key}-${row.transactionId}`, 'aria-label': label, 'aria-invalid': !!issue, 'aria-describedby': issue ? issueId : undefined,
              value, disabled: busy || locked, onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setEdits(values => ({ ...values, [key]: event.target.value })) };
            return <td key={field.key} className={issue ? styles.invalidCell : undefined}>{field.key === "AO" ? <Select {...control}><option value="">Choose service</option><option value="standard">standard</option><option value="express">express</option></Select> : <Input {...control} readOnly={source === "file" && (field.key === "A" || field.key === "AS")} autoComplete="off" spellCheck={false} inputMode={field.key === "C" ? "numeric" : undefined} />}
              <span className={styles.source}>{changed ? pending === null ? "Automatic after refresh" : "Manual · unsaved" : cell.source}</span>
              {issue && <span id={issueId} className={styles.fieldIssue}>{issue}</span>}
              {(cell.source === "Manual" || changed) && <Button disabled={busy || locked} aria-label={`Use automatic ${field.label} for item ${row.transactionId}`} onClick={() => setEdits(values => ({ ...values, [key]: null }))}>Use automatic</Button>}
            </td>;
          })}</tr>)}</tbody>
        </Table>
      {fileIntent ? <Panel className={styles.panel}><h3>Confirming this export</h3><p role="status">The result is unconfirmed. Retry the same confirmation or check history.</p><p>The finalized rows and confirmation key stay locked in this tab. Retrying cannot create a second batch.</p><Button disabled={busy} onClick={() => void exportConfirmed()}>Continue export confirmation</Button></Panel> : intent ? <Panel className={styles.panel}><h3>Confirming this export</h3><p role="status">{intent.remaining === null ? "The result is unconfirmed. Retry the same confirmation or check history." : `Validating export: ${intent.remaining.length} receipts remaining.`}</p><p>The reviewed revision and confirmation key are preserved. No file is available until all receipts are validated and the batch is saved.</p><Button disabled={busy} onClick={() => void exportConfirmed()}>Continue export confirmation</Button></Panel> : <div className={styles.actions}>
        <Button className={styles.primary} disabled={busy || !canConfirm} onClick={() => ready ? setConfirm(true) : void refreshPreview(true)}>Confirm CSV export</Button>
        {!canConfirm && <p>{reason}</p>}
        {firstIssue && <Button disabled={busy} onClick={() => grid.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()}>Go to first issue</Button>}
      </div>}
    </>}
    {batch && <Panel className={styles.panel}><h3>Export saved, not submitted</h3><p>{batch.orderCount} orders / {batch.itemCount} items. BurgerPrints has not received this file.</p><div className={styles.actions}><Button className={styles.primary} disabled={busy} onClick={() => void run(client => client.file(batch.id), file => saveFile(file, batch.id), "Original CSV downloaded. Upload it manually to BurgerPrints.")}>Download CSV</Button></div><p>The original file is also available in Export history.</p></Panel>}
    <Modal open={confirm} title="Confirm CSV export" onClose={() => setConfirm(false)}><p>Save {reviewSelection.length} item rows as an immutable BurgerPrints CSV. This records a Lovora export, not a supplier upload or acceptance.</p><p>Check all order references, delivery details, print artwork and shipping methods before confirming.</p><div className={styles.actions}><Button onClick={() => setConfirm(false)}>Back to review</Button><Button className={styles.primary} disabled={busy || !ready} onClick={() => void exportConfirmed()}>Save this export</Button></div></Modal>
  </>;
}
export function DraftScreen() {
  const { view } = useAppSession();
  if (view.phase !== "ready" || !view.me || !view.generation) return null;
  return <FulfillmentFrame>{view.me.membership.role !== "owner" ? <p>Fulfillment is currently available to workspace Owners only.</p> : <DraftEditor key={`${view.generation}:${view.me.workspace.id}`} generation={view.generation} />}</FulfillmentFrame>;
}
