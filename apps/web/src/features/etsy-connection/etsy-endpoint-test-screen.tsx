"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { SessionFailure } from "../app-session/errors";
import { useAppSession } from "../app-session/session-provider";
import { etsyErrorMessage, requestEtsy } from "./client";
import { isSampleLimit, type EtsySample } from "./model";
import styles from "./etsy-connection.module.css";

type Resource = "shop" | EtsySample["resource"];
type Result = { state: "passed" | "empty" | "failed"; json: string };

const endpointGroups = [
  { scope: "shops_r", endpoints: [
    { resource: "shop", label: "Shop info" },
    { resource: "shipping_profiles", label: "Shipping profiles" },
    { resource: "processing_profiles", label: "Processing profiles" },
  ] },
  { scope: "listings_r", endpoints: [{ resource: "listings", label: "Listings" }] },
  { scope: "transactions_r", endpoints: [
    { resource: "orders", label: "Orders" },
    { resource: "transactions", label: "Transactions" },
  ] },
] as const satisfies ReadonlyArray<{ scope: string; endpoints: ReadonlyArray<{ resource: Resource; label: string }> }>;

const resultLabels = { passed: "Passed", empty: "Passed · empty", failed: "Failed" };

export function EtsyEndpointTestScreen() {
  const { view, revalidate } = useAppSession();
  const { me, generation } = view;
  if (view.phase !== "ready" || !generation || me?.membership.role !== "owner" || me.membership.status !== "active"
    || !me.capabilities.includes("etsy.connection.read") || !me.capabilities.includes("etsy.connection.manage")) {
    return <section className={styles.card}><h2>Owner access required</h2></section>;
  }
  return <EndpointForm key={`${generation}:${me.profile.userId}:${me.workspace.id}:${me.membership.revision}`} generation={generation} checkSession={revalidate} />;
}

function EndpointForm({ generation, checkSession }: { generation: string; checkSession: () => Promise<void> }) {
  const [resource, setResource] = useState<Resource>("listings");
  const [limit, setLimit] = useState("1");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Partial<Record<Resource, Result>>>({});
  const response = results[resource];

  function saveResult(state: Result["state"], value: unknown) {
    const json = JSON.stringify(value, null, 2);
    setResults(previous => ({ ...previous, [resource]: { state, json } }));
  }
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(limit);
    if (pending.current || (resource !== "shop" && !isSampleLimit(amount))) return;
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    setBusy(true);
    try {
      const connection = await requestEtsy("status", undefined, generation, signal);
      if (connection.state !== "active" || !connection.shopId) {
        saveResult("failed", { code: "no_active_shop", message: "Connect a shop in Etsy Connections." });
        return;
      }
      const input = { expectedRevision: connection.revision };
      const result = resource === "shop"
        ? await requestEtsy("sync", input, generation, signal)
        : await requestEtsy("sample", { ...input, resource, limit: amount }, generation, signal);
      if (!signal.aborted) saveResult("results" in result && result.results.length === 0 ? "empty" : "passed", result);
    } catch (error) {
      if (signal.aborted) return;
      const failure = error instanceof SessionFailure ? error : null;
      saveResult("failed", { status: failure?.status, code: failure?.code, requestId: failure?.requestId, message: etsyErrorMessage(error) });
      if (failure && ["unauthenticated", "forbidden", "session_changed", "csrf_denied"].includes(failure.code)) void checkSession();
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
              const result = results[endpoint.resource];
              const statusId = `etsy-read-${endpoint.resource}`;
              return <div className={styles.endpointOption} key={endpoint.resource}>
                <label>
                  <input type="radio" name="resource" checked={resource === endpoint.resource} onChange={() => setResource(endpoint.resource)} aria-describedby={statusId} />
                  {endpoint.label}
                </label>
                <small id={statusId}>{result ? resultLabels[result.state] : "Not tested"}</small>
              </div>;
            })}
          </fieldset>)}
        </div>
        {resource !== "shop" && <label className={styles.field}>Limit
          <input type="number" min="1" max="5" required value={limit} disabled={busy} onChange={event => setLimit(event.target.value)} />
        </label>}
        <button className={styles.primary} disabled={busy} type="submit">Send</button>
      </form>
      <p className={styles.help}>Uses the shop connected to this workspace.</p>
    </div>
    <section className={styles.card} aria-labelledby="etsy-response" aria-busy={busy}>
      <h2 id="etsy-response">JSON response</h2>
      <p className={styles.help} role="status">{busy ? "Sending…" : response ? resultLabels[response.state] : "Send a request to see its response."}</p>
      {!busy && response && <pre className={styles.endpointResponse}>{response.json}</pre>}
    </section>
  </section>;
}
