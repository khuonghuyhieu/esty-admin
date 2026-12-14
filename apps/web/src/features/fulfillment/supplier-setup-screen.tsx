import { useState } from "react";
import { adminClass, adminSurface, Button, Input, Panel, Select } from "@/components/ui";
import { rangeLabel, supplierIssue, type Definition, type SetupPort, type Supplier, type Template } from "./supplier-setup";
import { TemplateImport } from "./template-import-panel";
import styles from "./supplier-setup.module.css";

export function SupplierSetup({ initial, shops, port }: { initial: Supplier[]; shops: string[]; port: SetupPort }) {
  const [directory, setDirectory] = useState(initial);
  const [id, select] = useState("");
  const [templateId, choose] = useState("");
  const [version, show] = useState<Definition>();
  const [busy, setBusy] = useState(false);
  const [message, notify] = useState("");
  const supplier = directory.find(item => item.id === id);
  const template = supplier?.templates.find(item => item.id === templateId);
  function update(item: Supplier) {
    setDirectory(directory.some(row => row.id === item.id) ? directory.map(row => row.id === item.id ? item : row) : [...directory, item]);
    select(item.id);
  }
  function updateTemplate(next: Template) {
    if (!supplier) return;
    const templates = supplier.templates.filter(item => item.id !== next.id);
    update({ ...supplier, templates: [...templates, next] });
    choose(next.id);
  }
  async function run(action: () => Promise<void>) {
    setBusy(true); notify("");
    try { await action(); } catch { notify("Could not save or load this revision. Check your access and reload the latest settings before retrying."); }
    finally { setBusy(false); }
  }
  return <main {...adminSurface} className={`${adminClass} ${styles.setup}`}>
    <h1>Supplier setup</h1>
    {message && <p role="alert">{message}</p>}
    <fieldset disabled={busy} aria-busy={busy}>
      <Panel className={styles.stack}>
        <h2>Supplier & shop access</h2>
        <form key={id} className={styles.row} onSubmit={event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const name = String(data.get("name")).trim(), raw = String(data.get("code")).trim();
          const issue = supplierIssue(directory, id, name, raw);
          if (issue) return notify(issue);
          void run(async () => update(await port.supplier(id || crypto.randomUUID(), { name, code: raw.toUpperCase(), active: data.has("active"), expectedRevision: supplier?.revision ?? 0 })));
        }}>
          <label>Supplier<Select value={id} onChange={e => { select(e.target.value); choose(""); show(undefined); notify(""); }}>
            <option value="">New supplier</option>{directory.map(item => <option key={item.id} value={item.id}>{item.name} · {item.code}{item.active ? "" : " (inactive)"}</option>)}
          </Select></label>
          <label>Supplier name<Input name="name" required defaultValue={supplier?.name} /></label>
          <label>Supplier code<Input name="code" required defaultValue={supplier?.code} /></label>
          <label><input name="active" type="checkbox" defaultChecked={supplier?.active ?? true} /> Active supplier</label>
          <Button type="submit">{supplier ? "Save supplier" : "Create supplier"}</Button>
        </form>
        {supplier && <div className={styles.row}><strong>Shop assignments</strong>{shops.length === 0 && "No connected shops"}{shops.map(shop => {
          const assignment = supplier.assignments[shop];
          return <label key={shop}><input type="checkbox" checked={assignment?.enabled ?? false} onChange={() => void run(async () => update(await port.assign(id, shop, { enabled: !assignment?.enabled, expectedRevision: assignment?.revision ?? 0 })))} /> Etsy shop {shop}</label>;
        })}</div>}
      </Panel>
      {supplier && <Panel className={styles.stack}>
        <h2>Output templates</h2>
        <form key={`${id}:${templateId}`} className={styles.row} onSubmit={event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget), name = String(data.get("name")).trim();
          if (!name) return notify("Enter a template name.");
          void run(async () => updateTemplate(await port.template(id, templateId || crypto.randomUUID(), { name, active: data.has("active"), expectedRevision: template?.revision ?? 0 })));
        }}>
          <label>Template<Select value={templateId} onChange={e => { choose(e.target.value); show(undefined); }}><option value="">New template</option>{supplier.templates.map(item => <option key={item.id} value={item.id}>{item.name}{item.active ? "" : " (inactive)"}</option>)}</Select></label>
          <label>Template name<Input required name="name" defaultValue={template?.name} /></label>
          <label><input type="checkbox" name="active" defaultChecked={template?.active ?? true} /> Active template</label>
          <Button type="submit">{template ? "Save template" : "Create template"}</Button>
          {template?.currentVersionId && <Button type="button" onClick={() => void run(async () => show(await port.version(template.currentVersionId!)))}>Inspect current version</Button>}
        </form>
        {template && <div className={styles.row}>
          <strong role="status">{template.currentVersionId ? "Published" : "Not published"}</strong>
          {template.currentVersionId && <details key={template.currentVersionId}><summary>Version details</summary>
            <p>Version ID: {template.currentVersionId}</p>{template.digest && <p>Digest: {template.digest}</p>}
          </details>}
        </div>}
        {version && <div><strong>{version.format.toUpperCase()} · {version.sheet ?? "No worksheet"} · {rangeLabel("row", version.dataStart, version.dataEnd)}</strong><ol>{version.columns.map(c => <li key={c.position}>{c.label || "(blank)"} · {c.map.op}</li>)}</ol></div>}
      </Panel>}
      {template && <TemplateImport key={`${id}:${template.id}:${template.currentVersionId}`} template={template} port={port} run={run} update={next => { updateTemplate(next); show(undefined); }} />}
    </fieldset>
  </main>;
}
