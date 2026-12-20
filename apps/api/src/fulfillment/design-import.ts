import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { AppError } from '../app-foundation/application/errors.js';
import type { Schema } from './configuration.js';
import { catalogRevision } from './design-snapshot.js';

type Row = Schema['FulfillmentDesignImportRow'];
type Result = Schema['FulfillmentDesignImportResult'];
type Catalog = { name:string; id:string; archived:boolean; ambiguous:boolean };
type Match = { code:string; id:string; catalog:string; archived:boolean; revision:number; changed:boolean; overflow:boolean };

const fields = `code text, name text, "designUrl" text, "mockupUrl" text, "extraUrls" jsonb`;
// Keep old positions, replace links in place and append new names in sheet order.
// Compare on the server so a tiny patch never returns 500 full galleries to Node.
const merged = `CASE WHEN COALESCE(jsonb_array_length(r."extraUrls"),0)=0 THEN d.extra_urls ELSE (
  SELECT jsonb_agg(COALESCE(incoming.item,prior.item) ORDER BY prior.pos NULLS LAST,incoming.pos)
  FROM jsonb_array_elements(d.extra_urls) WITH ORDINALITY prior(item,pos)
  FULL JOIN jsonb_array_elements(r."extraUrls") WITH ORDINALITY incoming(item,pos)
    ON (prior.item->>'name') COLLATE "C" = incoming.item->>'name'
) END`;

// Caller holds the repository workspace lock through the final snapshot advance.
export async function importDesigns(client: PoolClient, workspace: string, input: Schema['FulfillmentDesignImport']): Promise<Result> {
  const revision = await catalogRevision(client,workspace);
  if (input.mode === 'apply' && input.expectedRevision !== revision) throw new AppError('revision_conflict');
  const result: Result = {revision,applied:false,catalogsCreated:0,created:0,updated:0,unchanged:0,issues:[]};
  const codes = new Set<string>(), duplicates = new Set<string>(), names = new Set<string>();
  for (const {catalog,code} of input.rows) {
    names.add(catalog);
    if (codes.has(code)) duplicates.add(code);
    codes.add(code);
  }
  const groups = await client.query<Catalog>(`SELECT name COLLATE "C" AS name,min(id::text) AS id,
    bool_or(archived) AS archived,count(*)>1 AS ambiguous FROM app_private.design_catalogs
    WHERE workspace_id=$1 AND name COLLATE "C"=ANY($2::text[]) GROUP BY name COLLATE "C"`,[workspace,[...names]]);
  const catalogs = new Map(groups.rows.map(group => [group.name,group]));
  const matches = await client.query<Match>(`SELECT d.code,d.id,d.catalog_id AS catalog,d.revision,
      d.archived OR c.archived AS archived,jsonb_array_length(m.links)>50 AS overflow,
      (COALESCE(r.name,d.name) IS DISTINCT FROM d.name OR COALESCE(r."designUrl",d.design_url)<>d.design_url
       OR COALESCE(r."mockupUrl",d.mockup_url) IS DISTINCT FROM d.mockup_url OR m.links<>d.extra_urls) AS changed
    FROM jsonb_to_recordset($2::jsonb) AS r(${fields})
    JOIN app_private.designs d ON d.workspace_id=$1 AND d.code=r.code
      AND app_private.design_code_digest(d.code)=app_private.design_code_digest(r.code)
    JOIN app_private.design_catalogs c ON (c.workspace_id,c.id)=(d.workspace_id,d.catalog_id)
    CROSS JOIN LATERAL (SELECT ${merged} AS links) m`,[workspace,JSON.stringify(input.rows)]);
  const existing = new Map(matches.rows.map(match => [match.code,match]));
  const missing = new Map<string,string>();
  const inserts: (Row & {id:string; catalogId:string})[] = [], updates: (Row & {id:string})[] = [];
  for (const row of input.rows) {
    const group = catalogs.get(row.catalog), old = existing.get(row.code);
    const issue = duplicates.has(row.code) ? 'duplicate_code' : group?.ambiguous ? 'ambiguous_catalog'
      : group?.archived || old?.archived ? 'archived' : old && old.catalog !== group?.id ? 'different_catalog'
      : !old && !row.designUrl ? 'missing_design_url' : old?.overflow ? 'too_many_urls' : undefined;
    if (issue) result.issues.push({row:row.row,code:issue});
    else if (!old) {
      const catalogId = group?.id ?? missing.get(row.catalog) ?? randomUUID();
      if (!group) missing.set(row.catalog,catalogId);
      inserts.push({...row,id:randomUUID(),catalogId});
    } else if (old.changed) updates.push({...row,id:old.id});
    else result.unchanged++;
  }
  result.catalogsCreated = missing.size;
  result.created = inserts.length;
  result.updated = updates.length;
  if (input.mode === 'preview' || result.issues.length) return result;
  if (updates.some(row => existing.get(row.code)!.revision === 2147483647)) throw new AppError('revision_conflict');
  if (missing.size) await client.query(`INSERT INTO app_private.design_catalogs(workspace_id,id,name)
    SELECT $1,id,name FROM unnest($2::uuid[],$3::text[]) AS g(id,name)`,[workspace,[...missing.values()],[...missing.keys()]]);
  if (inserts.length) await client.query(`INSERT INTO app_private.designs(workspace_id,id,catalog_id,code,name,design_url,mockup_url,extra_urls)
    SELECT $1,id,"catalogId",code,name,"designUrl","mockupUrl",COALESCE("extraUrls",'[]'::jsonb)
    FROM jsonb_to_recordset($2::jsonb) AS r(id uuid,"catalogId" uuid,${fields})`,[workspace,JSON.stringify(inserts)]);
  if (updates.length) await client.query(`UPDATE app_private.designs d SET name=COALESCE(r.name,d.name),
    design_url=COALESCE(r."designUrl",d.design_url),mockup_url=COALESCE(r."mockupUrl",d.mockup_url),
    extra_urls=${merged},revision=d.revision+1 FROM jsonb_to_recordset($2::jsonb) AS r(id uuid,${fields})
    WHERE d.workspace_id=$1 AND d.id=r.id`,[workspace,JSON.stringify(updates)]);
  result.applied = true;
  return result;
}
