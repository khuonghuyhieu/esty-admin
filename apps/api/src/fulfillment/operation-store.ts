import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { VerifiedIdentity } from '../app-foundation/adapters/auth-verifier.js';
import { AppError } from '../app-foundation/application/errors.js';
import { uuid } from '../app-foundation/application/validation.js';
import { etsyId } from '../etsy/provider.js';
import { closeUnseen, commitGroup, failGroup, issueOperation, operationReceipt, OperationSizeError,
  operationStatus, reserveOperation } from './operations.js';
import { loadCurrent, loadOperations, persistReservation, required, settle, type Reserved, type Scope } from './operation-snapshots.js';
import { exportClaims, type FulfillmentRepository } from './repository.js';
import type { RefreshWindow } from './runs.js';
import { lockedAsset, requireLockedAssets } from './design-snapshot.js';

type FinalRow = { receiptId: string; transactionId: string; quantity: number; cells: readonly string[] };
// Only the server-side refresh coordinator may supply these, never the POST body.
export interface EtsyGroupProof {
  refresh: RefreshWindow;
  rows: readonly { transactionId: string; cells: readonly string[] }[];
}

// Keep one immutable-by-ownership copy of the actual wire input across awaits. The
// engine validates the complete shape and canonical digest before rows are used.
function manifest(wire: Buffer) {
  if (wire.length > 512 * 1024) throw new OperationSizeError('request');
  let value;
  try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(wire)); }
  catch { throw new AppError('invalid_request'); }
  if (!Array.isArray(value?.groups) || !value.groups.length || value.groups.length > 20) throw new AppError('invalid_request');
  return value as { operationId: string; source: string; runId?: string; groups: {
    groupId: string; versionId: string; rows: FinalRow[]; retryOf?: { operationId: string };
  }[] };
}

export class OperationStore {
  private readonly scope: Scope;
  constructor(private readonly repo: FulfillmentRepository, private readonly identity: VerifiedIdentity,
    shopId: string, private readonly signal: AbortSignal) {
    this.scope = { workspaceId: repo.workspaceId, actorId: identity.userId, shopId: etsyId(shopId) };
  }

  private transaction<T>(work: (client: PoolClient, revision: number) => Promise<T>) {
    return this.repo.transaction(this.identity, this.signal, async client => {
      // Dynamic assignments are independent of the legacy BP assignment.
      const connection = (await client.query<{ revision: number }>(`SELECT revision FROM app_private.etsy_connections
        WHERE workspace_id=$1 AND shop_id=$2 AND state='active' FOR SHARE`, [this.scope.workspaceId, this.scope.shopId])).rows[0];
      if (!connection) throw new AppError('reconnect_required');
      return work(client, connection.revision);
    });
  }

  issue() {
    return this.transaction(async client => {
      const key = issueOperation(this.scope);
      await client.query(`INSERT INTO app_private.supplier_operations(workspace_id,actor_id,shop_id,id) VALUES($1,$2,$3,$4)`,
        [key.workspaceId, key.actorId, key.shopId, key.operationId]);
      return { operationId: key.operationId };
    });
  }

  list(cursor?: string, limit = 20) {
    return this.transaction(async client => {
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new AppError('invalid_request');
      const { workspaceId, actorId, shopId } = this.scope;
      const after = cursor === undefined ? null : uuid(cursor);
      const params = [workspaceId, actorId, shopId, after];
      const scoped = 'workspace_id=$1 AND actor_id=$2 AND shop_id=$3';
      if (after && !(await client.query(`SELECT id FROM app_private.supplier_operations WHERE ${scoped} AND id=$4`, params)).rowCount) {
        throw new AppError('invalid_request');
      }
      const page = await client.query<{ id: string }>(`SELECT id FROM app_private.supplier_operations WHERE ${scoped}
        AND ($4::uuid IS NULL OR (issued_at,id)<(SELECT issued_at,id FROM app_private.supplier_operations WHERE ${scoped} AND id=$4))
        ORDER BY issued_at DESC,id DESC LIMIT $5`, [...params, limit + 1]);
      const ids = page.rows.slice(0, limit).map(row => row.id);
      const operations = await loadOperations(client, this.scope, ids);
      const items = [];
      let size = 128;
      for (const id of ids) {
        const receipt = operationReceipt(this.scope, required(operations.get(id)));
        size += Buffer.byteLength(JSON.stringify(receipt)) + 1;
        if (size > 2 * 1024 * 1024) break;
        items.push(receipt);
      }
      return { items, nextCursor: page.rows.length > items.length ? items.at(-1)!.operationId : null };
    });
  }

  private async locked(client: PoolClient, id: string) {
    const key = uuid(id);
    return required((await loadOperations(client, this.scope, [key])).get(key));
  }

  get(id: string) {
    return this.transaction(async client => operationReceipt(this.scope, await this.locked(client, id)));
  }

  closeUnseen(id: string) {
    return this.transaction(async client => {
      const op = await this.locked(client, id);
      const next = closeUnseen(this.scope, op);
      if (next !== op) await client.query(`UPDATE app_private.supplier_operations SET state='closed'
        WHERE workspace_id=$1 AND id=$2 AND state='issued'`, [op.workspaceId, op.operationId]);
      return operationReceipt(this.scope, next);
    });
  }

  closeGroup(id: string, groupId: string, reason: 'closed' | 'stale_preview' | 'connection_changed' = 'closed') {
    return this.transaction(async client => {
      const op = await this.locked(client, id);
      if (op.state !== 'reserved') throw new AppError('not_found');
      const next = failGroup(this.scope, op, groupId, reason);
      if (next !== op) await settle(client, next, groupId);
      return operationReceipt(this.scope, next);
    });
  }

