import { Body, Controller, Get, Injectable, Param, Put, Query, Req, UseGuards } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { VerifiedIdentity } from '../app-foundation/adapters/auth-verifier.js';
import { AppError } from '../app-foundation/application/errors.js';
import { displayName, pageLimit, record, uuid } from '../app-foundation/application/validation.js';
import { AppAuthGuard, requestContext, type AppRequest } from '../app-foundation/transport/auth-guard.js';
import { revision } from './configuration.js';
import { FulfillmentRepository } from './repository.js';

type ProductType = { id: string; key: string; enabled: boolean; revision: number };
type Collection = 'records' | 'policy';

function cursorFor(workspace: string, collection: Collection, snapshot: number, id: string) {
  const digest = createHash('sha256').update(`${workspace}:${collection}:${snapshot}:${id}`).digest('base64url');
  return Buffer.from(`${id}:${snapshot}:${digest}`).toString('base64url');
}

function continuation(value: unknown, workspace: string, collection: Collection, snapshot: number) {
  if (value === undefined) return null;
  if (typeof value !== 'string' || value.length > 128) throw new AppError('invalid_request');
  const [rawId, rawRevision] = Buffer.from(value, 'base64url').toString().split(':');
  const id = uuid(rawId), issued = Number(rawRevision);
  if (!Number.isSafeInteger(issued) || issued < 0 || cursorFor(workspace, collection, issued, id) !== value) {
    throw new AppError('invalid_request');
  }
  if (issued !== snapshot) throw new AppError('revision_conflict');
  return id;
}

// All queries run inside FulfillmentRepository.transaction, including the workspace lock.
async function save(client: PoolClient, workspace: string, id: string, expected: number, key: string, enabled: boolean) {
  const comparison = key.normalize('NFC').toLowerCase().normalize('NFC');
  const values = [workspace, id, key, comparison, enabled];
  let saved: ProductType | undefined;
  try {
    saved = expected === 0
      ? (await client.query<ProductType>(`INSERT INTO app_private.product_types (workspace_id,id,key,comparison_key,enabled)
          VALUES ($1,$2,$3,$4,$5) RETURNING id,key,enabled,revision`, values)).rows[0]
      : (await client.query<ProductType>(`UPDATE app_private.product_types
          SET key=$3,comparison_key=$4,enabled=$5,revision=revision+1
          WHERE workspace_id=$1 AND id=$2 AND revision=$6 RETURNING id,key,enabled,revision`, [...values, expected])).rows[0];
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') throw new AppError('revision_conflict');
    throw error;
  }
  if (!saved) {
    const found = await client.query('SELECT id FROM app_private.product_types WHERE workspace_id=$1 AND id=$2', [workspace, id]);
    throw new AppError(found.rowCount ? 'revision_conflict' : 'not_found');
  }
  await client.query(`INSERT INTO app_private.product_type_state (workspace_id,revision) VALUES ($1,1)
    ON CONFLICT (workspace_id) DO UPDATE SET revision=product_type_state.revision+1`, [workspace]);
  return saved;
}

@Injectable()
export class ProductTypesService {
  constructor(private readonly repo: FulfillmentRepository) {}

  put(identity: VerifiedIdentity, signal: AbortSignal, rawId: string, body: unknown) {
    const id = uuid(rawId);
    const input = record(body, ['expectedRevision', 'key', 'enabled']);
    const expected = revision(input.expectedRevision), key = displayName(input.key), enabled = input.enabled;
    if (/[-\p{Cc}]/u.test(key) || typeof enabled !== 'boolean') throw new AppError('invalid_request');
    return this.repo.transaction(identity, signal, client => save(client, this.repo.workspaceId, id, expected, key, enabled));
  }

  list(identity: VerifiedIdentity, signal: AbortSignal, collection: Collection, query: unknown) {
    const { limit, cursor } = record(query, ['limit', 'cursor'], []);
    const size = pageLimit(limit), workspace = this.repo.workspaceId;
    return this.repo.transaction(identity, signal, async client => {
      const state = await client.query<{ revision: number; configured: boolean }>(`SELECT
        COALESCE((SELECT revision FROM app_private.product_type_state WHERE workspace_id=$1),0) AS revision,
        EXISTS(SELECT 1 FROM app_private.product_types WHERE workspace_id=$1) AS configured`, [workspace]);
      const { revision: snapshot, configured } = state.rows[0]!;
      const after = continuation(cursor, workspace, collection, snapshot);
      const policy = collection === 'policy';
      const rows = (await client.query<ProductType>(`SELECT id,${policy ? 'comparison_key AS key' : 'key,enabled,revision'}
        FROM app_private.product_types WHERE workspace_id=$1 ${policy ? 'AND enabled' : ''}
        ${after ? 'AND id>$3' : ''} ORDER BY id LIMIT $2`, after ? [workspace, size + 1, after] : [workspace, size + 1])).rows;
      const nextCursor = rows.length > size ? cursorFor(workspace, collection, snapshot, rows[size - 1]!.id) : null;
      if (nextCursor) rows.pop();
      return policy ? { items: rows.map(row => row.key), configured, revision: snapshot, nextCursor }
        : { items: rows, revision: snapshot, nextCursor };
    });
  }
}

@Controller('v1/app/fulfillment/product-types')
@UseGuards(AppAuthGuard)
export class ProductTypesController {
  constructor(private readonly service: ProductTypesService) {}

  @Get()
  records(@Req() req: AppRequest, @Query() query: unknown) {
    const { identity, signal } = requestContext(req);
    return this.service.list(identity, signal, 'records', query);
  }

  @Get('policy')
  policy(@Req() req: AppRequest, @Query() query: unknown) {
    const { identity, signal } = requestContext(req);
    return this.service.list(identity, signal, 'policy', query);
  }

  @Put(':id')
  put(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    const { identity, signal } = requestContext(req);
    return this.service.put(identity, signal, id, body);
  }
}
