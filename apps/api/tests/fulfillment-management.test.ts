import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { SupplierManagement } from '../src/fulfillment/supplier-management.js';
import { TemplateManagement } from '../src/fulfillment/template-management.js';
import { templateDigest } from '../src/fulfillment/template-versions.js';
import { managementFixture } from './management-fixture.js';
import { exportFile } from '../src/fulfillment/file-export.js';

const definition = {
  language:1,format:'csv',headerRow:1,dataStart:2,dataEnd:10,excludeRows:[],omissions:[],
  columns:[{ position:1,label:'Variant',map:{ op:'lookup',table:'sizes',keys:['size'],return:'id' },required:true },
    { position:2,label:'Quantity',map:{ op:'source',field:'quantity' } },
    { position:3,label:'Note',map:{ op:'manual' },required:true }],
  lookups:{ sizes:[{ size:'A3',id:'SKU-1' }] },
};
const draft = { expectedRevision:0,baseVersionId:null,definition,mappingsConfirmed:true };
const sample = { expectedRevision:1,sample:'synthetic-order',sampleValues:{ fields:{ size:'A3' },manual:{ '3':'Example, only' } } };
const publish = { expectedRevision:1,expectedCurrentVersionId:null,acknowledgeDownload:true,acceptDiff:true };
const invalid = { code:'invalid_request' }, stale = { code:'revision_conflict' };

async function winner<T>(first: Promise<T>, second: Promise<T>) {
  const results = await Promise.allSettled([first,second]);
  const success = results.filter(result => result.status === 'fulfilled');
  assert.equal(success.length,1,JSON.stringify(results));
  assert.equal(results.find(result => result.status === 'rejected')?.reason.code,'revision_conflict');
  return success[0]!.value;
}

