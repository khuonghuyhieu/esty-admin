import type { PoolClient } from 'pg';
import { AppError } from '../app-foundation/application/errors.js';
import { uuid } from '../app-foundation/application/validation.js';
import type { Operation } from './operations.js';
import type { Definition } from './definitions.js';
import { bpDefinition, isBpSeed, ordinaryVersionSql, soleActiveTemplateSql } from './order-bp.js';
import type { RunPreview } from './runs.js';
import { catalogRevision, usesCatalog } from './design-snapshot.js';

export type Reserved = Extract<Operation, { state: 'reserved' }>;
export type Scope = Pick<Operation, 'workspaceId' | 'actorId' | 'shopId'>;
type Group = Reserved['groups'][number];
type Version = Pick<Group, 'supplierId' | 'versionId' | 'supplierRevision' | 'assignmentRevision' |
  'configurationRevision' | 'templateRevision' | 'routingRevision'> & {
    name: string; code: string; templateId: string; definition: Definition; builtinBp: boolean;
  };
type Run = { runId: string; preview: RunPreview; digest: string };

export async function loadOperations(client: PoolClient, scope: Scope, ids: string[]) {
  const result = new Map<string, Operation>();
  if (!ids.length) return result;
  const keys = await client.query<Operation>(`SELECT id AS "operationId", state, source, request_digest AS "requestDigest",
    connection_revision AS "connectionRevision",run_id AS "runId",run_revision AS "runRevision"
    FROM app_private.supplier_operations WHERE workspace_id=$1 AND actor_id=$2 AND shop_id=$3 AND id=ANY($4::uuid[])
    ORDER BY id FOR UPDATE`, [scope.workspaceId, scope.actorId, scope.shopId, ids]);
  const groups = new Map<string, Group[]>();
  for (const key of keys.rows) {
    if (key.state === 'reserved') {
      const attempts: Group[] = [];
      groups.set(key.operationId, attempts);
      result.set(key.operationId, { ...scope, ...key, runId: key.runId ?? undefined, runRevision: key.runRevision ?? undefined, groups: attempts });
    } else result.set(key.operationId, { ...scope, state: key.state, operationId: key.operationId });
  }
  if (groups.size) {
    // Execution-only predecessors lack this column. Never reference it on their SQL path.
    const hasCatalog = (await client.query(`SELECT 1 FROM pg_catalog.pg_attribute
      WHERE attrelid='app_private.supplier_groups'::regclass AND attname='catalog_revision' AND NOT attisdropped`)).rowCount;
    const rows = await client.query<Group & { operationId: string }>(`SELECT operation_id AS "operationId",group_id AS "groupId",
      ${hasCatalog ? 'catalog_revision AS "catalogRevision",' : ''}
      attempt_id AS "attemptId",supplier_id AS "supplierId",version_id AS "versionId",supplier_revision AS "supplierRevision",
      assignment_revision AS "assignmentRevision",configuration_revision AS "configurationRevision",template_revision AS "templateRevision",
      routing_revision AS "routingRevision",grid_digest AS "gridDigest",identity_digest AS "identityDigest",state,
      failure_code AS code,output_id AS "outputId",retry_of AS "retryOf" FROM app_private.supplier_groups
      WHERE workspace_id=$1 AND operation_id=ANY($2::uuid[]) ORDER BY operation_id,ordinal FOR UPDATE`, [scope.workspaceId, [...groups.keys()]]);
    for (const { operationId, catalogRevision, ...group } of rows.rows) {
      groups.get(operationId)!.push(catalogRevision == null ? group : { ...group,catalogRevision });
    }
  }
  return result;
}

