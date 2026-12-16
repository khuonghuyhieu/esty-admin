import { createHash } from 'node:crypto';
import type { VerifiedIdentity } from '../app-foundation/adapters/auth-verifier.js';
import { AppError } from '../app-foundation/application/errors.js';
import { record, uuid } from '../app-foundation/application/validation.js';
import { etsyId } from '../etsy/provider.js';
import type { Schema } from './configuration.js';
import { normalizedDefinition } from './management-definition.js';
import type { FulfillmentRepository } from './repository.js';
import { templateDigest } from './template-versions.js';
import { isBpSeed, ordinaryVersionSql, soleActiveTemplateSql } from './order-bp.js';

type Entry = Schema['FulfillmentDirectory']['suppliers'][number];

function bounded<T>(result: T) {
  if (Buffer.byteLength(JSON.stringify(result)) > 2 * 1024 * 1024) throw new AppError('too_large');
  return result;
}

export class SupplierDirectory {
  constructor(private readonly repo: FulfillmentRepository) {}

  list(identity: VerifiedIdentity, query: unknown, signal: AbortSignal) {
    const input = record(query,['shopId','cursor','limit','view'],[]);
    if (input.view !== undefined && input.view !== 'management') throw new AppError('invalid_request');
    const management = input.view === 'management';
    const workspace = this.repo.workspaceId;
    // NULL matches neither assignment join, even when a shop is connected.
    const shop = management && input.shopId === undefined ? null : etsyId(input.shopId);
    const limit = input.limit === undefined ? 20 : Number(input.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50 || (input.limit !== undefined && String(limit) !== input.limit)) {
      throw new AppError('invalid_request');
    }
    const cursorFor = (id: string) => Buffer.from(`${id}:${createHash('sha256').update(`${workspace}:${shop}:${management}:${id}`).digest('hex')}`).toString('base64url');
    let after: string | null = null;
    if (input.cursor !== undefined) {
      if (typeof input.cursor !== 'string') throw new AppError('invalid_request');
      after = uuid(Buffer.from(input.cursor,'base64url').toString().slice(0,36));
      if (cursorFor(after) !== input.cursor) throw new AppError('invalid_request');
    }
    return this.repo.transaction(identity,signal,async client => {
      if (shop !== null && (await this.repo.connectedShop(client)).shop_id !== shop) throw new AppError('reconnect_required');
      if (after && !(await client.query('SELECT id FROM app_private.suppliers WHERE workspace_id=$1 AND id=$2',[workspace,after])).rowCount) {
        throw new AppError('invalid_request');
      }
      const suppliers = (await client.query<Entry>(`SELECT s.id,s.name,s.code,s.active,s.revision,s.builtin_bp AS "builtinBp",
        json_build_object('enabled',coalesce(b.enabled,a.enabled,false),'revision',coalesce(b.revision,a.revision,0)) AS assignment,
        '[]'::json AS templates FROM app_private.suppliers s
        LEFT JOIN app_private.bp_assignments b ON s.builtin_bp AND b.workspace_id=s.workspace_id AND b.shop_id=$2
        LEFT JOIN app_private.supplier_assignments a ON (a.workspace_id,a.supplier_id)=(s.workspace_id,s.id) AND a.shop_id=$2
        WHERE s.workspace_id=$1 AND ($3::uuid IS NULL OR s.id>$3) AND ($5 OR s.active)
        ORDER BY s.id LIMIT $4`,[workspace,shop,after,limit+1,management])).rows;
      const more = suppliers.length > limit;
      if (more) suppliers.pop();
      const entries = new Map(suppliers.map(entry => [entry.id,entry]));
      // Even minimum-size template metadata cannot fit 20,000 entries in one 2 MiB response.
      // Execution-only runtime rights do not include the draft table, even for an empty join.
      const draftJoin = management ? `LEFT JOIN app_private.supplier_template_drafts d
        ON (d.workspace_id,d.template_id)=(t.workspace_id,t.id)
        AND d.base_version_id IS NOT DISTINCT FROM t.current_version_id` : '';
      const templates = await client.query<{ supplier_id:string; item:Entry['templates'][number] }>(`SELECT t.supplier_id,
        json_build_object('id',t.id,'name',t.name,'active',t.active,'revision',t.revision,'currentVersionId',t.current_version_id,
          'format',v.definition->>'format' ${management ? ",'draftRevision',coalesce(d.revision,0)" : ''}) AS item
        FROM app_private.supplier_templates t
        LEFT JOIN app_private.supplier_versions v ON (v.workspace_id,v.id)=(t.workspace_id,t.current_version_id)
        ${draftJoin}
        WHERE t.workspace_id=$1 AND t.supplier_id=ANY($2::uuid[])
          AND ($3 OR (${soleActiveTemplateSql} AND t.current_version_id IS NOT NULL AND ${ordinaryVersionSql}))
        ORDER BY t.id LIMIT 20000`,[workspace,[...entries.keys()],management]);
      for (const {supplier_id,item} of templates.rows) entries.get(supplier_id)!.templates.push(item);
      return bounded({ suppliers,nextCursor:more ? cursorFor(suppliers.at(-1)!.id) : null });
    });
  }

  version(identity: VerifiedIdentity, versionId: string, signal: AbortSignal) {
    const id = uuid(versionId);
    return this.repo.transaction(identity,signal,async client => {
      const row = (await client.query<Schema['FulfillmentVersion'] & { builtin:boolean }>(`SELECT v.id AS "versionId",
        v.template_id AS "templateId",v.supplier_id AS "supplierId",t.revision AS "templateRevision",s.revision AS "supplierRevision",
        CASE WHEN s.builtin_bp THEN coalesce(b.revision,0) ELSE s.configuration_revision END AS "configurationRevision",
        v.digest,v.definition,s.builtin_bp AS builtin FROM app_private.supplier_versions v
        JOIN app_private.supplier_templates t ON (t.workspace_id,t.id)=(v.workspace_id,v.template_id)
        JOIN app_private.suppliers s ON (s.workspace_id,s.id)=(v.workspace_id,v.supplier_id)
        LEFT JOIN app_private.bp_assignments b ON s.builtin_bp AND b.workspace_id=s.workspace_id
        WHERE v.workspace_id=$1 AND v.id=$2`,[this.repo.workspaceId,id])).rows[0];
      if (!row) throw new AppError('not_found');
      const {builtin,...version} = row;
      if (!isBpSeed(version.definition,builtin)) {
        const stored = version.definition;
        if (!('columns' in stored)) throw new AppError('dependency_unavailable');
        const historical = builtin && stored.columns.some(column => column.map.op === 'bpDefault');
        const definition = historical ? stored : normalizedDefinition(stored,id).definition;
        if (templateDigest(definition) !== version.digest) throw new AppError('dependency_unavailable');
      }
      return bounded(version);
    });
  }
}
