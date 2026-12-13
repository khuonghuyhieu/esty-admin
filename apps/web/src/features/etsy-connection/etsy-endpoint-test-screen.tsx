"use client";

import { Button, Input, Panel, Select } from "@/components/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { SessionFailure } from "../app-session/errors";
import { useAppSession } from "../app-session/session-provider";
import { etsyErrorMessage, requestEtsy } from "./client";
import { isSampleLimit, isShopId, type EtsySample } from "./model";
import type { OrdersPage } from "./orders";
import styles from "./etsy-connection.module.css";

type Resource = "shop" | "order_items" | "shipping_check" | EtsySample["resource"];
type Result = { state: "passed" | "empty" | "failed" | "checked"; json: string; receiptId?: string; receipts?: string[] };

const endpointGroups = [
  { scope: "shops_r", endpoints: [
    { resource: "shop", label: "Shop info" },
    { resource: "shipping_profiles", label: "Shipping profiles" },
    { resource: "processing_profiles", label: "Processing profiles" },
  ] },
  { scope: "listings_r", endpoints: [{ resource: "listings", label: "Listings" }] },
  { scope: "transactions_r", endpoints: [
    { resource: "orders", label: "Orders" },
    { resource: "order_items", label: "Order items" },
    { resource: "shipping_check", label: "Shipping check" },
    { resource: "transactions", label: "Transactions" },
  ] },
] as const satisfies ReadonlyArray<{ scope: string; endpoints: ReadonlyArray<{ resource: Resource; label: string }> }>;

const resultLabels = { passed: "Passed", empty: "Passed · empty", failed: "Failed", checked: "Checked · see source outcomes" };

export function EtsyEndpointTestScreen() {
  const { view, revalidate } = useAppSession();
  const { me, generation } = view;
  if (view.phase !== "ready" || !generation || me?.membership.role !== "owner" || me.membership.status !== "active"
    || !me.capabilities.includes("etsy.connection.read") || !me.capabilities.includes("etsy.connection.manage")) {
    return <Panel className={styles.card}><h2>Owner access required</h2></Panel>;
  }
  return <EndpointForm key={`${generation}:${me.profile.userId}:${me.workspace.id}:${me.membership.revision}`} generation={generation} checkSession={revalidate} />;
}

