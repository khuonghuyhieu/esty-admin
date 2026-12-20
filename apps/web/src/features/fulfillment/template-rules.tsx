import { createContext, useContext, useId, useState } from "react";
import { fieldNames, fieldOrigin, isVariation, resultNames, validField, variationField, variationName } from "./template-lookups";
import mapping from "./template-mapping.module.css";
import { fulfillmentEnabled } from "./navigation";
import { validExtraUrlName } from "./design-catalog";
import { Button, Input, Select, Textarea } from "@/components/ui";
import { fields, sampleFields, type CatalogMapping, type Field, type Mapping, type Predicate, type SampleField } from "./supplier-setup";
import styles from "./supplier-setup.module.css";

function isInput(field: Field): field is SampleField {
  return isVariation(field) || sampleFields.some(input => input === field);
}
const operations = {
  designCatalog: "Design Catalog",
  empty: "Leave blank", source: "Source", fixed: "Fixed text", default: "Source with fallback", lookup: "Lookup", split: "Split", join: "Join", manual: "Manual entry", if: "Conditional",
};
export const condition: Predicate = { field: "quantity", op: "present" };
function initial(op: Mapping["op"]): Mapping {
  switch (op) {
    case "source": return { op, field: "sku" };
    case "designCatalog": return { op, field: "designUrl" };
    case "default": return { op, field: "sku", value: "" };
    case "fixed": return { op, value: "" };
    case "lookup": return { op, table: "sizes", keys: ["sku"], return: "variantId" };
    case "split": return { op, field: "sku", separator: "-", index: 0 };
    case "join": return { op, fields: ["designFront", "mockupFront"], separator: ";" };
    case "if": return { op, when: condition, then: { op: "source", field: "sku" }, else: { op: "empty" } };
    default: return { op };
  }
}
export const VariationSuggestions = createContext<string | undefined>(undefined);

function Source({ value, change, all }: { value: Field; change: (field: Field) => void; all?: boolean }) {
  const description = useId();
  const list = useContext(VariationSuggestions);
  const variation = isVariation(value);
  const hint = variation && list ? "Choose a sample name or type the exact Etsy option name." : fieldOrigin(value);
  return <div className={mapping.source}>
    <label>Field<Select aria-describedby={description} title={hint} value={variation ? "variation" : value}
      onChange={event => change(event.target.value === "variation" ? variationField("") : event.target.value as Field)}>
      {(all ? fields : sampleFields).map(field => <option key={field} value={field}>{fieldNames[field]}</option>)}
      <option value="variation">Variation</option>
    </Select></label>
    {variation && <label>Variation name<Input required autoComplete="off" list={list} placeholder="e.g. Pack"
      defaultValue={variationName(value)} aria-describedby={description} onChange={event => {
        const next = variationField(event.target.value);
        event.target.setCustomValidity(validField(next) ? "" : "Enter 1–100 characters without control characters.");
        change(next);
      }} onBlur={event => { event.target.value = variationName(value); }} /></label>}
    <span id={description} className={variation || value === "designFront" || value === "mockupFront" || value === "shipping" ? mapping.notice : undefined}>{hint}</span>
  </div>;
}
export function Condition({ rule, change }: { rule: Predicate; change: (rule: Predicate) => void }) {
  return <div className={styles.row}>
    <Source all value={rule.field} change={field => change({ ...rule, field })} />
    <label>Condition<Select value={rule.op} onChange={e => change(e.target.value === "eq" ? { field: rule.field, op: "eq", value: "" } : e.target.value === "in" ? { field: rule.field, op: "in", values: [] } : { field: rule.field, op: "present" })}><option value="present">Is present</option><option value="eq">Equals</option><option value="in">One of</option></Select></label>
    {rule.op === "eq" && <label>Compare with<Input value={rule.value} onChange={e => change({ ...rule, value: e.target.value })} /></label>}
    {rule.op === "in" && <label>Values, one per line<Textarea required value={rule.values.join("\n")} onChange={e => change({ ...rule, values: e.target.value.split("\n") })} /></label>}
  </div>;
}
function CatalogField({ map, names, change }: {
  map: CatalogMapping; names?: ReadonlySet<string>; change: (map: CatalogMapping) => void;
}) {
  const name = map.field.startsWith("extra:") ? map.field.slice(6) : undefined;
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState<string>();
  const manual = name !== undefined && (typing || !names?.has(name));
  return <>
    <label>Field<Select value={manual ? "extra:" : map.field} onChange={event => {
      const field = event.target.value;
      if (manual) setDraft(name);
      setTyping(field === "extra:");
      if (field === "designUrl" || field === "mockupUrl") change({ ...map, field });
      else change({ ...map, field: `extra:${field === "extra:" ? draft ?? name ?? "" : field.slice(6)}` });
    }}>
      <option value="designUrl">Design URL</option><option value="mockupUrl">Mockup URL</option>
      {names && names.size > 0 && <optgroup label="Saved URL names">
        {Array.from(names, value => <option key={value} value={`extra:${value}`}>{value}</option>)}
      </optgroup>}
      <option value="extra:">Other URL name…</option>
    </Select></label>
    {manual && <label>Custom URL name<Input required defaultValue={name} placeholder="Exact field name"
      onChange={event => {
        const raw = event.target.value;
        const next = /\p{Cc}/u.test(raw) ? raw : raw.trim().normalize("NFC");
        event.target.setCustomValidity(validExtraUrlName(next) ? "" : "Enter 1–60 characters without control characters.");
        setTyping(true);
        change({ ...map, field: `extra:${next}` });
      }} onBlur={event => { event.target.value = name; }} /></label>}
  </>;
}

