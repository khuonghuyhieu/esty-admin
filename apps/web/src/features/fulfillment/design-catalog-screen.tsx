"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Button, Input, Select, Table, TableActions, Textarea } from "@/components/ui";
import { useAppSession } from "../app-session/session-provider";
import { Icon } from "../application-preview/icon";
import { dynamicClient, type DynamicClient } from "./dynamic-client";
import { catalogIssues, extraUrlLimit, findDesign, prepareExtraUrls, recordPages, type Catalog, type Fields, type RecordRow, type Status } from "./design-catalog";
import { Modal } from "./shared";
import { setupFailure } from "./supplier-setup-adapter";
import styles from "./supplier-setup.module.css";
import catalogStyles from "./design-catalog.module.css";

const DesignImportDialog = dynamic(() => import("./design-import-dialog"));
type Edit = { id: string; row?: RecordRow; toggle: boolean };

export function DesignCatalogScreen() {
  const { view, revalidate } = useAppSession();
  const [denied, deny] = useState(false);
  if (view.phase !== "ready" || !view.me || !view.generation) return null;
  if (view.me.membership.role !== "owner") return <p>Only an Owner can manage Design Catalog.</p>;
  if (denied) return <div role="alert">Access changed. <Button onClick={() => void revalidate().then(() => deny(false))}>Check session</Button></div>;
  return <Workspace key={`${view.generation}:${view.me.workspace.id}:${view.me.profile.userId}`} generation={view.generation} deny={deny} />;
}

function Workspace({ generation, deny }: { generation: string; deny: (value: boolean) => void }) {
  const [parent, open] = useState<Catalog>();
  const [status, filter] = useState<Status>("active");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [attempt, reload] = useState(0);
  const [edit, setEdit] = useState<Edit>();
  const [importing, setImporting] = useState(false);
  const [message, notify] = useState("");
  const [page, setPage] = useState<{ rows: RecordRow[]; more: boolean; next: () => void; client: DynamicClient }>();
  const [failure, fail] = useState(false);
  const [busy, pending] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  function refresh() {
    setPage(undefined); fail(false); reload(n => n + 1);
  }
  function navigate(catalog?: Catalog, q = "", nextStatus: Status = "active") {
    setEdit(undefined); open(catalog); filter(nextStatus); setSearch(q); setQuery(q); notify(""); refresh();
  }
  useEffect(() => {
    const controller = new AbortController();
    const client = dynamicClient(generation, controller.signal);
    const pages = recordPages(client, parent, status, query);
    async function next() {
      pending(true);
      try {
        const { value } = await pages.next();
        if (!controller.signal.aborted && value) setPage(previous => ({ rows: [...(previous?.rows ?? []), ...value.items], more: !!value.nextCursor, next, client }));
      } catch (error) {
        if (controller.signal.aborted) return;
        if (setupFailure(error).denied) deny(true);
        else fail(true);
      } finally { if (!controller.signal.aborted) pending(false); }
    }
    void next();
    return () => controller.abort();
  }, [generation, parent, status, query, attempt, deny]);
  const label = parent ? "design" : "catalog";
  function action(title: string, row?: RecordRow, toggle = false) {
    return <Button type="button" disabled={!!parent?.archived || busy || !page || failure} className={row ? undefined : styles.primary}
      onClick={event => { trigger.current = event.currentTarget; setEdit({ id: row?.id ?? crypto.randomUUID(), row, toggle }); }}>{title}</Button>;
  }
  return <section className={styles.setup} aria-label="Design Catalog">
    {parent && <div className={catalogStyles.heading}>
      <Button type="button" className={styles.back} aria-label="All catalogs" title="All catalogs"
        onClick={() => navigate(undefined, "", parent.archived ? "archived" : "active")}><Icon name="chevron" size={18} /></Button>
      <h2>{parent.name}{parent.archived && " · Archived"}</h2></div>}
    {message && <p role="status">{message}</p>}
    {failure && <div role="alert">The list changed or could not be loaded. <Button onClick={refresh}>Retry</Button></div>}
    <Table regionLabel={parent ? "Designs" : "Catalogs"} className={catalogStyles.list} toolbar={<div className={catalogStyles.toolbar}>
      <form className={catalogStyles.search} onSubmit={event => { event.preventDefault(); setQuery(search); refresh(); }}>
        <Input type="search" autoComplete="off" aria-label={`Search ${label}s`} placeholder={parent ? "Name or code…" : "Catalog name…"} value={search} onChange={event => setSearch(event.target.value)} />
        <Button type="submit" aria-label="Search" title="Search"><Icon name="search" size={17} /></Button>
      </form>
      {!parent && <Button type="button" className={catalogStyles.importSheet} aria-label="Import sheet" title="Import sheet"
        disabled={busy || !page || failure} onClick={event => {
          trigger.current = event.currentTarget; notify(""); setImporting(true);
        }}><Icon name="upload" size={17} /><span>Import sheet</span></Button>}
      <Select aria-label="Status" value={status} onChange={event => { filter(event.target.value as Status); refresh(); }}>
        <option value="active">Active</option><option value="archived">Archived</option><option value="all">All</option>
      </Select>
      {!parent?.archived && action(`Add ${label}`)}
    </div>} pagination={page?.more && <Button disabled={busy || failure} onClick={page.next}>Load more</Button>}>
      <thead><tr>{parent ? <><th scope="col">Design Code</th><th scope="col">Design Name</th><th scope="col">Design URL</th><th scope="col">Mockup URL</th></>
        : <><th scope="col">Catalog name</th><th scope="col">Active designs</th></>}<th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
      <tbody>{page?.rows.map(row => <tr key={row.id}>
        {"code" in row ? <><th scope="row">{row.code}</th><td>{row.name || "—"}</td><td>{row.designUrl}
          {!!row.extraUrls?.length && <details className={catalogStyles.links}>
            <summary>More URLs ({row.extraUrls.length})</summary>
            {row.extraUrls.map(({ name, url }) => <a key={name} href={url} target="_blank" rel="noopener noreferrer">{name}</a>)}
          </details>}
        </td><td>{row.mockupUrl || "—"}</td></>
          : <><th scope="row"><Button className={styles.link} onClick={() => navigate(row)}>{row.name}</Button></th><td>{row.activeDesignCount}</td></>}
        <td>{row.archived ? "Archived" : "Active"}</td><td><TableActions>{action("Edit", row)}{action(row.archived ? "Restore" : "Archive", row, true)}</TableActions></td>
      </tr>)}{!page?.rows.length && !failure && <tr><td colSpan={parent ? 6 : 4} role="status">{!page ? "Loading…" : `No ${label}s found.`}</td></tr>}</tbody>
    </Table>
    {importing && <DesignImportDialog generation={generation} trigger={trigger} deny={() => deny(true)}
      close={() => setImporting(false)} reload={saved => {
        setImporting(false); navigate();
        if (saved) notify("Import saved.");
      }} />}
    {edit && page && <Editor {...{ edit, parent, trigger }} client={page.client} deny={() => deny(true)} close={() => setEdit(undefined)}
      locate={(catalog, code) => navigate(catalog, code, "all")} saved={archived => { navigate(parent, "", archived ? "archived" : "active"); notify("Changes saved."); }} />}
  </section>;
}