  async reserve(wire: Buffer) {
    const request = manifest(wire);
    return this.transaction(async (client, revision) => {
      const id = uuid(request.operationId);
      const retryIds = request.groups.flatMap(g => g?.retryOf ? [uuid(g.retryOf.operationId)] : []);
      const snapshots = await loadOperations(client, this.scope, [id, ...retryIds]);
      const op = required(snapshots.get(id));
      const etsy = request.source === 'etsy';
      const current = op.state === 'issued' ? await loadCurrent(client, this.scope, revision,
        etsy ? [] : request.groups.map(g => uuid(g?.versionId)), etsy ? uuid(request.runId) : undefined, snapshots) : undefined;
      const reserved = reserveOperation(this.scope, op, request, wire.length, () => required(current));
      if (current) {
        if (!etsy && current.catalogRevision !== undefined) {
          const matches = [];
          for (const [index,group] of reserved.groups.entries()) {
            if (group.catalogRevision === undefined) continue;
            const {definition} = required(current.versions.get(group.versionId));
            for (const {cells} of request.groups[index]!.rows) {
              const match = lockedAsset(definition,cells);
              if (match) matches.push(match);
            }
          }
          await requireLockedAssets(client,this.scope.workspaceId,matches);
        }
        await persistReservation(client, reserved);
      }
      return operationStatus(this.scope, reserved);
    });
  }

  // One transaction per call. I/O and retries happen outside this lock. Never turn
  // a timeout, cancellation, or lost COMMIT acknowledgement into a failed receipt.
  async commit(wire: Buffer, groupId: string, proof?: EtsyGroupProof) {
    const request = manifest(wire);
    const evidence = proof && structuredClone(proof);
    return this.transaction(async (client, revision) => {
      const snapshot = await this.locked(client, request.operationId);
      if (snapshot.state !== 'reserved') throw new AppError('revision_conflict');
      const op = reserveOperation(this.scope, snapshot, request, wire.length, () => { throw new AppError('revision_conflict'); });
      const group = required(op.groups.find(item => item.groupId === groupId));
      if (group.state !== 'pending') return operationStatus(this.scope, op);
      // No completed observation is not evidence of failure (for example, an
      // upstream timeout). Leave the attempt available for refresh or closure.
      if (op.source === 'etsy' && !evidence) return operationStatus(this.scope, op);
      const current = await loadCurrent(client, this.scope, revision, [group.versionId], op.runId, undefined, group);
      const lines = current.run?.preview.groups.find(item => item.groupId === groupId)?.lines;
      if (current.run && evidence && evidence.refresh.checked < current.run.preview.selection.length) {
        return operationStatus(this.scope, op);
      }
      const rows = op.source === 'etsy' ? lines?.map((line, index) => ({ transactionId: line.transactionId,
        receiptId: line.receiptId, quantity: Number(line.quantity), cells: evidence?.rows[index]?.cells ?? [] })) ?? []
        : required(request.groups.find(item => item.groupId === groupId)).rows;
      const ids = rows.map(row => row.transactionId);
      const claims = await exportClaims(client, op.workspaceId, op.shopId, ids);
      const outputId = randomUUID();
      let result;
      try {
        result = commitGroup(this.scope, op, groupId, { attemptId: group.attemptId, outputId, current,
          refresh: evidence?.refresh, etsyRows: evidence?.rows, now: Date.now(), request, wireBytes: wire.length,
          memberships: new Set(claims.keys()) });
      } catch (error) {
        if (!(error instanceof AppError) || (error.code !== 'stale_preview' && error.code !== 'connection_changed'
          && error.code !== 'invalid_export')) throw error;
        result = { operation: failGroup(this.scope, op, groupId, error.code), bytes: undefined };
      }
      let next = result.operation;
      if (result.bytes) {
        const version = required(current.versions.get(group.versionId));
        const { format, sheet, columns } = version.definition;
        const layout = { format, sheet, headers: columns.map(column => column.label) };
        const contentType = format === 'csv' ? 'text/csv; charset=utf-8'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        await client.query('SAVEPOINT original');
        await client.query(`INSERT INTO app_private.supplier_outputs(workspace_id,id,shop_id,operation_id,group_id,
          supplier_name,supplier_code,layout,final_rows,filename,content_type,bytes)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [op.workspaceId, outputId, op.shopId, op.operationId, groupId, version.name, version.code, layout,
          JSON.stringify(rows), `${version.code}-${outputId}.${format}`, contentType, result.bytes]);
        if (!await claimAll(client, op, outputId, rows)) {
          await client.query('ROLLBACK TO SAVEPOINT original');
          const winner = await exportClaims(client, op.workspaceId, op.shopId, ids);
          if (!winner.size) throw new AppError('outcome_unknown');
          next = failGroup(this.scope, op, groupId, 'already_exported');
        }
      }
      await settle(client, next, groupId);
      return operationStatus(this.scope, next);
    });
  }
}

async function claimAll(client: PoolClient, op: Reserved, outputId: string, rows: FinalRow[]) {
  const inserted = await client.query(`INSERT INTO app_private.bp_export_memberships
    (workspace_id,shop_id,output_id,transaction_id,receipt_id,quantity)
    SELECT $1,$2,$3,* FROM unnest($4::bigint[],$5::bigint[],$6::int[])
    ON CONFLICT (workspace_id,shop_id,transaction_id) DO NOTHING`, [op.workspaceId, op.shopId, outputId,
    rows.map(row => row.transactionId), rows.map(row => row.receiptId), rows.map(row => row.quantity)]);
  return inserted.rowCount === rows.length;
}
