import { Button, Input, Select, Textarea } from "@/components/ui";
import { fields, sampleFields, type Field, type Mapping, type Predicate, type SampleField } from "./supplier-setup";
import styles from "./supplier-setup.module.css";

function isInput(field: Field): field is SampleField {
  return sampleFields.some(input => input === field);
}
const operations = {
  source: "Source", fixed: "Fixed text", default: "Source with fallback", lookup: "Lookup", split: "Split", join: "Join", manual: "Manual entry", empty: "Intentional blank", if: "Conditional",
};
export const condition: Predicate = { field: "quantity", op: "present" };
function initial(op: Mapping["op"]): Mapping {
  switch (op) {
    case "source": return { op, field: "sku" };
    case "default": return { op, field: "sku", value: "" };
    case "fixed": return { op, value: "" };
    case "lookup": return { op, table: "sizes", keys: ["sku"], return: "variantId" };
    case "split": return { op, field: "sku", separator: "-", index: 0 };
    case "join": return { op, fields: ["designFront", "mockupFront"], separator: ";" };
    case "if": return { op, when: condition, then: { op: "source", field: "sku" }, else: { op: "empty" } };
    default: return { op };
  }
}
function Source({ value, change, all }: { value: Field; change: (field: Field) => void; all?: boolean }) {
  return <label>Field<Select value={value} onChange={e => change(e.target.value as Field)}>{(all ? fields : sampleFields).map(field => <option key={field}>{field}</option>)}</Select></label>;
}
export function Condition({ rule, change }: { rule: Predicate; change: (rule: Predicate) => void }) {
  return <div className={styles.row}>
    <Source all value={rule.field} change={field => change({ ...rule, field })} />
    <label>Condition<Select value={rule.op} onChange={e => change(e.target.value === "eq" ? { field: rule.field, op: "eq", value: "" } : e.target.value === "in" ? { field: rule.field, op: "in", values: [] } : { field: rule.field, op: "present" })}><option value="present">Is present</option><option value="eq">Equals</option><option value="in">One of</option></Select></label>
    {rule.op === "eq" && <label>Compare with<Input value={rule.value} onChange={e => change({ ...rule, value: e.target.value })} /></label>}
    {rule.op === "in" && <label>Values, one per line<Textarea required value={rule.values.join("\n")} onChange={e => change({ ...rule, values: e.target.value.split("\n") })} /></label>}
  </div>;
}
export function Rule({ map, change, label, branch = false, choices }: { map?: Mapping; change: (map: Mapping) => void; label: string; branch?: boolean; choices?: string[] }) {
  const list = map?.op === "lookup" ? map.keys : map?.op === "join" ? map.fields : [];
  function changeList(next: SampleField[]) {
    if (map?.op === "lookup") change({ ...map, keys: next });
    if (map?.op === "join") change({ ...map, fields: next });
  }
  return <div className={styles.row}>
    <label>{label}<Select required value={map?.op ?? ""} onChange={e => change(initial(e.target.value as Mapping["op"]))}>
      <option disabled value="">Choose mapping</option>{Object.entries(operations).map(([op, name]) => branch && op === "if" ? null : <option key={op} value={op}>{name}</option>)}
    </Select></label>
    {map && "field" in map && <Source all={!branch && map.op === "source"} value={map.field} change={field => {
      if (map.op === "source" && !branch) change({ op: "source", field });
      else if (isInput(field)) change({ ...map, field });
    }} />}
    {map && "value" in map && <label>{map.op === "fixed" ? "Value" : "Fallback"}{choices ? <Select required value={map.value} onChange={e => change({ ...map, value: e.target.value })}><option value="">Select value</option>{choices.map(value => <option key={value}>{value}</option>)}</Select> : <Input required maxLength={2048} value={map.value} onChange={e => change({ ...map, value: e.target.value })} />}</label>}
    {map && "separator" in map && <label>Separator<Input required={map.op === "split"} value={map.separator} onChange={e => change({ ...map, separator: e.target.value })} /></label>}
    {map?.op === "split" && <label>Part (from 0)<Input required type="number" min={0} value={map.index} onChange={e => change({ ...map, index: Number(e.target.value) })} /></label>}
    {map?.op === "lookup" && <><label>Table<Input required value={map.table} onChange={e => change({ ...map, table: e.target.value })} /></label><label>Return field<Input required value={map.return} onChange={e => change({ ...map, return: e.target.value })} /></label></>}
    {list.map((field, index) => <Source key={index} value={field} change={next => { if (isInput(next)) changeList(list.map((old, i) => i === index ? next : old)); }} />)}
    {list.length > 0 && <><Button type="button" onClick={() => changeList([...list, "size"])}>Add field</Button><Button type="button" disabled={list.length === 1} onClick={() => changeList(list.slice(0, -1))}>Remove last</Button></>}
    {map?.op === "if" && <><Condition rule={map.when} change={when => change({ ...map, when })} />{(["then", "else"] as const).map(key => <Rule key={key} label={key === "then" ? "Then" : "Otherwise"} branch choices={choices} map={map[key]} change={next => { if (next.op !== "if") change({ ...map, [key]: next }); }} />)}</>}
  </div>;
}
