"use client";

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { Button, Input, Select, Table, Textarea } from "@/components/ui";
import Image from "next/image";
import { useOrderHistory } from "./order-history";
import { dynamicClient } from "./dynamic-client";
import { catalogBound, readAssets, usesCatalog, type Snapshot } from "./design-assets";
import { setupFailure } from "./supplier-setup-adapter";
import { gridDigest, previewOrders, type Manifest, type OrderTransport, type Retry, type Run as Preview } from "./order-operations";
import { matchesPurchase, orderFacts, projectOrder, type OrderVersion } from "./order-projection";
import { fileLimits, type EtsyFile, type FileItem } from "./etsy-file";
import { FilePicker } from "./file-picker";
import { ItemPickerPanel } from "./item-picker-panel";
import type { Item } from "./model";
import { reviewOrders, type OrderLine } from "./order-routing";
import { columnLetter, mappedPositions, pendingCorrection, selectedSheet, type SheetChoice } from "./order-sheet";
import { Icon } from "../application-preview/icon";
import type { RoutingChoice, RoutingSupplier } from "./supplier-routing";
import styles from "./fulfillment.module.css";
import layout from "./order-routing.module.css";

type Props = {
  runId: string;
  generation: string;
  shopId: string;
  connectionRevision: number;
  client: OrderTransport;
  versions: ReadonlyMap<string, OrderVersion>;
  directory: readonly RoutingSupplier[];
  knownExports?: ReadonlySet<string>;
  controls?: ReactNode;
  refreshing?: boolean;
  unavailable?: boolean;
  onLocked?: (locked: boolean) => void;
  onPending?: (pending: boolean) => void;
  onDirty?: (dirty: boolean) => void;
} & ({ source: "api"; items: Item[]; pagination?: ReactNode } | { source: "file" });

function PickerThumbnail({ thumbnail, title }: Pick<Item, "thumbnail" | "title">) {
  const [failed, setFailed] = useState(false);
  if (!thumbnail || failed) return null;
  return <span className={styles.thumbnail}>
    <Image src={thumbnail.url} alt={`Purchased item: ${title}`} width={80} height={80}
      unoptimized loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  </span>;
}

// A shop or source change starts a new selection; overrides never leave this run.
export function OrderRoutingPanel(props: Props) {
  const [denied, deny] = useState(false);
  if (denied) return <p role="alert">Access changed. Reload Orders to check your session.</p>;
  return <Run key={`${props.generation}:${props.shopId}:${props.source}:${props.runId}:${props.connectionRevision}`} {...props} deny={deny} />;
}

