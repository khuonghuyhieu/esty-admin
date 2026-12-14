import type { PoolClient } from 'pg';
import type { VerifiedIdentity } from '../app-foundation/adapters/auth-verifier.js';
import { AppError } from '../app-foundation/application/errors.js';
import { uuid } from '../app-foundation/application/validation.js';
import { fields, type Row } from './configuration.js';
import { FulfillmentHistory } from './history.js';
import { bpLayout } from './layout.js';
import { checkPreviewSize } from './operations.js';
import type { FulfillmentRepository } from './repository.js';

type Summary = { kind: 'legacy' | 'output'; id: string; exportedAt: Date; supplier: string;
  versionId: string | null; lineCount: number; sha256: string };
type FinalRow = { receiptId: string; transactionId: string; quantity: number; cells: string[] };

const summaries = `WITH originals AS NOT MATERIALIZED (
  SELECT 'output' AS kind,o.id,o.exported_at AS "exportedAt",o.supplier_name AS supplier,g.version_id AS "versionId",
    jsonb_array_length(o.final_rows) AS "lineCount",encode(o.sha256,'hex') AS sha256
  FROM app_private.supplier_outputs o JOIN app_private.supplier_groups g
    ON (g.workspace_id,g.operation_id,g.group_id)=(o.workspace_id,o.operation_id,o.group_id)
  WHERE o.workspace_id=$1 AND o.shop_id=$2 AND EXISTS (SELECT FROM app_private.bp_export_memberships m
    WHERE (m.workspace_id,m.shop_id,m.output_id)=(o.workspace_id,o.shop_id,o.id))
  UNION ALL
  SELECT 'legacy',b.id,b.exported_at,'BurgerPrints',NULL,jsonb_array_length(b.rows),b.summary->>'csvSha256'
  FROM app_private.bp_batches b WHERE b.workspace_id=$1 AND b.shop_id=$2 AND EXISTS (SELECT FROM app_private.bp_export_memberships m
    WHERE (m.workspace_id,m.shop_id,m.batch_id)=(b.workspace_id,b.shop_id,b.id)))`;

export class OrderOutputs {
  constructor(private readonly repo: FulfillmentRepository, private readonly identity: VerifiedIdentity,
    private readonly signal: AbortSignal) {}

  list(shopId: string, cursor: string | undefined, limit: number) {
    return this.repo.transaction(this.identity, this.signal, async client => {
      if ((await this.repo.connectedShop(client)).shop_id !== shopId) throw new AppError('not_found');
      const params = [this.repo.workspaceId, shopId, cursor];
      if (cursor && (await client.query(`${summaries} SELECT id FROM originals WHERE id=$3`, params)).rowCount !== 1) {
        throw new AppError('invalid_request');
      }
      const { rows } = await client.query<Summary>(`${summaries} SELECT * FROM originals
        WHERE ($3::uuid IS NULL OR ("exportedAt",id)<(SELECT "exportedAt",id FROM originals WHERE id=$3))
        ORDER BY "exportedAt" DESC,id DESC LIMIT $4`, [...params, limit + 1]);
      const more = rows.length > limit;
      if (more) rows.pop();
      const page = { items: rows, nextCursor: more ? rows.at(-1)!.id : null };
      checkPreviewSize(page); return page;
    });
  }
  private async resolve(client: PoolClient, id: string) {
    const { shop_id } = await this.repo.connectedShop(client);
    const params = [this.repo.workspaceId, shop_id, uuid(id)];
    const { rows } = await client.query<Summary>(`${summaries} SELECT * FROM originals WHERE id=$3`, params);
    if (rows.length !== 1) throw new AppError('not_found');
    return { output: rows[0]!, params };
  }
  detail(id: string) {
    return this.repo.transaction(this.identity, this.signal, async client => {
      const { output, params } = await this.resolve(client, id);
      let rows: FinalRow[];
      if (output.kind === 'legacy') {
        const legacy = await client.query<{ rows: Row[] }>(`SELECT rows FROM app_private.bp_batches
          WHERE workspace_id=$1 AND shop_id=$2 AND id=$3`, params);
        rows = legacy.rows[0]!.rows.map(row => {
          const cells = Array<string>(bpLayout.headers.length).fill('');
          for (const field of fields) cells[bpLayout.positions[field] - 1] = row.cells[field].value;
          return { receiptId: row.receiptId, transactionId: row.transactionId, quantity: Number(row.cells.C.value), cells };
        });
      } else {
        rows = (await client.query<{ final_rows: FinalRow[] }>(`SELECT final_rows FROM app_private.supplier_outputs
          WHERE workspace_id=$1 AND shop_id=$2 AND id=$3`, params)).rows[0]!.final_rows;
      }
      const claims = await client.query<{ transaction_id: string; receipt_id: string; quantity: number | null }>(
        `SELECT transaction_id,receipt_id,quantity FROM app_private.bp_export_memberships WHERE workspace_id=$1 AND shop_id=$2
          AND ${output.kind === 'legacy' ? 'batch_id' : 'output_id'}=$3`, params);
      const members = new Map(claims.rows.map(row => [row.transaction_id, row]));
      const membership = rows.map(({ receiptId, transactionId, quantity }) => {
        const claim = members.get(transactionId);
        if (!claim || claim.receipt_id !== receiptId || (claim.quantity !== null && claim.quantity !== quantity)) {
          throw new AppError('dependency_unavailable');
        }
        members.delete(transactionId);
        return { receiptId, transactionId, quantity };
      });
      if (members.size) throw new AppError('dependency_unavailable');
      const detail = { output, rows, membership };
      checkPreviewSize(detail); return detail;
    });
  }
  async file(id: string) {
    const { output } = await this.repo.transaction(this.identity, this.signal, client => this.resolve(client, id));
    const file = await new FulfillmentHistory(this.repo).original(this.identity, output.kind, id, this.signal);
    if (file.size > 2 * 1024 * 1024) throw new AppError('too_large');
    return file;
  }
}
