import { randomUUID } from 'node:crypto';
import type { VerifiedIdentity } from '../app-foundation/adapters/auth-verifier.js';
import { AppError } from '../app-foundation/application/errors.js';
import { record, uuid } from '../app-foundation/application/validation.js';
import { etsyId } from '../etsy/provider.js';
import { EtsyService } from '../etsy/service.js';
import { fields, isPurchasedField, receiptFields, revision, text, list } from './configuration.js';
import type { Field, Schema } from './configuration.js';
import { selectionInput } from './etsy-source.js';
import { FulfillmentRepository, type StoredDraft } from './repository.js';
import { projectItem, consistentReceipts } from './preview.js';
import { importedFactsInput, importedForItem } from './imported-facts.js';

export class FulfillmentDrafts {
  constructor(readonly repo: FulfillmentRepository, readonly etsy: EtsyService) {}
  create(identity: VerifiedIdentity, body: unknown, signal: AbortSignal) {
    const input = record(body,['shopId','expectedConnectionRevision','selection','importedFacts'],['shopId','expectedConnectionRevision','selection']);
    if (typeof input.shopId !== 'string') throw new AppError('invalid_request');
    const shopId = etsyId(input.shopId), expected = revision(input.expectedConnectionRevision), selection = selectionInput(input.selection);
    const importedFacts = input.importedFacts === undefined ? undefined : importedFactsInput(input.importedFacts,selection);
    return this.repo.transaction(identity,signal,async client => {
      const {config} = await this.repo.scope(client,shopId,expected);
      const view: Schema['FulfillmentDraft'] = { id:randomUUID(),shopId,revision:1,connectionRevision:expected,
        configurationRevision:config.assignment.revision,state:'editing',selection,edits:[],rows:[],batchId:null,
        previewComplete:false,remainingReceiptIds:[...new Set(selection.map(row => row.receiptId))] };
      const draft: StoredDraft = {view,facts:{},validation:null,...(importedFacts ? {importedFacts} : {})};
      await client.query('INSERT INTO app_private.bp_drafts(workspace_id,id,shop_id,revision,document) VALUES($1,$2,$3,$4,$5)',[this.repo.workspaceId,view.id,shopId,1,draft]);
      return view;
    });
  }
  read(identity: VerifiedIdentity, id: string, signal: AbortSignal) {
    uuid(id);
    return this.repo.transaction(identity,signal,async client => {
      const draft = await this.repo.draft(client,id); await this.repo.scope(client,draft.view.shopId); return draft.view;
    });
  }
  update(identity: VerifiedIdentity, id: string, body: unknown, signal: AbortSignal) {
    uuid(id); const input = record(body,['expectedRevision','selection','edits','importedFacts'],['expectedRevision']), expected = revision(input.expectedRevision);
    const selection = input.selection === undefined ? undefined : selectionInput(input.selection);
    return this.repo.transaction(identity,signal,async client => {
      const draft = await this.repo.draft(client,id), view = draft.view;
      await this.repo.scope(client,view.shopId);
      if (view.batchId || view.revision !== expected) throw new AppError('revision_conflict');
      const selected = selection ?? view.selection;
      const importedFacts = input.importedFacts === undefined
        ? draft.importedFacts?.filter(fact => selected.some(row => row.receiptId === fact.receiptId && row.transactionId === fact.transactionId))
        : importedFactsInput(input.importedFacts,selected);
      const edits = view.edits.filter(edit => selected.some(row => row.receiptId === edit.receiptId && (edit.transactionId === null || row.transactionId === edit.transactionId)));
      const keys = new Set<string>();
      for (const raw of list(input.edits ?? [],300)) {
        const edit = record(raw,['receiptId','transactionId','field','value']);
        if (typeof edit.receiptId !== 'string' || typeof edit.field !== 'string' || !fields.includes(edit.field as Field)) throw new AppError('invalid_request');
        const field = edit.field as Field, receiptId = etsyId(edit.receiptId);
        // Null explicitly reconciles an old override without losing unrelated corrections.
        if (isPurchasedField(field) && edit.value !== null) throw new AppError('invalid_request');
        const transactionId = edit.transactionId === null ? null : typeof edit.transactionId === 'string' ? etsyId(edit.transactionId) : '';
        if (receiptFields.includes(field) !== (transactionId === null) || !selected.some(row => row.receiptId === receiptId && (transactionId === null || row.transactionId === transactionId))) throw new AppError('invalid_request');
        const value = edit.value === null ? null : text(edit.value,2048,true), key = `${receiptId}/${transactionId}/${field}`;
        if (keys.has(key)) throw new AppError('invalid_request'); keys.add(key);
        const index = edits.findIndex(row => row.receiptId === receiptId && row.transactionId === transactionId && row.field === field);
        if (index >= 0) edits.splice(index,1);
        if (value !== null) edits.push({receiptId,transactionId,field,value});
      }
      view.selection = selected; view.edits = edits; view.revision++; view.state = 'editing';
      view.previewComplete = false; view.remainingReceiptIds = [...new Set(selected.map(row => row.receiptId))];
      view.rows = []; draft.facts = {}; draft.validation = null;
      if (importedFacts !== undefined) draft.importedFacts = importedFacts;
      await this.repo.saveDraft(client,draft); return view;
    });
  }
  async preview(identity: VerifiedIdentity, id: string, body: unknown, signal: AbortSignal) {
    uuid(id); const expected = revision(record(body,['expectedRevision']).expectedRevision);
    const initial = await this.repo.transaction(identity,signal,async client => {
      const draft = await this.repo.draft(client,id), view = draft.view;
      const {config,connection} = await this.repo.scope(client,view.shopId);
      if (view.batchId || view.revision !== expected) throw new AppError('revision_conflict');
      if (view.previewComplete || view.configurationRevision !== config.assignment.revision || view.connectionRevision !== connection.revision) {
        view.rows = []; draft.facts = {}; view.previewComplete = false;
      }
      view.configurationRevision = config.assignment.revision; view.connectionRevision = connection.revision;
      return {draft,config};
    });
    const pending = initial.draft.view.selection.filter(row => !Object.hasOwn(initial.draft.facts,row.transactionId)).slice(0,4);
    const source = await this.etsy.fulfillmentRead(identity,initial.draft.view.connectionRevision,initial.draft.view.shopId,pending,signal);
    return this.repo.transaction(identity,signal,async client => {
      await source.currentGrant(client);
      const current = await this.repo.draft(client,id), {config} = await this.repo.scope(client,current.view.shopId,source.revision);
      if (current.view.revision !== expected || current.view.batchId) throw new AppError('revision_conflict');
      if (config.assignment.revision !== initial.config.assignment.revision) throw new AppError('stale_preview');
      const draft = initial.draft, view = draft.view;
      for (const item of source.items) {
        const projected = projectItem(item,config,view.edits,importedForItem(draft.importedFacts,item));
        draft.facts[item.transactionId] = projected.fingerprint; view.rows.push(projected.row);
      }
      view.rows.sort((a,b) => view.selection.findIndex(item => item.transactionId === a.transactionId) - view.selection.findIndex(item => item.transactionId === b.transactionId));
      view.remainingReceiptIds = [...new Set(view.selection.filter(row => !Object.hasOwn(draft.facts,row.transactionId)).map(row => row.receiptId))];
      view.previewComplete = !view.remainingReceiptIds.length;
      if (view.previewComplete && !consistentReceipts(view.rows)) {
        for (const row of view.rows) row.issues.push({field:'AO',code:'invalid_value'});
      }
      view.state = !view.previewComplete ? 'editing' : view.rows.some(row => row.issues.length) ? 'reviewed' : 'ready';
      view.connectionRevision = source.revision; view.revision++; draft.validation = null;
      await this.repo.saveDraft(client,draft); return view;
    });
  }
}
