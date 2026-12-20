import type { PoolClient } from 'pg';
import { AppError } from '../app-foundation/application/errors.js';
import type { Schema } from './configuration.js';
import type { Definition } from './definitions.js';

export type Asset = Schema['FulfillmentDesignAsset'];
type LockedAsset = Partial<Asset>;

export function extraName(value: unknown) {
  if (typeof value !== 'string' || !value.isWellFormed() || /\p{Cc}/u.test(value)) throw new AppError('invalid_request');
  const name = value.trim().normalize('NFC');
  if (!name || name.length > 120 || [...name].length > 60) throw new AppError('invalid_request');
  return name;
}

// Only final cells are available for files. Never infer a SKU from a transform or an editable column.
export function lockedAsset(definition: Definition, cells: readonly string[]) {
  const match: LockedAsset = {};
  for (const {map,editable,position} of definition.columns) {
    if (editable !== false) continue;
    const value = cells[position-1]!;
    if (map.op === 'source' && map.field === 'sku') {
      if (match.code !== undefined && match.code !== value) throw new AppError('invalid_export');
      match.code = value;
    }
    if (map.op !== 'designCatalog' || !value) continue;
    if (map.field === 'designUrl' || map.field === 'mockupUrl') {
      if (match[map.field] !== undefined && match[map.field] !== value) throw new AppError('invalid_export');
      match[map.field] = value;
    } else {
      const name = map.field.slice(6);
      const extras = match.extraUrls ??= [];
      const previous = extras.find(entry => entry.name === name);
      if (previous && previous.url !== value) throw new AppError('invalid_export');
      if (!previous) extras.push({name,url:value});
    }
  }
  return match.designUrl || match.mockupUrl || match.extraUrls ? match : undefined;
}

// A single active design must satisfy all disclosed locked fields for each line.
// The caller holds the same workspace lock used to validate the snapshot and persist the reservation.
export async function requireLockedAssets(client: PoolClient, workspace: string, matches: readonly LockedAsset[]) {
  if (!matches.length) return;
  const rejected = await client.query(`SELECT 1 FROM jsonb_to_recordset($2::jsonb)
    AS wanted(code text, "designUrl" text, "mockupUrl" text, "extraUrls" jsonb)
    WHERE NOT EXISTS (
      SELECT 1 FROM app_private.designs d
      JOIN app_private.design_catalogs c ON (c.workspace_id,c.id)=(d.workspace_id,d.catalog_id)
      WHERE d.workspace_id=$1 AND NOT d.archived AND NOT c.archived
        AND (wanted.code IS NULL OR d.code=wanted.code COLLATE "C")
        AND (wanted."designUrl" IS NULL OR d.design_url=wanted."designUrl" COLLATE "C")
        AND (wanted."mockupUrl" IS NULL OR d.mockup_url=wanted."mockupUrl" COLLATE "C")
        AND (wanted."extraUrls" IS NULL OR d.extra_urls @> wanted."extraUrls")
    ) LIMIT 1`,[workspace,JSON.stringify(matches)]);
  if (rejected.rowCount) throw new AppError('invalid_export');
}
export function snapshotNumber(value: unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 2147483647) throw new AppError('invalid_request');
  return value;
}
export function usesCatalog(definition: Definition) {
  return definition.columns.some(column => column.map.op === 'designCatalog');
}
// Call only under the repository workspace lock, shared by management and export.
export async function catalogRevision(client: PoolClient, workspace: string) {
  return (await client.query<{revision:number}>('SELECT revision FROM app_private.design_catalog_state WHERE workspace_id=$1',[workspace])).rows[0]?.revision ?? 0;
}
export async function matchingAssets(client: PoolClient, workspace: string, skus: readonly (string | null | undefined)[]) {
  const codes = new Set(skus.filter((sku): sku is string => typeof sku === 'string' && !!sku && sku.isWellFormed() && !sku.includes('\0')));
  const assets = new Map<string,Asset | null>();
  if (!codes.size) return assets;
  const result = await client.query<Asset>(`SELECT d.code,d.design_url AS "designUrl",d.mockup_url AS "mockupUrl",d.extra_urls AS "extraUrls"
    FROM unnest($2::text[]) AS sku(value) JOIN app_private.designs d ON d.workspace_id=$1
      AND app_private.design_code_digest(d.code)=app_private.design_code_digest(sku.value) AND d.code=sku.value
    JOIN app_private.design_catalogs c ON (c.workspace_id,c.id)=(d.workspace_id,d.catalog_id)
    WHERE NOT d.archived AND NOT c.archived`,[workspace,[...codes]]);
  for (const asset of result.rows) assets.set(asset.code,assets.has(asset.code) ? null : asset);
  return assets;
}
