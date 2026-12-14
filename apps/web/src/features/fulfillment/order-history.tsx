import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button, Panel, Table } from "@/components/ui";
import { checkRequest, originals, unresolved, type Manifest, type OrderTransport, type Output, type Receipt, type Retry } from "./order-operations";
import styles from "./fulfillment.module.css";

const prefix = "orders:operation:";

export function useOrderHistory(client: OrderTransport, shopId: string, generation: string) {
  const storageKey = prefix + generation;
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [outputs, setOutputs] = useState<Output[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState<string>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);
  const guard = useRef(true);
  const body = useRef<(Manifest & { operationId: string }) | null>(null);
  const mounted = useRef(false);
  const started = useRef(false);

  async function refresh() {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const name = sessionStorage.key(i);
      if (name?.startsWith(prefix) && name !== storageKey) sessionStorage.removeItem(name);
    }
    const key = sessionStorage.getItem(storageKey);
    const found = new Map<string, Receipt>();
    let next: string | null = null;
    do {
      const page = await client.operations(shopId, next ?? undefined);
      for (const result of page.items) found.set(result.operationId, result);
      next = page.nextCursor;
    } while (next);
    if (key) {
      const result = await client.operation(key);
      if (result.operationId !== key) throw new Error("Operation mismatch");
      found.set(key, result);
    }
    for (const [id, result] of found) if (id !== key && unresolved(result)) found.set(id, await client.operation(id));
    if (!mounted.current) return;
    if (key && !unresolved(found.get(key)!) && sessionStorage.getItem(storageKey) === key) {
      sessionStorage.removeItem(storageKey);
      body.current = null;
    }
    setReceipts([...found.values()]);
    setReady(true);
  }

  async function perform(action: () => Promise<void>) {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch (error) {
      const tooLarge = error instanceof RangeError || (error instanceof Error && "code" in error && error.code === "too_large");
      setMessage(tooLarge ? "Size limit exceeded. Reduce the selection or download individually." : "Unable to verify status. Check history before saving again.");
    } finally { guard.current = false; setBusy(false); }
  }
  const reconcile = useEffectEvent(async () => {
    try { await refresh(); }
    catch { setMessage("Unable to verify outstanding saves. Restore access and check status."); }
    finally { guard.current = false; setBusy(false); }
  });
  useEffect(() => {
    mounted.current = true;
    if (!started.current) {
      started.current = true;
      void reconcile();
    }
    return () => { mounted.current = false; };
  }, []);

  async function download(ids: string[], zip = false) {
    try {
      const file = await originals(client, ids, zip, count => setMessage(`Verified ${count} of ${ids.length}`));
      if (!mounted.current) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file.blob);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      setMessage("Download started.");
    } catch { setMessage("Download incomplete. Check access and retry individual originals without saving again."); }
  }
  function record(receipt: Receipt, id: string) {
    if (receipt.operationId !== id) throw new Error("Operation mismatch");
    if (!mounted.current) return;
    if (!unresolved(receipt)) {
      if (sessionStorage.getItem(storageKey) === id) sessionStorage.removeItem(storageKey);
      if (body.current?.operationId === id) body.current = null;
    }
    setReceipts(previous => [receipt, ...previous.filter(item => item.operationId !== id)]);
    setReady(true);
  }
  async function submit(request: Manifest & { operationId: string }) {
    for (let step = 0; step <= request.groups.length && mounted.current; step++) {
      setReady(false);
      const receipt = await client.submit(request);
      if (!("groups" in receipt) || receipt.groups.length !== request.groups.length || receipt.groups.some((group, i) => group.groupId !== request.groups[i].groupId)) throw new Error("Receipt mismatch");
      record(receipt, request.operationId);
      if (!unresolved(receipt)) {
        if (receipt.groups.length === 1 && receipt.groups[0].state === "saved") await download([receipt.groups[0].outputId]);
        return;
      }
      setMessage(`${receipt.groups.filter(group => group.state !== "pending").length} of ${receipt.groups.length} settled`);
    }
  }
  const locked = !ready || receipts.some(unresolved);
  function save(manifest: Manifest) {
    if (locked || active) return;
    void perform(async () => {
      checkRequest({ ...manifest, operationId: "00000000-0000-4000-8000-000000000000" });
      client.preflight(manifest);
      if (sessionStorage.getItem(storageKey)) throw new Error("Reconcile outstanding operation");
      setReady(false);
      const { operationId } = await client.issueKey(shopId);
      if (!mounted.current) return;
      setActive(operationId);
      sessionStorage.setItem(storageKey, operationId);
      const request = { ...manifest, operationId };
      checkRequest(request);
      body.current = request;
      await submit(request);
    });
  }
  function loadOutputs(more: boolean) {
    void perform(async () => {
      const page = await client.outputs(shopId, more && cursor ? cursor : undefined);
      setOutputs(previous => more ? [...previous, ...page.items] : page.items);
      setCursor(page.nextCursor);
    });
  }
  function history(retry: (prior: Retry) => void) {
    return <Panel aria-label="Order history" className={styles.rule}>
      <h3>Export history</h3>
      <p role="status">{message || (locked ? "Checking outstanding saves. Do not submit again." : "Saved files are not fulfillment confirmations.")}</p>
      <Button disabled={busy} onClick={() => { setReady(false); void perform(refresh); }}>Check status</Button>{" "}
      <Button disabled={busy} onClick={() => loadOutputs(false)}>Original files</Button>
      {receipts.map(receipt => {
        const id = receipt.operationId;
        const groups = "groups" in receipt ? receipt.groups : [];
        const ids = groups.flatMap(group => group.state === "saved" ? [group.outputId] : []);
        return <section key={id} className={styles.rule} aria-label={`Operation ${id}`}>
          <strong>Operation {id}</strong>
          {"state" in receipt && (receipt.state === "closed" ? <p>Closed without saving.</p> : <Button disabled={busy} onClick={() => perform(async () => record(await client.closeUnseen(id, shopId), id))}>Close unseen save</Button>)}
          {groups.map(group => <div key={group.groupId}>{group.groupId} · {group.state} {group.state === "saved"
            ? <Button disabled={busy} onClick={() => perform(() => download([group.outputId]))}>Download {group.groupId}</Button>
            : group.state === "pending" ? <Button disabled={busy} onClick={() => perform(async () => record(await client.closeGroup(id, group.groupId), id))}>Close pending {group.groupId}</Button>
            : <>{group.code} {active === id && !locked && <Button disabled={busy} onClick={() => { setActive(undefined); retry({ operationId: id, groupId: group.groupId }); }}>Review failed {group.groupId}</Button>}</>}</div>)}
          {ids.length > 0 && groups.length > 1 && <><p>{groups.length - ids.length} unsaved groups omitted.</p><Button disabled={busy} onClick={() => perform(() => download(ids, true))}>Download all ({ids.length})</Button></>}
          {ready && unresolved(receipt) && body.current?.operationId === id && <Button disabled={busy} onClick={() => perform(() => submit(body.current!))}>Continue same save</Button>}
        </section>;
      })}
      {outputs.length > 0 && <Table regionLabel="Original exports" pagination={cursor && <Button disabled={busy} onClick={() => loadOutputs(true)}>More files</Button>}>
        <thead><tr>{["Saved", "Supplier", "Version", "Items", "Original"].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{outputs.map(output => <tr key={output.id}><td>{output.exportedAt}</td><td>{output.supplier}</td><td>{output.versionId ?? "Legacy"}</td><td>{output.lineCount}</td><td><Button disabled={busy} onClick={() => perform(() => download([output.id]))}>Download {output.id}</Button></td></tr>)}</tbody>
      </Table>}
    </Panel>;
  }
  return { busy, locked, active, save, history, reset: () => setActive(undefined) };
}
