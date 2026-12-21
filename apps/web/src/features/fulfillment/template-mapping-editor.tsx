import { useEffect, useId, useRef, useState } from "react";
import { VariationSample } from "./variation-sample";
import { validExtraUrlName } from "./design-catalog";
import { Button, Input, Select, Table, Textarea } from "@/components/ui";
import { lines, mappingChange, purchasedSource, rangeLabel, usesManual, type Column, type Definition, type Review } from "./supplier-setup";
import { LookupEditor } from "./template-lookup-editor";
import { lookupLabel, lookupError, lookupGroups, replaceRows } from "./template-lookups";
import mapping from "./template-mapping.module.css";
import type { TemplateSelection } from "./template-import";
import type { TemplateActions } from "./template-import-panel";
import { condition, Condition, Rule, VariationSuggestions } from "./template-rules";
import styles from "./supplier-setup.module.css";

export function PublishedMappingEditor({ definition, ...actions }: TemplateActions & { definition: Definition }) {
  const { headerRow: header, dataStart: first, dataEnd: last, excludeRows: excluded, columns, omissions } = definition;
  return <MappingEditor {...actions} initial={definition}
    selection={{ sheet: definition.sheet ?? null, header, first, last, excluded, width: columns.length }}
    review={{ columns: columns.map(({ position, label }) => ({ position, label, suggestion: null })),
      omitted: [], omissions }} />;
}

