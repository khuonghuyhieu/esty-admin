import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui";
import { readSupplierOutputs, supplierExports, type SupplierExport } from "./export-history";
import { checkRequest, originals, unresolved, type Manifest, type OrderTransport, type Output, type Receipt, type Retry } from "./order-operations";
import layout from "./order-routing.module.css";

const prefix = "orders:operation:";

export type SavedHistory = {
  exports: SupplierExport[];
  message: string;
  busy: boolean;
  recovery: (receipt: Receipt) => ReactNode;
  retrieve: (ids: string[]) => Promise<void>;
};

export function useOrderHistory(client: OrderTransport, shopId: string, generation: string, alongsideLegacy = false) {
  const storageKey = prefix + generation;
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [outputs, setOutputs] = useState(new Map<string, Output>());
  const exports = useMemo(() => alongsideLegacy ? supplierExports(receipts, outputs) : [], [alongsideLegacy, receipts, outputs]);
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
      const page = await client.operations(shopId, next ?? undefined, 100);
      if (!mounted.current) return;
      for (const result of page.items) {
        if (found.has(result.operationId)) throw new Error("History pagination changed");
        found.set(result.operationId, result);
      }
      if (page.nextCursor && !page.items.length) throw new Error("Receipt pagination stalled");
      next = page.nextCursor;
    } while (next);
    // A tab can outlive the connected shop. Never act on a key outside the authorized list.
    if (alongsideLegacy) setReceipts([...found.values()]);
    if (key && !found.has(key)) throw new Error("Check the original shop before continuing");
    if (key) {
      const result = await client.operation(key);
      if (result.operationId !== key) throw new Error("Operation mismatch");
      found.set(key, result);
    }
    for (const [id, result] of found) {
      if (!mounted.current) return;
      if (id !== key && unresolved(result)) found.set(id, await client.operation(id));
    }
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
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (code === "stale_preview") setMessage("The preview changed. Check status before refreshing supplier settings and reviewing again.");
      else if (error instanceof RangeError || code === "too_large") setMessage("Size limit exceeded. Reduce the selection or download individually.");
      else setMessage("Unable to verify status. Check history before saving again.");
    } finally { guard.current = false; setBusy(false); }
  }
  const reconcile = useEffectEvent(async () => {
    const [status, files] = await Promise.allSettled([refresh(), alongsideLegacy ? readSupplierOutputs(client, shopId) : undefined]);
    if (!mounted.current) return;
    if (files.status === "fulfilled" && files.value) setOutputs(files.value);
    if (status.status === "rejected") setMessage("Unable to verify outstanding saves. Check the original shop and session before saving again.");
    else if (files.status === "rejected") setMessage("Some supplier files could not be loaded. Refresh export history.");
    guard.current = false;
    setBusy(false);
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
  function closeUnseen(id: string) {
    void perform(async () => {
      const result = await client.closeUnseen(id, shopId);
      record(result, id);
      if ("state" in result && result.state === "closed") setMessage("Closed without saving.");
    });
  }
  function closePending(id: string, groupId: string) {
    void perform(async () => record(await client.closeGroup(id, groupId), id));
  }
  function recovery(receipt: Receipt) {
    const id = receipt.operationId;
    if (!ready) return null;
    return "state" in receipt ? receipt.state === "issued" &&
      <Button disabled={busy} onClick={() => closeUnseen(id)}>Close unseen save</Button> :
      receipt.groups.map((group, index) => group.state === "pending" &&
        <Button key={group.groupId} disabled={busy} onClick={() => closePending(id, group.groupId)}>Close pending file {index + 1}</Button>);
  }
  function history(retry?: (prior: Retry) => void) {
    const visible = receipts.filter(receipt => receipt.operationId === active || unresolved(receipt));
    if (!visible.length && !message && (ready || busy)) return null;
    return <section aria-label="Export status" className={layout.history}>
      {message && <p role="status">{message}</p>}
      {(!ready || locked) && <Button disabled={busy} onClick={() => { setReady(false); void perform(refresh); }}>Check status</Button>}
      {visible.map(receipt => {
        const id = receipt.operationId;
        const groups = "groups" in receipt ? receipt.groups : [];
        const ids = groups.flatMap(group => group.state === "saved" ? [group.outputId] : []);
        return <div key={id} className={layout.outcome}>
          {recovery(receipt)}
          {groups.map((group, index) => group.state !== "pending" && <div key={group.groupId}>
            {group.state === "saved" ? <Button disabled={busy} onClick={() => perform(() => download([group.outputId]))}>Download file {index + 1}</Button> :
              <><span role="alert">Could not save file {index + 1}.</span> {retry && active === id && !locked && <Button disabled={busy} onClick={() => {
                setActive(undefined); setMessage(""); retry({ operationId: id, groupId: group.groupId });
              }}>Retry file {index + 1}</Button>}</>}
          </div>)}
          {ids.length > 0 && groups.length > 1 && <>
            {groups.length !== ids.length && <p>{groups.length - ids.length} unsaved groups omitted.</p>}
            <Button disabled={busy} onClick={() => perform(() => download(ids, true))}>Download all ({ids.length})</Button>
          </>}
          {ready && unresolved(receipt) && body.current?.operationId === id && <Button disabled={busy} onClick={() => perform(() => submit(body.current!))}>Continue same save</Button>}
        </div>;
      })}
    </section>;
  }
  return { busy, locked, active, save, history, exports, message, recovery,
    retrieve: (ids: string[]) => perform(() => download(ids, ids.length > 1)) };
}
