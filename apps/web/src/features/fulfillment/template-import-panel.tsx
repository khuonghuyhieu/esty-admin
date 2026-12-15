import { useEffect, useRef, useState } from "react";
import { Button, Input, Panel, Select } from "@/components/ui";
import type { TemplateSelection } from "./template-import";
import { rangeLabel, type Review, type Scan, type SetupPort, type Template } from "./supplier-setup";
import { Icon } from "../application-preview/icon";
import fulfillment from "./fulfillment.module.css";
import { MappingEditor } from "./template-mapping-editor";
import styles from "./supplier-setup.module.css";

export type TemplateActions = { template: Template; port: SetupPort; run: (action: () => Promise<void>) => Promise<void>; update: (template: Template) => void };

export function TemplateImport(props: TemplateActions) {
  const worker = useRef<Worker | null>(null);
  const [file, setFile] = useState<File>();
  const [sheets, setSheets] = useState<Scan[]>([]);
  const [index, select] = useState(0);
  const [preview, setPreview] = useState<{ selection: TemplateSelection; review: Review }>();
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  const sheet = sheets[index];
  useEffect(() => () => worker.current?.terminate(), []);
  function reset() {
    worker.current?.terminate(); worker.current = null;
    setBusy(false); setPreview(undefined); fail("");
  }
  function scan(input: File, selection?: TemplateSelection) {
    reset(); setBusy(true);
    const current = new Worker(new URL("./template.worker.ts", import.meta.url), { type: "module" });
    worker.current = current;
    current.onerror = () => { if (worker.current === current) { reset(); fail("Could not start import. Choose the file again."); } };
    current.onmessage = ({ data }: MessageEvent<{ result?: { sheets?: Scan[]; review?: Review }; error?: string }>) => {
      if (worker.current !== current) return;
      reset();
      if (data.result?.sheets) setSheets(data.result.sheets);
      else if (selection && data.result?.review) setPreview({ selection, review: data.result.review });
      else fail(data.error ?? "Choose a simpler CSV or XLSX file.");
    };
    current.postMessage({ file: input, selection });
  }
  return <>
    <Panel className={styles.stack}>
      <h2>Import layout</h2>
      <label className={fulfillment.upload}>
        <Input type="file" accept=".csv,.xlsx" aria-label="Template file" aria-describedby="template-limits" onChange={event => {
        const input = event.target.files?.[0];
        reset(); setFile(input); setSheets([]); select(0);
        if (input) scan(input);
        }} />
        <strong><Icon name="upload" size={18} />{file ? "Choose another template" : "Choose a CSV or XLSX template"}</strong>
        <span id="template-limits" className={fulfillment.hint}>{file ? `${file.name} · ` : ""}Up to 5 MiB · 5,000 rows · 100 columns</span>
      </label>
      <p>Only the layout is used. Exclude instructions and example rows. Output starts with the header, then one row per item.</p>
      {sheet && file && <>
        {sheet.name !== null && <label>Worksheet<Select value={index} onChange={e => { reset(); select(Number(e.target.value)); }}>{sheets.map((entry, i) => <option value={i} key={entry.name}>{entry.name}</option>)}</Select></label>}
        <p>{sheet.rows} {sheet.rows === 1 ? "row" : "rows"} · {sheet.width} {sheet.width === 1 ? "column" : "columns"} detected. Include trailing blanks in the full width.</p>
        {sheet.findings.length > 0 && <details open><summary>{sheet.findings.length} workbook {sheet.findings.length === 1 ? "finding" : "findings"}</summary><ul>{sheet.findings.map((finding, i) => <li key={i}>{finding.kind} · {rangeLabel("row", finding.first, finding.last)}, {rangeLabel("column", finding.left, finding.right)} {finding.choices?.join(" / ")}</li>)}</ul></details>}
        <form key={index} className={styles.row} onChange={reset} onSubmit={event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget), rows = String(data.get("exclude")).trim();
          scan(file, { sheet: sheet.name, header: Number(data.get("header")), first: Number(data.get("first")), last: Number(data.get("last")), width: Number(data.get("width")), excluded: rows ? rows.split(",").map(Number) : [], approveOmissions: false });
        }}>
          <label>Header row<Input required type="number" min={1} max={sheet.rows} defaultValue={1} name="header" /></label>
          <label>First data row<Input required type="number" min={2} max={5000} defaultValue={2} name="first" /></label>
          <label>Last data row<Input required type="number" min={2} max={5000} defaultValue={Math.max(2, sheet.rows)} name="last" /></label>
          <label>Full width<Input required type="number" min={sheet.width} max={100} defaultValue={sheet.width} name="width" /></label>
          <label>Exclude rows (comma-separated)<Input name="exclude" placeholder="3, 5" /></label>
          <Button type="submit" disabled={busy}>Preview columns</Button>
        </form>
      </>}
      {busy && <p role="status">Reading layout…</p>}{error && <p role="alert">{error}</p>}
    </Panel>
    {preview && <MappingEditor {...props} {...preview} />}
  </>;
}
