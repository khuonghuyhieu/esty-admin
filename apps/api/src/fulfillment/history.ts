import type { VerifiedIdentity } from '../app-foundation/adapters/auth-verifier.js';
import { AppError } from '../app-foundation/application/errors.js';
import { record, uuid } from '../app-foundation/application/validation.js';
import { FulfillmentRepository } from './repository.js';
import type { Schema } from './configuration.js';

export class FulfillmentHistory {
  constructor(private readonly repo: FulfillmentRepository) {}
  list(identity: VerifiedIdentity, query: unknown, signal: AbortSignal) {
    const input = record(query,['cursor','limit'],[]), cursor = input.cursor === undefined ? null : uuid(input.cursor);
    const limit = input.limit === undefined ? 25 : Number(input.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50 || (input.limit !== undefined && String(limit) !== input.limit)) throw new AppError('invalid_request');
    return this.repo.transaction(identity,signal,async client => {
      const config = await this.repo.configuration(client);
      if (!config.assignment.shopId) throw new AppError('forbidden');
      await this.repo.scope(client,config.assignment.shopId);
      if (cursor && !(await client.query('SELECT id FROM app_private.bp_batches WHERE workspace_id=$1 AND shop_id=$2 AND id=$3',[this.repo.workspaceId,config.assignment.shopId,cursor])).rowCount) throw new AppError('invalid_request');
      const rows = (await client.query<{summary:Schema['FulfillmentBatch']}>(`SELECT summary FROM app_private.bp_batches WHERE workspace_id=$1 AND shop_id=$2
        AND ($3::uuid IS NULL OR (exported_at,id)<(SELECT exported_at,id FROM app_private.bp_batches WHERE workspace_id=$1 AND id=$3))
        ORDER BY exported_at DESC,id DESC LIMIT $4`,[this.repo.workspaceId,config.assignment.shopId,cursor,limit+1])).rows;
      const more = rows.length > limit; if (more) rows.pop();
      return {items:rows.map(row => row.summary),nextCursor:more ? rows.at(-1)!.summary.id : null};
    });
  }
  detail(identity: VerifiedIdentity, id: string, signal: AbortSignal) {
    uuid(id);
    return this.repo.transaction(identity,signal,async client => { const row = await this.repo.batch(client,id); return {batch:row.summary,rows:row.rows}; });
  }
  file(identity: VerifiedIdentity, id: string, signal: AbortSignal) {
    uuid(id);
    return this.repo.transaction(identity,signal,async client => (await this.repo.batch(client,id)).csv);
  }
}
