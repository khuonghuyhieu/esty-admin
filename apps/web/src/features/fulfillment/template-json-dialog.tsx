import { useRef, useState } from "react";
import { Button, Input, Textarea } from "@/components/ui";
import { Modal } from "./shared";
import { readTemplatePreset, templateJson, type PendingPreset } from "./supplier-preset";
import type { Supplier } from "./supplier-setup";
import styles from "./supplier-setup.module.css";

type TemplateData = PendingPreset["template"];

export function TemplateJsonDialog({ supplier, initial, apply, close }: {
  supplier: Supplier; initial: string; apply: (template: TemplateData) => void; close: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [message, notify] = useState("");
  const [reading, setReading] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  function cancel() {
    request.current++;
    close();
  }
  async function validate(input: File | string) {
    const ticket = ++request.current;
    setReading(true);
    notify("");
    try {
      const template = await readTemplatePreset(input, supplier.code);
      if (ticket !== request.current || !dialog.current) return;
      if (!template) return notify(`Choose a preset for supplier code ${supplier.code}.`);
      if (typeof input === "string") apply(template);
      else setValue(templateJson(supplier, template));
    } catch {
      if (ticket === request.current) notify("Use valid supplier preset JSON up to 256 KiB.");
    } finally {
      if (ticket === request.current) setReading(false);
    }
  }
  return <Modal open title={initial ? "Edit JSON" : "Import JSON"} onClose={cancel}>
    <div ref={dialog} className={styles.stack}>
      <label>JSON file<Input type="file" accept=".json,application/json" onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void validate(file);
      }} /></label>
      <label>Template JSON<Textarea rows={12} spellCheck={false} autoComplete="off" wrap="soft" value={value} onChange={event => {
        request.current++;
        setReading(false);
        notify("");
        setValue(event.target.value);
      }} /></label>
      {message && <p role="alert">{message}</p>}
      <div className={styles.actions}>
        <Button type="button" onClick={cancel}>Cancel</Button>
        <Button type="button" className={styles.primary} disabled={reading || !!message || !value.trim()} onClick={() => void validate(value)}>Apply</Button>
      </div>
    </div>
  </Modal>;
}
