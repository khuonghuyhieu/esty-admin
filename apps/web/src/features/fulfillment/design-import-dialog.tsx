import { useEffect, useRef, useState, type RefObject } from "react";
import { Button, Input, TableActions } from "@/components/ui";
import { dynamicClient, DynamicFailure, type DynamicInput, type DynamicResult } from "./dynamic-client";
import { DESIGN_IMPORT_TEMPLATE, parseDesignImportFile } from "./design-import-file";
import { Modal } from "./shared";
import { setupFailure } from "./supplier-setup-adapter";
import styles from "./supplier-setup.module.css";
import catalog from "./design-catalog.module.css";

type Result = DynamicResult<"importDesigns">;
type Rows = DynamicInput<"importDesigns">["rows"];
const template = `data:text/csv;charset=utf-8,${encodeURIComponent(DESIGN_IMPORT_TEMPLATE)}`;
const guidance = {
  duplicate_code: "Keep only one row for this Design Code.",
  ambiguous_catalog: "Rename catalogs that share this name before importing.",
  archived: "Restore the archived catalog or design first.",
  different_catalog: "Use the catalog that already owns this Design Code.",
  missing_design_url: "Add a Design URL for this new design.",
  too_many_urls: "Remove extra URL columns for this design.",
};

export default function DesignImportDialog({ generation, trigger, close, reload, deny }: {
  generation: string; trigger: RefObject<HTMLButtonElement | null>; close: () => void;
  reload: (saved: boolean) => void; deny: () => void;
}) {
  const request = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [review, setReview] = useState<{ rows: Rows; result: Result }>();
  const [phase, setPhase] = useState<"idle" | "preview" | "saving" | "reload">("idle");
  const [error, setError] = useState("");
  useEffect(() => () => request.current?.abort(), []);

  async function submit(input: File | { rows: Rows; revision: number }) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    const client = dynamicClient(generation, signal);
    const preview = input instanceof File;
    setPhase(preview ? "preview" : "saving");
    setError("");
    if (preview) setReview(undefined);
    let rows: Rows;
    try {
      rows = preview ? await parseDesignImportFile(input, signal) : input.rows;
    } catch (cause) {
      if (signal.aborted) return;
      setPhase("idle");
      if (picker.current) picker.current.value = "";
      setError(cause instanceof Error ? cause.message : "Could not read this sheet.");
      return;
    }
    if (signal.aborted) return;
    try {
      const result = await client.importDesigns(preview ? { mode: "preview", rows }
        : { mode: "apply", expectedRevision: input.revision, rows });
      if (signal.aborted) return;
      if (!preview && result.applied) return reload(true);
      if (!preview && !result.issues.length) throw new DynamicFailure();
      if (result.issues.length && picker.current) picker.current.value = "";
      setReview({ rows, result });
      setPhase("idle");
    } catch (cause) {
      if (signal.aborted) return;
      if (setupFailure(cause).denied) return deny();
      setReview(undefined);
      const code = cause instanceof DynamicFailure ? cause.code : undefined;
      if (code === "revision_conflict" || (!preview && code !== "too_large" && code !== "invalid_request")) {
        setPhase("reload");
        setError(code === "revision_conflict" ? "Catalogs changed. Reload and preview the sheet again."
          : "Save unconfirmed. Reload and check the designs before importing again.");
      } else {
        setPhase("idle");
        if (picker.current) picker.current.value = "";
        setError(code === "too_large" ? "The request exceeds 512 KiB. Split the sheet into smaller files."
          : code === "invalid_request" ? "Check the sheet values and choose the corrected file."
          : "Preview unavailable. Choose the file again to retry.");
      }
    }
  }

  function cancel() {
    if (phase === "saving") return;
    request.current?.abort();
    if (phase === "reload") reload(false);
    else close();
  }
  const result = review?.result;
  return <Modal open compact title="Import sheet" returnFocus={trigger} onClose={cancel}>
    <div className={styles.setup}>
      <p>CSV or XLSX · First sheet only · Up to 500 designs. Match by exact Design Code. Blank cells keep existing values.</p>
      <a className={catalog.template} href={template} download="design-catalog.csv">Download CSV template</a>
      <label className={catalog.field}>Design sheet
        <Input ref={picker} type="file" accept=".csv,.xlsx" disabled={phase === "saving" || phase === "reload"}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            if (file) void submit(file);
            else { request.current?.abort(); setReview(undefined); setError(""); setPhase("idle"); }
          }} />
      </label>
      <div role="status">
        {phase === "preview" ? "Checking sheet…" : phase === "saving" ? "Saving…" : result && <>
          <strong>Preview:</strong> {result.catalogsCreated} new {result.catalogsCreated === 1 ? "catalog" : "catalogs"} · {result.created} new {result.created === 1 ? "design" : "designs"} · {result.updated} updated · {result.unchanged} unchanged
        </>}
      </div>
      {!!result?.issues.length && <div>
        <p role="alert">Fix {result.issues.length} {result.issues.length === 1 ? "row" : "rows"} and choose the corrected file. Nothing was saved.</p>
        <ul className={catalog.issues} tabIndex={0} aria-label="Row errors">
          {result.issues.map(issue => <li key={issue.row}>Row {issue.row}: {guidance[issue.code]}</li>)}
        </ul>
      </div>}
      {error && <p role="alert">{error}</p>}
      <TableActions>
        <Button type="button" disabled={phase === "saving"} onClick={cancel}>{phase === "reload" ? "Reload catalogs" : "Cancel"}</Button>
        <Button type="button" className={styles.primary} disabled={phase !== "idle" || !review || !!review.result.issues.length}
          onClick={() => review && void submit({ rows: review.rows, revision: review.result.revision })}>Save</Button>
      </TableActions>
    </div>
  </Modal>;
}
