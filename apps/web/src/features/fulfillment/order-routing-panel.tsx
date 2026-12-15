"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Input, Panel, Select, Table, Textarea } from "@/components/ui";
import { useOrderHistory } from "./order-history";
import { gridDigest, previewOrders, type Manifest, type OrderTransport, type Retry, type Run as Preview } from "./order-operations";
import { orderFacts, projectBp, projectOrder, type OrderVersion } from "./order-projection";
import { fileLimits, type EtsyFile, type FileItem } from "./etsy-file";
import { FilePicker } from "./file-picker";
import { ItemPickerPanel } from "./item-picker-panel";
import type { Configuration, Item } from "./model";
import { reviewOrders, type OrderLine } from "./order-routing";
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
  bpConfig?: Configuration;
  directory: readonly RoutingSupplier[];
  knownExports?: ReadonlySet<string>;
  controls?: ReactNode;
  refreshing?: boolean;
  unavailable?: boolean;
  onLocked?: (locked: boolean) => void;
  onDirty?: (dirty: boolean) => void;
} & ({ source: "api"; items: Item[]; pagination?: ReactNode } | { source: "file" });

// A shop or source change starts a new selection; overrides never leave this run.
export function OrderRoutingPanel(props: Props) {
  return <Run key={`${props.generation}:${props.shopId}:${props.source}:${props.runId}:${props.connectionRevision}`} {...props} />;
}

