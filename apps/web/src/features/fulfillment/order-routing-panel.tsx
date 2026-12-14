"use client";

import { useRef, useState } from "react";
import { Button, Input, Panel, Select } from "@/components/ui";
import { fileLimits, type EtsyFile, type FileItem } from "./etsy-file";
import { FilePicker } from "./file-picker";
import { ItemPickerPanel } from "./item-picker-panel";
import type { Item } from "./model";
import { reviewOrders, type OrderLine } from "./order-routing";
import type { RoutingChoice, RoutingSupplier } from "./supplier-routing";
import styles from "./fulfillment.module.css";
import layout from "./order-routing.module.css";

type Props = {
  runId: string;
  directory: readonly RoutingSupplier[];
  knownExports?: ReadonlySet<string>;
} & ({ source: "api"; items: Item[] } | { source: "file" });

// A shop or source change starts a new selection; overrides never leave this run.
export function OrderRoutingPanel(props: Props) {
  return <Run key={`${props.source}:${props.runId}`} {...props} />;
}

function Run(props: Props) {
  const [file, setFile] = useState<EtsyFile | null>(null);
  const [parsing, setParsing] = useState(false);
  const [selected, setSelected] = useState(new Map<string, OrderLine>());
  const [choices, setChoices] = useState(new Map<string, RoutingChoice>());
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const lines = [...selected.values()];
  const invalid = lines.some(line => !Number.isSafeInteger(line.quantity) || line.quantity < 1);
  const review = reviewOrders(props.directory, invalid ? [] : lines, choices, props.knownExports);
  const current = review.unresolved && step === 2 ? 1 : step;
  function move(next: number) {
    setStep(next);
    heading.current?.focus();
  }
  function choose(id: string, choice: RoutingChoice) {
    setChoices(previous => new Map(previous).set(id, choice));
  }
  function toggle(line: OrderLine, checked: boolean) {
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
    <div className={styles.intro}><div>
      <h2 tabIndex={-1} ref={heading}>{current + 1} / 3 · {['Select items', 'Assign suppliers', 'Review groups'][current]}</h2>
      <p>{props.source === "file" ? "Etsy file · Read locally in this browser" : "Etsy API"} · Whole items only</p>
    </div>{current > 0 && <Button type="button" onClick={() => move(current - 1)}>Back to {current === 1 ? "items" : "assignments"}</Button>}</div>
    {invalid && <p role="alert">Remove items with unknown quantity before assigning suppliers.</p>}
    <div hidden={current !== 0}>
      {props.source === "file" ? <FilePicker data={file} rules={[]} disabled={false}
        selected={Object.fromEntries(selected) as Record<string, FileItem>} onToggle={toggle}
        onLoaded={data => { setFile(data); setSelected(new Map()); setChoices(new Map()); }} onParsing={setParsing}>
        {proceed}
      </FilePicker> : <ItemPickerPanel items={props.items} source="api" review={proceed}>
        {line => <label key={line.transactionId} className={styles.item}>
          <Input type="checkbox" checked={selected.has(line.transactionId)} disabled={!selected.has(line.transactionId) && lines.length >= fileLimits.selected}
            onChange={event => toggle(line, event.target.checked)} />
          <span className={styles.itemContent}><strong>{line.title}</strong><span className={styles.itemMeta}>Order {line.receiptId} / Item {line.transactionId} / Qty {line.quantity} · SKU {line.sku || "missing"}</span></span>
        </label>}
      </ItemPickerPanel>}
    </div>
    {current === 1 && <Panel aria-label="Assignments">
      <p role="status">{lines.length} selected · {review.unresolved} unresolved · Overrides apply to this run only.</p>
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
            {templates?.map(option => <option key={option.id} value={option.currentVersionId}>{option.name} · {option.format.toUpperCase()}</option>)}
          </Select></label>
          <Button type="button" aria-label={`Remove ${id}`} onClick={() => toggle(line, false)}>Remove</Button>
        </div>;
      })}
      <Button type="button" className={styles.primary} disabled={!!review.unresolved} onClick={() => move(2)}>Review groups ({review.groups.length})</Button>
    </Panel>}
    {current === 2 && <div className={layout.groups}>
      {review.groups.map(({ supplier, template, lines }) => <Panel key={template.currentVersionId} aria-label={`${supplier.name} / ${template.name}`}>
        <h3>{supplier.name} · {template.name}</h3>
        <p>{template.format.toUpperCase()} · {lines.length} items · {lines.reduce((sum, line) => sum + line.quantity, 0)} units</p>
        {lines.map(line => <div className={styles.rule} key={line.transactionId}><strong>{line.title} × {line.quantity}</strong>
          <div>Order {line.receiptId} / Item {line.transactionId} · {line.sku || "No SKU"}</div></div>)}
      </Panel>)}
    </div>}
  </section>;
}
