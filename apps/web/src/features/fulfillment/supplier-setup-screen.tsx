"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { setupAdapter, setupFailure } from "./supplier-setup-adapter";
import { dynamicClient } from "./dynamic-client";
import { requestEtsy } from "../etsy-connection/client";
import { scheduledRequest } from "./request-budget";
import { useAppSession } from "../app-session/session-provider";
import { Button, Input, Panel, Table, TableActions } from "@/components/ui";
import { ambiguousTemplates, supplierIssue, type Definition, type SetupPort, type Supplier, type Template } from "./supplier-setup";
import { readSupplierPreset, savePresetTemplate, templateJson, type PendingPreset } from "./supplier-preset";
import { TemplateJsonDialog } from "./template-json-dialog";
import { TemplateImport } from "./template-import-panel";
import { Icon } from "../application-preview/icon";
import { templateLabels } from "./order-routing";
import styles from "./supplier-setup.module.css";

type SetupProps = {
  generation: string; directory: Supplier[]; port: SetupPort; supplier?: Supplier;
  update: (supplier: Supplier) => void; deny: (value: boolean) => void; refresh: () => void; close: () => void;
};
const tabs = ["General", "Templates", "Assigned Shops"] as const;
type Tab = typeof tabs[number];

export function SupplierSetup({ generation, directory, port, supplier, update, deny, refresh, close }: SetupProps) {
  const [tab, setTab] = useState<Tab>("General");
  const [shopsOpened, setShopsOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const tabList = useRef<HTMLDivElement>(null);
  const id = supplier?.id ?? "";
  const [message, notify] = useState("");
  const [preset, setPreset] = useState<PendingPreset["template"]>();
  const [pending, setPending] = useState<PendingPreset>();
  const [invalidPreset, setInvalidPreset] = useState(false);
  const newId = useRef<string | null>(null);
  const submitting = useRef(false);
  const latestFile = useRef<File | null>(null);
  async function importPreset(file: File, form: HTMLFormElement) {
    latestFile.current = file;
    setPreset(undefined);
    setInvalidPreset(true);
    form.reset();
    try {
      const result = await readSupplierPreset(file, directory);
      if (!form.isConnected || latestFile.current !== file) return;
      if (result.issue) return notify(result.issue);
      (form.elements.namedItem("name") as HTMLInputElement).value = result.supplier.name;
      (form.elements.namedItem("code") as HTMLInputElement).value = result.supplier.code;
      setPreset(result.template);
      setInvalidPreset(false);
    } catch {
      if (latestFile.current === file) notify("Choose a valid supplier preset JSON file up to 256 KiB.");
    } finally {
      if (latestFile.current === file) latestFile.current = null;
    }
  }
  async function finishPreset(attempt: PendingPreset, retry: boolean) {
    try {
      const { current, state } = await savePresetTemplate(port, attempt, retry);
      update(current);
      setPending(state === "empty" ? attempt : undefined);
      activate("Templates");
      if (state === "empty") notify("Supplier created. The template was not saved.");
      if (state === "changed") notify("Supplier settings changed. Check the saved templates before continuing.");
    } catch (error) {
      if (setupFailure(error).denied) throw error;
      if (!retry) update(attempt.created);
      setPending(undefined);
      activate("Templates");
      notify("Supplier created. Reload settings to check whether the template was saved.");
    }
  }
  function activate(next: Tab) {
    if (next === "Assigned Shops") setShopsOpened(true);
    setTab(next);
    notify("");
  }
  function focusTab(index: number) {
    tabList.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[index]?.focus();
  }
  async function run(action: () => Promise<void>) {
    setBusy(true); notify("");
    try { await action(); } catch (error) {
      const failure = setupFailure(error);
      if (failure.denied) deny(true);
      else notify(failure.message);
    }
    finally { setBusy(false); }
  }
  return <section className={styles.setup} aria-label="Supplier setup">
    <div className={styles.row}>
      <Button type="button" className={styles.back} aria-label="Back to suppliers" disabled={busy} onClick={close}><Icon name="chevron" /></Button>
      <h2>{supplier ? `${supplier.name} · ${supplier.code}` : "Add supplier"}</h2>
      {message && <Button type="button" disabled={busy} onClick={refresh}>Reload settings</Button>}
    </div>
    <div ref={tabList} className={styles.tabs} role="tablist" aria-label="Supplier settings">
      {tabs.map((name, index) => <Button key={name} type="button" role="tab" id={`supplier-tab-${index}`}
        aria-controls={`supplier-panel-${index}`} aria-selected={tab === name} tabIndex={tab === name ? 0 : -1}
        disabled={busy || (!supplier && index !== 0)} onClick={() => activate(name)}
        onKeyDown={event => {
          if (!supplier) return;
          const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 :
            event.key === "ArrowRight" ? (index + 1) % tabs.length :
            event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length : -1;
          if (next < 0) return;
          event.preventDefault();
          focusTab(next);
        }}>{name}</Button>)}
    </div>
    {message && <p role="alert">{message}</p>}
    {pending && tab === "Templates" && <div className={styles.row}>
      <Button type="button" disabled={busy} onClick={() => void run(() => finishPreset(pending, true))}>Retry template</Button>
      <Button type="button" disabled={busy} onClick={() => { setPending(undefined); notify(""); }}>Dismiss</Button>
    </div>}
    <fieldset disabled={busy} aria-busy={busy}>
      <div role="tabpanel" id="supplier-panel-0" aria-labelledby="supplier-tab-0" hidden={tab !== "General"}>
      <Panel className={styles.stack}>
        <form key={`${id}:${supplier?.revision}`} className={styles.stack} onSubmit={event => {
          event.preventDefault();
          if (busy || submitting.current || latestFile.current || invalidPreset || tab !== "General" || supplier?.builtinBp) return;
          const data = new FormData(event.currentTarget);
          const name = String(data.get("name")).trim(), raw = String(data.get("code")).trim();
          const issue = supplierIssue(directory, id, name, raw);
          if (issue) return notify(issue);
          submitting.current = true;
          void run(async () => {
            const supplierId = id || (newId.current ??= crypto.randomUUID());
            const saved = await port.supplier(supplierId, { name, code: raw.toUpperCase(), active: supplier?.active ?? true, expectedRevision: supplier?.revision ?? 0 });
            const created = { assignments: {}, templates: [], ...supplier, ...saved };
            if (!supplier && preset) {
              if (saved.id !== supplierId || saved.revision !== 1 || !saved.active || saved.code !== raw.toUpperCase()) throw new Error("Unconfirmed supplier");
              setPreset(undefined);
              return finishPreset({ created, templateId: crypto.randomUUID(), template: preset }, false);
            }
            update(created);
            if (!supplier) {
              activate("Templates");
              requestAnimationFrame(() => focusTab(1));
            }
          }).finally(() => { submitting.current = false; });
        }}>
          <div className={styles.panelHeading}>
            <h2>Supplier details</h2>
            {!supplier?.builtinBp && <Button type="submit" disabled={invalidPreset} className={styles.primary}>{supplier ? "Save supplier" : "Create supplier"}</Button>}
          </div>
          <div className={styles.inputs}>
            {!supplier && <>
              <label>Supplier preset (optional)<Input type="file" accept=".json,application/json" onChange={event => {
                const file = event.currentTarget.files?.[0], form = event.currentTarget.form;
                if (file && form) void run(() => importPreset(file, form));
              }} /></label>
              {preset && <p role="status">Template: {preset.name}</p>}
              {(preset || invalidPreset) && <Button type="button" onClick={event => {
                latestFile.current = null; event.currentTarget.form?.reset(); setPreset(undefined); setInvalidPreset(false); notify("");
              }}>Clear preset</Button>}
            </>}
            <label>Supplier name<Input name="name" required maxLength={100} readOnly={supplier?.builtinBp} defaultValue={supplier?.name} /></label>
            <label>Supplier code<Input name="code" required maxLength={32} readOnly={supplier?.builtinBp} defaultValue={supplier?.code} /></label>
          </div>
        </form>
      </Panel>
      </div>
      <div role="tabpanel" id="supplier-panel-1" aria-labelledby="supplier-tab-1" hidden={tab !== "Templates"}>
      <fieldset disabled={tab !== "Templates"}>
      {supplier && !pending && <Templates key={supplier.id} {...{ supplier, port, run, update, notify, busy }} />}
      </fieldset>
      </div>
      <div role="tabpanel" id="supplier-panel-2" aria-labelledby="supplier-tab-2" hidden={tab !== "Assigned Shops"}>
        {supplier && shopsOpened && <Assignments key={id} {...{ generation, id, deny, port, run }} />}
      </div>
    </fieldset>
  </section>;
}

type Editing = { id: string; template?: Template; definition?: Definition; importedName?: string; generation?: number };
function Templates({ supplier, port, run, update, notify, busy }: Pick<SetupProps, "port" | "update"> & {
  supplier: Supplier; run: (action: () => Promise<void>) => Promise<void>; notify: (message: string) => void; busy: boolean;
}) {
  const [editing, edit] = useState<Editing>();
  const [json, setJson] = useState<string>();
  const [saved, setSaved] = useState("");
  const [refreshNeeded, setRefreshNeeded] = useState<string>();
  const name = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLTableElement>(null);
  const visible = supplier.templates.filter(item => !item.needsUpload);
  const ambiguous = ambiguousTemplates(supplier.templates);
  const labels = templateLabels(visible.filter((item): item is Template & { format: Definition["format"] } => item.format !== null));
  function back(id: string) {
    edit(undefined);
    notify("");
    requestAnimationFrame(() => list.current?.querySelector<HTMLButtonElement>(`button[data-template="${id}"]`)?.focus());
  }
  function open(template?: Template) {
    if (busy) return;
    setSaved("");
    void run(async () => {
      const definition = template?.currentVersionId && !template.needsUpload
        ? await port.version(template.currentVersionId, supplier.id, template.id, !!supplier.builtinBp) : undefined;
      edit({ id: template?.id ?? crypto.randomUUID(), template, definition });
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) name.current?.focus();
      });
    });
  }
  async function refreshTemplates(id: string) {
    // Activation also increments sibling revisions. Never reuse the pre-write list.
    setRefreshNeeded(id);
    const refreshed = (await port.directory()).find(row => row.id === supplier.id);
    if (!refreshed) throw { code: "not_found" };
    update(refreshed);
    setRefreshNeeded(undefined);
    const current = refreshed.templates.find(item => item.id === id);
    setSaved(current?.active && current.currentVersionId && !current.needsUpload && !ambiguousTemplates(refreshed.templates)
      ? `${current.name} is active for Orders.` : "Template settings changed again. Check the active template.");
    back(id);
  }
  if (refreshNeeded) return busy ? <p role="status">Refreshing templates…</p> : <div className={styles.row}>
    <p role="status">The change was saved. Refresh the template list before editing.</p>
    <Button type="button" onClick={() => void run(() => refreshTemplates(refreshNeeded))}>Refresh templates</Button>
  </div>;
  const dialog = json !== undefined && <TemplateJsonDialog supplier={supplier} initial={json} close={() => setJson(undefined)}
    apply={next => {
      setJson(undefined);
      setSaved("");
      notify("");
      edit({ id: editing?.id ?? crypto.randomUUID(), template: editing?.template, definition: next.definition,
        importedName: next.name, generation: (editing?.generation ?? 0) + 1 });
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) name.current?.focus();
      });
    }} />;
  if (!editing) return <>
    {saved && <p role="status">{saved}</p>}
    {ambiguous && <p role="alert">Multiple templates are active. Choose Make active on one template to use it in Orders.</p>}
    {dialog}
    <Table ref={list} regionLabel="Supplier templates" className={styles.templates} toolbar={<div className={styles.actions}><TableActions>
      <Button type="button" onClick={() => setJson("")}>Import JSON</Button>
      <Button type="button" className={styles.primary} onClick={() => open(supplier.templates.find(item => item.needsUpload))}><Icon name="plus" size={16} />New template</Button>
    </TableActions></div>}>
      <thead><tr><th scope="col">Template</th><th scope="col">Revision</th><th scope="col">Status</th></tr></thead>
      <tbody>{visible.map(item => <tr key={item.id} onClick={() => open(item)}>
        <th scope="row"><Button type="button" data-template={item.id} className={styles.link}>{labels.get(item.id) ?? item.name}</Button></th>
        <td>{item.revision}</td>
        <td>{!item.currentVersionId ? "Not set" : item.active && !ambiguous ? "Active" :
          <Button type="button" onClick={event => {
            event.stopPropagation();
            setSaved("");
            void run(async () => {
              await port.activate(supplier.id, item);
              await refreshTemplates(item.id);
            });
          }}>Make active</Button>}</td>
      </tr>)}
      {!visible.length && <tr><td colSpan={3}>No templates yet. Choose New template to import a CSV or XLSX file.</td></tr>}</tbody>
    </Table>
  </>;
  const { template, definition, id } = editing;
  async function save(layout: Definition) {
    const entered = name.current?.value.trim();
    await port.saveVersion(supplier.id, id, {
      expectedRevision: template?.revision ?? 0, baseVersionId: template?.currentVersionId ?? null,
      ...(entered && entered !== template?.name && { name: entered }), definition: layout,
    });
    await refreshTemplates(id);
  }
  return <>
    <div className={styles.row}>
      <Button type="button" className={styles.back} aria-label="Back to templates" onClick={() => back(id)}><Icon name="chevron" /></Button>
      <h2>{template && !template.needsUpload ? "Edit template" : "New template"}</h2>
      {supplier.templates.some(item => item.active && item.id !== id) && <span>Saving makes this the only active template for Orders.</span>}
    </div>
    {dialog}
    <TemplateImport key={editing.generation ?? 0} {...{ save, run, port, definition }} nameRef={name}
      editJson={layout => setJson(templateJson(supplier, {
        name: name.current?.value.trim() || (template && !template.needsUpload ? template.name : `Template ${visible.length + 1}`),
        definition: layout,
      }))}
      initialName={editing.importedName ?? (template?.needsUpload ? `Template ${visible.length + 1}` : template?.name ?? "")} />
  </>;
}