function Run(props: Props & { deny: (value: boolean) => void }) {
  const [file, setFile] = useState<EtsyFile | null>(null);
  const [parsing, setParsing] = useState(false);
  const [selected, setSelected] = useState(new Map<string, OrderLine>());
  const [choices, setChoices] = useState(new Map<string, RoutingChoice>());
  const [step, setStep] = useState(0);
  const history = useOrderHistory(props.client, props.shopId, props.generation);
  const [edits, setEdits] = useState(new Map<string, Map<number, string>>());
  const [retry, setRetry] = useState<Retry>();
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState("");
  const [manifest, setManifest] = useState<Manifest>();
  const [reviewedVersions, setReviewedVersions] = useState<Props["versions"]>();
  const [attempt, setAttempt] = useState(new Map<string, OrderLine[]>());
  const [server, setServer] = useState<Preview>();
  const busy = previewing || history.busy || !!props.refreshing;
  const { onLocked, onDirty, onPending } = props;
  useEffect(() => { onPending?.(history.locked); }, [history.locked, onPending]);
  const dirty = (!!file || selected.size > 0) && !history.active;
  const locked = previewing || history.busy || parsing;
  useEffect(() => { onLocked?.(locked); }, [locked, onLocked]);
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  const [sheetChoice, setSheetChoice] = useState<SheetChoice>();
  const scroll = useRef<HTMLDivElement>(null);
  const restoreAssignmentFocus = useRef(false);
  const [showAll, setShowAll] = useState(false);
  const table = useRef<HTMLTableElement>(null);
  const heading = useRef<HTMLLIElement>(null);
  const previousStep = useRef(step);
  const lines = [...selected.values()];
  const invalid = lines.some(line => !Number.isSafeInteger(line.quantity) || line.quantity < 1);
  const review = reviewOrders(props.directory, invalid ? [] : lines, choices, props.knownExports);
  const [refresh, refreshCatalog] = useState(0);
  const [catalog, setCatalog] = useState<{ selected: typeof selected; choices: typeof choices; versions: Props["versions"]; refresh: number; snapshot?: Snapshot }>();
  const [references, setReferences] = useState<typeof edits>();
  const needsCatalog = step > 0 && !props.unavailable && review.groups.some(({ template }) => {
    const version = props.versions.get(template.currentVersionId);
    return version && usesCatalog(version.definition);
  });
  const loaded = needsCatalog && catalog?.selected === selected && catalog.choices === choices &&
    catalog.versions === props.versions && catalog.refresh === refresh ? catalog : undefined;
  const snapshot = loaded?.snapshot;
  const waiting = needsCatalog && !snapshot;
  const { generation, versions, deny } = props;
  const probe = useRef<AbortController | null>(null);
  const selectedCodes = useEffectEvent(() => new Set(lines.flatMap(line => line.sku && !(line as Partial<FileItem>).nonTextSku ? [line.sku] : [])));
  useEffect(() => {
    if (!needsCatalog) return;
    const controller = new AbortController();
    const client = dynamicClient(generation, controller.signal);
    const scope = { selected, choices, versions, refresh };
    readAssets(client.designAssets, selectedCodes()).then(snapshot => {
      if (!controller.signal.aborted) setCatalog({ ...scope, snapshot });
    }, error => {
      if (controller.signal.aborted) return;
      if (setupFailure(error).denied) deny(true);
      else setCatalog(scope);
    });
    return () => { controller.abort(); probe.current?.abort(); };
  }, [needsCatalog, generation, selected, choices, versions, refresh, deny]);
  const sheets = review.groups.map(({ supplier, template, lines }, index) => {
    const versionId = template.currentVersionId;
    const version = props.versions.get(versionId);
    const groupId = `group-${index + 1}`;
    const rows = lines.map(line => {
      const key = `${line.transactionId}:${versionId}`;
      const changes = edits.get(key) ?? new Map<number, string>();
      const cells = version && !waiting ? projectOrder(version.definition, orderFacts(line), changes, snapshot?.matches) : [];
      return { line, key, changes, cells };
    });
    const headers = version?.definition.columns.map(column => column.label) ?? [];
    const catalogRevision = version && usesCatalog(version.definition) ? snapshot?.revision : undefined;
    return { supplier, template, versionId, version, groupId, rows, headers, catalogRevision };
  });
  const stale = !!props.unavailable || sheets.some(sheet => !sheet.version || sheet.version.definition.format !== sheet.template.format);
  const changed = reviewedVersions !== props.versions;
  const current = (review.unresolved || stale || changed) && step === 2 ? 1 : step;
  const blocked = waiting || stale || !!review.unresolved || !sheets.length || (!!retry && sheets.length !== 1)
    || (props.source === "file" && sheets.some(sheet => sheet.rows.some(row => row.cells.some(cell => cell.issue))));
  const api = props.source === "api";
  const canProject = api && current === 1 && !blocked && !history.active && !history.busy && !props.refreshing;
  const needsPreview = api && !blocked && (!server || changed);
  const splitRetry = !!retry && sheets.length > 1;
  const exceptions = current === 1 && (!!review.unresolved || splitRetry);
  const activeIndex = selectedSheet(sheets, sheetChoice);
  const active = sheets[activeIndex];
  const remote = !changed && !stale && server?.groups[activeIndex]?.versionId === active?.versionId
    ? server?.groups[activeIndex] : undefined;
  const visible = !waiting && active && (!api || remote);
  const removable = current === 1 && !retry;
  const columns = visible && current > 0 ? active.version?.definition.columns ?? [] : [];
  const mapped = mappedPositions(columns, position => active.rows.some(({ line, cells }) =>
    remote ? server?.issues.some(issue => issue.transactionId === line.transactionId && issue.position === position) === true
      : !!cells[position - 1]?.issue));
  const positions = showAll ? columns.map(column => column.position) : mapped;
  function sheetName({ supplier, template }: typeof active) {
    return template.name === "Default" && supplier.templates.length === 1
      ? supplier.name : `${supplier.name} / ${template.name}`;
  }
  const corrections = current === 1 && !waiting ? sheets.map(({ rows }, index) => api
    ? !changed && server?.issues.some(issue => rows.some(({ line, changes }, row) =>
      line.transactionId === issue.transactionId && !pendingCorrection(changes, issue.position, server.groups[index].grid![row])))
    : rows.some(row => row.cells.some(cell => cell.issue))) : [];
  const firstCorrection = corrections.indexOf(true);
  const focusIssue = useRef(false);
  function focusCorrection() {
    table.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }
  useEffect(() => {
    if (busy || previousStep.current === current) return;
    previousStep.current = current;
    heading.current?.focus();
  }, [current, busy]);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollLeft = 0;
    if (focusIssue.current) {
      focusIssue.current = false;
      focusCorrection();
    }
  }, [active?.versionId]);
  useEffect(() => {
    if (busy || !restoreAssignmentFocus.current) return;
    restoreAssignmentFocus.current = false;
    if (current === 1) (scroll.current ?? heading.current)?.focus();
  }, [busy, current, selected, choices]);
  const escape = useEffectEvent(() => {
    if (!current || busy || history.active) return;
    if (current === 2 || !retry) move(current - 1);
  });
  useEffect(() => {
    if (!current) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing && !document.querySelector("dialog[open]")) escape();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [current]);

  function invalidateCatalog() {
    if (edits.size) setReferences(edits);
    setEdits(new Map());
    setManifest(undefined);
    setServer(undefined);
    setStep(1);
    setCatalog({ selected, choices, versions, refresh });
    setError("Design Catalog changed. Refresh suggestions and review again. Previous corrections are for reference only.");
  }
  async function save() {
    if (!manifest || blocked || busy || history.locked) return;
    if (manifest.source !== "etsy" && manifest.groups.some((group, index) =>
      !catalogBound(sheets[index].version!.definition, snapshot, group.catalogRevision))) return invalidateCatalog();
    if (snapshot) {
      setPreviewing(true);
      const controller = new AbortController();
      probe.current = controller;
      try {
        const page = await dynamicClient(generation, controller.signal).designAssets({ limit: 1 });
        if (controller.signal.aborted) return;
        if (page.revision !== snapshot.revision) return invalidateCatalog();
      } catch (error) {
        if (controller.signal.aborted) return;
        if (setupFailure(error).denied) deny(true);
        else setError("Could not verify Design Catalog. Try Save files again.");
        return;
      } finally { setPreviewing(false); }
    }
    setAttempt(new Map(sheets.map(sheet => [sheet.groupId, sheet.rows.map(row => row.line)])));
    history.save(manifest);
  }
  async function prepare(defaultsOnly = false) {
    if (busy || blocked) return;
    if (sheets.some(sheet => !catalogBound(sheet.version!.definition, snapshot, sheet.catalogRevision))) return invalidateCatalog();
    setPreviewing(true);
    if (changed) setServer(undefined);
    setReviewedVersions(props.versions);
    setStep(1);
    setError("");
    try {
      const { shopId, connectionRevision } = props;
      const common = { shopId, connectionRevision };
      if (props.source === "api") {
        const groups = sheets.map(({ groupId, supplier, versionId, rows }) => ({
          groupId, supplierId: supplier.id, versionId, transactionIds: rows.map(row => row.line.transactionId),
          edits: rows.flatMap(({ line, changes }) => Array.from(changes, ([position, value]) => ({ versionId, transactionId: line.transactionId, position, value }))),
        }));
        const result = await previewOrders(props.client, shopId, connectionRevision, groups, lines.map(({ receiptId, transactionId }) => ({ receiptId, transactionId })));
        for (const [index, group] of result.groups.entries()) {
          const sheet = sheets[index];
          const version = sheet.version!;
          if (!catalogBound(version.definition, snapshot, group.catalogRevision)) {
            if (snapshot) return invalidateCatalog();
            throw new Error("Unexpected catalog revision");
          }
          if (JSON.stringify(group.headers) !== JSON.stringify(sheet.headers) || group.templateId !== sheet.template.id
            || group.supplierRevision !== sheet.supplier.revision || group.assignmentRevision !== sheet.supplier.assignmentRevision
            || group.configurationRevision !== version.configurationRevision || group.templateRevision !== version.templateRevision) throw new Error("Definition changed");
          for (const [row, { line }] of sheet.rows.entries()) {
            if (!matchesPurchase(version.definition, line, group.grid![row])) throw new Error("Purchased facts changed");
          }
        }
        setServer(result);
        if (result.issues.length) {
          setError("Correct the highlighted cells and review again.");
          return;
        }
        if (defaultsOnly) return;
        setManifest({ ...common, source: "etsy", runId: result.runId, expectedRevision: result.revision,
          groups: result.groups.map(({ groupId, gridDigest }) => ({ groupId, gridDigest: gridDigest!, ...(retry && { retryOf: retry }) })) });
      } else {
        const groups = await Promise.all(sheets.map(async sheet => {
          const { groupId, supplier, versionId, version, headers } = sheet;
          const rows = sheet.rows.map(({ line: { receiptId, transactionId, quantity }, cells }) => ({ receiptId, transactionId, quantity, cells: cells.map(cell => cell.value) }));
          return { groupId, supplierId: supplier.id, supplierRevision: supplier.revision, assignmentRevision: supplier.assignmentRevision!,
            ...(sheet.catalogRevision !== undefined && { catalogRevision: sheet.catalogRevision }),
            configurationRevision: version!.configurationRevision, versionId, rows, gridDigest: await gridDigest(headers, rows.map(row => row.cells)), ...(retry && { retryOf: retry }) };
        }));
        setManifest({ ...common, source: (lines[0] as FileItem).format, groups });
      }
      move(2);
    } catch (error) {
      if (setupFailure(error).denied) return deny(true);
      setServer(undefined);
      setError("Preview unavailable or changed. Check the selection and review again.");
    }
    finally { setPreviewing(false); }
  }
  function move(next: number) {
    if (!next) { setServer(undefined); setCatalog(undefined); setError(""); setSheetChoice(undefined); }
    if (next !== 2) setManifest(undefined);
    setStep(next);
  }
  const loadDefaults = useEffectEvent(() => {
    if (changed || !server) void prepare(true);
  });
  // Selection and publication changes need new Etsy facts. Typing a correction does not.
  useEffect(() => {
    if (!canProject) return;
    // Discard superseded effects before creating a server run, including Strict Mode replay.
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) loadDefaults(); });
    return () => { cancelled = true; };
  }, [canProject, selected, choices, props.versions]);
  function choose(id: string, choice: RoutingChoice) {
    setSheetChoice({ transactionId: id });
    restoreAssignmentFocus.current = true;
    setError("");
    setServer(undefined);
    setChoices(previous => new Map(previous).set(id, choice));
  }
  function toggle(line: OrderLine, checked: boolean) {
    setError("");
    setServer(undefined);
    const next = new Map(selected);
    if (checked) next.set(line.transactionId, line);
    else {
      next.delete(line.transactionId);
      restoreAssignmentFocus.current = current === 1;
      setChoices(previous => {
        const remaining = new Map(previous);
        remaining.delete(line.transactionId);
        return remaining;
      });
      if (!next.size) move(0);
    }
    setSelected(next);
  }
  function remove(line: OrderLine) {
    return <Button type="button" className={layout.remove} aria-label={`Remove ${line.transactionId}`} title="Remove item"
      onClick={() => toggle(line, false)}><Icon name="trash" size={16} /></Button>;
  }
  function supplierChoice(id: string, message?: string) {
    const choice = choices.get(id);
    return <label className={styles.field}>Supplier<Select aria-label={`Supplier for ${id}`} aria-describedby={message ? `issue-${id}` : undefined}
      value={choice?.supplierId ?? ""} onChange={event => choose(id, { supplierId: event.target.value || undefined })}>
      {choice?.supplierId && !review.suppliers.some(option => option.id === choice.supplierId) &&
        <option disabled value={choice.supplierId}>Unavailable override</option>}
      <option value="">Choose a supplier</option>
      {review.suppliers.map(option => <option key={option.id} value={option.id}>{option.name} ({option.code})</option>)}
    </Select></label>;
  }
  function previousEdits(id: string, key?: string) {
    if (!edits.size && !references?.size) return null;
    const previous = new Map(references);
    for (const [old, changes] of edits) if (old !== key) previous.set(old, changes);
    return [...previous].filter(([old]) => old.startsWith(`${id}:`)).map(([old, changes]) =>
      <details key={old}><summary>Previous version · reference only</summary>
        {[...changes].map(([position, value]) => <p key={position}>Column {position}: {value}</p>)}</details>);
  }
  const proceed = <Button type="button" className={styles.primary} disabled={parsing || !lines.length || invalid} onClick={() => move(1)}>
    Assign suppliers ({lines.length}/{fileLimits.selected})
  </Button>;
  return <section className={styles.root} aria-label="Order routing">
    <ol className={styles.steps} aria-label="Export steps">
      {["Select items", "Review and correct", "Save files"].map((label, i) => {
        const content = <><span aria-hidden="true">{i < current ? "✓" : i + 1}</span>{label}</>;
        return <li key={label} ref={current === i ? heading : undefined} tabIndex={current === i ? -1 : undefined}
          aria-current={current === i ? "step" : undefined} className={i < current ? styles.complete : undefined}>
          {i < current && !history.active ? <Button disabled={busy || (!!retry && i === 0)} onClick={() => move(i)}>{content}</Button> : <span>{content}</span>}
        </li>;
      })}
    </ol>
    {previewing && <p role="status">Preparing preview…</p>}
    {history.history(prior => {
      const failed = attempt.get(prior.groupId)!;
      setSelected(new Map(failed.map(line => [line.transactionId, line])));
      if (snapshot && edits.size) { setReferences(edits); setEdits(new Map()); }
      setServer(undefined);
      setRetry(prior);
      move(1);
    })}
    <div inert={busy || !!history.active} className={layout.content}>
    {error && <p role="alert">{error}</p>}
    {waiting && (loaded ? <div role="alert">Design suggestions unavailable. <Button type="button" onClick={() => {
      setError(""); refreshCatalog(n => n + 1);
    }}>Refresh suggestions</Button></div> : <p role="status">Loading design suggestions…</p>)}
    {stale && !props.unavailable && <p role="alert">The destination changed. Load the current definition and review again.</p>}
    {invalid && <p role="alert">Remove items with unknown quantity before assigning suppliers.</p>}
    <div hidden={current !== 0}>
      {props.controls}
      {props.source === "file" ? <FilePicker generation={props.generation} data={file} rules={[]} disabled={false}
        selected={Object.fromEntries(selected) as Record<string, FileItem>} onToggle={toggle}
        onLoaded={data => { setFile(data); setSelected(new Map()); setChoices(new Map()); setEdits(new Map()); setReferences(undefined); setServer(undefined); }} onParsing={setParsing}>
        {proceed}
      </FilePicker> : <ItemPickerPanel items={props.items} source="api" review={proceed} pagination={props.pagination}>
        {line => <label className={layout.pick}>
          <Input type="checkbox" aria-label={`Select ${line.title} (${line.transactionId})`} checked={selected.has(line.transactionId)} disabled={!selected.has(line.transactionId) && lines.length >= fileLimits.selected}
            onChange={event => toggle(line, event.target.checked)} />
          <PickerThumbnail key={line.thumbnail?.url} thumbnail={line.thumbnail} title={line.title} />
          <span className={styles.itemContent}><strong>{line.title}</strong>
            {line.variants.length > 0 && <span className={styles.itemMeta}>{line.variants.map(pair => `${pair.option}: ${pair.value}`).join(" / ")}</span>}
            {line.variantsUnavailable && <span className={styles.warning}>Variation details unavailable here. Review this item before export.</span>}
            {line.priorExport && <span className={styles.warning}>Previously exported</span>}
          </span>
        </label>}
      </ItemPickerPanel>}
    </div>
    {current > 0 && <Table ref={table} scrollRef={scroll} regionLabel={visible ? `${sheetName(active)} sheet` : "Supplier sheet"}
      className={layout.sheet}
      toolbar={<div role="group" aria-label="Sheet actions" className={layout.toolbar}>
        {sheets.length > 1 ? <Select className={layout.switcher} aria-label="Supplier sheet" value={active.versionId}
          onChange={event => setSheetChoice({ versionId: event.target.value })}>
          {sheets.map((sheet, index) => <option key={sheet.versionId} value={sheet.versionId}>
            {sheet.supplier.name} / {sheet.template.name} · {sheet.template.format.toUpperCase()}{corrections[index] && " · Needs correction"}
          </option>)}
        </Select> : active && <strong>{sheetName(active)} · {active.template.format.toUpperCase()}</strong>}
        {mapped.length < columns.length && <Button type="button" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show mapped columns" : "Show all columns"}
        </Button>}
        {current === 1 ? <>
          {firstCorrection >= 0 && <Button type="button" onClick={() => {
            if (firstCorrection === activeIndex) focusCorrection();
            else {
              focusIssue.current = true;
              setSheetChoice({ versionId: sheets[firstCorrection].versionId });
            }
          }}>First correction</Button>}
          <Button type="button" className={`${styles.primary} ${layout.submit}`} disabled={blocked || busy}
            onClick={() => prepare(needsPreview)}>
            {needsPreview ? "Retry preview" : `Review groups (${review.groups.length})`}
          </Button>
        </> : manifest && !history.active && <>
          <div className={layout.save}>
            <span>{sheets.length} {sheets.length === 1 ? "group" : "groups"} · {lines.length} {lines.length === 1 ? "item" : "items"}</span>
            <Button type="button" disabled={busy || blocked || history.locked} className={styles.primary} onClick={save}>Save files</Button>
          </div>
          {props.source === "file" && <small className={layout.privacy}>Only selected final rows and required identifiers will be sent. Source facts stay local and cannot be verified by the server. Duplicate membership is checked at save.</small>}
        </>}
      </div>}
      filters={<>
        {current === 1 && retry && <p>Retry the full failed group together using one supplier.</p>}
        {exceptions && <section aria-label="Assignments" className={layout.assignments}>
          {(review.rows.some(row => row.needsSetup) || !review.suppliers.length || splitRetry) &&
            <p><a href="/suppliers" target="_blank" rel="noopener">Open Suppliers</a> to check assignments and activate one template, then refresh supplier settings.</p>}
          {review.rows.map(({ line, canAssign, message }) => {
            if (!message && !(splitRetry && canAssign)) return null;
            const id = line.transactionId;
            return <div className={layout.row} key={id}>
              <div><strong>{line.title}</strong> · Item {id} · SKU {line.sku || "missing"}
                {message && <strong className={styles.warning} id={`issue-${id}`}>{message}</strong>}
                {previousEdits(id)}
              </div>
              {canAssign && supplierChoice(id, message)}
              {removable && remove(line)}
            </div>;
          })}
        </section>}
      </>}>
      {visible && <>
        <thead><tr>
          <th scope="col">Etsy item</th>
          {positions.map(position => {
            const label = active.headers[position - 1];
            return <th scope="col" key={position} aria-label={label || `Blank column ${position}`}>
              <span className={styles.column}>{columnLetter(position)}</span> {label}
            </th>;
          })}
          {removable && <th scope="col" className={layout.actions}>Actions</th>}
        </tr></thead>
        <tbody key={active.versionId}>{active.rows.map(({ line, key, cells, changes }, row) => <tr key={key}>
          <th scope="row" className={layout.identity}>
            <strong>{line.title}</strong>
            <span>Order {line.receiptId}</span>
            <span>Item {line.transactionId} · Qty {line.quantity}</span>
            {active.catalogRevision !== undefined && (line as Partial<FileItem>).nonTextSku && <strong className={styles.warning}>Use a text SKU cell for Design Catalog.</strong>}
            {current === 1 && <>
              {!splitRetry && choices.has(line.transactionId) && review.rows.some(entry => entry.line === line && entry.canAssign) && supplierChoice(line.transactionId)}
              {previousEdits(line.transactionId, key)}
            </>}
          </th>
          {positions.map(position => {
              const i = position - 1;
              const cell = cells[i];
              const pending = current === 1 && remote && pendingCorrection(changes, position, remote.grid![row]);
              const value = current === 2 && manifest && manifest.source !== "etsy"
                ? manifest.groups[activeIndex].rows[row].cells[i] : pending ? changes.get(position) : remote?.grid?.[row]?.[i] ?? cell.value;
              const problem = remote && !pending ? server?.issues.find(issue => issue.transactionId === line.transactionId && issue.position === position)?.code : cell.issue;
              return <td key={i} className={layout.cell}>{current === 1 && cell.editable ? <>
                <Textarea aria-label={`${active.headers[i]} column ${position} for ${line.transactionId}`} rows={1} value={value} aria-invalid={!!problem}
                  onChange={event => {
                    const next = new Map(edits);
                    next.set(key, new Map(changes).set(position, event.target.value));
                    setEdits(next);
                  }} />
                {problem && <strong className={styles.warning}>{problem}</strong>}
              </> : <>{value}{current === 1 && problem && <strong tabIndex={-1} aria-invalid="true" className={styles.warning}>{problem}</strong>}</>}</td>;
          })}
          {removable && <td className={layout.actions}>{remove(line)}</td>}
        </tr>)}</tbody>
      </>}
    </Table>}
    </div>
  </section>;
}
