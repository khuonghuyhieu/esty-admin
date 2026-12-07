"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { SessionFailure } from "../app-session/errors";
import { useAppSession } from "../app-session/session-provider";
import { etsyErrorMessage, requestEtsy } from "./client";
import { isSampleLimit, isSampleResource } from "./model";
import styles from "./etsy-connection.module.css";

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
  const [resource, setResource] = useState<"shop" | "listings" | "orders">("listings");
  const [limit, setLimit] = useState("1");
  const [busy, setBusy] = useState(false);
  const [response, setResponse] = useState("");
  const [failed, setFailed] = useState(false);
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
    setFailed(false);
    setResponse("");
    try {
      const connection = await requestEtsy("status", undefined, generation, signal);
      if (connection.state !== "active" || !connection.shopId) {
        setFailed(true);
        setResponse(JSON.stringify({ code: "no_active_shop", message: "Connect a shop in Etsy Connections." }, null, 2));
        return;
      }
      const input = { expectedRevision: connection.revision };
      const result = resource === "shop"
        ? await requestEtsy("sync", input, generation, signal)
        : await requestEtsy("sample", { ...input, resource, limit: amount }, generation, signal);
      if (!signal.aborted) setResponse(JSON.stringify(result, null, 2));
    } catch (error) {
      if (signal.aborted) return;
      setFailed(true);
      const failure = error instanceof SessionFailure ? error : null;
      setResponse(JSON.stringify({ status: failure?.status, code: failure?.code, requestId: failure?.requestId, message: etsyErrorMessage(error) }, null, 2));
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
        <label className={styles.field}>Resource
          <select disabled={busy} value={resource} onChange={event => {
            const value = event.target.value;
            if (value === "shop" || isSampleResource(value)) setResource(value);
            setResponse("");
          }}>
            <option value="shop">Shop info</option>
            <option value="listings">Listings</option>
            <option value="orders">Orders</option>
          </select>
        </label>
        {resource !== "shop" && <label className={styles.field}>Limit
          <input type="number" min="1" max="5" required value={limit} disabled={busy} onChange={event => setLimit(event.target.value)} />
        </label>}
        <button className={styles.primary} disabled={busy} type="submit">Send</button>
      </form>
      <p className={styles.help}>Uses the shop connected to this workspace.</p>
    </div>
    <section className={styles.card} aria-labelledby="etsy-response" aria-busy={busy}>
      <h2 id="etsy-response">JSON response</h2>
      <p className={styles.help} role="status">{busy ? "Sending…" : response ? (failed ? "Request failed." : "Response received.") : "Send a request to see its response."}</p>
      {response && <pre className={styles.endpointResponse}>{response}</pre>}
    </section>
  </section>;
}
