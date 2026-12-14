import { Injectable } from '@nestjs/common';
import { AppError } from '../app-foundation/application/errors.js';
import { pageLimit, record, revision, uuid } from '../app-foundation/application/validation.js';
import type { AppRequest } from '../app-foundation/transport/auth-guard.js';
import { EtsyService } from '../etsy/service.js';
import { OperationStore } from './operation-store.js';
import { OrderRuns, label, shop, type VerifiedRun } from './order-runs.js';
import { OrderOutputs } from './order-outputs.js';
import { FulfillmentRepository } from './repository.js';

type Context = NonNullable<AppRequest['foundation']>;

@Injectable()
export class OrdersService {
  constructor(private readonly repo: FulfillmentRepository, private readonly etsy: EtsyService) {}

  runs({ identity, signal }: Context) { return new OrderRuns(this.repo, this.etsy, identity, signal); }
  outputs({ identity, signal }: Context) { return new OrderOutputs(this.repo, identity, signal); }
  private store({ identity, signal }: Context, shopId: string) {
    return new OperationStore(this.repo, identity, shopId, signal);
  }
  issue(context: Context, body: unknown) {
    return this.store(context, shop(record(body, ['shopId']).shopId)).issue();
  }
  list(context: Context, query: unknown, kind: 'operations' | 'outputs') {
    const input = record(query, ['shopId', 'cursor', 'limit'], ['shopId']);
    const shopId = shop(input.shopId), cursor = input.cursor === undefined ? undefined : uuid(input.cursor);
    const limit = input.limit === undefined ? 20 : pageLimit(input.limit);
    return kind === 'operations' ? this.store(context, shopId).list(cursor, limit)
      : this.outputs(context).list(shopId, cursor, limit);
  }
  async operation(context: Context, id: string, close?: { groupId: string; body: unknown }) {
    const key = uuid(id);
    if (close && record(close.body, ['expectedState']).expectedState !== 'pending') throw new AppError('invalid_request');
    const { shop_id } = await this.repo.transaction(context.identity, context.signal, client => this.repo.connectedShop(client));
    const store = this.store(context, shop_id);
    return close ? store.closeGroup(key, label(close.groupId)) : store.get(key);
  }
  closeUnseen(context: Context, id: string, body: unknown) {
    return this.store(context, shop(record(body, ['shopId']).shopId)).closeUnseen(uuid(id));
  }
  async confirm(context: Context, body: unknown) {
    const input = record(body, ['operationId', 'shopId', 'source', 'connectionRevision', 'groups', 'runId', 'expectedRevision'],
      ['operationId', 'shopId', 'source', 'connectionRevision', 'groups']);
    const store = this.store(context, shop(input.shopId)), wire = Buffer.from(JSON.stringify(input));
    const reserved = await store.reserve(wire);
    if (reserved.status === 200) return reserved;
    const operationId = reserved.body.operationId;
    const pending = reserved.body.groups!.filter(group => group.state === 'pending').slice(0, 4);
    let proof: VerifiedRun | undefined;
    let failure: 'stale_preview' | 'connection_changed' | undefined;
    if (input.source === 'etsy') {
      try {
        proof = await this.runs(context).verify(uuid(input.runId), revision(input.expectedRevision), operationId);
        if (!proof) return reserved;
      } catch (error) {
        if (!(error instanceof AppError) || !['stale_preview', 'revision_conflict', 'connection_changed', 'invalid_request'].includes(error.code)) throw error;
        failure = error.code === 'connection_changed' ? error.code : 'stale_preview';
      }
    }
    let receipt = reserved.body;
    for (const { groupId } of pending) {
      const group = proof?.view.groups.find(group => group.groupId === groupId);
      if (failure || (proof && (!group || !('grid' in group) || group.transactionIds.some(id => proof.stale.includes(id))))) {
        receipt = await store.closeGroup(operationId, groupId, failure ?? 'stale_preview');
      } else {
        const evidence = proof && group && 'grid' in group ? { refresh: proof.window,
          rows: group.transactionIds.map((transactionId, i) => ({ transactionId, cells: group.grid[i]! })) } : undefined;
        receipt = (await store.commit(wire, groupId, evidence)).body;
      }
    }
    return { status: receipt.groups!.some(group => group.state === 'pending') ? 202 : 200, body: receipt };
  }
}