function EndpointForm({ generation, checkSession }: { generation: string; checkSession: () => Promise<void> }) {
  const [resource, setResource] = useState<Resource>("listings");
  const [limit, setLimit] = useState("1");
  const receiptBound = resource === "order_items" || resource === "shipping_check";
  const [receiptId, setReceiptId] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Partial<Record<Resource, Result>>>({});
  const [connectionNotice, setConnectionNotice] = useState<string | null>(null);
  const [pageSize, setPageSize] = useState("5");
  const [scan, setScan] = useState<{ state: "loading" | "complete" | "incomplete"; orders: number; items: number; pageCount: number; message: string } | null>(null);
  const [selectedPage, setSelectedPage] = useState(0);
  const [inspectedPage, setInspectedPage] = useState<OrdersPage | null>(null);
  const pages = useRef<OrdersPage[]>([]);
  const receipts = results.orders?.receipts ?? [];
  const currentResult = (selected: Resource) => (selected === "order_items" || selected === "shipping_check") && results[selected]?.receiptId !== receiptId ? undefined : results[selected];
  const response = currentResult(resource);

  function saveResult(state: Result["state"], value: unknown, receipts?: string[], resultReceiptId = receiptId) {
    const json = JSON.stringify(value, null, 2);
    setResults(previous => ({ ...previous, [resource]: { state, json, receipts, ...(receiptBound ? { receiptId: resultReceiptId } : {}) } }));
  }
  const boundConnection = useRef<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  const observation = useRef<AbortController | null>(null);
  const requestEpoch = useRef(0);
  const hasCachedOrderData = scan !== null || receipts.length > 0 || results.order_items?.state === "passed" || results.order_items?.state === "empty" || results.shipping_check?.state === "checked";
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!hasCachedOrderData) return;
    async function checkConnection() {
      if (document.visibilityState !== "visible" || pending.current || observation.current || !boundConnection.current) return;
      const controller = new AbortController(), epoch = requestEpoch.current, binding = boundConnection.current;
      observation.current = controller;
      let conceal = false, lostAuthority = false;
      try {
        const current = await requestEtsy("status", undefined, generation, controller.signal);
        conceal = current.state !== "active" || `${current.connectionId}:${current.shopId}` !== binding;
      } catch (error) {
        conceal = true;
        lostAuthority = error instanceof SessionFailure && ["unauthenticated", "forbidden", "session_changed", "csrf_denied"].includes(error.code);
      } finally {
        if (observation.current === controller) observation.current = null;
      }
      if (controller.signal.aborted || requestEpoch.current !== epoch || pending.current) return;
      if (conceal) {
        boundConnection.current = null;
        setResults({});
        setReceiptId("");
        pages.current = [];
        setScan(null);
        setSelectedPage(0);
        setInspectedPage(null);
        setConnectionNotice("Saved Etsy details were cleared because the current shop connection could not be confirmed. Reload Orders before continuing.");
        if (lostAuthority) void checkSession();
      }
    }
    const recheck = () => { void checkConnection(); };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    const timer = window.setInterval(recheck, 30_000);
    return () => {
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
      window.clearInterval(timer);
      observation.current?.abort();
      observation.current = null;
    };
  }, [hasCachedOrderData, generation, checkSession]);

  async function loadOrders() {
    const amount = Number(pageSize);
    if (pending.current || !isSampleLimit(amount)) return;
    requestEpoch.current++;
    observation.current?.abort();
    observation.current = null;
    const controller = new AbortController(), { signal } = controller;
    pending.current = controller;
    pages.current = [];
    setSelectedPage(0);
    setInspectedPage(null);
    setConnectionNotice(null);
    setBusy(true);
    let loaded = 0, itemCount = 0, offset = "0", count: string | undefined, previous = BigInt(0);
    let binding: string | null = null;
    let maxCreated: string | null = null;
    const transactionIds = new Set<string>();
    setScan({ state: "loading", orders: 0, items: 0, pageCount: 0, message: "Loading orders…" });
    try {
      for (;;) {
        const connection = await requestEtsy("status", undefined, generation, signal);
        signal.throwIfAborted();
        const currentBinding = `${connection.connectionId}:${connection.shopId}`;
        if (connection.state !== "active" || !connection.shopId || (binding !== null && binding !== currentBinding)) {
          throw new SessionFailure(409, "connection_changed");
        }
        if (boundConnection.current !== null && boundConnection.current !== currentBinding) {
          setResults({});
          setReceiptId("");
        }
        binding = currentBinding;
        boundConnection.current = binding;
        const page: OrdersPage = await requestEtsy("orders", { expectedRevision: connection.revision, limit: amount, offset, maxCreated }, generation, signal);
        signal.throwIfAborted();
        if (page.shopId !== connection.shopId) throw new SessionFailure(409, "connection_changed");
        if ((count !== undefined && page.count !== count) || (page.results.length && BigInt(page.results[0].receipt_id) <= previous)) {
          throw new Error("Etsy pagination changed or repeated orders. The scan is incomplete; restart to read again.");
        }
        for (const order of page.results) {
          for (const item of order.transactions) {
            if (transactionIds.has(item.transaction_id)) throw new Error("Etsy repeated an item across pages. The scan is incomplete.");
            transactionIds.add(item.transaction_id);
          }
        }
        count = page.count;
        maxCreated = page.maxCreated;
        if (page.results.length) previous = BigInt(page.results[page.results.length - 1].receipt_id);
        loaded += page.results.length;
        itemCount += page.results.reduce((total, order) => total + order.transactions.length, 0);
        pages.current.push(page);
        if (pages.current.length === 1) setInspectedPage(page);
        const complete = page.nextOffset === null;
        setScan({ state: complete ? "complete" : "loading", orders: loaded, items: itemCount, pageCount: pages.current.length,
          message: complete ? "All reported pages loaded. Etsy data may have changed during the scan." : "Loading orders…" });
        if (complete) break;
        offset = page.nextOffset!;
      }
    } catch (error) {
      if (signal.aborted) return;
      let safe = false;
      const lostAccess = error instanceof SessionFailure && ["unauthenticated", "forbidden", "session_changed", "csrf_denied"].includes(error.code);
      if (!lostAccess && binding !== null) {
        try {
          const current = await requestEtsy("status", undefined, generation, signal);
          safe = current.state === "active" && `${current.connectionId}:${current.shopId}` === binding;
        } catch { /* Unconfirmed current authority conceals all cached data. */ }
      }
      if (signal.aborted) return;
      if (!safe) {
        pages.current = [];
        loaded = 0; itemCount = 0;
        setResults({}); setReceiptId(""); setSelectedPage(0);
        setInspectedPage(null);
        boundConnection.current = null;
        if (lostAccess) void checkSession();
      }
      setScan({ state: "incomplete", orders: loaded, items: itemCount, pageCount: pages.current.length,
        message: error instanceof SessionFailure ? `Incomplete. ${etsyErrorMessage(error)} Missing items, inconsistent pagination or an oversized page cannot be accepted. Try a smaller page size only after checking saved status.`
          : error instanceof Error ? error.message : "Incomplete. The scan could not be confirmed." });
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  function stopOrders() {
    pending.current?.abort();
    setScan(current => current ? { ...current, state: "incomplete", message: "Stopped. These pages are incomplete; no further pages will be requested." } : current);
  }

  function inspectPage(index: number) {
    const page = pages.current[index];
    if (!page) return;
    setSelectedPage(index);
    setInspectedPage(page);
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(limit);
    if (pending.current || (receiptBound ? !isShopId(receiptId) : resource !== "shop" && !isSampleLimit(amount))) return;
    requestEpoch.current++;
    observation.current?.abort();
    observation.current = null;
    setConnectionNotice(null);
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    setBusy(true);
    try {
      const connection = await requestEtsy("status", undefined, generation, signal);
      if (connection.state !== "active" || !connection.shopId) {
        setResults({});
        setReceiptId("");
        pages.current = []; setScan(null); setSelectedPage(0);
        setInspectedPage(null);
        boundConnection.current = null;
        saveResult("failed", { code: "no_active_shop", message: "Connect a shop in Etsy Connections." }, undefined, "");
        return;
      }
      const binding = `${connection.connectionId}:${connection.shopId}`;
      if (boundConnection.current !== null && boundConnection.current !== binding) {
        setResults({});
        setReceiptId("");
        pages.current = []; setScan(null); setSelectedPage(0);
        setInspectedPage(null);
        boundConnection.current = binding;
        if (receiptBound) {
          saveResult("failed", { code: "connection_changed", message: "The connected shop changed. Reload Orders or enter a receipt ID again." }, undefined, "");
          return;
        }
      }
      boundConnection.current = binding;
      const input = { expectedRevision: connection.revision };
      const result = resource === "shop"
        ? await requestEtsy("sync", input, generation, signal)
        : resource === "order_items"
          ? await requestEtsy("orderItems", { ...input, receiptId }, generation, signal)
          : resource === "shipping_check"
            ? await requestEtsy("shippingCheck", { ...input, receiptId }, generation, signal)
            : await requestEtsy("sample", { ...input, resource, limit: amount }, generation, signal);
      if (!signal.aborted) {
        if (resource === "shipping_check" && result.shopId !== connection.shopId) throw new SessionFailure(409, "connection_changed");
        const loaded = "resource" in result && result.resource === "orders" ? result.results.map(row => row.receipt_id) : undefined;
        if (loaded) setReceiptId(loaded[0] ?? "");
        saveResult(resource === "shipping_check" ? "checked" : "results" in result && result.results.length === 0 ? "empty" : "passed", result, loaded);
      }
    } catch (error) {
      if (signal.aborted) return;
      const failure = error instanceof SessionFailure ? error : null;
      const lostAccess = failure && ["unauthenticated", "forbidden", "session_changed", "csrf_denied"].includes(failure.code);
      if (lostAccess) {
        setResults({});
        setReceiptId("");
        pages.current = []; setScan(null); setSelectedPage(0);
        setInspectedPage(null);
        boundConnection.current = null;
        void checkSession();
      }
      saveResult("failed", { status: failure?.status, code: failure?.code, requestId: failure?.requestId, message: etsyErrorMessage(error) }, undefined, lostAccess ? "" : receiptId);
    } finally {
      pending.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  return <section className={styles.screen}>
    <div className={styles.card}>
      <h1>Test Etsy endpoints</h1>
      <form className={styles.endpointForm} onSubmit={send}>
        <div className={styles.endpointGroups}>
          {endpointGroups.map(group => <fieldset key={group.scope} disabled={busy}>
            <legend><code>{group.scope}</code></legend>
            {group.endpoints.map(endpoint => {
              const result = currentResult(endpoint.resource);
              const statusId = `etsy-read-${endpoint.resource}`;
              return <div className={styles.endpointOption} key={endpoint.resource}>
                <label>
                  <Input type="radio" name="resource" checked={resource === endpoint.resource} onChange={() => setResource(endpoint.resource)} aria-describedby={statusId} />
                  {endpoint.label}
                </label>
                <small id={statusId}>{result ? resultLabels[result.state] : "Not tested"}</small>
              </div>;
            })}
          </fieldset>)}
        </div>
        {receiptBound && <>
          {resource === "order_items" && receipts.length > 0 && <label className={styles.field}>Loaded order
            <Select name="loadedReceipt" value={receipts.includes(receiptId) ? receiptId : ""} disabled={busy} onChange={event => setReceiptId(event.target.value)}>
              <option value="">Enter a receipt ID</option>
              {receipts.map(id => <option key={id} value={id}>{id}</option>)}
            </Select>
          </label>}
          <label className={styles.field}>Receipt ID
            <Input name="receiptId" type="text" inputMode="numeric" autoComplete="off" spellCheck={false} required pattern="[1-9][0-9]{0,18}" value={receiptId} disabled={busy} onChange={event => setReceiptId(event.target.value)} aria-describedby="etsy-receipt-help" />
          </label>
          <p id="etsy-receipt-help" className={styles.help}>{resource === "shipping_check"
            ? "Paste a receipt ID. Compares getShopReceipt with one five-receipt getShopReceipts page in the same creation second. No scan or automatic retry."
            : "Choose a loaded order or paste its receipt ID. Returns every item, or an error if the complete response cannot be confirmed."}</p>
        </>}
        {resource !== "shop" && !receiptBound && <label className={styles.field}>Limit
          <Input type="number" min="1" max="5" required value={limit} disabled={busy} onChange={event => setLimit(event.target.value)} />
        </label>}
        <Button className={styles.primary} disabled={busy || (receiptBound && !isShopId(receiptId))} type="submit">{resource === "shipping_check" ? "Shipping check" : "Send"}</Button>
      </form>
      <p className={styles.help}>Uses the shop connected to this workspace.</p>
    </div>
    <Panel className={styles.card} aria-labelledby="etsy-all-orders">
      <h2 id="etsy-all-orders">Orders with items</h2>
      <p className={styles.help}>Loads all receipt pages in ascending order with every supplied item. A fixed creation cutoff is not a consistent snapshot: Etsy orders can change during the scan. Results stay only on this page.</p>
      <label className={styles.field}>Orders per page
        <Input type="number" min="1" max="5" value={pageSize} disabled={busy} onChange={event => setPageSize(event.target.value)} />
      </label>
      <div className={styles.actions}>
        <Button className={styles.primary} type="button" disabled={busy || !isSampleLimit(Number(pageSize))} onClick={() => void loadOrders()}>Load all orders with items</Button>
        {scan?.state === "loading" && <Button type="button" onClick={stopOrders}>Stop</Button>}
      </div>
      {scan && <>
        <p role="status">{scan.state === "incomplete" ? "Incomplete" : scan.state === "complete" ? "Loaded" : "Loading"}: {scan.orders} orders, {scan.items} items, {scan.pageCount} pages.</p>
        <p className={styles.help}>{scan.message}</p>
        {inspectedPage && <>
          <div className={styles.actions} aria-label="Loaded order pages">
            <Button type="button" disabled={selectedPage === 0} onClick={() => inspectPage(selectedPage - 1)}>Previous page</Button>
            <span>Page {selectedPage + 1} of {scan.pageCount}</span>
            <Button type="button" disabled={selectedPage + 1 >= scan.pageCount} onClick={() => inspectPage(selectedPage + 1)}>Next page</Button>
          </div>
          <pre className={styles.endpointResponse} aria-label="Orders page JSON">{JSON.stringify(inspectedPage, null, 2)}</pre>
        </>}
      </>}
    </Panel>
    <Panel className={styles.card} aria-labelledby="etsy-response" aria-busy={busy}>
      <h2 id="etsy-response">JSON response</h2>
      {resource === "shipping_check" && <p className={styles.help}>Presence only: populated, null, blank, missing or invalid; never shipping values. Each source is separate. Not found means the receipt was not returned, not that its fields are missing. For the list, this applies only to the creation-second window. Window incomplete means the five-receipt bound prevented a conclusive comparison; no further pages are fetched. Not attempted includes the reason. These sequential reads are not a consistent snapshot or proof of address-access eligibility.</p>}
      <p className={styles.help} role="status">{busy ? "Sending…" : connectionNotice ?? (response ? resultLabels[response.state] : "Send a request to see its response.")}</p>
      {!busy && response && <pre className={styles.endpointResponse}>{response.json}</pre>}
    </Panel>
  </section>;
}