test('Owner management on disposable PostgreSQL 17 (55448)', async t => {
  const legacy = {shopId:'71',expectedConfigurationRevision:9,idempotencyKey:randomUUID(),
    rows:[{receiptId:'108',transactionId:'201',values:{A:'108',C:'1',D:'Print',E:'A3',F:'Print-BP',G:'Test',
      H:'Test St',J:'City',K:'00123',L:'CA',M:'US',O:'https://example.invalid/design',Q:'https://example.invalid/mockup',
      AO:'standard',AS:'201'}}]};
  let originalId: string | undefined;
  const { admin,owner,member,other,repo } = await managementFixture(t,true,async (legacyRepo,actor) => {
    originalId = (await exportFile(legacyRepo,actor,legacy,new AbortController().signal)).id;
  });
  const directory = new SupplierManagement(repo), versions = new TemplateManagement(repo);
  const signal = new AbortController().signal;
  const supplier = { expectedRevision:0,name:' Studio ',code:' art ',active:false };
  const template = { expectedRevision:0,name:'Orders',active:true }, templateId = randomUUID();
  const assignment = { expectedRevision:0,enabled:true };
  const bp = (await admin.query(`SELECT s.id,t.id AS template,t.current_version_id AS version FROM suppliers s
    JOIN supplier_templates t ON t.supplier_id=s.id WHERE builtin_bp`)).rows[0];
  await assert.rejects(directory.saveSupplier(member,randomUUID(),supplier,signal),{ code:'forbidden' });
  assert.throws(() => directory.saveSupplier(owner,randomUUID(),{ ...supplier,code:'ß' },signal),invalid);
  assert.throws(() => directory.saveSupplier(owner,randomUUID(),{ ...supplier,code:' bp ' },signal),stale);
  const saved = await winner(directory.saveSupplier(owner,randomUUID(),supplier,signal),
    directory.saveSupplier(owner,randomUUID(),{ ...supplier,code:'ART' },signal));
  const id = saved.id;
  assert.deepEqual(saved,{ id,name:'Studio',code:'ART',active:false,revision:1 });
  await assert.rejects(directory.saveSupplier(owner,randomUUID(),supplier,signal),stale);
  await assert.rejects(directory.saveSupplier(owner,bp.id,{ ...supplier,expectedRevision:1,code:'NEW' },signal),stale);
  const remove = { expectedRevision:1,name:'BurgerPrints',code:'BP',active:false };
  await assert.rejects(directory.saveSupplier(owner,id,remove,signal),stale);
  await assert.rejects(directory.saveSupplier(owner,bp.id,{ ...remove,name:'Another' },signal),stale);
  const removed = await winner(directory.saveSupplier(owner,bp.id,remove,signal),directory.saveSupplier(other,bp.id,remove,signal));
  assert.deepEqual(removed,{id:bp.id,name:'BurgerPrints',code:'BP',active:false,revision:2});
  assert.equal((await exportFile(repo,owner,legacy,signal)).id,originalId);
  await assert.rejects(directory.saveSupplier(owner,id,remove,signal),stale);
  await directory.saveSupplier(owner,bp.id,{ ...remove,expectedRevision:2,active:true },signal);
  assert.deepEqual((await admin.query(`SELECT id,name,code,active,revision,routing_revision FROM suppliers WHERE builtin_bp`)).rows,
    [{id:bp.id,name:'BurgerPrints',code:'BP',active:true,revision:3,routing_revision:3}]);
  await directory.saveSupplier(owner,id,{ ...supplier,active:true,expectedRevision:1 },signal);
  await assert.rejects(directory.saveSupplier(owner,id,{ ...supplier,expectedRevision:1 },signal),stale);
  await assert.rejects(directory.saveAssignment(owner,id,'72',assignment,signal),{ code:'reconnect_required' });
  await winner(directory.saveAssignment(owner,id,'71',assignment,signal),directory.saveAssignment(owner,id,'71',assignment,signal));
  await assert.rejects(directory.saveAssignment(owner,bp.id,'71',assignment,signal),stale);
  await directory.saveAssignment(owner,bp.id,'71',{ expectedRevision:9,enabled:false },signal);
  assert.deepEqual((await admin.query('SELECT revision,enabled FROM bp_assignments')).rows,[{ revision:10,enabled:false }]);
  assert.deepEqual((await admin.query('SELECT supplier_id FROM supplier_assignments')).rows,[{ supplier_id:id }]);
  await assert.rejects(directory.saveTemplate(owner,bp.id,bp.template,{ ...template,expectedRevision:1 },signal),{ code:'forbidden' });
  const firstBp = await versions.saveDraft(owner,bp.template,{ ...draft,baseVersionId:bp.version },signal);
  assert.deepEqual(firstBp.diff.columns.map(change => change.kind),['added','added','added']);
  await directory.saveTemplate(owner,id,templateId,template,signal);
  await assert.rejects(directory.saveTemplate(owner,id,templateId,template,signal),stale);
  const save = (body: unknown) => versions.saveDraft(owner,templateId,body,signal);
  assert.throws(() => save({ expectedRevision:0,baseVersionId:null,definition }),invalid);
  assert.throws(() => save({ ...draft,mappingsConfirmed:false }),invalid);
  assert.throws(() => save({ ...draft,definition:{ ...definition,padding:'x'.repeat(524288) } }),invalid);
  for (const bad of [{ sheet:'Orders' },{ dataStart:1 },{ excludeRows:[1] },{ columns:[{ position:1,label:'Bad',map:{ op:'join',fields:'sku' } }] },
    { columns:[{ position:1,label:'Bad',map:{ op:'manual',script:'anything' } }] },{ lookups:{ sizes:[...definition.lookups.sizes,{ size:' A3 ',id:'other' }] } }]) {
    await assert.rejects(save({ ...draft,definition:{ ...definition,...bad } }),invalid);
  }
  const first = await winner(save(draft),save(draft));
  assert.equal(first.digest,templateDigest(definition));
  const testDraft = (body: unknown) => versions.testDraft(owner,first.draftId,body,signal);
  await assert.rejects(versions.testDraft(member,first.draftId,sample,signal),{ code:'forbidden' });
  await assert.rejects(testDraft({ ...sample,expectedRevision:2 }),stale);
  for (const sampleValues of [{ manual:{ '03':'x' } },{ manual:{ '4':'x' } },{ manual:{ '2':'1' } },{ fields:{ transactionId:'8' } },{ fields:{ quantity:'4' } }]) {
    await assert.rejects(testDraft({ ...sample,sampleValues }),invalid);
  }
  await assert.rejects(testDraft({ ...sample,sampleValues:{} }),{ code:'invalid_export' });
  assert.equal((await admin.query('SELECT FROM supplier_test_receipts')).rowCount,0);
  const result = await testDraft(sample);
  assert.equal(result.bytes.toString(),'Variant,Quantity,Note\r\nSKU-1,2,"Example, only"\r\n');
  const request = { ...publish,testReceipt:result.testReceipt };
  await assert.rejects(versions.publish(other,first.draftId,request,signal),stale);
  assert.throws(() => versions.publish(owner,first.draftId,{ ...request,acceptDiff:false },signal),invalid);
  await assert.rejects(versions.publish(owner,first.draftId,{ ...request,expectedCurrentVersionId:randomUUID() },signal),stale);
  await save({ ...draft,expectedRevision:1 });
  await assert.rejects(versions.publish(owner,first.draftId,{ ...request,expectedRevision:2 },signal),stale);
  await assert.rejects(testDraft(sample),stale);
  const tested = await testDraft({ ...sample,expectedRevision:2 });
  const commit = () => versions.publish(owner,first.draftId,{ ...request,expectedRevision:2,testReceipt:tested.testReceipt },signal);
  const current = await winner(commit(),commit());
  assert.equal(current.revision,2);
  await assert.rejects(save(draft),stale);
  await assert.rejects(testDraft({ ...sample,expectedRevision:2 }),stale);
  const next = await save({ ...draft,baseVersionId:current.versionId,definition:{ ...definition,lookups:{ sizes:[{ size:'A3',id:'SKU-2' }] } } });
  assert.deepEqual(next.diff,{ fields:['lookups'],columns:[] });
  const replacement = await versions.testDraft(owner,next.draftId,sample,signal);
  assert.match(replacement.bytes.toString(),/SKU-2/);
  const sibling = randomUUID();
  await directory.saveTemplate(owner,id,sibling,{...template,name:'Alternate'},signal);
  assert.deepEqual((await admin.query('SELECT id FROM supplier_templates WHERE supplier_id=$1 AND active',[id])).rows,[{id:sibling}]);
  const successor = await versions.publish(owner,next.draftId,{ ...request,expectedCurrentVersionId:current.versionId,testReceipt:replacement.testReceipt },signal);
  assert.deepEqual((await admin.query('SELECT current_version_id,revision FROM supplier_templates WHERE id=$1',[templateId])).rows,
    [{ current_version_id:successor.versionId,revision:4 }]);
  assert.deepEqual((await admin.query('SELECT id FROM supplier_templates WHERE supplier_id=$1 AND active',[id])).rows,[{id:templateId}]);
  assert.deepEqual((await admin.query('SELECT active,revision FROM supplier_templates WHERE id=$1',[sibling])).rows,
    [{active:false,revision:2}]);
  assert.deepEqual((await admin.query('SELECT definition FROM supplier_versions WHERE id=$1',[current.versionId])).rows,[{ definition }]);
  assert.equal((await admin.query('SELECT routing_revision FROM suppliers WHERE id=$1',[id])).rows[0].routing_revision,6);
  for (const table of ['supplier_versions','supplier_test_receipts']) {
    await assert.rejects(admin.query(`UPDATE ${table} SET digest=repeat('a',64)`),{ code:'23514' });
    await assert.rejects(admin.query(`DELETE FROM ${table}`),{ code:'23514' });
  }
  const xlsx = await save({ ...draft,baseVersionId:successor.versionId,definition:{ ...definition,format:'xlsx',sheet:'Orders' } });
  await assert.rejects(versions.testDraft(owner,xlsx.draftId,sample,signal),{ code:'dependency_unavailable' });
  await admin.query(`UPDATE supplier_template_drafts SET definition=definition-'mappingsConfirmed' WHERE id=$1`,[xlsx.draftId]);
  await assert.rejects(versions.testDraft(owner,xlsx.draftId,sample,signal),stale);
  await admin.query('DELETE FROM auth.sessions WHERE id=$1',[owner.sessionId]);
  await assert.rejects(versions.publish(owner,first.draftId,request,signal),{ code:'unauthenticated' });
  assert.deepEqual((await admin.query('SELECT batch_id,transaction_id FROM bp_export_memberships')).rows,
    [{batch_id:originalId,transaction_id:'201'}]);
  for (const table of ['supplier_operations','supplier_outputs','supplier_runs']) {
    assert.equal((await admin.query(`SELECT FROM ${table}`)).rowCount,0);
  }
  assert.equal((await admin.query('SELECT FROM supplier_test_receipts')).rowCount,3);
});