function Editor({ edit, parent, client, deny, close, saved, locate, trigger }: {
  edit: Edit; parent?: Catalog; client: DynamicClient; deny: () => void; close: () => void; saved: (archived: boolean) => void;
  locate: (catalog: Catalog, code: string) => void; trigger: React.RefObject<HTMLButtonElement | null>;
}) {
  const { row, toggle, id } = edit;
  const design = row && "code" in row ? row : undefined;
  const [fields, update] = useState<Fields>({ name: row?.name ?? "", code: design?.code ?? "", designUrl: design?.designUrl ?? "", mockupUrl: design?.mockupUrl ?? "" });
  const [issues, setIssues] = useState<Partial<Fields>>({});
  const [links, setLinks] = useState(() => (design?.extraUrls ?? []).map((pair, key) => ({ ...pair, key })));
  const nextKey = useRef(links.length);
  const addButton = useRef<HTMLButtonElement>(null);
  const [validateLinks, setValidateLinks] = useState(false);
  const prepared = validateLinks ? prepareExtraUrls(links) : undefined;
  const [busy, pending] = useState(false);
  const [error, fail] = useState("");
  const [uncertain, check] = useState(false);
  const [conflict, setConflict] = useState(false);
  const archived = toggle ? !row?.archived : !!row?.archived;
  const action = toggle ? archived ? "Archive" : "Restore" : row ? "Edit" : "Add";
  const expectedRevision = row?.revision ?? 0;
  async function submit() {
    const errors = catalogIssues(fields, !!parent);
    setIssues(errors);
    const { extraUrls, errors: linkErrors } = prepared ?? prepareExtraUrls(links);
    setValidateLinks(true);
    if (Object.keys(errors).length) return;
    const invalid = linkErrors.findIndex(error => error.name || error.url);
    if (invalid !== -1) {
      document.getElementById(`extra-${links[invalid].key}-${linkErrors[invalid].name ? "name" : "url"}`)?.focus();
      return;
    }
    pending(true); fail(""); setConflict(false);
    try {
      if (uncertain) {
        for await (const page of recordPages(client, parent)) {
          const current = page.items.find(item => item.id === id);
          if (current && current.revision !== expectedRevision) {
            fail("This record was saved or changed. Cancel and reload the list before editing again."); return;
          }
        }
        check(false); fail("No newer revision found. Review the fields before saving again."); return;
      }
      const name = fields.name.trim();
      if (parent) await client.putDesign(parent.id, id, { ...fields, ...(!toggle && (extraUrls.length || design?.extraUrls?.length) ? { extraUrls } : {}),
        expectedRevision, expectedCatalogRevision: parent.revision, archived, name: name || null, mockupUrl: fields.mockupUrl || null });
      else await client.putDesignCatalog(id, { expectedRevision, name, archived });
      saved(archived);
    } catch (error) {
      if (setupFailure(error).denied) return deny();
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (code === "revision_conflict") {
        fail("The record or catalog changed. Return to All catalogs and reopen it before editing.");
        if (parent && !toggle) { setIssues({ code: "This exact code may already be reserved, including archived designs." }); setConflict(true); }
      } else if (code === "invalid_request") fail("Check the fields and try again.");
      else { check(true); fail("Save unconfirmed. Check the saved record before retrying."); }
    } finally { pending(false); }
  }
  async function find() {
    pending(true);
    try {
      const match = await findDesign(client, fields.code);
      if (match) locate(match.catalog, match.design.code);
      else fail("No matching design found. Reopen the catalog to load its latest revision.");
    } catch (error) {
      if (setupFailure(error).denied) deny();
      else fail("Search unavailable. Try again.");
    } finally { pending(false); }
  }
  function field(key: keyof Fields, label: string) {
    const Control = key === "code" ? Textarea : Input;
    return <label className={catalogStyles.field} key={key}>{label}<Control autoComplete="off" spellCheck={false} value={fields[key]} disabled={busy || uncertain}
      aria-invalid={!!issues[key]} aria-describedby={issues[key] ? `${key}-error` : undefined}
      onChange={event => { update({ ...fields, [key]: event.target.value }); setIssues({ ...issues, [key]: undefined }); setConflict(false); }} />
      {issues[key] && <span role="alert" id={`${key}-error`}>{issues[key]}</span>}</label>;
  }
  return <Modal open compact title={`${action} ${parent ? "design" : "catalog"}`} returnFocus={trigger} onClose={() => { if (!busy) close(); }}>
    <form className={styles.setup} onSubmit={event => { event.preventDefault(); void submit(); }}>
      {toggle ? <p className={catalogStyles.identity}><strong>{design?.code ?? row?.name}</strong> · {archived
        ? parent ? "New matches for this code will stop." : "New matches for every design in this catalog will stop."
        : parent ? "Allow new matches for this code." : "Only active designs will match again."}</p> : <>
        <div className={parent ? `${styles.inputs} ${catalogStyles.scrollFields}` : styles.inputs}>
        {parent && field("code", "Design Code")}{field("name", parent ? "Design Name (optional)" : "Catalog name")}
        {parent && <>{field("designUrl", "Design URL")}{field("mockupUrl", "Mockup URL (optional)")}
          {links.map((link, index) => <div className={catalogStyles.pair} key={link.key}>
            {(["name", "url"] as const).map(key => {
              const inputId = `extra-${link.key}-${key}`;
              const issue = prepared?.errors[index][key];
              return <label className={catalogStyles.field} key={key}>{key === "name" ? "URL name" : "Extra URL"} {index + 1}
                <Input id={inputId} autoComplete="off" spellCheck={false} value={link[key]} disabled={busy || uncertain}
                  aria-invalid={!!issue} aria-describedby={issue ? `${inputId}-error` : undefined}
                  onChange={event => setLinks(links.map(item => item === link ? { ...item, [key]: event.target.value } : item))} />
                {issue && <span role="alert" id={`${inputId}-error`}>{issue}</span>}
              </label>;
            })}
            <Button type="button" aria-label={`Remove URL ${index + 1}`} disabled={busy || uncertain} onClick={() => {
              const neighbor = links[index + 1] ?? links[index - 1];
              setLinks(links.filter(item => item !== link));
              if (neighbor) document.getElementById(`extra-${neighbor.key}-name`)?.focus();
              else addButton.current?.focus();
            }}>Remove</Button>
          </div>)}
        </>}
        </div>
        {parent && <div className={catalogStyles.add}>
            <Button ref={addButton} type="button" disabled={busy || uncertain || links.length >= extraUrlLimit} onClick={() => {
              const key = nextKey.current++;
              setLinks([...links, { key, name: "", url: "" }]);
              requestAnimationFrame(() => document.getElementById(`extra-${key}-name`)?.focus());
            }}>Add URL</Button>
            <span>{links.length} of {extraUrlLimit} extra URLs</span>
        </div>}
      </>}
      {error && <p role="alert">{error}</p>}
      <TableActions><Button type="button" disabled={busy} onClick={close}>Cancel</Button>
        {conflict && <Button type="button" disabled={busy} onClick={find}>Find existing design</Button>}
        <Button type="submit" disabled={busy} className={styles.primary}>{uncertain ? "Check saved record" : toggle ? action : "Save"}</Button></TableActions>
    </form>
  </Modal>;
}
