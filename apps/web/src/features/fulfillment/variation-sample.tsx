import { useEffect, useId, useRef, useState } from "react";
import { Button, Input } from "@/components/ui";
import { Icon } from "../application-preview/icon";
import type { readVariationSample } from "./variation-sample-file";
import styles from "./fulfillment.module.css";

type Result = Awaited<ReturnType<typeof readVariationSample>>;
type Props = { onLabels: (labels: string[]) => void; disabled?: boolean };

export function VariationSample({ onLabels, disabled }: Props) {
  const hint = useId();
  const input = useRef<HTMLInputElement>(null);
  const cancel = useRef<(() => void) | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  useEffect(() => () => cancel.current?.(), []);

  function clear() {
    cancel.current?.();
    onLabels([]);
    setError("");
    setStatus("");
  }

  function read(file: File) {
    clear();
    const failed = "Could not read the sample. Choose the file again.";
    try {
      const worker = new Worker(new URL("./variation-sample.worker.ts", import.meta.url), { type: "module" });
      const timer = window.setTimeout(() => finish({ error: "Parsing timed out. Choose a smaller sample." }), 15000);
      const stop = () => {
        window.clearTimeout(timer);
        worker.terminate();
        cancel.current = null;
      };
      cancel.current = stop;
      function finish(result: Result) {
        if (cancel.current !== stop) return;
        stop();
        if ("error" in result) {
          setStatus("");
          setError(result.error);
          return;
        }
        onLabels(result.labels);
        const count = result.labels.length;
        setStatus(`${count} option ${count === 1 ? "name" : "names"} available.${result.ambiguous ? " Ambiguous options were skipped." : ""}`);
      }
      worker.onmessage = ({ data }: MessageEvent<Result>) => finish(data);
      worker.onerror = event => { event.preventDefault(); finish({ error: failed }); };
      worker.postMessage(file);
      setStatus("Reading option names…");
    } catch {
      cancel.current?.();
      setError(failed);
    }
  }

  return <div>
    <label className={styles.upload}>
      <Input ref={input} type="file" accept=".csv,.xlsx" disabled={disabled} aria-label="Etsy variation sample" aria-describedby={hint}
        onChange={event => {
          const sample = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (sample) read(sample);
        }} />
      <strong><Icon name="upload" size={18} />Etsy variation sample (optional)</strong>
      <span id={hint} className={styles.hint}>CSV or XLSX · 5 MB · First sheet. Only option names from Variations are kept in this editor.</span>
    </label>
    <span role="status">{status}</span>
    {error && <span role="alert">{error}</span>}
    {status && <Button type="button" disabled={disabled} onClick={() => { clear(); input.current?.focus(); }}>Clear sample</Button>}
  </div>;
}
