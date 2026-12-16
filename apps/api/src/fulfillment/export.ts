import { createHash, randomUUID } from 'node:crypto';
import type { VerifiedIdentity } from '../app-foundation/adapters/auth-verifier.js';
import { AppError } from '../app-foundation/application/errors.js';
import { record, uuid } from '../app-foundation/application/validation.js';
import { fields, purchasedFields, revision, type Row, type Schema } from './configuration.js';
import { FulfillmentDrafts } from './drafts.js';
import { projectItem, fieldIssue, consistentReceipts } from './preview.js';
import { importedForItem } from './imported-facts.js';
import { bpLayout } from './layout.js';

const headerLine = bpLayout.headers.join(',');
function expired(startedAt: number): boolean {
  const age = Date.now() - startedAt;
  return !(age >= 0 && age < 120_000);
}
export function serializeCsv(rows: Row[]): Buffer {
  if (!rows.length || !consistentReceipts(rows) || rows.some(row => row.issues.length || fields.some(field => fieldIssue(field,row.cells[field].value)))) throw new AppError('invalid_export');
  const records = [headerLine];
  for (const row of rows) {
    const cells = Array<string>(bpLayout.headers.length).fill('');
    for (const field of fields) {
      const value = row.cells[field].value;
      cells[bpLayout.positions[field] - 1] = /[",\r\n]/.test(value) ? `"${value.replaceAll('"','""')}"` : value;
    }
    records.push(cells.join(','));
  }
  return Buffer.from(records.join('\r\n')+'\r\n','utf8');
}
export async function exportDraft(drafts: FulfillmentDrafts, identity: VerifiedIdentity, id: string, body: unknown, signal: AbortSignal): Promise<Schema['FulfillmentExportResult']> {
  uuid(id); const input = record(body,['expectedRevision','idempotencyKey']);
  const expected = revision(input.expectedRevision), key = uuid(input.idempotencyKey), repo = drafts.repo;
  const initial = await repo.transaction(identity,signal,async client => {
    const draft = await repo.draft(client,id), view = draft.view;
    const {config} = await repo.scope(client,view.shopId);
    if (view.batchId) {
      const batch = await repo.batch(client,view.batchId);
      if (batch.confirmation_key !== key || batch.draft_revision !== expected) throw new AppError('revision_conflict');
      return {batch:batch.summary};
    }
    await repo.requireActiveBp(client);
    if (view.revision !== expected) throw new AppError('revision_conflict');
    if (view.configurationRevision !== config.assignment.revision) throw new AppError('stale_preview');
    if (view.state !== 'ready' || !view.previewComplete || view.rows.length !== view.selection.length) throw new AppError('invalid_export');
    if ((await client.query('SELECT id FROM app_private.bp_batches WHERE workspace_id=$1 AND confirmation_key=$2',[repo.workspaceId,key])).rowCount) throw new AppError('revision_conflict');
    if (draft.validation && (draft.validation.key !== key || draft.validation.revision !== expected)) throw new AppError('revision_conflict');
    // Keep the pending key, but never trust pre-upgrade checks of editable purchased cells.
    if (draft.validation?.version !== 2 || expired(draft.validation.startedAt)) {
      draft.validation = {key,revision:expected,startedAt:Date.now(),checked:[],version:2};
    }
    return {draft,config};
  });
  if ('batch' in initial) return {state:'exported',batch:initial.batch!};
  const {draft,config} = initial, validation = draft.validation!;
  const pending = draft.view.selection.filter(item => !validation.checked.includes(item.transactionId)).slice(0,4);
  const source = await drafts.etsy.fulfillmentRead(identity,draft.view.connectionRevision,draft.view.shopId,pending,signal);
  // A later slice may fetch the same receipt. Use that observation without fetching
  // extra receipts or images; a removed or moved sibling is stale as well.
  for (const [receiptId,receipt] of source.receipts) {
    for (const row of draft.view.rows) {
      if (row.receiptId !== receiptId || !validation.checked.includes(row.transactionId)) continue;
      const sibling = receipt.items.find(item => item.transaction_id === row.transactionId);
      if (sibling?.quantity !== row.cells.C.value) throw new AppError('stale_preview');
    }
  }
  for (const item of source.items) {
    const fresh = projectItem(item,config,draft.view.edits,importedForItem(draft.importedFacts,item));
    const saved = draft.view.rows.find(row => row.transactionId === item.transactionId);
    if (fresh.fingerprint !== draft.facts[item.transactionId] || saved?.receiptId !== item.receiptId
      || purchasedFields.some(field => saved.cells[field].value !== fresh.row.cells[field].value)
      || fresh.row.issues.some(issue => purchasedFields.some(field => field === issue.field))) throw new AppError('stale_preview');
  }
  return repo.transaction(identity,signal,async client => {
    await source.currentGrant(client);
    const current = await repo.draft(client,id), view = current.view;
    const {config:latest} = await repo.scope(client,view.shopId,source.revision);
    // A concurrent exact replay observes the winner, not a second membership write.
    if (view.batchId) {
      const batch = await repo.batch(client,view.batchId);
      if (batch.confirmation_key !== key || batch.draft_revision !== expected) throw new AppError('revision_conflict');
      return {state:'exported',batch:batch.summary};
    }
    await repo.requireActiveBp(client);
    if (view.revision !== expected) throw new AppError('revision_conflict');
    if (latest.assignment.revision !== config.assignment.revision || expired(validation.startedAt)) throw new AppError('stale_preview');
    if (current.validation && (current.validation.key !== key || current.validation.revision !== expected)) throw new AppError('revision_conflict');
    const prior = current.validation?.version === 2 && current.validation.startedAt === validation.startedAt ? current.validation.checked : validation.checked;
    validation.checked = [...new Set([...prior,...source.items.map(item => item.transactionId)])];
    current.validation = validation;
    const remaining = view.selection.filter(item => !validation.checked.includes(item.transactionId));
    if (remaining.length) {
      await repo.saveDraft(client,current);
      return {state:'validating',remainingReceiptIds:[...new Set(remaining.map(item => item.receiptId))]};
    }
    const exists = await client.query('SELECT transaction_id FROM app_private.bp_export_memberships WHERE workspace_id=$1 AND shop_id=$2 AND transaction_id=ANY($3::bigint[])',[repo.workspaceId,view.shopId,view.selection.map(item => item.transactionId)]);
    if (exists.rowCount) throw new AppError('already_exported');
    if ((await client.query('SELECT id FROM app_private.bp_batches WHERE workspace_id=$1 AND confirmation_key=$2',[repo.workspaceId,key])).rowCount) throw new AppError('revision_conflict');
    const csv = serializeCsv(view.rows), batch: Schema['FulfillmentBatch'] = { id:randomUUID(),draftId:id,shopId:view.shopId,supplier:'bp',
      exportedAt:new Date().toISOString(),orderCount:new Set(view.selection.map(item => item.receiptId)).size,itemCount:view.selection.length,
      csvSha256:createHash('sha256').update(csv).digest('hex') };
    await client.query('INSERT INTO app_private.bp_batches(workspace_id,id,draft_id,shop_id,actor_id,confirmation_key,draft_revision,summary,rows,csv) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [repo.workspaceId,batch.id,id,view.shopId,identity.userId,key,expected,batch,JSON.stringify(view.rows),csv]);
    for (const item of view.selection) await client.query('INSERT INTO app_private.bp_export_memberships(workspace_id,shop_id,transaction_id,receipt_id,batch_id) VALUES($1,$2,$3,$4,$5)',[repo.workspaceId,view.shopId,item.transactionId,item.receiptId,batch.id]);
    view.state = 'exported'; view.batchId = batch.id; view.revision++; current.validation = null;
    await repo.saveDraft(client,current);
    return {state:'exported',batch};
  });
}
