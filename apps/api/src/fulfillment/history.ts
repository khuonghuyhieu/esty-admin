import { createHash } from 'node:crypto';
import { isUtf8 } from 'node:buffer';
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
      const {shopId:shop_id} = (await this.repo.configuration(client)).assignment;
      if (!shop_id) throw new AppError('forbidden');
      await this.repo.scope(client,shop_id);
      if (cursor && !(await client.query('SELECT id FROM app_private.bp_batches WHERE workspace_id=$1 AND shop_id=$2 AND id=$3',[this.repo.workspaceId,shop_id,cursor])).rowCount) throw new AppError('invalid_request');
      const rows = (await client.query<{summary:Schema['FulfillmentBatch']}>(`SELECT summary FROM app_private.bp_batches WHERE workspace_id=$1 AND shop_id=$2
        AND ($3::uuid IS NULL OR (exported_at,id)<(SELECT exported_at,id FROM app_private.bp_batches WHERE workspace_id=$1 AND shop_id=$2 AND id=$3))
        ORDER BY exported_at DESC,id DESC LIMIT $4`,[this.repo.workspaceId,shop_id,cursor,limit+1])).rows;
      const more = rows.length > limit; if (more) rows.pop();
      return {items:rows.map(row => row.summary),nextCursor:more ? rows.at(-1)!.summary.id : null};
    });
  }
  detail(identity: VerifiedIdentity, id: string, signal: AbortSignal) {
    uuid(id);
    return this.repo.transaction(identity,signal,async client => { const row = await this.repo.batch(client,id); return {batch:row.summary,rows:row.rows}; });
  }
  file(identity: VerifiedIdentity, id: string, signal: AbortSignal) {
    const key = uuid(id);
    return this.repo.transaction(identity,signal,async client => {
      const {csv,summary} = await this.repo.batch(client,key);
      return originalFile(csv,summary.csvSha256,`burgerprints-${key}.csv`,'text/csv; charset=utf-8').bytes;
    });
  }
  original(identity: VerifiedIdentity, kind: 'legacy' | 'output', id: string, signal: AbortSignal) {
    const key = uuid(id);
    return this.repo.transaction(identity,signal,async client => {
      if (kind === 'legacy') {
        const {csv,sha256} = await this.repo.historicalBatch(client,key);
        return originalFile(csv,sha256,`burgerprints-${key}.csv`,'text/csv; charset=utf-8');
      }
      if (kind !== 'output') throw new AppError('invalid_request');
      const row = await this.repo.output(client,key);
      return originalFile(row.bytes,row.sha256.toString('hex'),row.filename,row.content_type);
    });
  }
}

function originalFile(bytes: Buffer, sha256: string, filename: string, contentType: string) {
  const csv = contentType === 'text/csv' || contentType === 'text/csv; charset=utf-8';
  const xlsx = contentType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (!bytes.length || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(filename)
    || !(csv && filename.endsWith('.csv') && isUtf8(bytes) && !bytes.includes(0)
      || xlsx && filename.endsWith('.xlsx') && bytes.length >= 4 && bytes.readUInt32BE() === 0x504b0304)
    || createHash('sha256').update(bytes).digest('hex') !== sha256) {
    throw new AppError('dependency_unavailable');
  }
  return {bytes,sha256,filename,contentType,size:bytes.length};
}
