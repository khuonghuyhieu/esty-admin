"use client";

import { Button, Input, adminClass, adminSurface } from "@/components/ui";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ProfileMenu } from "../workspace-foundation/profile-menu";
import { useAppSession } from "../app-session/session-provider";
import { fulfillmentEnabled, fulfillmentPages, fulfillmentSection, type FulfillmentSection } from "../fulfillment/navigation";
import { Icon } from "./icon";
import styles from "./application-preview.module.css";

type Section = "dashboard" | "team" | "settings" | "etsy" | FulfillmentSection;
const activePages = fulfillmentPages.filter(page => fulfillmentEnabled(page.path));
const BoardSearchContext = createContext<{ query: string; onQueryChange: (query: string) => void } | null>(null);

export function useBoardSearch() {
  const search = useContext(BoardSearchContext);
  if (!search) throw new Error("Board search requires the application shell");
  return search;
}

function Sidebar({ section, onNavigate }: { section: Section; onNavigate?: () => void }) {
  const { navigate, view } = useAppSession();
  return <>
    <a className={styles.brand} href="#main-content" onClick={onNavigate}><span className={styles.brandMark}><Icon name="pen" /></span>SketchPad</a>
    <nav className={styles.navigation} aria-label="Application">
      <Link className={section === "dashboard" ? styles.selected : undefined} href={section === "dashboard" ? "#main-content" : "/application"} prefetch={false} aria-current={section === "dashboard" ? "page" : undefined} onNavigate={section === "dashboard" ? undefined : event => { event.preventDefault(); navigate("/application"); }} onClick={onNavigate}><Icon name="dashboard" />Dashboard</Link>
      <Link className={section === "etsy" ? styles.selected : undefined} href="/connections/etsy" prefetch={false} aria-current={section === "etsy" ? "page" : undefined} onNavigate={section === "etsy" ? undefined : event => { event.preventDefault(); navigate("/connections/etsy"); }} onClick={onNavigate}><Icon name="layers" />Etsy connections</Link>
      <Link href="/fulfillment" prefetch={false} onNavigate={event => { event.preventDefault(); navigate("/fulfillment"); }} onClick={onNavigate}><Icon name="list" />Fulfillments</Link>
      <div className={styles.children} role="group" aria-label="Fulfillments">
        <Link className={section === "orders" ? styles.selected : undefined} href="/fulfillment" prefetch={false} aria-current={section === "orders" ? "page" : undefined} onNavigate={event => { event.preventDefault(); navigate("/fulfillment"); }} onClick={onNavigate}><Icon name="board" />Orders</Link>
        {view.me?.membership.role === "owner" && <Link className={section === "suppliers" ? styles.selected : undefined} href="/suppliers" prefetch={false} aria-current={section === "suppliers" ? "page" : undefined} onNavigate={event => { event.preventDefault(); navigate("/suppliers"); }} onClick={onNavigate}><Icon name="storage" />Suppliers</Link>}
        {view.me?.membership.role === "owner" && activePages.map(page =>
          <Link key={page.path} className={section === page.section ? styles.selected : undefined} href={page.path} prefetch={false}
            aria-current={section === page.section ? "page" : undefined} onNavigate={event => { event.preventDefault(); navigate(page.path); }}
            onClick={onNavigate}><Icon name={page.icon} />{page.label}</Link>)}
      </div>
      <Link className={section === "team" ? styles.selected : undefined} href="/settings/team" prefetch={false} aria-current={section === "team" ? "page" : undefined} onNavigate={section === "team" ? undefined : event => { event.preventDefault(); navigate("/settings/team"); }} onClick={onNavigate}><Icon name="team" />Team</Link>
      <Link className={section === "settings" ? styles.selected : undefined} href="/settings" prefetch={false} aria-current={section === "settings" ? "page" : undefined} onNavigate={section === "settings" ? undefined : event => { event.preventDefault(); navigate("/settings"); }} onClick={onNavigate}><Icon name="settings" />Settings</Link>
    </nav>
  </>;
}

