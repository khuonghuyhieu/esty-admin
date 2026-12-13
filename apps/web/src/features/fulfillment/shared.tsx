"use client";

import { Button } from "@/components/ui";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAppSession } from "../app-session/session-provider";
import { fulfillmentClient, accessDenied, failureMessage } from "./client";
import styles from "./fulfillment.module.css";

export function FulfillmentFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { navigate, view } = useAppSession();
  return <div className={styles.root}>
    <nav className={styles.tabs} aria-label="Fulfillment">
      {([['/fulfillment', 'Export history'], ['/fulfillment/new', 'Create export'], ['/fulfillment/settings', 'BP settings']] as const).filter(([path]) => path !== '/fulfillment/settings' || view.me?.membership.role === 'owner').map(([path, label]) =>
        <Link key={path} href={path} prefetch={false} aria-current={pathname === path ? "page" : undefined} onNavigate={event => { event.preventDefault(); navigate(path); }}>{label}</Link>)}
    </nav>
    {children}
  </div>;
}

export function useFulfillment(generation: string) {
  const scope = useRef<{ controller: AbortController; client: ReturnType<typeof fulfillmentClient> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [denied, setDenied] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    const current = { controller, client: fulfillmentClient(generation, controller.signal) };
    scope.current = current;
    lock.current = false;
    return () => {
      controller.abort();
      if (scope.current === current) scope.current = null;
    };
  }, [generation]);
  async function run<T>(operation: (client: ReturnType<typeof fulfillmentClient>) => Promise<T>, apply: (value: T) => void, success = "") {
    const current = scope.current;
    if (!current || current.controller.signal.aborted || lock.current) return;
    lock.current = true; setBusy(true); setMessage("");
    try {
      const result = await operation(current.client);
      if (!current.controller.signal.aborted) { apply(result); setMessage(success); }
    } catch (error) {
      if (!current.controller.signal.aborted) {
        setMessage(failureMessage(error));
        if (accessDenied(error)) { setDenied(true); current.controller.abort(); }
      }
    } finally {
      if (scope.current === current) {
        lock.current = false;
        if (!current.controller.signal.aborted) setBusy(false);
      }
    }
  }
  return { busy, message, setMessage, denied, run };
}

export function Notice({ message, busy }: { message: string; busy?: boolean }) {
  return <p className={styles.notice} role="status" aria-live="polite">{busy ? "Checking fulfillment…" : message}</p>;
}

export function Modal({ open, title, children, onClose, drawer = false, returnFocus }: { open: boolean; title: string; children: ReactNode; onClose: () => void; drawer?: boolean; returnFocus?: RefObject<HTMLElement | null> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    const element = dialog.current!;
    const trigger = returnFocus?.current ?? document.activeElement as HTMLElement | null;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element.showModal();
    return () => { element.close(); document.body.style.overflow = previous; trigger?.focus(); };
  }, [open, returnFocus]);
  return <dialog ref={dialog} className={`${styles.modal} ${drawer ? styles.drawer : ""}`} aria-label={title} onCancel={event => { event.preventDefault(); onClose(); }} onClose={onClose}>
    <div className={styles.sectionHeading}><h2>{title}</h2><Button type="button" onClick={onClose} aria-label={`Close ${title}`}>Close</Button></div>
    {open ? children : null}
  </dialog>;
}

export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const navigation = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (target && !window.confirm("Leave this page and discard unsaved changes?")) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", navigation, true);
    return () => { window.removeEventListener("beforeunload", unload); document.removeEventListener("click", navigation, true); };
  }, [dirty]);
}
