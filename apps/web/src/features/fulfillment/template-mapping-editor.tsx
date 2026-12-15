import { useRef, useState } from "react";
import { Button, Input, Panel, Select, Table, Textarea } from "@/components/ui";
import { describeChange, fields, lines, lookupTables, rangeLabel, sampleFields, type Column, type Definition, type Draft, type Review, type Samples } from "./supplier-setup";
import type { TemplateSelection } from "./template-import";
import type { TemplateActions } from "./template-import-panel";
import { condition, Condition, Rule } from "./template-rules";
import styles from "./supplier-setup.module.css";

type Saved = { draft: Draft; examples: Samples; format: Definition["format"] };
export function MappingEditor({ template, port, run, update, selection, review }: TemplateActions & { selection: TemplateSelection; review: Review }) {
  const [rules, setRules] = useState<Record<number, Partial<Column>>>({});
  const [confirmed, confirm] = useState(false);
  const [approved, approve] = useState(false);
  const [saved, save] = useState<Saved>();
  const [issue, fail] = useState("");
  const confirmation = useRef<HTMLInputElement>(null);
  function invalidate() { confirm(false); save(undefined); fail(""); }
  function patch(position: number, value: Partial<Column>) {
    invalidate(); setRules({ ...rules, [position]: { ...rules[position], ...value } });
  }
  function prepare(data: FormData) {
    if (!confirmed || (review.needsApproval && !approved)) return;
    const examples: Samples = { fields: {}, manual: {} };
    for (const field of sampleFields) if (data.get(field)) examples.fields[field] = String(data.get(field));
    const columns: Column[] = [];
    for (const { position, label, choices } of review.columns) {
      const rule = rules[position];
      if (!rule?.map) return fail(`Choose a mapping for column ${position}.`);
      if (rule.map.op === "empty" && (rule.required || rule.requiredWhen)) return fail(`Column ${position}: remove the requirement or supply a value.`);
      if (rule.requiredWhen && !fields.slice(0, 3).includes(rule.requiredWhen.field) && !Object.values(rules).some(other => other.map?.op === "source" && other.map.field === rule.requiredWhen?.field && other.editable === false)) {
        return fail(`Column ${position}: map ${rule.requiredWhen.field} directly without edits before using it in a requirement.`);
      }
      const manual = data.get(`manual${position}`);
      if (manual) examples.manual[position] = String(manual);
      const allowed = choices ?? lines(String(data.get(`choices${position}`) ?? ""));
      const { requiredWhen, maxLength, ...rest } = rule;
      columns.push({ ...rest, map: rule.map, position, label, ...(allowed.length && { choices: allowed }),
        ...(requiredWhen && { requiredWhen }), ...(maxLength !== undefined && { maxLength }) });
    }
    const { sheet, first, last, header, excluded } = selection;
    let lookups: Definition["lookups"];
    try { lookups = lookupTables(String(data.get("tables"))); }
    catch { return fail("Use one lookup row per line: table|field=value|field=value. Do not repeat fields."); }
    for (const { map, position } of columns) {
      for (const leaf of map.op === "if" ? [map.then, map.else] : [map]) {
        if (leaf.op !== "lookup") continue;
        const rows = lookups[leaf.table];
        if (!rows || new Set(leaf.keys).size !== leaf.keys.length || rows.some(row => [...leaf.keys, leaf.return].some(key => !Object.hasOwn(row, key)))) {
          return fail(`Column ${position}: check lookup table, distinct keys and return field.`);
        }
        const keys = rows.map(row => JSON.stringify(leaf.keys.map(key => row[key].trim())));
        if (new Set(keys).size !== keys.length) return fail(`Column ${position}: remove duplicate lookup keys from ${leaf.table}.`);
      }
    }
    const definition: Definition = { language: 1, ...(sheet === null ? { format: "csv" as const } : { format: "xlsx" as const, sheet }), headerRow: header, dataStart: first, dataEnd: last, excludeRows: excluded, omissions: review.omissions, columns, lookups };
    save(undefined);
    void run(async () => {
      const draft = await port.draft(template.id, { expectedRevision: template.draftRevision, baseVersionId: template.currentVersionId, definition, mappingsConfirmed: true });
      update({ ...template, draftRevision: draft.revision });
      save({ draft, examples, format: definition.format });
    });
  }
  return <>
    <form className={styles.stack} onSubmit={event => { event.preventDefault(); prepare(new FormData(event.currentTarget)); }}>
      {review.needsApproval && <Panel className={styles.stack}>
        <h2>Review omissions</h2>{review.omissions.map(text => <p key={text}>{text}</p>)}
        {review.omitted.map((item, i) => <span key={i}>Excluded {item.kind} · {rangeLabel("row", item.first, item.last)}, {rangeLabel("column", item.left, item.right)}</span>)}
        <label><input type="checkbox" checked={approved} onChange={e => { invalidate(); approve(e.target.checked); }} /> I approve these omissions</label>
      </Panel>}
      <div className={styles.stack} onChange={invalidate}>
        <Table regionLabel="Column mappings" toolbar={<strong>{review.columns.length} {review.columns.length === 1 ? "position" : "positions"} · choose every mapping, including blanks</strong>}>
          <thead><tr><th scope="col">Position & label</th><th scope="col">Mapping</th><th scope="col">Validation</th></tr></thead>
          <tbody>{review.columns.map(({ position, label, suggestion, choices }) => {
            const rule = rules[position] ?? {}, map = rule.map;
            const locked = map?.op === "empty" || (map?.op === "source" && fields.slice(0, 3).includes(map.field));
            return <tr key={position}>
              <th scope="row">#{position} · <span className={styles.label}>{label || "(blank)"}</span>{choices && <p>Allowed: {choices.join(" / ")}</p>}</th>
              <td>{suggestion && !map && <Button type="button" onClick={() => patch(position, { map: { op: "source", field: suggestion }, editable: false })}>Use {suggestion}</Button>}
                <Rule label={`Mapping ${position}`} map={map} choices={choices} change={next => patch(position, { map: next, editable: next.op === "manual" || (next.op === "if" && (next.then.op === "manual" || next.else.op === "manual")) })} />
                {(map?.op === "manual" || (map?.op === "if" && (map.then.op === "manual" || map.else.op === "manual"))) && <label>Synthetic manual value {position}<Input name={`manual${position}`} maxLength={2048} /></label>}
              </td>
              <td><label>Requirement {position}<Select value={rule.required ? "always" : rule.requiredWhen ? "when" : "optional"} onChange={e => patch(position, { required: e.target.value === "always", requiredWhen: e.target.value === "when" ? condition : undefined })}><option value="optional">Optional</option><option value="always">Required</option><option value="when">Required when</option></Select></label>
                {rule.requiredWhen && <Condition rule={rule.requiredWhen} change={requiredWhen => patch(position, { requiredWhen })} />}
                <details><summary>More rules</summary>
                  {!locked && map?.op !== "manual" && <label><input type="checkbox" checked={rule.editable ?? false} onChange={e => patch(position, { editable: e.target.checked })} /> Allow edits</label>}
                  <label><input type="checkbox" checked={rule.type === "url"} onChange={e => patch(position, { type: e.target.checked ? "url" : "text" })} /> HTTPS URL</label>
                  <label>Maximum characters<Input type="number" min={1} max={2048} onChange={e => patch(position, { maxLength: e.target.value ? Number(e.target.value) : undefined })} /></label>
                  {!choices && <label>Choices, one per line<Textarea name={`choices${position}`} /></label>}
                </details>
              </td>
            </tr>;
          })}</tbody>
        </Table>
        <Panel className={styles.stack}>
          <h2>Synthetic examples only</h2>
          <label>Lookup rows · one per line<Textarea name="tables" placeholder="sizes|sku=POSTER|size=A3|variantId=A3-07" /></label>
          <details><summary>Override synthetic fields</summary><div className={styles.row}>{sampleFields.map(field => <label key={field}>{field}<Input name={field} maxLength={2048} /></label>)}</div></details>
        </Panel>
      </div>
      <label><input ref={confirmation} type="checkbox" checked={confirmed} onChange={e => { confirm(e.target.checked); save(undefined); }} /> I confirm every column mapping for this revision</label>
      {issue && <p role="alert">{issue}</p>}
      <Button type="submit" disabled={!confirmed || (review.needsApproval && !approved) || !!saved}>Save draft & review</Button>
    </form>
    {saved && <VersionReview {...{ template, port, run, update, saved }} cancel={() => { invalidate(); confirmation.current?.focus(); }} />}
  </>;
}

