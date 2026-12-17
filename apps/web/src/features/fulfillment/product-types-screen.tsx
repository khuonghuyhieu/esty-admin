"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Input, Table, TableActions } from "@/components/ui";
import { useAppSession } from "../app-session/session-provider";
import { dynamicClient, DynamicFailure } from "./dynamic-client";
import { keyError, productAccessLost, readProductTypes, type ProductType } from "./product-types";
import { Modal, useUnsavedWarning } from "./shared";
import styles from "./fulfillment.module.css";

export function ProductTypesScreen() {
  const { view, revalidate } = useAppSession();
  const [attempt, reload] = useState(0);
  const [denied, deny] = useState(false);
  if (view.phase !== "ready" || !view.me || !view.generation) return null;
  if (view.me.membership.role !== "owner") return <p>Only an Owner can view product types.</p>;
  if (denied) return <><p role="alert">Access changed. Check your session to continue.</p>
    <Button type="button" onClick={() => void revalidate().then(() => deny(false))}>Check session</Button></>;
  return <Workspace key={`${view.generation}:${view.me.workspace.id}:${view.me.profile.userId}:${attempt}`}
    generation={view.generation} deny={deny} reload={() => reload(attempt + 1)} />;
}

function Workspace({ generation, deny, reload }: { generation: string; deny: (value: boolean) => void; reload: () => void }) {
  const [rows, setRows] = useState<ProductType[]>();
  const [draft, edit] = useState<ProductType>();
  const [error, fail] = useState("");
  const [reconcile, requireReload] = useState(false);
  const [saving, setSaving] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const lifetime = useRef<AbortSignal | null>(null);
  useUnsavedWarning(!!draft);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    lifetime.current = signal;
    void readProductTypes(dynamicClient(generation, signal).productTypes, signal).then(result => {
      if (!signal.aborted) setRows(result);
    }).catch(error => {
      if (signal.aborted) return;
      if (productAccessLost(error)) deny(true);
      else fail("Could not load product types.");
    });
    return () => controller.abort();
  }, [generation, deny]);

  async function save() {
    const signal = lifetime.current;
    if (!draft || !rows || !signal || saving || reconcile) return;
    const reason = keyError(draft.key, draft.id, rows);
    if (reason) { fail(reason); return; }
    setSaving(true);
    fail("");
    try {
      const saved = await dynamicClient(generation, signal).putProductType(draft.id, {
        expectedRevision: draft.revision, key: draft.key.trim(), enabled: draft.enabled,
      });
      if (signal.aborted) return;
      setRows(draft.revision ? rows.map(row => row.id === saved.id ? saved : row) : [...rows, saved]);
      edit(undefined);
    } catch (error) {
      if (signal.aborted) return;
      if (productAccessLost(error)) { deny(true); return; }
      if (error instanceof DynamicFailure && error.code === "invalid_request") fail("Check the key and try again.");
      else {
        requireReload(true);
        fail(error instanceof DynamicFailure && error.code === "revision_conflict"
          ? "This key is already in use or the record changed. Reload before editing."
          : "Save could not be confirmed. Reload to check the saved key before editing.");
      }
    } finally { if (!signal.aborted) setSaving(false); }
  }
  function cancel() {
    if (saving) return;
    if (reconcile) reload();
    else { edit(undefined); fail(""); }
  }
  if (!rows) return error ? <><p role="alert">{error}</p><Button type="button" onClick={reload}>Retry</Button></>
    : <p role="status">Loading product types…</p>;
  return <div className={styles.root}>
    <Table regionLabel="Product types" toolbar={<TableActions>
      <Button type="button" className={styles.primary} onClick={event => {
        trigger.current = event.currentTarget;
        edit({ id: crypto.randomUUID(), key: "", enabled: true, revision: 0 });
      }}>Add product type</Button>
    </TableActions>}>
      <thead><tr><th scope="col">Key</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
      <tbody>{rows.length ? rows.map(row => <tr key={row.id}>
        <th scope="row" className={styles.notice}>{row.key}</th>
        <td><span className={styles.badge}>{row.enabled ? "Enabled" : "Disabled"}</span></td>
        <td><Button type="button" aria-label={`Edit ${row.key}`} onClick={event => {
          trigger.current = event.currentTarget;
          edit(row);
        }}>Edit</Button></td>
      </tr>) : <tr><td colSpan={3}>No product types saved. Orders includes all products.</td></tr>}</tbody>
    </Table>
    {draft && <Modal open compact title={draft.revision ? "Edit product type" : "Add product type"} onClose={cancel} returnFocus={trigger}>
      <form onSubmit={event => { event.preventDefault(); void save(); }}>
        <label className={styles.field}>Product key<Input name="key" autoComplete="off" disabled={saving || reconcile}
          value={draft.key} aria-invalid={!!error} aria-describedby={error ? "product-key-error" : undefined}
          onChange={event => { fail(""); edit({ ...draft, key: event.target.value }); }} /></label>
        {error && <p id="product-key-error" role="alert">{error}</p>}
        <label className={styles.check}><Input type="checkbox" role="switch" checked={draft.enabled} disabled={saving || reconcile}
          onChange={event => edit({ ...draft, enabled: event.target.checked })} />Enabled</label>
        <div className={styles.actions}>
          <Button type="submit" className={styles.primary} disabled={saving || reconcile}>{saving ? "Saving…" : "Save"}</Button>
          <Button type="button" disabled={saving} onClick={cancel}>{reconcile ? "Reload product types" : "Cancel"}</Button>
        </div>
      </form>
    </Modal>}
  </div>;
}
