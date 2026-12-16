import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, Input, Panel, Select } from "@/components/ui";
import type { TemplateSelection } from "./template-import";
import { rangeLabel, type Definition, type Review, type Scan, type SetupPort } from "./supplier-setup";
import { Icon } from "../application-preview/icon";
import fulfillment from "./fulfillment.module.css";
import { MappingEditor, PublishedMappingEditor } from "./template-mapping-editor";
import styles from "./supplier-setup.module.css";

export type TemplateActions = {
  save: (definition: Definition) => Promise<void>;
  editJson: (definition: Definition) => void;
  port: SetupPort;
  run: (action: () => Promise<void>) => Promise<void>;
  toolbar?: ReactNode;
};
type Source = { file: File; sheets: Scan[]; index: number };
type Preview = Source & { selection: TemplateSelection; review: Review };

function lastRow(sheet: Scan) {
  return sheet.rows === 1 ? 21 : sheet.rows;
}

type ImportProps = TemplateActions & { definition?: Definition; nameRef: RefObject<HTMLInputElement | null>; initialName: string };

export function TemplateImport({ definition, nameRef, initialName, ...actions }: ImportProps) {
  const [name, setName] = useState(initialName);
  const [preview, setPreview] = useState<Preview>();
  const [mode, setMode] = useState<"upload" | "range" | "edit">(definition ? "edit" : "upload");
  const [revision, resetEditor] = useState(0);
  const title = <label className={styles.templateName}>Template name<Input ref={nameRef} value={name} maxLength={100}
    onChange={event => setName(event.target.value)} placeholder="Optional" /></label>;
  const toolbar = mode === "edit" && <>
    {title}
    {preview && <Button type="button" onClick={() => setMode("range")}>Range</Button>}
    <Button type="button" onClick={() => setMode("upload")}>Replace file</Button>
  </>;
  return <>
    {mode !== "edit" && <ImportForm title={title} initial={mode === "range" ? preview : undefined}
      cancel={definition || preview ? () => setMode("edit") : undefined}
      apply={next => { setPreview(next); resetEditor(revision + 1); setMode("edit"); }} />}
    {/* Keep unsaved mapping controls mounted until a replacement has parsed successfully. */}
    {(definition || preview) && <div hidden={mode !== "edit"}>
      {preview ? <MappingEditor key={revision} {...actions} toolbar={toolbar} selection={preview.selection} review={preview.review} />
        : definition && <PublishedMappingEditor {...actions} toolbar={toolbar} definition={definition} />}
    </div>}
  </>;
}

function ImportForm({ title, initial, cancel, apply }: {
  title: ReactNode; initial?: Preview; cancel?: () => void; apply: (result: Preview) => void;
}) {
  const worker = useRef<Worker | null>(null);
  const [source, setSource] = useState<Source | undefined>(initial);
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  const sheet = source?.sheets[source.index];
  useEffect(() => () => worker.current?.terminate(), []);
  function scan(input: Source, selection?: TemplateSelection) {
    worker.current?.terminate();
    setSource(input); fail(""); setBusy(true);
    const current = new Worker(new URL("./template.worker.ts", import.meta.url), { type: "module" });
    worker.current = current;
    function finish() {
      current.terminate(); worker.current = null; setBusy(false);
    }
    current.onerror = () => {
      if (worker.current !== current) return;
      finish(); fail("Could not start import. Choose the file again.");
    };
    current.onmessage = ({ data }: MessageEvent<{ result?: { sheets?: Scan[]; review?: Review }; error?: string }>) => {
      if (worker.current !== current) return;
      finish();
      if (data.result?.sheets) {
        const found = { ...input, sheets: data.result.sheets };
        if (found.sheets.length === 1) selectSheet(found, 0);
        else setSource(found);
      } else if (selection && data.result?.review) apply({ ...input, selection, review: data.result.review });
      else fail(data.error ?? "Choose a simpler CSV or XLSX file.");
    };
    current.postMessage({ file: input.file, selection });
  }
  function selectSheet(input: Source, index: number) {
    const item = input.sheets[index];
    scan({ ...input, index }, { sheet: item.name, header: 1, first: 2, last: lastRow(item), width: item.width, excluded: [] });
  }
  const prior = initial?.index === source?.index ? initial?.selection : undefined;
  return <Panel className={styles.stack}>
    <div className={styles.panelHeading}>{title}
      {cancel && <Button type="button" onClick={cancel}>{initial ? "Cancel" : "Cancel replacement"}</Button>}
    </div>
    {!initial && <label className={fulfillment.upload}>
      <Input type="file" accept=".csv,.xlsx" aria-label="Template file" aria-describedby="template-limits" onChange={event => {
        const file = event.target.files?.[0];
        if (file) scan({ file, sheets: [], index: -1 });
        event.target.value = "";
      }} />
      <strong><Icon name="upload" size={18} />Choose a CSV or XLSX template</strong>
      <span id="template-limits" className={fulfillment.hint}>Up to 5 MiB · 5,000 rows · 100 columns</span>
    </label>}
    {source && source.sheets.length > 1 && <label>Worksheet<Select disabled={busy} value={source.index} onChange={event => selectSheet(source, Number(event.target.value))}>
      <option value={-1} disabled>Choose a worksheet</option>
      {source.sheets.map((entry, index) => <option value={index} key={entry.name}>{entry.name}</option>)}
    </Select></label>}
    {busy && <p role="status">Reading layout…</p>}{error && <p role="alert">{error}</p>}
    {source && sheet && (initial || error) && <>
      {sheet.findings.length > 0 && <details><summary>Workbook findings ({sheet.findings.length})</summary><ul>{sheet.findings.map((finding, i) =>
        <li key={i}>{finding.kind} · {rangeLabel("row", finding.first, finding.last)}, {rangeLabel("column", finding.left, finding.right)} {finding.choices?.join(" / ")}</li>)}</ul></details>}
      <form key={source.index} className={styles.row} onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget), rows = String(data.get("exclude")).trim();
        scan(source, { sheet: sheet.name, header: Number(data.get("header")), first: Number(data.get("first")), last: Number(data.get("last")),
          width: Number(data.get("width")), excluded: rows ? rows.split(",").map(Number) : [] });
      }}>
        <label>Header row<Input required type="number" min={1} max={sheet.rows} defaultValue={prior?.header ?? 1} name="header" /></label>
        <label>First data row<Input required type="number" min={2} max={5000} defaultValue={prior?.first ?? 2} name="first" /></label>
        <label>Last data row<Input required type="number" min={2} max={5000} defaultValue={prior?.last ?? lastRow(sheet)} name="last" /></label>
        <label>Full width<Input required type="number" min={sheet.width} max={100} defaultValue={prior?.width ?? sheet.width} name="width" /></label>
        <label>Exclude rows (comma-separated)<Input name="exclude" defaultValue={prior?.excluded.join(", ")} placeholder="3, 5" /></label>
        <Button type="submit" className={styles.primary} disabled={busy}>Apply layout</Button>
      </form>
    </>}
  </Panel>;
}