function VersionReview({ template, port, run, update, saved, cancel }: TemplateActions & { saved: Saved; cancel: () => void }) {
  const [receipt, setReceipt] = useState("");
  const [download, acknowledge] = useState(false);
  const [diff, accept] = useState(false);
  const { draft, examples, format } = saved;
  return <Panel className={styles.stack}>
    <h2>Review draft {draft.revision} · {format.toUpperCase()}</h2>
    <p>{template.currentVersionId ? "Changes from the published layout" : "First publication · no previous layout"}</p>
    <details><summary>Draft details</summary><p>Digest: {draft.digest}</p></details>
    {draft.diff.fields.length > 0 && <p>Layout changes: {draft.diff.fields.join(", ")}</p>}
    <ul>{draft.diff.columns.map((change, i) => <li key={i}>{describeChange(change)}</li>)}</ul>
    {draft.issues.length > 0 && <p role="alert">Correct the draft issues before testing.</p>}
    <div className={styles.row}>
      <Button type="button" onClick={cancel}>Cancel review</Button>
      <Button type="button" disabled={!!draft.issues.length} onClick={() => void run(async () => {
        setReceipt(""); acknowledge(false);
        const result = await port.test(draft.draftId, { expectedRevision: draft.revision, sample: "synthetic-order", sampleValues: examples }, format);
        const link = document.createElement("a");
        link.href = URL.createObjectURL(result.file); link.download = `synthetic-order.${format}`; link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        setReceipt(result.receipt);
      })}>Download test</Button>
    </div>
    <label><input type="checkbox" disabled={!receipt} checked={download} onChange={e => acknowledge(e.target.checked)} /> I checked the downloaded sample</label>
    <label><input type="checkbox" checked={diff} onChange={e => accept(e.target.checked)} /> I accept the version changes</label>
    <Button type="button" disabled={!receipt || !download || !diff || !!draft.issues.length} onClick={() => void run(async () => {
      const result = await port.publish(draft.draftId, { expectedRevision: draft.revision, expectedCurrentVersionId: template.currentVersionId, testReceipt: receipt, acknowledgeDownload: true, acceptDiff: true });
      if (result.digest !== draft.digest) throw new Error("Unconfirmed publication");
      update({ ...template, revision: result.revision, currentVersionId: result.versionId, digest: result.digest, draftRevision: 0 });
    })}>Publish version</Button>
  </Panel>;
}