function NavigationProgress({ pending, revalidating }: { pending: boolean; revalidating: boolean }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setVisible(true), 150);
    return () => { window.clearTimeout(timer); setVisible(false); };
  }, [pending]);
  return pending && visible ? <span className={styles.navigationProgress} role="status">{revalidating ? "Checking for session updates…" : "Loading…"}</span> : null;
}

export function ApplicationShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const fulfillment = fulfillmentSection(pathname);
  const section: Section = fulfillment ??
    (pathname === "/connections/etsy" ? "etsy" : pathname === "/settings/team" ? "team" : pathname === "/settings" ? "settings" : "dashboard");
  const { view, navigationPending, navigationId } = useAppSession();
  const [query, setQuery] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!drawerOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => { if (desktop.matches) drawer.current?.close(); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => {
      document.body.style.overflow = previousOverflow;
      desktop.removeEventListener("change", closeOnDesktop);
    };
  }, [drawerOpen]);

  useEffect(() => {
    if (view.phase !== "ready") drawer.current?.close();
  }, [view.phase]);


  return <div {...adminSurface} className={`${adminClass} ${styles.preview}`}>
    <aside className={styles.sidebar}><Sidebar section={section} /></aside>
    <dialog ref={drawer} className={styles.drawer} aria-label="Application navigation" onClose={() => { setDrawerOpen(false); trigger.current?.focus(); }} onClick={(event) => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close();
    }} onKeyDown={(event) => {
      if (event.key !== "Tab") return;
      const controls = event.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not(:disabled)");
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }}>
      <Button className={styles.drawerClose} aria-label="Close sidebar" onClick={() => drawer.current?.close()}><Icon name="close" /></Button>
      <Sidebar section={section} onNavigate={() => drawer.current?.close()} />
    </dialog>
    <main id={view.phase === "ready" ? "main-content" : undefined} tabIndex={-1} className={styles.main}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <Button ref={trigger} className={styles.drawerTrigger} aria-label="Open sidebar" aria-haspopup="dialog" aria-expanded={drawerOpen} onClick={() => { drawer.current?.showModal(); setDrawerOpen(true); }}><Icon name="menu" /></Button>
          {view.phase === "ready" && <h1>{activePages.find(page => page.section === section)?.label ??
            (section === "suppliers" ? "Suppliers" : section === "orders" ? "Orders" : section === "dashboard" ? "Project dashboard" : section === "team" ? "Team" : section === "etsy" ? "Etsy connections" : "Settings")}</h1>}
        </div>
        <div className={styles.headerControls}>
          <Button className={styles.workspace} type="button" onClick={event => event.preventDefault()}><Icon name="pen" size={16} /><span>{view.me?.workspace.displayName}</span><Icon name="chevron" size={14} /></Button>
          {section === "dashboard" && <label className={styles.search}><Icon name="search" size={16} /><span className={styles.srOnly}>Search boards</span><Input type="search" name="board-search" autoComplete="off" placeholder="Search boards…" value={query} onChange={(event) => setQuery(event.target.value)} /></label>}
          <Button className={styles.notifications} type="button" onClick={event => event.preventDefault()} aria-label="Notifications (3 unread)"><Icon name="bell" size={18} /><span>3</span></Button>
          <ProfileMenu />
        </div>
      </header>
      {!fulfillment && <p className={styles.sampleNotice}>{section === "dashboard" ? "Sample project content; boards and activity are not connected." : section === "team" ? "Current workspace membership. Account and role changes require Owner access." : section === "etsy" ? "Etsy access is checked for every operation. Saved status does not prove current shop access." : "Account and workspace changes are saved separately."}</p>}
      <NavigationProgress key={navigationId} pending={navigationPending || !!view.revalidating} revalidating={!navigationPending && !!view.revalidating} />
      <div className={styles.routeBody} inert={navigationPending || view.revalidating} data-route-pending={navigationPending} data-session-revalidating={!!view.revalidating}>
        <BoardSearchContext value={{ query, onQueryChange: setQuery }}>{children}</BoardSearchContext>
      </div>
    </main>
  </div>;
}
