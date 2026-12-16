"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { Button, Input, Select } from "@/components/ui";
import { OrderBack } from "./order-back";
import { requestEtsy } from "../etsy-connection/client";
import { scheduledRequest } from "./request-budget";
import { dynamicClient, fulfillmentClient, FulfillmentFailure, failureMessage, type DynamicClient } from "./client";
import { fulfillmentId } from "./contract";
import { loadOrderDirectory, OrderSettingsChanged, settingsFailure, type OrderDirectory } from "./order-directory";
import { OrderRoutingPanel } from "./order-routing-panel";
import { useOrderHistory, type SavedHistory } from "./order-history";
import type { ItemPage } from "./model";
import { Notice, useUnsavedWarning } from "./shared";
import styles from "./fulfillment.module.css";
import layout from "./order-routing.module.css";

type Scope = { generation: string; shopId: string; connectionRevision: number; client: DynamicClient; signal: AbortSignal };

const OrderRecovery = dynamic(() => import("./order-recovery"));
function recoveryReference(generation: string) {
  const reference = sessionStorage.getItem(`bp-draft:${generation}`);
  if (!reference) return;
  const [id, key, revision, extra] = reference.split(":");
  if (fulfillmentId(id) && (key === undefined || (fulfillmentId(key) && /^[1-9]\d*$/.test(revision) && extra === undefined))) return reference;
}

type RenderHistory = (history?: SavedHistory, error?: string) => ReactNode;

function SavedOrders({ client, shopId, generation, render }: Scope & { render?: RenderHistory }) {
  const history = useOrderHistory(client, shopId, generation, !!render);
  return render ? render(history) : history.history();
}

function Editor({ scope, onBack, resume, reconnect, notice }: {
  scope: Scope; onBack: () => void; resume: ReactNode; reconnect: () => void; notice: string;
}) {
  const { client, generation, shopId, connectionRevision, signal } = scope;
  const [source, setSource] = useState<"api" | "file">("api");
  const [selectedShop, setSelectedShop] = useState(shopId);
  const [pending, setPending] = useState(false);
  const [snapshot, setSnapshot] = useState<OrderDirectory>();
  const [page, setPage] = useState<ItemPage>();
  const [message, setMessage] = useState(notice);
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
        const connection = await scheduledRequest(lifetime, () => requestEtsy("status", undefined, generation, lifetime));
        if (connection.state !== "active" || connection.shopId !== shopId || connection.revision !== connectionRevision) throw new OrderSettingsChanged("Connection changed");
      }
      const directory = await loadOrderDirectory(current, shopId);
      if (!lifetime.aborted) { setSnapshot(directory); setStale(false); setMessage(revision ? "" : notice); setLoading(false); }
    }
    void load().catch(error => {
      if (lifetime.aborted) return;
      controller.abort();
      setStale(true);
      setMessage(settingsFailure(error));
      setLoading(false);
    });
    return () => controller.abort();
  }, [generation, shopId, signal, connectionRevision, revision, notice]);
  useEffect(() => () => request.current?.abort(), []);

  async function loadItems(nextPage: boolean) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const lifetime = AbortSignal.any([signal, controller.signal]);
    setLoading(true);
    try {
      const next = await fulfillmentClient(generation, lifetime).items(shopId, connectionRevision,
        nextPage ? page?.nextCursor ?? undefined : undefined, nextPage ? page?.maxCreated : undefined);
      if (!lifetime.aborted) {
        setPage(next);
        setMessage("");
      }
    } catch (error) {
      if (lifetime.aborted) return;
      if (error instanceof FulfillmentFailure && error.code === "connection_changed") reconnect();
      else setMessage(failureMessage(error));
    } finally {
      if (!lifetime.aborted) setLoading(false);
      request.current = null;
    }
  }
  function leave() { return !dirty || window.confirm("Discard the current selection and corrections?"); }
  const controls = <div className={layout.source}>
    <label className={styles.field}>Shop
      <Select value={selectedShop} disabled={locked || pending || loading || stale} onChange={event => {
        if (!leave()) return;
        setSelectedShop(event.target.value);
        setPage(undefined);
        setDirty(false);
        setMessage("");
      }}>
        <option value="">Choose a shop</option>
        <option value={shopId}>Etsy shop {shopId}</option>
      </Select>
    </label>
    <fieldset className={styles.sourceChoices} disabled={!selectedShop || locked || pending || loading || stale}><legend>Item source</legend>
      {(["api", "file"] as const).map(value => <label key={value}><Input type="radio" name="supplier-source" checked={source === value}
        onChange={() => { if (leave()) { setSource(value); setPage(undefined); setDirty(false); setMessage(""); } }} />{value === "api" ? "Load from Etsy" : "Import Etsy file"}</label>)}
    </fieldset>
  </div>;
  return <div className={styles.root}>
    <div className={layout.navigation}>
      <OrderBack disabled={loading || locked} onBack={() => { if (leave()) onBack(); }} />
      <h2>Create export</h2>
      <Button disabled={loading || locked} onClick={() => { setLoading(true); setRevision(value => value + 1); }}>Refresh supplier settings</Button>
    </div>
    <Notice message={message} busy={loading || (!snapshot && !stale)} />
    {!snapshot && stale && resume}
    {snapshot && !selectedShop && controls}
    {snapshot && selectedShop && <>
      <OrderRoutingPanel generation={generation} runId="orders" shopId={shopId} connectionRevision={connectionRevision}
        onPending={setPending} controls={<>{!dirty && !locked && !loading && resume}{controls}</>}
        directory={snapshot.directory} versions={snapshot.versions} client={client}
        onLocked={setLocked} onDirty={setDirty} refreshing={loading} unavailable={stale}
        {...(source === "file" ? { source } : { source, items: page?.items ?? [], pagination:
          <div className={styles.actions}>
            <Button disabled={loading || locked || stale} onClick={() => loadItems(false)}>Load items</Button>
            {page?.nextCursor && <Button disabled={loading || locked || stale} onClick={() => loadItems(true)}>Next page of items</Button>}
          </div> })} />
    </>}
    {!snapshot && stale && <SavedOrders {...scope} />}
  </div>;
}

