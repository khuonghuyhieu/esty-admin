"use client";

import { Button, Input, Panel } from "@/components/ui";
import { useEffect, useReducer, useRef, useState, type FormEvent } from "react";
import { useAppSession } from "../app-session/session-provider";
import { SessionFailure } from "../app-session/errors";
import { validName, validRevision, type SettingsTarget } from "../app-session/settings-model";
import { initialSettings, settingsTransition, type NameValue } from "./settings-state";
import styles from "./workspace-foundation.module.css";

function NameForm({ target, value, canEdit, email }: { target: SettingsTarget; value: NameValue; canEdit: boolean; email?: string }) {
  const { saveSettings, refreshSettings } = useAppSession();
  const [state, dispatch] = useReducer(settingsTransition, value, initialSettings);
  const [reading, setReading] = useState(false);
  const [confirmedRead, setConfirmedRead] = useState(true);
  const active = useRef(true);
  const busy = useRef(false);
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const account = target === "profile";
  const label = account ? "Display name" : "Workspace name";
  const blocked = ["conflict", "unknown", "denied"].includes(state.phase);
  const changed = state.draft.trim() !== state.base.displayName;

  async function readLatest() {
    setReading(true);
    const me = await refreshSettings();
    if (!active.current) return;
    setReading(false);
    setConfirmedRead(!!me);
    if (me) dispatch({ type: "latest", value: account ? me.profile : me.workspace });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy.current || !canEdit || blocked || !changed) return;
    if (!validName(state.draft) || !validRevision(state.base.revision)) { dispatch({ type: "invalid" }); nameInput.current?.focus(); return; }
    busy.current = true;
    dispatch({ type: "saving" });
    try {
      const result = await saveSettings(target, { displayName: state.draft.trim(), revision: state.base.revision });
      if (!active.current) return;
      dispatch({ type: "saved", value: "profile" in result ? result.profile : result.workspace });
      setConfirmedRead(false);
      await readLatest();
    } catch (error) {
      if (!active.current) return;
      const code = error instanceof SessionFailure ? error.code : "upstream_unavailable";
      dispatch({ type: code === "revision_conflict" ? "conflict" : code === "invalid_request" ? "invalid" : code === "forbidden" ? "denied" : "unknown" });
      if (code !== "invalid_request") await readLatest();
    } finally { busy.current = false; }
  }

  const message = state.phase === "saved" ? (confirmedRead ? "Saved and checked." : "Saved. Current context could not be checked.")
    : state.phase === "saving" ? "Saving…"
    : state.phase === "invalid" ? "Enter 1–100 characters without control characters."
    : state.phase === "conflict" ? "Someone changed this value. Review the latest value before reapplying your draft."
    : state.phase === "unknown" ? "Save outcome is unconfirmed. Check the latest value before trying again."
    : state.phase === "denied" ? "You no longer have permission to save this setting."
    : changed ? "Unsaved changes" : "";
  return <Panel className={styles.card} aria-labelledby={`${target}-heading`}>
    <h2 id={`${target}-heading`} className={styles.sectionHeading}>{account ? "Account" : "Workspace"}</h2>
    <form className={styles.form} onSubmit={event => void save(event)} noValidate aria-label={account ? "Account settings" : "Workspace settings"}>
      {account && <span className={styles.profileInitials} aria-label="Profile initials">{value.displayName.split(/\s+/u).slice(0, 2).map(part => Array.from(part)[0]).join("").toLocaleUpperCase()}</span>}
      <div className={styles.field}>
        <label htmlFor={`${target}-name`}>{label}</label>
        <Input ref={nameInput} id={`${target}-name`} name={`${target}-name`} autoComplete={account ? "name" : "organization"} value={canEdit ? state.draft : value.displayName}
          readOnly={!canEdit} disabled={state.phase === "saving"} aria-invalid={state.phase === "invalid"} aria-describedby={`${target}-status`}
          onChange={event => dispatch({ type: "edit", value: event.target.value })} />
      </div>
      {account && <div className={styles.field}><label htmlFor="login-email">Login email</label><Input id="login-email" name="login-email" type="email" autoComplete="username" spellCheck={false} value={email} readOnly /><p className={styles.settingsStatus}>Your sign-in identifier. It cannot be changed here.</p></div>}
      {!canEdit && <p className={styles.settingsStatus}>{account ? "Your profile is read-only." : "Only an Owner can change the workspace name."}</p>}
      <p id={`${target}-status`} role={["invalid", "conflict", "unknown", "denied"].includes(state.phase) ? "alert" : "status"} className={styles.settingsStatus}>{message}</p>
      {blocked && state.latest && <div className={styles.settingsReview}>
        <p>Latest saved value: <strong>{state.latest.displayName}</strong></p>
        <p>Your draft: <strong>{state.draft}</strong></p>
        <div className={styles.actions}>
          {canEdit && state.phase !== "denied" && <Button type="button" onClick={() => dispatch({ type: "reapply" })}>Use latest revision with my draft</Button>}
          <Button type="button" onClick={() => dispatch({ type: "discard" })}>Discard draft</Button>
        </div>
      </div>}
      <div className={styles.actions}>
        {canEdit && <Button type="submit" disabled={!changed || state.phase === "saving" || reading || blocked}>Save {account ? "profile" : "workspace"}</Button>}
        {(blocked || !confirmedRead) && <Button type="button" disabled={reading} onClick={() => void readLatest()}>{reading ? "Checking…" : "Check latest value"}</Button>}
      </div>
    </form>
  </Panel>;
}

export function SettingsScreen() {
  const { view } = useAppSession();
  if (view.phase !== "ready" || !view.me) return null;
  const { me, generation } = view;
  return <div className={styles.settingsGrid} key={`${generation}:${me.profile.userId}:${me.workspace.id}`}>
    <NameForm target="profile" value={me.profile} email={me.email} canEdit={me.capabilities.includes("profile.update.self")} />
    <NameForm target="workspace" value={me.workspace} canEdit={me.capabilities.includes("workspace.update")} />
  </div>;
}
