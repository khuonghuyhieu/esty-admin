"use client";

import { Button, Input, Panel, ScrollArea, Select, Table } from "@/components/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAppSession } from "../app-session/session-provider";
import { isAppAccountResult, isAppMemberPage, type AppMe, type AppMemberPage } from "../app-session/model";
import styles from "./workspace-foundation.module.css";

const messages: Record<string, string> = {
  invalid_request: "Check the email, password, display name and role. Names must contain 1–100 characters without control characters.",
  account_conflict: "This account or operation already exists. Existing account details were not changed.",
  revision_conflict: "This member changed since you loaded the page. The roster has been reloaded; review it before trying again.",
  last_owner: "Keep at least one active Owner. The role was not changed.",
  forbidden: "Your current access does not allow this action. Your access is being refreshed.",
  unauthenticated: "Your session needs to be checked before continuing.",
  not_found: "This operation was not found. Check its reference.",
  configuration_unavailable: "Account creation is not configured. Contact the workspace operator.",
  session_changed: "Your session changed. Reload before continuing.",
  csrf_denied: "Session verification failed. Reload before continuing.",
};

export function TeamScreen() {
  const { view, revalidate } = useAppSession();
  if (view.phase !== "ready" || !view.me || !view.generation) return null;
  return <TeamAdministration key={`${view.me.profile.userId}:${view.generation}`} me={view.me} generation={view.generation} revalidate={revalidate} />;
}

