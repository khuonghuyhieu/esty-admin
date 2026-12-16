import type { PoolClient } from 'pg';
import type { VerifiedIdentity } from '../app-foundation/adapters/auth-verifier.js';
import { AppError } from '../app-foundation/application/errors.js';
import { displayName, record, uuid } from '../app-foundation/application/validation.js';
import { etsyId } from '../etsy/provider.js';
import { revision } from './configuration.js';
import { ordinaryVersionSql } from './order-bp.js';
import type { FulfillmentRepository } from './repository.js';
import { normalizeSupplierCode } from './template-versions.js';

export function managementInput(body: unknown, keys: string[], required = keys) {
  const input = record(body, keys, required);
  const json = JSON.stringify(input, (key, value) => {
    if (!key.isWellFormed() || key.includes('\0') || value === undefined
      || (typeof value === 'string' && (!value.isWellFormed() || value.includes('\0')))) throw new AppError('invalid_request');
    return value;
  });
  if (Buffer.byteLength(json) > 512 * 1024) throw new AppError('invalid_request');
  // Snapshot nested JSON before waiting for the authorization lock.
  return JSON.parse(json) as Record<string, unknown>;
}

async function supplier(client: PoolClient, workspace: string, id: string) {
  const row = (await client.query<{ builtin_bp: boolean }>(
    'SELECT builtin_bp FROM app_private.suppliers WHERE workspace_id=$1 AND id=$2', [workspace,id])).rows[0];
  if (!row) throw new AppError('not_found');
  return row;
}

// Call after the target revision check, inside the same workspace-locked transaction.
export async function advanceRouting(client: PoolClient, workspace: string, supplierId: string, activeTemplate: string | null) {
  if (activeTemplate) {
    await client.query(`UPDATE app_private.supplier_templates SET active=false,revision=revision+1
      WHERE workspace_id=$1 AND supplier_id=$2 AND active AND id<>$3`,[workspace,supplierId,activeTemplate]);
  }
  await client.query('UPDATE app_private.suppliers SET routing_revision=routing_revision+1 WHERE workspace_id=$1 AND id=$2',
    [workspace,supplierId]);
}

// All management writers share the repository's workspace lock with membership and legacy writes.
export class SupplierManagement {
  constructor(private readonly repo: FulfillmentRepository) {}