type OrdersProps = { generation: string } & (
  { onBack: () => void; renderHistory?: never } |
  { onBack?: never; renderHistory: RenderHistory }
);

export function SupplierOrders({ generation, onBack, renderHistory }: OrdersProps) {
  const [reference, setReference] = useState<string>();
  const [recovery, setRecovery] = useState<string>();
  const [scope, setScope] = useState<Scope>();
  const [connectionCheck, setConnectionCheck] = useState(0);
  const editing = !!onBack;
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void scheduledRequest(signal, () => requestEtsy("status", undefined, generation, signal)).then(connection => {
      if (signal.aborted) return;
      if (editing) setReference(recoveryReference(generation));
      if (!connection.shopId || (editing && connection.state !== "active")) {
        setError("Connect an Etsy shop to prepare supplier files.");
        return;
      }
      setScope({ generation, shopId: connection.shopId, connectionRevision: connection.revision, client: dynamicClient(generation, signal), signal });
    }).catch(() => { if (!signal.aborted) setError("Unable to verify the connected shop. Check your session."); });
    return () => controller.abort();
  }, [generation, editing, connectionCheck]);
  if (onBack && recovery) return <OrderRecovery generation={generation} reference={recovery} onBack={onBack} />;
  const resume = reference && <Button onClick={() => setRecovery(reference)}>Resume saved Etsy draft</Button>;
  if (!scope) return renderHistory ? renderHistory(undefined, error) :
    <><div className={layout.navigation}><OrderBack onBack={onBack!} /><h2>Create export</h2></div>{error && resume}<Notice message={error} busy={!error} /></>;
  return onBack ? <Editor scope={scope} onBack={onBack} resume={resume}
    notice={connectionCheck ? failureMessage(new FulfillmentFailure("connection_changed")) : ""}
    reconnect={() => { setScope(undefined); setConnectionCheck(value => value + 1); }} /> :
    <SavedOrders {...scope} render={renderHistory} />;
}