function TeamAdministration({ me, generation, revalidate }: { me: AppMe; generation: string; revalidate: () => Promise<void> }) {
  const [roster, setRoster] = useState<AppMemberPage | null>(null);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [reference, setReference] = useState("");
  const [cursor, setCursor] = useState("");
  const [reload, setReload] = useState(0);
  const live = useRef<AbortController | null>(null);
  const submitting = useRef(false);
  const canCreate = me.capabilities.includes("team.account.create");
  const canAssign = me.capabilities.includes("team.role.assign");

  useEffect(() => {
    const controller = new AbortController();
    live.current = controller;
    return () => { controller.abort(); if (live.current === controller) live.current = null; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/app/team${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const body: unknown = await response.json();
        if (controller.signal.aborted) return;
        if (response.ok && isAppMemberPage(body)) { setRoster(body); return; }
        setRoster(null); setError("The team roster could not be loaded. Try reloading.");
        if (response.status === 401 || response.status === 403) void revalidate();
      }).catch(() => { if (!controller.signal.aborted) { setRoster(null); setError("The team roster could not be loaded. Try reloading."); } });
    return () => controller.abort();
  }, [cursor, reload, revalidate]);

  async function mutate(path: string, method: "POST" | "PATCH", body: Record<string, unknown>) {
    const signal = live.current?.signal;
    if (!signal || signal.aborted) return;
    const contextResponse = await fetch("/api/auth/context", { cache: "no-store", signal });
    const context = await contextResponse.json() as { generation?: string; csrf?: string };
    if (!contextResponse.ok || context.generation !== generation || typeof context.csrf !== "string") throw new Error("session_changed");
    const response = await fetch(path, { method, cache: "no-store", signal,
      headers: { "content-type": "application/json", "x-csrf-token": context.csrf }, body: JSON.stringify({ ...body, generation }) });
    const result: unknown = await response.json();
    if (signal.aborted) return;
    if (!response.ok) {
      const code = result && typeof result === "object" && "code" in result && typeof result.code === "string" ? result.code : "upstream_unavailable";
      if (response.status === 401 || response.status === 403) void revalidate();
      if (code === "revision_conflict") setReload(value => value + 1);
      throw new Error(code);
    }
    return result;
  }

  async function submitAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const key = crypto.randomUUID();
    const body = { email: data.get("email"), password: data.get("password"), displayName: data.get("displayName"), role: data.get("role"), idempotencyKey: key };
    // Clear the uncontrolled password before any network await; never retain it in React or browser storage.
    const password = form.elements.namedItem("password");
    if (password instanceof HTMLInputElement) password.value = "";
    submitting.current = true; setBusy(true); setReference(key); setMessage(""); setError("");
    try { await accountResult(await mutate("/api/app/team/accounts", "POST", body)); }
    catch (failure) { if (live.current) setError(messages[failure instanceof Error ? failure.message : ""] ?? "Creation could not be confirmed. Keep the operation reference and check its status; do not resubmit the password."); }
    finally { submitting.current = false; if (live.current) setBusy(false); }
  }

  async function accountResult(result: unknown) {
    if (!live.current) return;
    if (!isAppAccountResult(result)) throw new Error("upstream_unavailable");
    setReference(result.idempotencyKey);
    if (result.outcome === "complete") {
      setMessage(`Account ready: ${result.member.displayName}. Sign in with the supplied login email and initial password.`);
      setShowCreate(false); setCursor(""); setReload(value => value + 1);
    } else if (result.outcome === "incomplete") setMessage("Auth is confirmed, but workspace access is incomplete. Check this operation again to finish it without resending a password.");
    else setMessage("The Auth outcome is unknown. Keep this reference for operator verification. No replacement account will be created.");
  }

  async function reconcile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true; setBusy(true); setError(""); setMessage("");
    try { await accountResult(await mutate("/api/app/team/accounts/reconcile", "POST", { idempotencyKey: reference })); }
    catch (failure) { if (live.current) setError(messages[failure instanceof Error ? failure.message : ""] ?? "The operation could not be checked. Keep its reference and try again."); }
    finally { submitting.current = false; if (live.current) setBusy(false); }
  }

  async function changeRole(event: FormEvent<HTMLFormElement>, userId: string, revision: number) {
    event.preventDefault();
    if (submitting.current) return;
    const role = new FormData(event.currentTarget).get("role");
    submitting.current = true; setBusy(true); setError(""); setMessage("");
    try {
      await mutate(`/api/app/team/${userId}`, "PATCH", { role, revision });
      if (live.current) { setMessage("Role updated. Current access applies on the next protected request."); setReload(value => value + 1); }
      if (userId === me.profile.userId) await revalidate();
    } catch (failure) { if (live.current) setError(messages[failure instanceof Error ? failure.message : ""] ?? "The role change could not be confirmed. Reload the roster before trying again."); }
    finally { submitting.current = false; if (live.current) setBusy(false); }
  }

  const members = roster?.items.filter(member => member.displayName.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <Panel className={styles.card} aria-label="Team administration" aria-busy={busy}>
    <h2>Your team</h2>
    <p>Current workspace members and access. Search applies to the loaded page.</p>
    {error && <p role="alert" className={styles.sessionMessage}>{error}</p>}
    {message && <p role="status" className={styles.sessionMessage}>{message}</p>}
    <div className={styles.toolbar}>
      <label className={styles.memberSearch}><span>Search members by name</span><span className={styles.searchInput}><Input type="search" autoComplete="off" value={query} onChange={event => setQuery(event.target.value)} /></span></label>
      <div className={styles.actions}>
        <Button type="button" disabled={busy} onClick={() => { setError(""); setReload(value => value + 1); }}>Reload roster</Button>
        {canCreate && <Button type="button" disabled={busy} aria-expanded={showCreate} aria-controls="create-account" onClick={() => setShowCreate(value => !value)}>Create account</Button>}
      </div>
    </div>
    {canCreate && showCreate && <form id="create-account" aria-label="Create account" className={`${styles.form} ${styles.accountForm}`} onSubmit={event => void submitAccount(event)}>
      <h3>Create account</h3>
      <p>The initial password is known to you. No email is sent. Share credentials through your approved private channel.</p>
      <div className={styles.field}><label htmlFor="account-email">Login email</label><Input id="account-email" name="email" type="email" autoComplete="off" maxLength={254} required disabled={busy} /></div>
      <div className={styles.field}><label htmlFor="account-password">Initial password</label><Input id="account-password" name="password" type="password" autoComplete="new-password" maxLength={4096} required disabled={busy} /></div>
      <div className={styles.field}><label htmlFor="account-name">Display name</label><Input id="account-name" name="displayName" autoComplete="off" required disabled={busy} aria-describedby="name-guidance" /><small id="name-guidance">1–100 characters. Surrounding whitespace is removed; control characters are not allowed.</small></div>
      <div className={styles.field}><label htmlFor="account-role">Role</label><Select id="account-role" name="role" defaultValue="member" required disabled={busy}><option value="member">Member</option><option value="owner">Owner</option></Select></div>
      <div className={styles.actions}><Button type="submit" disabled={busy}>Create account and access</Button><Button type="button" disabled={busy} onClick={() => setShowCreate(false)}>Cancel</Button></div>
    </form>}
    {canCreate && <form className={styles.accountForm} aria-label="Check account operation" onSubmit={event => void reconcile(event)}>
      <div className={styles.field}><label htmlFor="account-reference">Operation reference</label><Input id="account-reference" name="reference" value={reference} onChange={event => setReference(event.target.value)} autoComplete="off" required disabled={busy} /></div>
      <p>Keep this password-free reference if creation is interrupted.</p><Button type="submit" disabled={busy || !reference}>Check account status</Button>
    </form>}
    {!roster ? <p role="status">{error ? "Roster unavailable." : "Loading team…"}</p> : <>
      <p className={styles.resultCount} role="status">{members?.length} members shown on this page</p>
      <ScrollArea className={styles.tableRegion} aria-label="Members table">
        <Table><caption className={styles.srOnly}>Current team members</caption><thead><tr><th scope="col">Member</th><th scope="col">Role</th><th scope="col">Status</th>{canAssign && <th scope="col">Change role</th>}</tr></thead><tbody>
          {members?.map(member => <tr key={member.userId}><th scope="row">{member.displayName}</th><td>{member.role === "owner" ? "Owner" : "Member"}</td><td><span className={styles.statusBadge}>{member.status}</span></td>{canAssign && <td><form key={`${member.userId}:${member.revision}`} className={styles.actions} onSubmit={event => void changeRole(event, member.userId, member.revision)}><label className={styles.srOnly} htmlFor={`role-${member.userId}`}>Role for {member.displayName}</label><Select id={`role-${member.userId}`} name="role" defaultValue={member.role} disabled={busy}><option value="member">Member</option><option value="owner" disabled={member.status !== "active" && member.role !== "owner"}>Owner</option></Select><Button type="submit" disabled={busy} aria-label={`Save role for ${member.displayName}`}>Save role</Button></form></td>}</tr>)}
        </tbody></Table>
      </ScrollArea>
      {members?.length === 0 && <p>No members match this page&apos;s search.</p>}
      <div className={styles.actions}>{cursor && <Button type="button" disabled={busy} onClick={() => { setRoster(null); setCursor(""); }}>First page</Button>}{roster.nextCursor && <Button type="button" disabled={busy} onClick={() => { setRoster(null); setCursor(roster.nextCursor!); }}>Next page</Button>}</div>
    </>}
  </Panel>;
}