  saveSupplier(identity: VerifiedIdentity, supplierId: string, body: unknown, signal: AbortSignal) {
    const id = uuid(supplierId), workspace = this.repo.workspaceId;
    const input = managementInput(body, ['expectedRevision','name','code','active']);
    const expected = revision(input.expectedRevision), name = displayName(input.name), active = input.active;
    const code = typeof input.code === 'string' && normalizeSupplierCode(input.code);
    if (!code || typeof active !== 'boolean') throw new AppError('invalid_request');
    // Only the seeded row can use BP. Its public identity is immutable, even while removed.
    if (code === 'BP' && (!expected || input.code !== code || input.name !== name)) throw new AppError('revision_conflict');
    return this.repo.transaction(identity,signal,async client => {
      const args = [workspace,id,name,code,active];
      if (code === 'BP') {
        const saved = await client.query(`UPDATE app_private.suppliers SET active=$5,
          revision=revision+1,routing_revision=routing_revision+1
          WHERE workspace_id=$1 AND id=$2 AND builtin_bp AND name=$3 AND code=$4 AND revision=$6`,[...args,expected]);
        if (!saved.rowCount) throw new AppError('revision_conflict');
      } else if (expected === 0) {
        const saved = await client.query(`INSERT INTO app_private.suppliers(workspace_id,id,name,code,active)
          VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,args);
        if (!saved.rowCount) throw new AppError('revision_conflict');
      } else {
        const saved = await client.query(`UPDATE app_private.suppliers SET name=$3,code=$4,active=$5,
          revision=revision+1,routing_revision=routing_revision+1
          WHERE workspace_id=$1 AND id=$2 AND NOT builtin_bp AND revision=$6
          AND NOT EXISTS (SELECT FROM app_private.suppliers WHERE workspace_id=$1 AND code=$4 AND id<>$2)`,[...args,expected]);
        if (!saved.rowCount) throw new AppError('revision_conflict');
      }
      return { id,name,code,active,revision:expected+1 };
    });
  }

  saveAssignment(identity: VerifiedIdentity, supplierId: string, shopId: string, body: unknown, signal: AbortSignal) {
    if (typeof shopId !== 'string') throw new AppError('invalid_request');
    const id = uuid(supplierId), workspace = this.repo.workspaceId, shop = etsyId(shopId);
    const input = managementInput(body,['expectedRevision','enabled']);
    const expected = revision(input.expectedRevision), enabled = input.enabled;
    if (typeof enabled !== 'boolean') throw new AppError('invalid_request');
    return this.repo.transaction(identity,signal,async client => {
      const { builtin_bp } = await supplier(client,workspace,id);
      const connected = await client.query(`SELECT id FROM app_private.etsy_connections
        WHERE workspace_id=$1 AND shop_id=$2 AND state='active' FOR SHARE`,[workspace,shop]);
      if (!connected.rowCount) throw new AppError('reconnect_required');
      // Never transfer BP settings across shops. The legacy reassignment flow owns that decision.
      const saved = builtin_bp
        ? expected === 0
          ? await client.query(`INSERT INTO app_private.bp_assignments(workspace_id,shop_id,enabled,revision)
              VALUES($1,$2,$3,1) ON CONFLICT DO NOTHING`,[workspace,shop,enabled])
          : await client.query(`UPDATE app_private.bp_assignments SET enabled=$3,revision=revision+1
              WHERE workspace_id=$1 AND shop_id=$2 AND revision=$4`,[workspace,shop,enabled,expected])
        : expected === 0
          ? await client.query(`INSERT INTO app_private.supplier_assignments(workspace_id,supplier_id,shop_id,enabled,revision)
              VALUES($1,$2,$3,$4,1) ON CONFLICT DO NOTHING`,[workspace,id,shop,enabled])
          : await client.query(`UPDATE app_private.supplier_assignments SET enabled=$4,revision=revision+1
              WHERE workspace_id=$1 AND supplier_id=$2 AND shop_id=$3 AND revision=$5`,[workspace,id,shop,enabled,expected]);
      if (!saved.rowCount) throw new AppError('revision_conflict');
      return { supplierId:id,shopId:shop,enabled,revision:expected+1 };
    });
  }

  saveTemplate(identity: VerifiedIdentity, supplierId: string, templateId: string, body: unknown, signal: AbortSignal) {
    const owner = uuid(supplierId), id = uuid(templateId), workspace = this.repo.workspaceId;
    const input = managementInput(body,['expectedRevision','name','active']);
    const expected = revision(input.expectedRevision), name = displayName(input.name), active = input.active;
    if (typeof active !== 'boolean') throw new AppError('invalid_request');
    return this.repo.transaction(identity,signal,async client => {
      if ((await supplier(client,workspace,owner)).builtin_bp) {
        if (!active || !expected) throw new AppError('forbidden');
        const ordinary = await client.query(`SELECT t.id FROM app_private.supplier_templates t
          JOIN app_private.supplier_versions v ON (v.workspace_id,v.id)=(t.workspace_id,t.current_version_id)
          WHERE t.workspace_id=$1 AND t.supplier_id=$2 AND t.id=$3 AND t.name=$4 AND ${ordinaryVersionSql}`,
        [workspace,owner,id,name]);
        if (!ordinary.rowCount) throw new AppError('forbidden');
      }
      const args = [workspace,owner,id,name,active];
      const saved = expected === 0
        ? await client.query<{ current_version_id: string | null }>(`INSERT INTO app_private.supplier_templates
            (workspace_id,supplier_id,id,name,active)
            VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING current_version_id`,args)
        : await client.query<{ current_version_id: string | null }>(`UPDATE app_private.supplier_templates
            SET name=$4,active=$5,revision=revision+1 WHERE workspace_id=$1 AND supplier_id=$2 AND id=$3 AND revision=$6
            RETURNING current_version_id`,[...args,expected]);
      if (!saved.rows[0]) throw new AppError('revision_conflict');
      await advanceRouting(client,workspace,owner,active ? id : null);
      return { id,supplierId:owner,name,active,revision:expected+1,currentVersionId:saved.rows[0].current_version_id };
    });
  }
}
