"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "../application-preview/icon";
import { Modal } from "./shared";
import { Button, Table, TableActions } from "@/components/ui";
import { useAppSession } from "../app-session/session-provider";
import { dynamicClient } from "./dynamic-client";
import { setupAdapter, setupFailure } from "./supplier-setup-adapter";
import { SupplierSetup } from "./supplier-setup-screen";
import { ambiguousTemplates, type SetupPort, type Supplier } from "./supplier-setup";
import styles from "./supplier-setup.module.css";

function templateStatus({ templates }: Supplier) {
  if (ambiguousTemplates(templates)) return "Choose an active template";
  const visible = templates.filter(item => !item.needsUpload);
  if (visible.length > 1) {
    const active = visible.filter(item => item.active && item.currentVersionId);
    return active.length ? `${visible.length} templates · ${active[0].name} active` : `${visible.length} templates · None active`;
  }
  const template = visible[0];
  if (!template) return "Not set";
  if (!template.active) return "Inactive";
  return template.currentVersionId ? "Saved" : "Not set";
}

export function SuppliersScreen() {
  const { view, revalidate } = useAppSession();
  const [attempt, reload] = useState(0);
  const [denied, deny] = useState(false);
  if (view.phase !== "ready" || !view.me || !view.generation) return null;
  if (view.me.membership.role !== "owner") return <p>Only an Owner can view supplier settings.</p>;
  if (denied) return <section aria-label="Supplier setup" className={styles.setup}>
    <p role="alert">Access changed. Check your session to continue.</p>
    <Button type="button" onClick={() => void revalidate().then(() => deny(false))}>Check session</Button>
  </section>;
  const { generation, me } = view;
  return <Workspace key={`${generation}:${me.workspace.id}:${me.profile.userId}:${attempt}`} generation={generation}
    deny={deny} refresh={() => reload(attempt + 1)} />;
}

function Workspace({ generation, deny, refresh }: { generation: string; deny: (value: boolean) => void; refresh: () => void }) {
  const [directory, setDirectory] = useState<Supplier[]>([]);
  const [port, setPort] = useState<SetupPort>();
  const [selected, select] = useState<string | null>(null);
  const [failed, fail] = useState(false);
  const [inactive, showInactive] = useState(false);
  const [removing, remove] = useState<Supplier>();
  const [busy, setBusy] = useState(false);
  const [message, notify] = useState("");
  const [error, setError] = useState("");
  const filter = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    const client = setupAdapter(dynamicClient(generation, controller.signal));
    client.directory().then(rows => {
      if (!controller.signal.aborted) { setDirectory(rows); setPort(client); }
    }, error => {
      if (controller.signal.aborted) return;
      if (setupFailure(error).denied) deny(true);
      else fail(true);
    });
    return () => controller.abort();
  }, [generation, deny]);
  if (failed) return <div className={styles.row}>
    <p role="alert">The supplier list is unavailable.</p><Button type="button" onClick={refresh}>Reload settings</Button>
  </div>;
  if (!port) return <p role="status">Loading suppliers…</p>;
  if (selected !== null) return <SupplierSetup {...{ generation, directory, port, deny, refresh }}
    supplier={directory.find(row => row.id === selected)} close={() => select(null)} update={saved => {
      setDirectory(selected ? directory.map(row => row.id === saved.id ? saved : row) : [...directory, saved]);
      select(saved.id);
    }} />;
  const visible = directory.filter(row => row.active !== inactive);
  async function changeStatus(row: Supplier, client: SetupPort) {
    if (busy) return;
    remove(undefined);
    setBusy(true);
    setError("");
    notify("");
    try {
      const saved = await client.supplier(row.id, { name: row.name, code: row.code, active: !row.active, expectedRevision: row.revision });
      if (saved.name !== row.name || saved.code !== row.code) throw new Error("Supplier identity changed");
      setDirectory(directory.map(item => item.id === row.id ? { ...item, active: saved.active, revision: saved.revision } : item));
      notify(saved.active ? `${saved.name} restored.` : `${saved.name} removed. Restore it from Inactive.`);
    } catch (error) {
      const failure = setupFailure(error);
      if (failure.denied) deny(true);
      else setError(failure.message);
    } finally {
      setBusy(false);
      requestAnimationFrame(() => filter.current?.focus());
    }
  }
  return <>
    <Table regionLabel="Workspace suppliers" className={styles.directory} toolbar={<div className={`${styles.actions} ${styles.directoryToolbar}`}>
      <Button ref={filter} type="button" disabled={busy} onClick={() => {
        showInactive(!inactive); notify(""); setError("");
      }}>{inactive ? "Active suppliers" : "Inactive"}</Button>
      <TableActions>
        <Button type="button" disabled={busy} onClick={refresh}><Icon name="cycle" size={16} />Reload settings</Button>
        <Button type="button" disabled={busy} className={styles.primary} onClick={() => { showInactive(false); notify(""); setError(""); select(""); }}>
          <Icon name="plus" size={16} />Add supplier
        </Button>
      </TableActions>
    </div>} filters={error ? <p role="alert">{error}</p> : message && <p role="status">{message}</p>}>
      <thead><tr><th scope="col">Supplier</th><th scope="col">Status</th><th scope="col">Template</th><th scope="col">Actions</th></tr></thead>
      <tbody>{visible.map(row => <tr key={row.id}>
        <th scope="row">{row.active ? <Button type="button" disabled={busy} className={styles.link} onClick={() => {
          notify(""); setError(""); select(row.id);
        }}>{row.name}</Button> : row.name}
          <span className={styles.code}>{row.code}</span>
        </th>
        <td>{row.active ? "Active" : "Inactive"}</td>
        <td>{templateStatus(row)}</td>
        <td>{row.active
          ? <Button type="button" disabled={busy} aria-haspopup="dialog" aria-label={`Delete ${row.name}`} onClick={() => remove(row)}><Icon name="trash" size={16} /></Button>
          : <Button type="button" disabled={busy} aria-label={`Restore ${row.name}`} onClick={() => void changeStatus(row, port)}>Restore</Button>}</td>
      </tr>)}
      {!visible.length && <tr><td colSpan={4}>{inactive ? "No inactive suppliers." : "No suppliers yet. Add a supplier to upload a template."}</td></tr>}
      </tbody>
    </Table>
    {removing && <Modal open title="Remove supplier?" onClose={() => remove(undefined)}>
      <p>Remove {removing.name} from Orders? Templates and export history are kept. You can restore this supplier from Inactive.</p>
      <div className={styles.actions}>
        <Button type="button" onClick={() => remove(undefined)}>Cancel</Button>
        <Button type="button" className={styles.primary} onClick={() => void changeStatus(removing, port)}>Remove supplier</Button>
      </div>
    </Modal>}
  </>;
}