export function MappingEditor({ save, editJson, port, run, selection, review, initial, toolbar }: TemplateActions & { selection: TemplateSelection; review: Review; initial?: Definition }) {
  const [rules, setRules] = useState<Record<number, Partial<Column>>>(() => initial ? Object.fromEntries(initial.columns.map(c => [c.position, c])) : {});
  const [lookups, setLookups] = useState<Definition["lookups"]>(initial?.lookups ?? {});
  const allRules = Object.values(rules);
  const groups = lookupGroups(allRules, lookups);
  const needsNames = allRules.some(column => column.map?.op === "designCatalog");
  const [labels, setLabels] = useState<string[]>([]);
  const suggestions = useId();
  const [savedNames, setSavedNames] = useState<Set<string> | null>();
  const requestedNames = useRef(false);
  useEffect(() => {
    if (!needsNames || requestedNames.current) return;
    requestedNames.current = true;
    void port.assetNames().then(setSavedNames, () => setSavedNames(null));
  }, [needsNames, port, savedNames]);
  const [issue, fail] = useState("");
  function patch(position: number, value: Partial<Column>) {
    setRules({ ...rules, [position]: { ...rules[position], ...value } });
  }
  function prepare(data: FormData, action: "example" | "save" | "json") {
    const columns: Column[] = [];
    for (const { position, label, choices } of review.columns) {
      const rule = rules[position] ?? {};
      const map = rule.map ?? { op: "empty" };
      if (map.op === "designCatalog" && map.field.startsWith("extra:") && !validExtraUrlName(map.field.slice(6))) {
        return fail(`Column ${position}: enter a custom URL name of 1–60 characters without control characters.`);
      }
      if (action !== "json" && map.op === "empty" && (rule.required || rule.requiredWhen)) return fail(`Column ${position}: remove the requirement or supply a value.`);
      if (action !== "json" && rule.requiredWhen && !purchasedSource({ op: "source", field: rule.requiredWhen.field }) && !allRules.some(other => other.map?.op === "source" && other.map.field === rule.requiredWhen?.field && other.editable === false)) {
        return fail(`Column ${position}: map ${lookupLabel(rule.requiredWhen.field)} directly without edits before using it in a requirement.`);
      }
      const allowed = choices ?? lines(String(data.get(`choices${position}`) ?? ""));
      const { requiredWhen, maxLength, choices: previousChoices, ...rest } = rule;
      const nextChoices = previousChoices && allowed.join("\n") === previousChoices.join("\n") ? previousChoices : allowed;
      columns.push({ ...rest, map, ...(map.op === "empty" && { editable: false }), position, label, ...(nextChoices.length && { choices: nextChoices }),
        ...(requiredWhen && { requiredWhen }), ...(maxLength !== undefined && { maxLength }) });
    }
    const { sheet, first, last, header, excluded } = selection;
    const definition: Definition = { language: 1, ...(sheet === null ? { format: "csv" as const } : { format: "xlsx" as const, sheet }), headerRow: header, dataStart: first, dataEnd: last, excludeRows: excluded, omissions: review.omissions, columns, lookups };
    if (action === "json") return editJson(definition);
    const problem = lookupError(columns, lookups);
    if (problem) return fail(problem);
    void run(async () => {
      if (action === "save") return save(definition);
      const file = await port.downloadExample(definition);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = `sample.${definition.format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
  }
  return <form className={styles.stack} onChange={() => fail("")} onSubmit={event => {
    event.preventDefault();
    prepare(new FormData(event.currentTarget), (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "example" ? "example" : "save");
  }}>
      {review.omitted.length > 0 && <details>
        <summary>Excluded workbook content ({review.omitted.length})</summary>
        {review.omitted.map((item, i) => <p key={i}>Excluded {item.kind} · {rangeLabel("row", item.first, item.last)}, {rangeLabel("column", item.left, item.right)}</p>)}
      </details>}
      {issue && <p role="alert">{issue}</p>}
      {needsNames && savedNames === undefined && <p role="status">Loading saved URL names…</p>}
      {needsNames && savedNames === null && <div className={styles.row}>
        <span role="alert">Could not load saved URL names. Enter a name manually or retry.</span>
        <Button type="button" onClick={() => {
          requestedNames.current = false;
          setSavedNames(undefined);
        }}>Retry URL names</Button>
      </div>}
      <VariationSuggestions value={labels.length ? suggestions : undefined}>
      <Table regionLabel="Column mappings" className={mapping.columns} filters={<>
        <details>
          <summary>Suggest variation names from an Etsy file{labels.length ? ` (${labels.length})` : ""}</summary>
          <VariationSample onLabels={setLabels} />
        </details>
        <datalist id={suggestions}>{labels.map(label => <option key={label} value={label} />)}</datalist>
      </>} toolbar={<>
        {toolbar}
        <Button type="button" onClick={event => prepare(new FormData(event.currentTarget.form!), "json")}>Edit JSON</Button>
        <Button type="submit" value="example">Download example</Button>
        <Button type="submit" className={`${styles.primary} ${mapping.save}`} value="save">Save</Button>
      </>}>
          <thead><tr><th scope="col">Position & label</th><th scope="col">Mapping</th><th scope="col">Validation</th></tr></thead>
          <tbody>{review.columns.map(({ position, label, suggestion, choices }) => {
            const rule = rules[position] ?? {}, map = rule.map;
            const manual = map && usesManual(map);
            return <tr key={position}>
              <th scope="row">#{position} · <span className={styles.label}>{label || "(blank)"}</span>{choices && <p>Allowed: {choices.join(" / ")}</p>}</th>
              <td>{suggestion && (!map || map.op === "empty") && <Button type="button" onClick={() => patch(position, mappingChange(rule, { op: "source", field: suggestion }))}>Use {suggestion}</Button>}
                <Rule label={`Mapping ${position}`} map={map} choices={choices} urlNames={savedNames ?? undefined}
                  change={next => patch(position, mappingChange(rule, next))} />
                {map && map.op !== "empty" && (purchasedSource(map)
                  ? <p>Uses the exact Etsy value. Switch to Manual entry to edit it in Orders.</p>
                  : manual ? <p>Manual values are entered in Orders.</p>
                  : <label>Orders edits<Select value={rule.editable === false ? "locked" : "allow"} onChange={e => patch(position, { editable: e.target.value === "allow" })}>
                    <option value="locked">Locked</option><option value="allow">Allowed</option>
                  </Select></label>)}
              </td>
              <td><label>Requirement {position}<Select value={rule.required ? "always" : rule.requiredWhen ? "when" : "optional"} onChange={e => patch(position, { required: e.target.value === "always", requiredWhen: e.target.value === "when" ? condition : undefined })}><option value="optional">Optional</option><option value="always">Required</option><option value="when">Required when</option></Select></label>
                {rule.requiredWhen && <Condition rule={rule.requiredWhen} change={requiredWhen => patch(position, { requiredWhen })} />}
                <details><summary>More rules</summary>
                  <label>Value type<Select value={rule.type ?? "text"} onChange={e => patch(position, { type: e.target.value === "url" ? "url" : "text" })}><option value="text">Text</option><option value="url">HTTPS URL</option></Select></label>
                  <label>Maximum characters<Input type="number" min={1} max={2048} defaultValue={rule.maxLength} onChange={e => patch(position, { maxLength: e.target.value ? Number(e.target.value) : undefined })} /></label>
                  {!choices && <label>Choices, one per line<Textarea name={`choices${position}`} defaultValue={rule.choices?.join("\n")} /></label>}
                </details>
              </td>
            </tr>;
          })}</tbody>
        </Table>
      </VariationSuggestions>
      {groups.map(({ name, fields }) => <LookupEditor key={name} name={name} fields={fields}
        rows={Object.hasOwn(lookups, name) ? lookups[name] : []}
        change={rows => { fail(""); setLookups(replaceRows(lookups, name, rows)); }} />)}
  </form>;
}
