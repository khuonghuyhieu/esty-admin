import type { PoolClient } from 'pg';
import type { VerifiedIdentity } from '../app-foundation/adapters/auth-verifier.js';
import { AppDatabase } from '../app-foundation/adapters/postgres.js';
import { AppError } from '../app-foundation/application/errors.js';
import { permits } from '../app-foundation/application/policy.js';
import type { Schema, Rule, Artwork, CatalogRow } from './configuration.js';
import type { ImportedFact } from './imported-facts.js';

export interface Configuration {
  assignment: Schema['FulfillmentAssignment']; rules: Rule[]; artwork: Artwork[]; catalog: CatalogRow[];
}
export interface StoredDraft {
  view: Schema['FulfillmentDraft'];
  facts: Record<string, string>;
  validation: { key: string; revision: number; startedAt: number; checked: string[]; version?: 2 } | null;
  importedFacts?: ImportedFact[];
  fileExportRequestSha256?: string;
}
// Missing means available; null means a non-BP output owns the exact transaction.
export async function exportClaims(client: Pick<PoolClient,'query'>, workspace: string, shop: string, ids: string[]) {
  const prior = await client.query<{transaction_id:string;batch_id:string|null}>(
    'SELECT transaction_id,batch_id FROM app_private.bp_export_memberships WHERE workspace_id=$1 AND shop_id=$2 AND transaction_id=ANY($3::bigint[])',
    [workspace,shop,ids]);
  return new Map(prior.rows.map(row => [row.transaction_id,row.batch_id]));
}
export class FulfillmentRepository {
  constructor(readonly workspaceId: string, readonly database: AppDatabase) {}
  async authorize(client: PoolClient, identity: VerifiedIdentity): Promise<void> {
    // Serialize workspace changes with existing membership and Etsy operations.
    if (!(await client.query('SELECT id FROM app_private.workspaces WHERE id=$1 FOR UPDATE',[this.workspaceId])).rowCount) throw new AppError('forbidden');
    const session = await client.query<{ active: boolean }>('SELECT app_private.has_current_session($1::uuid,$2::uuid) AS active',[identity.sessionId,identity.userId]);
    if (!session.rows[0]?.active) throw new AppError('unauthenticated');
    const member = (await client.query<{ role_code: string; status: string }>('SELECT role_code,status FROM app_private.memberships WHERE workspace_id=$1 AND user_id=$2 FOR SHARE',[this.workspaceId,identity.userId])).rows[0];
    // Owner-only launch: do not confer fulfillment authority on every member.
    if (!member || !permits(member.role_code,member.status,'etsy.connection.manage')) throw new AppError('forbidden');
  }
  transaction<T>(identity: VerifiedIdentity, signal: AbortSignal, work: (client: PoolClient) => Promise<T>): Promise<T> {
    return this.database.transaction(signal,async client => { await this.authorize(client,identity); return work(client); });
  }
  // Call under the workspace lock only for new issuance, never for replay or history.
  async requireActiveBp(client: PoolClient) {
    // Earlier releases either lack suppliers or have no runtime supplier read rights.
    if (!(await client.query(`SELECT 1 FROM public.foundation_migrations
      WHERE name='1796860800003-supplier-writers'`)).rowCount) return;
    if (!(await client.query(`SELECT 1 FROM app_private.suppliers
      WHERE workspace_id=$1 AND builtin_bp AND active`,[this.workspaceId])).rowCount) throw new AppError('forbidden');
  }
  async configuration(client: PoolClient): Promise<Configuration> {
    const row = (await client.query<{ shop_id: string; enabled: boolean; revision: number }>('SELECT shop_id,enabled,revision FROM app_private.bp_assignments WHERE workspace_id=$1',[this.workspaceId])).rows[0];
    const rules = (await client.query<{ rule: Rule }>('SELECT rule FROM app_private.bp_rules WHERE workspace_id=$1 ORDER BY combination',[this.workspaceId])).rows.map(row => row.rule);
    // Companion codes are outside the public design-code alphabet. Clear overrides before rolling back to a legacy reader.
    const artwork = (await client.query<{code:string; url:string; mockup:string|null}>(`
      SELECT a.code,a.url,m.url AS mockup FROM app_private.bp_artwork a
      LEFT JOIN app_private.bp_artwork m ON m.workspace_id=a.workspace_id AND m.code='@mockup:' || a.code
      WHERE a.workspace_id=$1 AND a.code NOT LIKE '@mockup:%' ORDER BY a.code`,[this.workspaceId])).rows
      .map(({code,url,mockup}) => mockup === null ? {code,url} : {code,url,mockupFrontUrl:mockup});
    const catalog = (await client.query<{ facts: CatalogRow }>('SELECT facts FROM app_private.bp_catalog WHERE workspace_id=$1 ORDER BY sku',[this.workspaceId])).rows.map(row => row.facts);
    return { assignment: { supplier:'bp',shopId:row?.shop_id ?? null,enabled:row?.enabled ?? false,revision:row?.revision ?? 0 },rules,artwork,catalog };
  }
  async scope(client: PoolClient, shopId: string, connectionRevision?: number) {
    const config = await this.configuration(client);
    if (!config.assignment.enabled || config.assignment.shopId !== shopId) throw new AppError('forbidden');
    const connection = await this.connectedShop(client);
    if (connection.shop_id !== shopId) throw new AppError('reconnect_required');
    if (connectionRevision !== undefined && connection.revision !== connectionRevision) throw new AppError('connection_changed');
    return { config, connection };
  }
  async connectedShop(client: PoolClient) {
    const connection = (await client.query<{ shop_id: string | null; state: string; revision: number; link_epoch: number }>(
      'SELECT shop_id,state,revision,link_epoch FROM app_private.etsy_connections WHERE workspace_id=$1 FOR SHARE',[this.workspaceId])).rows[0];
    if (!connection?.shop_id || connection.state !== 'active') throw new AppError('reconnect_required');
    return { ...connection, shop_id: connection.shop_id };
  }
  async output(client: PoolClient, id: string) {
    const shop = await this.connectedShop(client);
    const row = (await client.query<{bytes:Buffer;sha256:Buffer;filename:string;content_type:string}>(`
      SELECT o.bytes,o.sha256,o.filename,o.content_type FROM app_private.supplier_outputs o
      WHERE o.workspace_id=$1 AND o.shop_id=$2 AND o.id=$3 AND EXISTS (
        SELECT 1 FROM app_private.bp_export_memberships m
        WHERE (m.workspace_id,m.shop_id,m.output_id)=(o.workspace_id,o.shop_id,o.id))`,
      [this.workspaceId,shop.shop_id,id])).rows[0];
    if (!row) throw new AppError('not_found');
    return row;
  }
  async draft(client: PoolClient, id: string): Promise<StoredDraft> {
    const row = (await client.query<{ document: StoredDraft }>('SELECT document FROM app_private.bp_drafts WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[this.workspaceId,id])).rows[0];
    if (!row) throw new AppError('not_found');
    return row.document;
  }
  async saveDraft(client: PoolClient, draft: StoredDraft): Promise<void> {
    await client.query('UPDATE app_private.bp_drafts SET revision=$3,document=$4 WHERE workspace_id=$1 AND id=$2',[this.workspaceId,draft.view.id,draft.view.revision,draft]);
  }
  async batch(client: PoolClient, id: string) {
    const row = (await client.query<{ summary: Schema['FulfillmentBatch']; rows: Schema['FulfillmentPreviewRow'][]; csv: Buffer; confirmation_key: string; draft_revision: number }>('SELECT summary,rows,csv,confirmation_key,draft_revision FROM app_private.bp_batches WHERE workspace_id=$1 AND id=$2',[this.workspaceId,id])).rows[0];
    if (!row) throw new AppError('not_found');
    await this.scope(client,row.summary.shopId);
    return row;
  }
  async historicalBatch(client: PoolClient, id: string) {
    const shop = await this.connectedShop(client);
    const row = (await client.query<{csv:Buffer;sha256:string}>(`
      SELECT b.csv,b.summary->>'csvSha256' AS sha256 FROM app_private.bp_batches b
      WHERE b.workspace_id=$1 AND b.shop_id=$2 AND b.id=$3 AND EXISTS (
        SELECT 1 FROM app_private.bp_export_memberships m
        WHERE (m.workspace_id,m.shop_id,m.batch_id)=(b.workspace_id,b.shop_id,b.id))`,
      [this.workspaceId,shop.shop_id,id])).rows[0];
    if (!row) throw new AppError('not_found');
    return row;
  }
}