function Assignments({ generation, id, deny, port, run }: Pick<SetupProps, "generation" | "deny" | "port"> & {
  id: string; run: (action: () => Promise<void>) => Promise<void>;
}) {
  const { navigate } = useAppSession();
  const [attempt, retry] = useState(0);
  const [assignment, setAssignment] = useState<{ shopId: string; enabled: boolean; revision: number } | null>();
  const [staged, stage] = useState<boolean>();
  const [saved, markSaved] = useState(false);
  const [error, fail] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const connection = await scheduledRequest(signal, () => requestEtsy("status", undefined, generation, signal));
      const shopId = connection.shopId;
      if (connection.state !== "active" || !shopId) return null;
      const rows = await setupAdapter(dynamicClient(generation, signal)).directory(shopId);
      const saved = rows.find(row => row.id === id)?.assignments[shopId];
      if (!saved) throw { code: "not_found" };
      return { shopId, ...saved };
    }
    load().then(result => {
      if (!signal.aborted) setAssignment(result);
    }, error => {
      if (signal.aborted) return;
      const failure = setupFailure(error);
      if (failure.denied) deny(true);
      else fail(failure.message);
    });
    return () => controller.abort();
  }, [generation, id, attempt, deny]);
  return <Panel className={styles.stack}>
    <div className={styles.panelHeading}>
      <h2>Shop assignment</h2>
      {assignment && <Button type="button" className={styles.primary} disabled={staged === undefined || staged === assignment.enabled}
        onClick={() => {
          if (staged === undefined || staged === assignment.enabled) return;
          void run(async () => {
            const result = await port.assign(id, assignment.shopId, { enabled: staged, expectedRevision: assignment.revision });
            setAssignment(result);
            stage(undefined);
            markSaved(true);
          });
        }}>Save</Button>}
    </div>
    {error ? <p role="alert">{error}</p> : assignment === undefined ? <p role="status">Checking shop connection…</p> :
      assignment ? <label><input type="checkbox" checked={staged ?? assignment.enabled} onChange={event => {
        stage(event.target.checked); markSaved(false);
      }} /> Etsy shop {assignment.shopId}</label> :
      <p>No active Etsy shop. <Link className={styles.link} href="/connections/etsy" prefetch={false}
        onNavigate={event => { event.preventDefault(); navigate("/connections/etsy"); }}>Connect Etsy shop</Link></p>}
    {saved && <p role="status">Shop assignment saved.</p>}
    {(error || assignment === null) && <Button type="button" onClick={() => {
      fail(""); setAssignment(undefined); retry(attempt + 1);
    }}>Check connection</Button>}
  </Panel>;
}