function Run(props: Props) {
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
  const [confirmed, setConfirmed] = useState(false);
  const [manifest, setManifest] = useState<Manifest>();
  const [reviewedVersions, setReviewedVersions] = useState<Props["versions"]>();
  const [attempt, setAttempt] = useState(new Map<string, OrderLine[]>());
  const [server, setServer] = useState<Preview>();
  const busy = previewing || history.busy || !!props.refreshing;
  const { onLocked, onDirty } = props;
  const dirty = (!!file || selected.size > 0) && !history.active;
  const locked = previewing || history.busy || parsing;
  useEffect(() => { onLocked?.(locked); }, [locked, onLocked]);
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  useEffect(() => {
    if (previousStep.current !== step && !busy) {
      previousStep.current = step;
      heading.current?.focus();
    }
  }, [step, busy]);
  const lines = [...selected.values()];
  const invalid = lines.some(line => !Number.isSafeInteger(line.quantity) || line.quantity < 1);
  const review = reviewOrders(props.directory, invalid ? [] : lines, choices, props.knownExports);
  const sheets = review.groups.map(({ supplier, template, lines }, index) => {
    const versionId = template.currentVersionId;
    const version = props.versions.get(versionId);
    const groupId = `group-${index + 1}`;
    const rows = lines.map(line => {
      const key = `${line.transactionId}:${versionId}`;
      const changes = edits.get(key) ?? new Map<number, string>();
      const cells = !version ? [] : "renderer" in version.definition
        ? projectBp(version.definition, line, changes, props.bpConfig)
        : projectOrder(version.definition, orderFacts(line), changes);
      return { line, key, changes, cells };
    });
    const headers = !version ? [] : "renderer" in version.definition ? [...version.definition.headers] : version.definition.columns.map(column => column.label);
    return { supplier, template, versionId, version, groupId, rows, headers };
  });
  const stale = !!props.unavailable || sheets.some(sheet => !sheet.version || sheet.version.definition.format !== sheet.template.format
    || (props.source === "file" && "renderer" in sheet.version.definition && (!props.bpConfig?.enabled || props.bpConfig.shopId !== props.shopId
      || props.bpConfig.revision !== sheet.version.configurationRevision)));
  const changed = reviewedVersions !== props.versions;
  const current = (review.unresolved || stale || changed) && step === 2 ? 1 : step;
  const blocked = stale || !!review.unresolved || !sheets.length || (!!retry && sheets.length !== 1)
    || (props.source === "file" && sheets.some(sheet => sheet.rows.some(row => row.cells.some(cell => cell.issue))));
  async function prepare() {
    if (busy || blocked) return;
    setPreviewing(true);
    setReviewedVersions(props.versions);
    setConfirmed(false);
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
          if (JSON.stringify(group.headers) !== JSON.stringify(sheet.headers) || group.templateId !== sheet.template.id
            || group.supplierRevision !== sheet.supplier.revision || group.assignmentRevision !== sheet.supplier.assignmentRevision
            || group.configurationRevision !== version.configurationRevision || group.templateRevision !== version.templateRevision) throw new Error("Definition changed");
          const definition = version.definition;
          const protectedPositions = "renderer" in definition ? [definition.positions[0], definition.positions[14], definition.positions[1]]
            : ["receiptId", "transactionId", "quantity"].map(field => definition.columns.find(column => column.map.op === "source" && column.map.field === field)?.position);
          for (const [row, { line }] of sheet.rows.entries()) {
            const values = [line.receiptId, line.transactionId, String(line.quantity)];
            if (protectedPositions.some((position, i) => position && group.grid![row][position - 1] !== values[i])) throw new Error("Purchased facts changed");
          }
        }
        setServer(result);
        if (result.issues.length) {
          setError("Correct the highlighted cells and review again.");
          return;
        }
        setManifest({ ...common, source: "etsy", runId: result.runId, expectedRevision: result.revision,
          groups: result.groups.map(({ groupId, gridDigest }) => ({ groupId, gridDigest: gridDigest!, ...(retry && { retryOf: retry }) })) });
      } else {
        const groups = await Promise.all(sheets.map(async sheet => {
          const { groupId, supplier, versionId, version, headers } = sheet;
          const rows = sheet.rows.map(({ line: { receiptId, transactionId, quantity }, cells }) => ({ receiptId, transactionId, quantity, cells: cells.map(cell => cell.value) }));
          return { groupId, supplierId: supplier.id, supplierRevision: supplier.revision, assignmentRevision: supplier.assignmentRevision!,
            configurationRevision: version!.configurationRevision, versionId, rows, gridDigest: await gridDigest(headers, rows.map(row => row.cells)), ...(retry && { retryOf: retry }) };
        }));
        setManifest({ ...common, source: (lines[0] as FileItem).format, groups });
      }
      move(2);
    } catch { setError("Preview unavailable or changed. Check the selection and review again."); }
    finally { setPreviewing(false); }
  }
  function move(next: number) {
    setConfirmed(false);
    if (next !== 2) setManifest(undefined);
    setStep(next);
  }
  function choose(id: string, choice: RoutingChoice) {
    setServer(undefined);
    setChoices(previous => new Map(previous).set(id, choice));
  }
  function toggle(line: OrderLine, checked: boolean) {
    setServer(undefined);
    const next = new Map(selected);
    if (checked) next.set(line.transactionId, line);
    else {
      next.delete(line.transactionId);
      setChoices(previous => {
        const remaining = new Map(previous);
        remaining.delete(line.transactionId);
        return remaining;
      });
      if (!next.size) move(0);
    }
    setSelected(next);
  }
  const proceed = <Button type="button" className={styles.primary} disabled={parsing || !lines.length || invalid} onClick={() => move(1)}>
    Assign suppliers ({lines.length}/{fileLimits.selected})
  </Button>;
  return <section className={styles.root} aria-label="Order routing">
    <ol className={styles.steps} aria-label="Export steps">
      {["Select items", "Review and correct", "Save files"].map((label, i) => {
        const content = <><span aria-hidden="true">{i < current ? "✓" : i + 1}</span>{label}</>;
        return <li key={label} aria-current={current === i ? "step" : undefined} className={i < current ? styles.complete : undefined}>
          {i < current && !history.active ? <Button disabled={busy || (!!retry && i === 0)} onClick={() => move(i)}>{content}</Button> : <span>{content}</span>}
        </li>;
      })}
    </ol>
    <div inert={busy || !!history.active} className={layout.content}>
    <div className={styles.intro}><div>
      <h2 tabIndex={-1} ref={heading}>{current + 1} / 3 · {['Select items', 'Assign suppliers', 'Review groups'][current]}</h2>
      <p>{props.source === "file" ? "Etsy file · Read locally in this browser" : "Etsy API"} · Whole items only</p>
    </div>{current > 0 && !(retry && current === 1) && <Button type="button" onClick={() => move(current - 1)}>Back to {current === 1 ? "items" : "assignments"}</Button>}</div>
    {error && <p role="alert">{error}</p>}
    {stale && <p role="alert">The destination changed. Load the current definition and review again.</p>}
    {invalid && <p role="alert">Remove items with unknown quantity before assigning suppliers.</p>}
    <div hidden={current !== 0}>
      {props.controls}
      {props.source === "file" ? <FilePicker data={file} rules={props.bpConfig?.rules ?? []} disabled={false}
        selected={Object.fromEntries(selected) as Record<string, FileItem>} onToggle={toggle}
        onLoaded={data => { setFile(data); setSelected(new Map()); setChoices(new Map()); setEdits(new Map()); setServer(undefined); }} onParsing={setParsing}>
        {proceed}
      </FilePicker> : <ItemPickerPanel items={props.items} source="api" review={proceed} pagination={props.pagination}>
        {line => <label key={line.transactionId} className={styles.item}>
          <Input type="checkbox" checked={selected.has(line.transactionId)} disabled={!selected.has(line.transactionId) && lines.length >= fileLimits.selected}
            onChange={event => toggle(line, event.target.checked)} />
          <span className={styles.itemContent}><strong>{line.title}</strong><span className={styles.itemMeta}>Order {line.receiptId} / Item {line.transactionId} / Qty {line.quantity} · SKU {line.sku || "missing"}</span></span>
        </label>}
      </ItemPickerPanel>}
    </div>
    {current === 1 && <Panel aria-label="Assignments">
      <p role="status">{lines.length} selected · {review.unresolved} unresolved · Overrides apply to this run only.</p>
      {retry && <p>Retry the full failed group together. Choose one supplier and version for every item.</p>}
      {current === 1 && sheets.some(sheet => sheet.rows.some(row => row.cells.some(cell => cell.issue))) &&
        <Button onClick={event => event.currentTarget.closest("section[aria-label='Order routing']")?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()}>First correction</Button>}
      {review.rows.map(({ line, supplier, template, templates, message, locked }) => {
        const id = line.transactionId;
        const choice = choices.get(id);
        return <div className={layout.row} key={id}>
          <div><strong>{line.title} × {line.quantity}</strong><div>Order {line.receiptId} / Item {id}</div>
            <div>SKU {line.sku || "missing"} · {choice?.supplierId ? "Manual" : "Suffix"}{supplier && `: ${supplier.name}`}</div>
            {message && <strong className={styles.warning} id={`issue-${id}`}>{message}</strong>}
          </div>
          <label className={styles.field}>Supplier<Select aria-label={`Supplier for ${id}`} aria-describedby={message ? `issue-${id}` : undefined}
            disabled={locked} value={choice?.supplierId ?? ""} onChange={event => choose(id, { supplierId: event.target.value || undefined })}>
            {choice?.supplierId && !review.suppliers.some(option => option.id === choice.supplierId) &&
              <option disabled value={choice.supplierId}>Unavailable override</option>}
            <option value="">Use SKU suffix</option>
            {review.suppliers.map(option => <option key={option.id} value={option.id}>{option.name} ({option.code})</option>)}
          </Select></label>
          <label className={styles.field}>Template<Select aria-label={`Template for ${id}`} aria-describedby={message ? `issue-${id}` : undefined}
            disabled={locked || !templates?.length} value={template?.currentVersionId ?? ""}
            onChange={event => choose(id, { ...choice, versionId: event.target.value })}>
            {!template && <option value="" disabled>Choose template</option>}
            {templates?.map(option => <option key={option.id} value={option.currentVersionId}>{option.name} · {option.format.toUpperCase()} · {option.currentVersionId}</option>)}
          </Select></label>
          {!retry && <Button type="button" aria-label={`Remove ${id}`} onClick={() => toggle(line, false)}>Remove</Button>}
        </div>;
      })}
    </Panel>}
    {current > 0 && <div className={layout.groups}>
      {sheets.map(({ supplier, template, versionId, rows, headers }, index) => {
        const remote = !changed && server?.groups[index]?.versionId === versionId ? server.groups[index] : undefined;
        const name = `${supplier.name} / ${template.name}`;
        return <section key={versionId} aria-label={name}>
          <Table key={current} regionLabel={`${name} sheet`} className={styles.previewTable} toolbar={<div>
            <h3>{supplier.name} · {template.name}</h3>
            <p>{template.format.toUpperCase()} · {rows.length} items · {rows.reduce((sum, row) => sum + row.line.quantity, 0)} units · Version {versionId}</p>
            {rows.map(({ line, key }) => <div key={key}>{line.title} × {line.quantity} · Order {line.receiptId} / Item {line.transactionId}
              {current === 1 && [...edits].filter(([old]) => old !== key && old.startsWith(`${line.transactionId}:`)).map(([old, changes]) =>
                <details key={old}><summary>Previous version {old.split(":")[1]} · reference only</summary>
                  {[...changes].map(([position, value]) => <p key={position}>Column {position}: {value}</p>)}</details>)}
            </div>)}
          </div>}>
            <thead><tr>{(remote?.headers ?? headers).map((label, i) => <th scope="col" key={i} aria-label={label || `Blank column ${i + 1}`}>{label}</th>)}</tr></thead>
            <tbody>{rows.map(({ line, key, cells, changes }, row) => <tr key={key}>{cells.map((cell, i) => {
              const position = i + 1;
              const pending = current === 1 && remote && changes.has(position) && changes.get(position) !== remote.grid![row][i];
              const value = current === 2 && manifest && manifest.source !== "etsy"
                ? manifest.groups[index].rows[row].cells[i] : pending ? changes.get(position) : remote?.grid?.[row]?.[i] ?? cell.value;
              const problem = remote && !pending ? server?.issues.find(issue => issue.transactionId === line.transactionId && issue.position === position)?.code : cell.issue;
              return <td key={i} className={layout.cell}>{current === 1 && cell.editable ? <>
                <Textarea aria-label={`${headers[i]} column ${position} for ${line.transactionId}`} rows={2} value={value} aria-invalid={!!problem}
                  onChange={event => {
                    const next = new Map(edits);
                    for (const target of rows) {
                      if (target.key === key || (cell.shared && target.line.receiptId === line.receiptId)) {
                        next.set(target.key, new Map(target.changes).set(position, event.target.value));
                      }
                    }
                    setEdits(next);
                  }} />
                {problem && <strong className={styles.warning}>{problem}</strong>}
              </> : value}</td>;
            })}</tr>)}</tbody>
          </Table>
        </section>;
      })}
    </div>}
    {current === 1 && <Button type="button" className={styles.primary} disabled={blocked || busy} onClick={prepare}>Review groups ({review.groups.length})</Button>}
    {current === 2 && manifest && !history.active && <Panel>
      {props.source === "file" && <p>Only selected final rows and required identifiers will be sent. Source facts stay local and cannot be verified by the server. Duplicate membership is checked at save.</p>}
      <label><Input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /> Confirm all {sheets.length} groups · {lines.length} items</label>
      <Button disabled={!confirmed || busy || history.locked} className={styles.primary} onClick={() => {
        setAttempt(new Map(sheets.map(sheet => [sheet.groupId, sheet.rows.map(row => row.line)])));
        history.save(manifest);
      }}>Save files</Button>
    </Panel>}
    </div>
    {history.history(prior => {
      const failed = attempt.get(prior.groupId)!;
      setSelected(new Map(failed.map(line => [line.transactionId, line])));
      setServer(undefined);
      setRetry(prior);
      move(1);
    })}
    {!history.locked && (history.active || retry) && <Button disabled={busy} onClick={() => {
      history.reset(); setRetry(undefined); setSelected(new Map()); setChoices(new Map()); setEdits(new Map()); setServer(undefined); move(0);
    }}>New selection</Button>}
  </section>;
}
