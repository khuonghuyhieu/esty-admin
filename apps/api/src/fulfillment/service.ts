import { pickerText } from '../etsy/orders.js';
import { randomUUID } from 'node:crypto';
import type { VerifiedIdentity } from '../app-foundation/adapters/auth-verifier.js';
import { AppError } from '../app-foundation/application/errors.js';
import { record, uuid } from '../app-foundation/application/validation.js';
import { etsyId } from '../etsy/provider.js';
import { EtsyService } from '../etsy/service.js';
import { FulfillmentRepository } from './repository.js';
import { FulfillmentDrafts } from './drafts.js';
import { FulfillmentHistory } from './history.js';
import { revision, rulesInput, artworkInput, catalogInput, ruleKey, variants, text, resolveMapping } from './configuration.js';
import type { Schema, CatalogRow } from './configuration.js';
import { itemVariants } from './etsy-source.js';

export class FulfillmentService {
  readonly drafts: FulfillmentDrafts;
  readonly history: FulfillmentHistory;
  constructor(readonly repo: FulfillmentRepository, private readonly etsy: EtsyService) {
    this.drafts = new FulfillmentDrafts(repo,etsy); this.history = new FulfillmentHistory(repo);
  }
  assignment(identity: VerifiedIdentity, signal: AbortSignal) {
    return this.repo.transaction(identity,signal,async client => (await this.repo.configuration(client)).assignment);
  }
  setAssignment(identity: VerifiedIdentity, body: unknown, signal: AbortSignal) {
    const input = record(body,['shopId','enabled','expectedRevision']), expected = revision(input.expectedRevision);
    if (typeof input.shopId !== 'string' || typeof input.enabled !== 'boolean') throw new AppError('invalid_request');
    const shop = etsyId(input.shopId);
    return this.repo.transaction(identity,signal,async client => {
      const config = await this.repo.configuration(client);
      if (config.assignment.revision !== expected) throw new AppError('revision_conflict');
      const connection = await client.query("SELECT id FROM app_private.etsy_connections WHERE workspace_id=$1 AND shop_id=$2 AND state='active'",[this.repo.workspaceId,shop]);
      if (!connection.rowCount) throw new AppError('reconnect_required');
      // A new shop assignment must not inherit another shop's reusable mappings.
      if (config.assignment.shopId && config.assignment.shopId !== shop) {
        await client.query('DELETE FROM app_private.bp_rules WHERE workspace_id=$1',[this.repo.workspaceId]);
        await client.query('DELETE FROM app_private.bp_artwork WHERE workspace_id=$1',[this.repo.workspaceId]);
        await client.query('DELETE FROM app_private.bp_catalog WHERE workspace_id=$1',[this.repo.workspaceId]);
        await client.query('DELETE FROM app_private.bp_catalog_imports WHERE workspace_id=$1',[this.repo.workspaceId]);
      }
      await client.query(`INSERT INTO app_private.bp_assignments(workspace_id,shop_id,enabled,revision) VALUES($1,$2,$3,$4)
        ON CONFLICT(workspace_id) DO UPDATE SET shop_id=excluded.shop_id,enabled=excluded.enabled,revision=excluded.revision`,[this.repo.workspaceId,shop,input.enabled,expected+1]);
      return {supplier:'bp' as const,shopId:shop,enabled:input.enabled,revision:expected+1};
    });
  }
  settings(identity: VerifiedIdentity, kind: 'mappings'|'artwork', signal: AbortSignal) {
    return this.repo.transaction(identity,signal,async client => {
      const config = await this.repo.configuration(client);
      if (!config.assignment.shopId) throw new AppError('forbidden');
      await this.repo.scope(client,config.assignment.shopId);
      return kind === 'mappings' ? {revision:config.assignment.revision,rules:config.rules} : {revision:config.assignment.revision,entries:config.artwork};
    });
  }
  setSettings(identity: VerifiedIdentity, kind: 'mappings'|'artwork', body: unknown, signal: AbortSignal) {
    const input = record(body,['expectedRevision',kind === 'mappings' ? 'rules' : 'entries']), expected = revision(input.expectedRevision);
    const rules = kind === 'mappings' ? rulesInput(input.rules) : null, artwork = kind === 'artwork' ? artworkInput(input.entries) : null;
    return this.repo.transaction(identity,signal,async client => {
      const config = await this.repo.configuration(client);
      if (!config.assignment.shopId) throw new AppError('forbidden');
      await this.repo.scope(client,config.assignment.shopId);
      if (config.assignment.revision !== expected) throw new AppError('revision_conflict');
      if (rules) {
        if (config.catalog.length && rules.some(rule => !config.catalog.some(row => row.sku === rule.sku))) throw new AppError('catalog_conflict');
        await client.query('DELETE FROM app_private.bp_rules WHERE workspace_id=$1',[this.repo.workspaceId]);
        await client.query(`INSERT INTO app_private.bp_rules(workspace_id,combination,rule)
          SELECT $1,value->>'key',value->'rule' FROM jsonb_array_elements($2::jsonb)`,
          [this.repo.workspaceId,JSON.stringify(rules.map(rule => ({key:ruleKey(rule),rule})))]);
      }
      if (artwork) {
        await client.query('DELETE FROM app_private.bp_artwork WHERE workspace_id=$1',[this.repo.workspaceId]);
        await client.query(`INSERT INTO app_private.bp_artwork(workspace_id,code,url)
          SELECT $1,entry.code,entry.url FROM jsonb_array_elements($2::jsonb) AS item
          CROSS JOIN LATERAL (VALUES (item->>'code',item->>'url'),
            ('@mockup:' || (item->>'code'),item->>'mockupFrontUrl')) AS entry(code,url)
          WHERE entry.url IS NOT NULL`,[this.repo.workspaceId,JSON.stringify(artwork)]);
      }
      await client.query('UPDATE app_private.bp_assignments SET revision=revision+1 WHERE workspace_id=$1',[this.repo.workspaceId]);
      return rules ? {revision:expected+1,rules} : {revision:expected+1,entries:artwork!};
    });
  }
  mappingPreview(identity: VerifiedIdentity, body: unknown, signal: AbortSignal) {
    const input = record(body,['variants','etsySku']), pairs = variants(input.variants), sku = text(input.etsySku,256,true);
    return this.repo.transaction(identity,signal,async client => {
      const config = await this.repo.configuration(client);
      if (!config.assignment.shopId) throw new AppError('forbidden');
      await this.repo.scope(client,config.assignment.shopId);
      return {revision:config.assignment.revision,...resolveMapping(pairs,sku,config.rules,config.artwork)};
    });
  }
  catalog(identity: VerifiedIdentity, query: unknown, signal: AbortSignal) {
    const input = record(query,['limit','offset'],[]), offset = Number(input.offset ?? '0'), limit = Number(input.limit ?? '100');
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2000 || !Number.isInteger(limit) || limit < 1 || limit > 100
      || (input.offset !== undefined && String(offset) !== input.offset) || (input.limit !== undefined && String(limit) !== input.limit)) throw new AppError('invalid_request');
    return this.repo.transaction(identity,signal,async client => {
      const config = await this.repo.configuration(client);
      if (!config.assignment.shopId) throw new AppError('forbidden');
      await this.repo.scope(client,config.assignment.shopId);
      return {revision:config.assignment.revision,items:config.catalog.slice(offset,offset+limit),nextOffset:offset+limit < config.catalog.length ? offset+limit : null};
    });
  }
  importCatalog(identity: VerifiedIdentity, body: unknown, signal: AbortSignal) {
    const input = record(body,['expectedRevision','rows']), expected = revision(input.expectedRevision), rows = catalogInput(input.rows);
    return this.repo.transaction(identity,signal,async client => {
      const config = await this.repo.configuration(client);
      if (!config.assignment.shopId) throw new AppError('forbidden');
      await this.repo.scope(client,config.assignment.shopId);
      if (config.assignment.revision !== expected) throw new AppError('revision_conflict');
      const seen = new Set<string>(), duplicate = new Set<string>();
      for (const row of rows) { if (seen.has(row.sku)) duplicate.add(row.sku); seen.add(row.sku); }
      const affectedSkus = [...new Set(config.rules.filter(rule => !seen.has(rule.sku)).map(rule => rule.sku))];
      const id = randomUUID();
      await client.query('INSERT INTO app_private.bp_catalog_imports(workspace_id,id,revision,rows) VALUES($1,$2,$3,$4)',[this.repo.workspaceId,id,expected,JSON.stringify(rows)]);
      return {id,revision:expected,rowCount:rows.length,affectedSkus,duplicateSkus:[...duplicate],canApply:!duplicate.size && !affectedSkus.length};
    });
  }
  applyCatalog(identity: VerifiedIdentity, id: string, body: unknown, signal: AbortSignal) {
    uuid(id); const expected = revision(record(body,['expectedRevision']).expectedRevision);
    return this.repo.transaction(identity,signal,async client => {
      const config = await this.repo.configuration(client);
      if (!config.assignment.shopId) throw new AppError('forbidden');
      await this.repo.scope(client,config.assignment.shopId);
      const candidate = (await client.query<{revision:number;rows:CatalogRow[]}>('SELECT revision,rows FROM app_private.bp_catalog_imports WHERE workspace_id=$1 AND id=$2',[this.repo.workspaceId,id])).rows[0];
      if (!candidate) throw new AppError('not_found');
      if (config.assignment.revision !== expected || candidate.revision !== expected) throw new AppError('revision_conflict');
      const keys = new Set(candidate.rows.map(row => row.sku));
      if (keys.size !== candidate.rows.length || config.rules.some(rule => !keys.has(rule.sku))) throw new AppError('catalog_conflict');
      await client.query('DELETE FROM app_private.bp_catalog WHERE workspace_id=$1',[this.repo.workspaceId]);
      await client.query(`INSERT INTO app_private.bp_catalog(workspace_id,sku,facts)
        SELECT $1,value->>'sku',value FROM jsonb_array_elements($2::jsonb)`,[this.repo.workspaceId,JSON.stringify(candidate.rows)]);
      await client.query('UPDATE app_private.bp_assignments SET revision=revision+1 WHERE workspace_id=$1',[this.repo.workspaceId]);
      return {revision:expected+1,items:candidate.rows.slice().sort((a,b) => a.sku.localeCompare(b.sku)).slice(0,100),nextOffset:candidate.rows.length > 100 ? 100 : null};
    });
  }
  async orders(identity: VerifiedIdentity, query: unknown, signal: AbortSignal): Promise<Schema['FulfillmentOrders']> {
    const input = record(query,['shopId','expectedConnectionRevision','limit','offset','maxCreated','include','sort'],['shopId','expectedConnectionRevision']);
    if (typeof input.shopId !== 'string' || typeof input.expectedConnectionRevision !== 'string' || !/^\d+$/.test(input.expectedConnectionRevision)
      || (input.include !== undefined && input.include !== 'picker_details')
      || (input.sort !== undefined && input.sort !== 'newest')) throw new AppError('invalid_request');
    const pickerDetails = input.include === 'picker_details', newest = input.sort === 'newest';
    const shop = etsyId(input.shopId), expected = revision(Number(input.expectedConnectionRevision));
    await this.repo.transaction(identity,signal,client => this.repo.scope(client,shop,expected));
    const page = await this.etsy.ordersWithItems(identity,{expectedRevision:expected,limit:Number(input.limit ?? '5'),offset:input.offset ?? '0',maxCreated:input.maxCreated ?? null},signal,pickerDetails,newest);
    if (page.shopId !== shop) throw new AppError('forbidden');
    return this.repo.transaction(identity,signal,async client => {
      await this.repo.scope(client,shop,page.revision);
      const ids = page.results.flatMap(row => row.transactions.map(item => item.transaction_id));
      const prior = (await client.query<{transaction_id:string;batch_id:string}>('SELECT transaction_id,batch_id FROM app_private.bp_export_memberships WHERE workspace_id=$1 AND shop_id=$2 AND transaction_id=ANY($3::bigint[])',[this.repo.workspaceId,shop,ids])).rows;
      return {shopId:shop,connectionRevision:page.revision,count:page.count,offset:page.offset,maxCreated:page.maxCreated,nextOffset:page.nextOffset,
        orders:page.results.map(order => ({receiptId:order.receipt_id,status:order.status ?? null,isPaid:order.is_paid ?? null,isShipped:order.is_shipped ?? null,
          ...(newest ? {createdAt:order.create_timestamp} : {}),
          ...(pickerDetails ? {deliveryLocality:order.deliveryLocality} : {}),
          items:order.transactions.map(item => {
            const url = page.images?.[`${item.listing_id}/${item.listing_image_id}`];
            return {receiptId:order.receipt_id,transactionId:item.transaction_id,title:item.title ?? null,sku:item.sku ?? null,
              quantity:item.quantity ?? null,variants:itemVariants(item),previousBatchId:prior.find(row => row.transaction_id === item.transaction_id)?.batch_id ?? null,
              ...(pickerDetails ? {details:{thumbnail:url ? {listingId:item.listing_id!,imageId:item.listing_image_id!,url} : null,
                shippingMethod:pickerText(item.shipping_method),shippingUpgrade:pickerText(item.shipping_upgrade)}} : {})};
          })}))};
    });
  }
}