export function Rule({ map, change, label, branch = false, choices, urlNames }: {
  map?: Mapping; change: (map: Mapping) => void; label: string; branch?: boolean; choices?: string[]; urlNames?: ReadonlySet<string>;
}) {
  const list = map?.op === "lookup" ? map.keys : map?.op === "join" ? map.fields : [];
  function changeList(next: SampleField[]) {
    if (map?.op === "lookup") change({ ...map, keys: next });
    if (map?.op === "join") change({ ...map, fields: next });
  }
  const grouped = branch || map?.op === "lookup" || map?.op === "if";
  return <div className={grouped ? mapping.rule : `${mapping.rule} ${mapping.simple}`}>
    <label>{branch ? <span aria-hidden="true">Mapping</span> : label}<Select aria-label={branch ? label : undefined} value={map?.op ?? "empty"} onChange={e => change(initial(e.target.value as Mapping["op"]))}>
      {Object.entries(operations).map(([op, name]) => {
        if (branch && (op === "if" || op === "designCatalog")) return null;
        if (op === "designCatalog" && map?.op !== op && !fulfillmentEnabled("/design-catalog")) return null;
        return <option key={op} value={op}>{name}</option>;
      })}
    </Select></label>
    {map?.op === "designCatalog" ? <CatalogField map={map} names={urlNames} change={change} />
      : map && "field" in map && <Source all={!branch && map.op === "source"} value={map.field} change={field => {
      if (map.op === "source" && !branch) change({ op: "source", field });
      else if (isInput(field)) change({ ...map, field });
    }} />}
    {map && "value" in map && <label>{map.op === "fixed" ? "Value" : "Fallback"}{choices ? <Select required value={map.value} onChange={e => change({ ...map, value: e.target.value })}><option value="">Select value</option>{choices.map(value => <option key={value}>{value}</option>)}</Select> : <Input required maxLength={2048} value={map.value} onChange={e => change({ ...map, value: e.target.value })} />}</label>}
    {map && "separator" in map && <label>Separator<Input required={map.op === "split"} value={map.separator} onChange={e => change({ ...map, separator: e.target.value })} /></label>}
    {map?.op === "split" && <label>Part (from 0)<Input required type="number" min={0} value={map.index} onChange={e => change({ ...map, index: Number(e.target.value) })} /></label>}
    {map?.op === "lookup" && <>
      <label>Return field<Select value={Object.hasOwn(resultNames, map.return) ? map.return : ""}
        onChange={e => change({ ...map, return: e.target.value })}>
        {Object.entries(resultNames).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        <option value="">Custom result</option>
      </Select></label>
      {!Object.hasOwn(resultNames, map.return) && <label>Result name<Input required maxLength={2048} value={map.return}
        onChange={e => change({ ...map, return: e.target.value })} /></label>}
      <details className={mapping.list}><summary>Lookup list: <strong>{map.table || "Unnamed"}</strong></summary>
        <label>Table<Input maxLength={2048} value={map.table} onChange={e => change({ ...map, table: e.target.value })} /></label>
        <p>Share a list for the same match fields. Use a different name for independent matches.</p>
      </details>
    </>}
    {list.length > 0 && <div className={!branch || map?.op === "lookup" ? mapping.keys : styles.row}>
      {list.map((field, index) => <Source key={index} value={field} change={next => {
        if (isInput(next)) changeList(list.map((old, i) => i === index ? next : old));
      }} />)}
      <div className={mapping.actions}>
        <Button type="button" onClick={() => changeList([...list, "size"])}>Add field</Button>
        <Button type="button" disabled={list.length === 1} onClick={() => changeList(list.slice(0, -1))}>Remove last</Button>
        {map?.op === "lookup" && <Button type="button" disabled={!map.table.trim()}
          onClick={() => document.getElementById(`lookup-${map.table}`)?.focus()}>Edit matches</Button>}
      </div>
    </div>}
    {map?.op === "if" && <>
      <div role="group" aria-label="If" className={mapping.branch}>
        <h3>If</h3>
        <Condition rule={map.when} change={when => change({ ...map, when })} />
      </div>
      {(["then", "else"] as const).map(key => {
        const title = key === "then" ? "Then" : "Otherwise";
        return <div key={key} role="group" aria-label={title} className={mapping.branch}>
          <h3>{title}</h3>
          <Rule label={title} branch choices={choices} map={map[key]} change={next => {
            if (next.op !== "if" && next.op !== "designCatalog") change({ ...map, [key]: next });
          }} />
        </div>;
      })}
    </>}
  </div>;
}