export async function loadCurrent(client: PoolClient, scope: Scope, connectionRevision: number,
  versionIds: string[], runId?: string, prior = new Map<string, Operation>(), reservedAttempt?: Group) {
  const { workspaceId, actorId, shopId } = scope;
  const attempts = [...prior.values()].flatMap(op => op.state === 'reserved' ? op.groups.map(g => g.attemptId) : []);
  const successors = new Set(attempts.length ? (await client.query<{ retry_of: string }>(`SELECT retry_of FROM app_private.supplier_groups
    WHERE workspace_id=$1 AND retry_of=ANY($2::uuid[])`, [workspaceId, attempts])).rows.map(row => row.retry_of) : []);
  let run: Run | undefined;
  if (runId) {
    const row = (await client.query<{ document: Pick<Run, 'preview' | 'digest'>; revision: number; connection_revision: number }>(
      `SELECT document,revision,connection_revision FROM app_private.supplier_runs
       WHERE workspace_id=$1 AND actor_id=$2 AND shop_id=$3 AND id=$4 FOR UPDATE`, [workspaceId, actorId, shopId, uuid(runId)])).rows[0];
    if (row?.document.preview && row.document.preview.revision === row.revision && row.document.preview.connectionRevision === row.connection_revision) {
      run = { runId, preview: row.document.preview, digest: row.document.digest };
      if (!versionIds.length) versionIds = run.preview.groups.map(group => group.versionId);
    }
  }
  const rows = await client.query<Version>(`SELECT s.name,s.code,s.builtin_bp AS "builtinBp",s.id AS "supplierId",s.revision AS "supplierRevision",
    CASE WHEN s.builtin_bp THEN b.revision ELSE s.configuration_revision END AS "configurationRevision",
    s.routing_revision AS "routingRevision",coalesce(b.revision,a.revision) AS "assignmentRevision",
    t.id AS "templateId",t.revision AS "templateRevision",v.id AS "versionId",v.definition FROM app_private.suppliers s
    LEFT JOIN app_private.supplier_assignments a ON (a.workspace_id,a.supplier_id)=(s.workspace_id,s.id) AND a.shop_id=$2
    LEFT JOIN app_private.bp_assignments b ON s.builtin_bp AND b.workspace_id=s.workspace_id AND b.shop_id=$2
    JOIN app_private.supplier_templates t ON (t.workspace_id,t.supplier_id)=(s.workspace_id,s.id)
    JOIN app_private.supplier_versions v ON (v.workspace_id,v.template_id,v.id)=(t.workspace_id,t.id,t.current_version_id)
    WHERE s.workspace_id=$1 AND s.active AND coalesce(b.enabled,a.enabled) AND ${soleActiveTemplateSql} AND v.id=ANY($3::uuid[])
      AND (v.id=$4::uuid OR (${ordinaryVersionSql}))`,
  [workspaceId, shopId, versionIds, reservedAttempt?.versionId ?? null]);
  for (const row of rows.rows) {
    if (isBpSeed(row.definition,row.builtinBp)) row.definition = bpDefinition;
  }
  const versions = new Map(rows.rows.map(row => [row.versionId, row]));
  const snapshot = rows.rows.some(row => usesCatalog(row.definition)) ? await catalogRevision(client,workspaceId) : undefined;
  return { connectionRevision, versions, run, catalogRevision:snapshot, retry(operationId: string, groupId: string) {
    const operation = prior.get(operationId);
    if (operation?.state !== 'reserved') return undefined;
    const group = operation.groups.find(item => item.groupId === groupId);
    return { operation, hasSuccessor: !!group && successors.has(group.attemptId) };
  } };
}

export function required<T>(value: T | undefined): T {
  if (!value) throw new AppError('not_found');
  return value;
}

export async function persistReservation(client: PoolClient, op: Reserved) {
  await client.query(`UPDATE app_private.supplier_operations SET state='reserved',source=$3,request_digest=$4,
    connection_revision=$5,run_id=$6,run_revision=$7 WHERE workspace_id=$1 AND id=$2 AND state='issued'`,
  [op.workspaceId, op.operationId, op.source, op.requestDigest, op.connectionRevision, op.runId, op.runRevision]);
  const mapped = op.groups.some(group => group.catalogRevision !== undefined);
  await client.query(`INSERT INTO app_private.supplier_groups(workspace_id,operation_id,group_id,ordinal,attempt_id,
    supplier_id,version_id,supplier_revision,assignment_revision,configuration_revision,template_revision,routing_revision,
    grid_digest,identity_digest,retry_of${mapped ? ',catalog_revision' : ''})
    SELECT $1,$2,g->>'groupId',n,(g->>'attemptId')::uuid,(g->>'supplierId')::uuid,(g->>'versionId')::uuid,
      (g->>'supplierRevision')::int,(g->>'assignmentRevision')::int,(g->>'configurationRevision')::int,
      (g->>'templateRevision')::int,(g->>'routingRevision')::int,g->>'gridDigest',g->>'identityDigest',(g->>'retryOf')::uuid
      ${mapped ? ",(g->>'catalogRevision')::int" : ''}
    FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS manifest(g,n)`, [op.workspaceId, op.operationId, JSON.stringify(op.groups)]);
}

export async function settle(client: PoolClient, op: Reserved, groupId: string) {
  const group = required(op.groups.find(g => g.groupId === groupId));
  const result = await client.query(`UPDATE app_private.supplier_groups SET state=$4,failure_code=$5,output_id=$6
    WHERE workspace_id=$1 AND operation_id=$2 AND attempt_id=$3 AND state='pending'`,
  [op.workspaceId, op.operationId, group.attemptId, group.state, group.state === 'failed' ? group.code : null,
    group.state === 'saved' ? group.outputId : null]);
  if (result.rowCount !== 1) throw new AppError('revision_conflict');
}
