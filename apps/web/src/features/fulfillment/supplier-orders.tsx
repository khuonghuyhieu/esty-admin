"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Input } from "@/components/ui";
import { requestEtsy } from "../etsy-connection/client";
import { dynamicClient, fulfillmentClient, type DynamicClient } from "./client";
import { loadOrderDirectory, type OrderDirectory } from "./order-directory";
import { OrderRoutingPanel } from "./order-routing-panel";
import { useOrderHistory } from "./order-history";
import type { Configuration, ItemPage } from "./model";
import { Notice, useUnsavedWarning } from "./shared";
import styles from "./fulfillment.module.css";

type Scope = { generation: string; shopId: string; connectionRevision: number; client: DynamicClient; signal: AbortSignal };
type Snapshot = OrderDirectory & { bpConfig?: Configuration };

export function ExportMethod({ supplier, disabled, onSwitch }: { supplier: boolean; disabled: boolean; onSwitch: () => void }) {
  return <fieldset className={styles.sourceChoices} disabled={disabled}><legend>Export type</legend>
    <label><Input type="radio" name="export-type" checked={!supplier} onChange={onSwitch} />BurgerPrints CSV</label>
    <label><Input type="radio" name="export-type" checked={supplier} onChange={onSwitch} />Supplier files</label>
  </fieldset>;
}

function SavedOrders({ client, shopId, generation, legacyEmpty }: Scope & { legacyEmpty?: boolean }) {
  const history = useOrderHistory(client, shopId, generation, true);
  return history.history(undefined, legacyEmpty);
}

function Editor({ scope, onBack, onLegacy }: { scope: Scope; onBack: () => void; onLegacy: () => void }) {
  const { client, generation, shopId, connectionRevision, signal } = scope;
  const [source, setSource] = useState<"api" | "file">("api");
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [page, setPage] = useState<ItemPage>();
  const [message, setMessage] = useState("");
  const [stale, setStale] = useState(false);
  const [loading, setLoading] = useState(false);
  const [locked, setLocked] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [revision, setRevision] = useState(0);
  useUnsavedWarning(dirty);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const lifetime = AbortSignal.any([signal, controller.signal]);
    const current = dynamicClient(generation, lifetime);
    async function load() {
      if (revision) {
        const connection = await requestEtsy("status", undefined, generation, lifetime);
        if (connection.state !== "active" || connection.shopId !== shopId || connection.revision !== connectionRevision) throw new Error("Connection changed");
      }
      const directory = await loadOrderDirectory(current, shopId);
      const bpConfig = directory.needsBp ? await fulfillmentClient(generation, lifetime).configuration() : undefined;
      if (bpConfig && (bpConfig.connectionRevision !== connectionRevision || !bpConfig.enabled || bpConfig.shopId !== shopId)) throw new Error("Assignment changed");
      if (!lifetime.aborted) { setSnapshot({ ...directory, bpConfig }); setStale(false); setMessage(""); setLoading(false); }
    }
    void load().catch(() => {
      if (!lifetime.aborted) { setStale(true); setMessage("Supplier settings or the connected shop changed. Refresh settings or return to exports."); setLoading(false); }
    });
    return () => controller.abort();
  }, [generation, shopId, signal, connectionRevision, revision]);
  useEffect(() => () => request.current?.abort(), []);

  async function loadItems() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const lifetime = AbortSignal.any([signal, controller.signal]);
    setLoading(true);
    try {
      const next = await fulfillmentClient(generation, lifetime).items(shopId, connectionRevision, page?.nextCursor ?? undefined, page?.maxCreated);
      if (!lifetime.aborted) {
        setPage(next);
        setMessage("");
      }
    } catch {
      if (!lifetime.aborted) setMessage("Items unavailable. Check the connected shop and try again.");
    } finally {
      if (!lifetime.aborted) setLoading(false);
      request.current = null;
    }
  }
  function leave() { return !dirty || window.confirm("Discard the current selection and corrections?"); }
  return <div className={styles.root}>
    <div className={styles.intro}>
      <Button disabled={loading || locked} onClick={() => { if (leave()) onBack(); }}>Back to exports</Button>
      <Button disabled={loading || locked} onClick={() => { setLoading(true); setRevision(value => value + 1); }}>Refresh supplier settings</Button>
    </div>
    <p>Connected Etsy shop {shopId}</p>
    <Notice message={message} busy={loading || (!snapshot && !message)} />
    {!snapshot && <ExportMethod supplier disabled={loading} onSwitch={onLegacy} />}
    {snapshot && <>
      <OrderRoutingPanel generation={generation} runId="orders" shopId={shopId} connectionRevision={connectionRevision}
        controls={<>
          <ExportMethod supplier disabled={dirty || locked || loading} onSwitch={onLegacy} />
          <fieldset className={styles.sourceChoices} disabled={locked || loading || stale}><legend>Item source</legend>
            {(["api", "file"] as const).map(value => <label key={value}><Input type="radio" name="supplier-source" checked={source === value}
              onChange={() => { if (leave()) { setSource(value); setPage(undefined); setDirty(false); setMessage(""); } }} />{value === "api" ? "Load from Etsy" : "Import Etsy file"}</label>)}
          </fieldset>
        </>}
        directory={snapshot.directory} versions={snapshot.versions} bpConfig={snapshot.bpConfig} client={client}
        onLocked={setLocked} onDirty={setDirty} refreshing={loading} unavailable={stale}
        {...(source === "file" ? { source } : { source, items: page?.items ?? [], pagination: (!page || page.nextCursor) &&
          <Button disabled={loading || locked} onClick={loadItems}>{page ? "Next page of items" : "Load items"}</Button> })} />
    </>}
    {!snapshot && message && <SavedOrders {...scope} />}
  </div>;
}

type OrdersProps = { generation: string } & (
  { onBack: () => void; onLegacy: () => void; legacyEmpty?: never } |
  { onBack?: never; onLegacy?: never; legacyEmpty?: boolean }
);

export function SupplierOrders({ generation, onBack, onLegacy, legacyEmpty }: OrdersProps) {
  const [scope, setScope] = useState<Scope>();
  const editing = !!onBack;
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void requestEtsy("status", undefined, generation, signal).then(connection => {
      if (signal.aborted) return;
      if (!connection.shopId || (editing && connection.state !== "active")) {
        setError("Connect an Etsy shop to prepare supplier files.");
        return;
      }
      setScope({ generation, shopId: connection.shopId, connectionRevision: connection.revision, client: dynamicClient(generation, signal), signal });
    }).catch(() => { if (!signal.aborted) setError("Unable to verify the connected shop. Check your session."); });
    return () => controller.abort();
  }, [generation, editing]);
  if (!scope) return <>{onBack && <><Button onClick={onBack}>Back to exports</Button><ExportMethod supplier disabled={false} onSwitch={onLegacy} /></>}<Notice message={error} busy={!error} /></>;
  return onBack ? <Editor scope={scope} onBack={onBack} onLegacy={onLegacy} /> : <SavedOrders {...scope} legacyEmpty={legacyEmpty} />;
}
