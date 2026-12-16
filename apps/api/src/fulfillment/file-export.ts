import { createHash, randomUUID } from 'node:crypto';
import type { VerifiedIdentity } from '../app-foundation/adapters/auth-verifier.js';
import { AppError } from '../app-foundation/application/errors.js';
import { record, uuid } from '../app-foundation/application/validation.js';
import { etsyId } from '../etsy/provider.js';
import { fields, list, revision, text, type Row, type Schema } from './configuration.js';
import { serializeCsv } from './export.js';
import { FulfillmentRepository, type StoredDraft } from './repository.js';

export async function exportFile(repo: FulfillmentRepository, identity: VerifiedIdentity, body: unknown, signal: AbortSignal): Promise<Schema['FulfillmentBatch']> {
  const input = record(body,['shopId','expectedConfigurationRevision','idempotencyKey','rows']);
  if (typeof input.shopId !== 'string') throw new AppError('invalid_request');
  const shopId = etsyId(input.shopId), expected = revision(input.expectedConfigurationRevision), key = uuid(input.idempotencyKey);
  const seen = new Set<string>();
  const rows: Row[] = list(input.rows,20).map(raw => {
    const item = record(raw,['receiptId','transactionId','values']);
    if (typeof item.receiptId !== 'string' || typeof item.transactionId !== 'string') throw new AppError('invalid_request');
    const receiptId = etsyId(item.receiptId), transactionId = etsyId(item.transactionId), values = record(item.values,fields);
    if (seen.has(transactionId)) throw new AppError('invalid_request');
    seen.add(transactionId);
    const row: Row = {receiptId,transactionId,cells:{} as Row['cells'],issues:[],additionalAddress:''};
    for (const field of fields) row.cells[field] = {value:text(values[field],2048,true),source:'manual'};
    if (row.cells.A.value !== receiptId || row.cells.AS.value !== transactionId) throw new AppError('invalid_export');
    return row;
  });
  const csv = serializeCsv(rows);
  // Property order is irrelevant; exact values, selection order and configuration revision are not.
  const requestSha256 = createHash('sha256').update(JSON.stringify([shopId,expected,
    rows.map(row => [row.receiptId,row.transactionId,fields.map(field => row.cells[field].value)])])).digest('hex');
  return repo.transaction(identity,signal,async client => {
    const {config,connection} = await repo.scope(client,shopId);
    const prior = (await client.query<{summary:Schema['FulfillmentBatch']; request_sha256:string | null}>(`
      SELECT b.summary,d.document->>'fileExportRequestSha256' AS request_sha256
      FROM app_private.bp_batches b JOIN app_private.bp_drafts d ON d.workspace_id=b.workspace_id AND d.id=b.draft_id
      WHERE b.workspace_id=$1 AND b.confirmation_key=$2`,[repo.workspaceId,key])).rows[0];
    // Replays remain available after unrelated configuration changes, but never bypass current authority.
    if (prior) {
      if (prior.request_sha256 !== requestSha256) throw new AppError('revision_conflict');
      return prior.summary;
    }
    await repo.requireActiveBp(client);
    if (expected !== config.assignment.revision) throw new AppError('stale_preview');
    const selection = rows.map(({receiptId,transactionId}) => ({receiptId,transactionId}));
    if ((await client.query('SELECT transaction_id FROM app_private.bp_export_memberships WHERE workspace_id=$1 AND shop_id=$2 AND transaction_id=ANY($3::bigint[])',
      [repo.workspaceId,shopId,selection.map(item => item.transactionId)])).rowCount) throw new AppError('already_exported');
    const draftId = randomUUID(), batch: Schema['FulfillmentBatch'] = {id:randomUUID(),draftId,shopId,supplier:'bp',
      exportedAt:new Date().toISOString(),orderCount:new Set(selection.map(item => item.receiptId)).size,itemCount:rows.length,
      csvSha256:createHash('sha256').update(csv).digest('hex')};
    // The existing FK requires a draft. Create only the final, non-editable record in this transaction.
    const draft: StoredDraft = {view:{id:draftId,shopId,revision:1,connectionRevision:connection.revision,
      configurationRevision:expected,state:'exported',selection,edits:[],rows,batchId:batch.id,
      previewComplete:true,remainingReceiptIds:[]},facts:{},validation:null,fileExportRequestSha256:requestSha256};
    await client.query('INSERT INTO app_private.bp_drafts(workspace_id,id,shop_id,revision,document) VALUES($1,$2,$3,$4,$5)',
      [repo.workspaceId,draftId,shopId,1,draft]);
    await client.query('INSERT INTO app_private.bp_batches(workspace_id,id,draft_id,shop_id,actor_id,confirmation_key,draft_revision,summary,rows,csv) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [repo.workspaceId,batch.id,draftId,shopId,identity.userId,key,1,batch,JSON.stringify(rows),csv]);
    for (const item of selection) await client.query('INSERT INTO app_private.bp_export_memberships(workspace_id,shop_id,transaction_id,receipt_id,batch_id) VALUES($1,$2,$3,$4,$5)',
      [repo.workspaceId,shopId,item.transactionId,item.receiptId,batch.id]);
    return batch;
  });
}
