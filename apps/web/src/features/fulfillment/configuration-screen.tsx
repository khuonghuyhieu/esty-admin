"use client";

import { Button, Input, Panel, Select, Textarea } from "@/components/ui";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useAppSession } from "../app-session/session-provider";
import { configurationIssue, type CatalogPreview, type Configuration, type Variant } from "./model";
import Link from "next/link";
import { Notice, useFulfillment, useUnsavedWarning } from "./shared";
import { FulfillmentFailure } from "./client";
import styles from "./fulfillment.module.css";

function ConfigurationEditor({ generation }: { generation: string }) {
  const { run, busy, message, setMessage, denied } = useFulfillment(generation);
  const [saved, setSaved] = useState<Configuration | null>(null);
  const [draft, setDraft] = useState<Configuration | null>(null);
  const [csv, setCsv] = useState("");
  const [catalog, setCatalog] = useState<CatalogPreview | null>(null);
  const [sample, setSample] = useState<Variant[]>([{ option: "", value: "" }]);
  const [sampleSku, setSampleSku] = useState("");
  const [match, setMatch] = useState<{ sku: string; artworkUrl: string; issues: string[] } | null>(null);
  const [filter, setFilter] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const csvInputVersion = useRef(0);
  const dirty = !!draft && !!saved && (draft.shopId !== saved.shopId || draft.enabled !== saved.enabled || JSON.stringify(draft.rules) !== JSON.stringify(saved.rules) || JSON.stringify(draft.artwork) !== JSON.stringify(saved.artwork));
  useUnsavedWarning(dirty);
  const load = useEffectEvent(() => { void run(client => client.configuration(), value => { setSaved(value); setDraft(structuredClone(value)); }); });
  useEffect(() => { load(); return () => { csvInputVersion.current += 1; }; }, []);
  function update(patch: Partial<Configuration>) { setDraft(value => value ? { ...value, ...patch } : value); setMatch(null); setCatalog(null); }
  function updateRule(index: number, patch: Partial<Configuration["rules"][number]>) {
    update({ rules: draft!.rules.map((rule, i) => i === index ? { ...rule, ...patch } : rule) });
  }
  if (denied) return <Notice message={message} />;
  return <>
    <div className={styles.intro}><div><h2>BurgerPrints settings</h2><p>Map variant combinations to BP SKUs and design codes to artwork.</p></div><span className={styles.badge}>Owner only</span></div>
    <Notice message={message} busy={busy} />
    {!draft ? <Button type="button" disabled={busy} onClick={() => void run(client => client.configuration(), value => { setSaved(value); setDraft(value); })}>Check availability</Button> : <>
      <form ref={form} noValidate onSubmit={event => {
        event.preventDefault();
        const section = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value;
        if (section !== "assignment" && section !== "rules" && section !== "artwork") return;
        const input = { ...saved!, revision: draft.revision, mappingRevision: draft.mappingRevision, artworkRevision: draft.artworkRevision, ...(section === "assignment" ? { shopId: draft.shopId, enabled: draft.enabled } : section === "rules" ? { rules: draft.rules } : { artwork: draft.artwork }) };
        const issue = configurationIssue(input);
        if (issue) { setMessage(issue); form.current?.querySelector<HTMLInputElement>("input:invalid")?.focus(); return; }
        void run(client => client.saveConfiguration(input, section), value => {
          const keepRules = section !== "rules" && JSON.stringify(draft.rules) !== JSON.stringify(saved!.rules);
          const keepArtwork = section !== "artwork" && JSON.stringify(draft.artwork) !== JSON.stringify(saved!.artwork);
          const keepAssignment = section !== "assignment" && (draft.shopId !== saved!.shopId || draft.enabled !== saved!.enabled);
          setDraft({ ...value,
            ...(keepAssignment ? { shopId: draft.shopId, enabled: draft.enabled, revision: value.shopId === saved!.shopId && value.enabled === saved!.enabled ? value.revision : draft.revision } : {}),
            ...(keepRules ? { rules: draft.rules, mappingRevision: JSON.stringify(value.rules) === JSON.stringify(saved!.rules) ? value.mappingRevision : draft.mappingRevision } : {}),
            ...(keepArtwork ? { artwork: draft.artwork, artworkRevision: JSON.stringify(value.artwork) === JSON.stringify(saved!.artwork) ? value.artworkRevision : draft.artworkRevision } : {}),
          });
          setSaved(value); setMatch(null); setCatalog(null);
        }, `${section === "assignment" ? "Shop assignment" : section === "rules" ? "Variant rules" : "Artwork"} saved. Other sections are saved separately. Existing exports are unchanged.`);
      }}>
        <fieldset disabled={busy} className={styles.panel}>
          <legend>Shop assignment</legend>
          <p>Configure BurgerPrints for one connected Etsy shop. No supplier account connection is required for CSV export.</p>
          <div className={styles.twoColumns}>
            <label className={styles.field}>Connected Etsy shop<Select name="assigned-shop" value={draft.shopId ?? ""} onChange={event => update({ shopId: event.target.value || null })}><option value="">Choose a shop</option>{draft.shops.map(shop => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</Select></label>
            <label className={styles.check}><Input name="assignment-enabled" type="checkbox" checked={draft.enabled} onChange={event => update({ enabled: event.target.checked })} />Use BurgerPrints for this shop</label>
          </div>
          <Button type="submit" value="assignment" className={styles.primary}>Save assignment</Button>
        </fieldset>
        <fieldset disabled={busy || !saved?.enabled || !saved?.shopId} className={styles.panel}>
          <legend>Variant rules <span className={styles.column}>Column E</span></legend>
          <p>Enter one Option:Value per field. The first colon separates the option from its value. Case matters; order does not. Multiple matches require manual review.</p>
          {draft.rules.map((rule, ruleIndex) => <div key={ruleIndex} className={styles.rule}>
            <div className={styles.sectionHeading}><h3>Rule {ruleIndex + 1}</h3><Button type="button" onClick={() => update({ rules: draft.rules.filter((_, i) => i !== ruleIndex) })}>Remove rule {ruleIndex + 1}</Button></div>
            <label className={styles.field}>Match mode<Select aria-label={`Rule ${ruleIndex + 1} match mode`} value={rule.matchMode ?? "subset"}
              onChange={event => updateRule(ruleIndex, event.target.value === "exact" ? { matchMode: "exact" } : { matchMode: "subset", ignoredLabels: undefined })}>
              <option value="subset">Subset — allow extra options</option><option value="exact">Exact — only these options except ignored labels</option>
            </Select></label>
            {rule.matchMode === "exact" && <>
              {(rule.ignoredLabels ?? []).map((label, index, labels) => <div className={styles.actions} key={index}>
                <label className={styles.field}>Ignored label<Input required maxLength={128} aria-label={`Rule ${ruleIndex + 1} ignored label ${index + 1}`} value={label} placeholder="Personalization"
                  onChange={event => updateRule(ruleIndex, { ignoredLabels: labels.map((entry, i) => i === index ? event.target.value : entry) })} /></label>
                <Button type="button" onClick={() => updateRule(ruleIndex, { ignoredLabels: labels.filter((_, i) => i !== index) })}>Remove ignored label {index + 1}</Button>
              </div>)}
              <Button type="button" disabled={rule.ignoredLabels?.length === 10} onClick={() => updateRule(ruleIndex, { ignoredLabels: [...(rule.ignoredLabels ?? []), ""] })}>Add ignored label to rule {ruleIndex + 1}</Button>
            </>}
            {rule.variants.map((pair, pairIndex) => <div key={pairIndex} className={styles.actions}>
              <label className={styles.field}>Option:Value<Input aria-label={`Rule ${ruleIndex + 1} Option:Value ${pairIndex + 1}`} name={`pair-${ruleIndex}-${pairIndex}`} autoComplete="off" required
                value={pair.value ? `${pair.option}:${pair.value}` : pair.option} placeholder="Pack:Single" onChange={event => {
                  const text = event.target.value, colon = text.indexOf(":");
                  const next = colon < 0 || colon === text.length - 1 ? { option: text, value: "" } : { option: text.slice(0, colon), value: text.slice(colon + 1) };
                  updateRule(ruleIndex, { variants: rule.variants.map((entry, i) => i === pairIndex ? next : entry) });
                }} /></label>
              <Button type="button" disabled={rule.variants.length === 1} aria-label={`Remove pair ${pairIndex + 1} from rule ${ruleIndex + 1}`} onClick={() => update({ rules: draft.rules.map((entry, i) => i === ruleIndex ? { ...entry, variants: entry.variants.filter((_, j) => j !== pairIndex) } : entry) })}>Remove pair</Button>
            </div>)}
            <div className={styles.actions}><Button type="button" disabled={rule.variants.length === 10} onClick={() => updateRule(ruleIndex, { variants: [...rule.variants, { option: "", value: "" }] })}>Add option to rule {ruleIndex + 1}</Button>
              <label className={styles.field}>BP SKU<Input aria-label={`Rule ${ruleIndex + 1} BP SKU`} name={`sku-${ruleIndex}`} list="bp-catalog" autoComplete="off" spellCheck={false} required value={rule.sku} onChange={event => update({ rules: draft.rules.map((entry, i) => i === ruleIndex ? { ...entry, sku: event.target.value } : entry) })} /></label></div>
          </div>)}
          <datalist id="bp-catalog">{draft.catalog.map(row => <option key={row.sku} value={row.sku}>{row.product} / {row.color} / {row.size}</option>)}</datalist>
          <Button type="button" onClick={() => update({ rules: [...draft.rules, { variants: [{ option: "", value: "" }], sku: "" }] })}>Add variant rule</Button>
          <Button type="submit" value="rules" className={styles.primary}>Save variant rules</Button>
        </fieldset>
        <fieldset disabled={busy || !saved?.enabled || !saved?.shopId} className={styles.panel}>
          <legend>Front artwork <span className={styles.column}>Columns O and Q</span></legend>
          <p>Use a print file for Design Front URL. Codes are text: 01 is not 1.</p>
          <p>CSV and XLSX imports use Mockup Front URL for column Q. Leave it blank to use Design Front URL. Direct Etsy orders still use the purchased-item mockup.</p>
          {draft.artwork.map((entry, index) => <div key={index} className={styles.actions}>
            <label className={styles.field}>Design code<Input aria-label={`Artwork ${index + 1} code`} name={`code-${index}`} autoComplete="off" spellCheck={false} required value={entry.code} onChange={event => update({ artwork: draft.artwork.map((row, i) => i === index ? { ...row, code: event.target.value } : row) })} placeholder="01…" /></label>
            <label className={styles.field}>Design Front URL<Input aria-label={`Artwork ${index + 1} Design Front URL`} name={`artwork-${index}`} type="url" autoComplete="off" spellCheck={false} required value={entry.url} onChange={event => update({ artwork: draft.artwork.map((row, i) => i === index ? { ...row, url: event.target.value } : row) })} /></label>
            <label className={styles.field}>Mockup Front URL (optional)<Input aria-label={`Artwork ${index + 1} Mockup Front URL`} name={`mockup-${index}`} type="url" autoComplete="off" spellCheck={false} value={entry.mockupFrontUrl ?? ""} onChange={event => update({ artwork: draft.artwork.map((row, i) => i === index ? { ...row, mockupFrontUrl: event.target.value || undefined } : row) })} /></label>
            <Button type="button" onClick={() => update({ artwork: draft.artwork.filter((_, i) => i !== index) })}>Remove artwork {index + 1}</Button>
          </div>)}
          <Button type="button" onClick={() => update({ artwork: [...draft.artwork, { code: "", url: "" }] })}>Add artwork</Button>
          <Button type="submit" value="artwork" className={styles.primary}>Save artwork</Button>
        </fieldset>
        <div className={styles.actions}><Button disabled={busy} type="button" onClick={() => void run(client => client.configuration(), value => { setSaved(value); setDraft(structuredClone(value)); setMatch(null); setCatalog(null); }, "Latest settings loaded; unsaved changes discarded.")}>Reload saved settings</Button><span>{dirty ? "Unsaved changes" : "All changes saved"}</span></div>
      </form>
      <Panel className={styles.panel} aria-labelledby="sample-heading"><h2 id="sample-heading">Try a sample item</h2><p>Uses saved settings only. Enter the purchased variations and original Etsy SKU.</p>
        {sample.map((pair, index) => <div className={styles.variant} key={index}>
          <label className={styles.field}>Sample option<Input name={`sample-option-${index}`} aria-label={`Sample option ${index + 1}`} autoComplete="off" value={pair.option} onChange={event => { setSample(rows => rows.map((row, i) => i === index ? { ...row, option: event.target.value } : row)); setMatch(null); }} /></label>
          <label className={styles.field}>Sample value<Input name={`sample-value-${index}`} aria-label={`Sample value ${index + 1}`} autoComplete="off" value={pair.value} onChange={event => { setSample(rows => rows.map((row, i) => i === index ? { ...row, value: event.target.value } : row)); setMatch(null); }} /></label>
          <Button type="button" disabled={sample.length === 1} onClick={() => { setSample(rows => rows.filter((_, i) => i !== index)); setMatch(null); }}>Remove sample pair {index + 1}</Button>
        </div>)}
        <div className={styles.actions}><Button onClick={() => { setSample(rows => [...rows, { option: "", value: "" }]); setMatch(null); }}>Add sample option</Button><label className={styles.field}>Sample Etsy SKU<Input name="sample-sku" autoComplete="off" spellCheck={false} value={sampleSku} onChange={event => { setSampleSku(event.target.value); setMatch(null); }} /></label><Button disabled={busy || dirty || !saved?.enabled || !saved?.shopId} onClick={() => void run(client => client.previewMapping(sample, sampleSku), setMatch)}>Preview sample match</Button></div>
        {dirty && <p>Save settings before testing a match.</p>}
        {match && <div role="status" className={styles.result}><p>BP SKU: <strong>{match.sku || "Unresolved"}</strong></p><p>Front artwork: {match.artworkUrl || "Unresolved"}</p>{match.issues.map(issue => <p key={issue}>{issue}</p>)}</div>}
      </Panel>
      <Panel className={styles.panel} aria-labelledby="catalog-heading"><h2 id="catalog-heading">Catalog lookup and optional import</h2><p>Paste or choose a CSV with sku, product, facility, color and size headers. Preview changes before applying them.</p>
        <label className={styles.field}>Find a catalog SKU<Input name="catalog-search" type="search" autoComplete="off" value={filter} onChange={event => setFilter(event.target.value)} /></label>
        <p className={styles.hint}>Searching {draft.catalog.length} loaded SKUs. Load the next page to include more.</p>
        <ul className={styles.catalog}>{draft.catalog.filter(row => `${row.sku} ${row.product} ${row.color} ${row.size}`.toLowerCase().includes(filter.toLowerCase())).map(row => <li key={row.sku}><strong>{row.sku}</strong> {row.product} / {row.color} / {row.size}</li>)}</ul>
        {draft.catalogNextOffset !== null && <Button disabled={busy} onClick={() => void run(async client => { const page = await client.catalogPage(draft.catalogNextOffset!);
        if (page.revision !== draft.catalogRevision) throw new FulfillmentFailure("revision_conflict");
        return page; }, page => {
          const catalog = [...draft.catalog, ...page.items.filter(row => !draft.catalog.some(old => old.sku === row.sku))];
          setDraft({ ...draft, catalog, catalogNextOffset: page.nextOffset });
          setSaved(value => value ? { ...value, catalog, catalogNextOffset: page.nextOffset } : value);
        })}>Load more catalog SKUs</Button>}
        <label className={styles.field}>Catalog CSV file<Input name="catalog-file" type="file" accept=".csv,text/csv" disabled={busy || dirty} onChange={event => {
          const version = ++csvInputVersion.current;
          const file = event.target.files?.[0]; setCatalog(null); setCsv("");
          if (!file) return;
          if (file.size > 1_000_000) { setMessage("Choose a CSV smaller than 1 MB."); return; }
          void file.text().then(value => { if (version === csvInputVersion.current) setCsv(value); })
            .catch(() => { if (version === csvInputVersion.current) setMessage("The file could not be read. Paste the CSV instead."); });
        }} /></label>
        <label className={styles.field}>Paste catalog CSV<Textarea name="catalog-csv" rows={5} autoComplete="off" spellCheck={false} value={csv} onChange={event => { csvInputVersion.current += 1; setCsv(event.target.value); setCatalog(null); }} /></label>
        <Button disabled={busy || dirty || !csv.trim() || !saved?.enabled || !saved?.shopId} onClick={() => void run(client => client.previewCatalog(csv, draft.catalogRevision), setCatalog)}>Preview catalog import</Button>
        {catalog && <div className={styles.result}><h3>{catalog.items.length} catalog rows</h3><p>Affected references: {catalog.affectedReferences.join(", ") || "None"}</p>{catalog.issues.map(issue => <p key={issue} role="alert">{issue}</p>)}<ul className={styles.catalog}>{catalog.items.map((row, index) => <li key={index}>{row.sku} / {row.product} / {row.color} / {row.size}</li>)}</ul><Button disabled={busy || catalog.issues.length > 0} onClick={() => void run(client => client.applyCatalog(catalog.id, catalog.revision), value => { setSaved(value); setDraft(value); setCatalog(null); setCsv(""); }, "Catalog applied atomically. Review affected rules before exporting.")}>Apply catalog import</Button></div>}
      </Panel>
    </>}
  </>;
}
export function ConfigurationScreen() {
  const { view, navigate } = useAppSession();
  if (view.phase !== "ready" || !view.me || !view.generation) return null;
  if (view.me.membership.role !== "owner") return <p>Only an Owner can configure BurgerPrints.</p>;
  return <div className={styles.root}>
    <Link className={styles.supplierLink} href="/suppliers" prefetch={false} onNavigate={event => { event.preventDefault(); navigate("/suppliers"); }}>Back to suppliers</Link>
    <ConfigurationEditor key={`${view.generation}:${view.me.workspace.id}`} generation={view.generation} />
  </div>;
}
