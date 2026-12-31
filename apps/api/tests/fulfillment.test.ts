import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import type { ServerResponse } from 'node:http';
import { AppError } from '../src/app-foundation/application/errors.js';
import { capturePreviewSource, diagnosePreview } from '../src/fulfillment/preview-diagnostics.js';
import { ordersDiagnostic } from '../src/etsy/orders-diagnostics.js';
import { parseEtsyConfig } from '../src/config/config.js';
import { EtsyCredentials } from '../src/etsy/credentials.js';
import { EtsyProvider, ETSY_READ_SCOPE, type EtsyTokens } from '../src/etsy/provider.js';
import { etsyFixture } from './etsy-fixture.js';
import { supplierUpgrade } from './supplier-upgrade.js';
import { bpLayout } from '../src/fulfillment/layout.js';
import './fulfillment-layout.test.js';
import { bpReceipt, bpRules, bpArtwork, bpVariants } from './fulfillment-fixture.js';
import { rulesInput, artworkInput, resolveMapping, fields, receiptFields, type Schema } from '../src/fulfillment/configuration.js';
import { fieldIssue, projectItem } from '../src/fulfillment/preview.js';
import { selectedReceipt } from '../src/fulfillment/etsy-source.js';
import { importedFactsInput, importedForItem } from '../src/fulfillment/imported-facts.js';

import { parseContract, responseSchema } from './fulfillment-contract.js';
const config = parseEtsyConfig({ETSY_ENABLED:'true',APP_FOUNDATION_ENABLED:'true',ETSY_CLIENT_ID:'synthetic_bp',
  ETSY_SHARED_SECRET:randomBytes(24).toString('hex'),ETSY_CALLBACK_URL:'https://api.fizzyglobalco.com/integrations/etsy/callback',
  ETSY_RETURN_ORIGIN:'https://website.example',ETSY_INVITATION_ORIGIN:'https://invite.example',ETSY_INVITATION_TTL_SECONDS:'600',
  ETSY_RETENTION_SECONDS:'900',ETSY_TOKEN_ACTIVE_KEY_ID:'test',ETSY_TOKEN_KEYRING:JSON.stringify({test:randomBytes(32).toString('base64url')})})!;

test('variant keys are order-independent, decode labels, preserve artwork code and reject duplicates',() => {
  assert.throws(() => rulesInput([...bpRules,{sku:'Other',variants:[...bpVariants].reverse()}]),{code:'duplicate_mapping'});
  assert.throws(() => artworkInput([...bpArtwork,...bpArtwork]),{code:'duplicate_artwork'});
  assert.equal(artworkInput(bpArtwork)[0]!.code,'01');
  const rule = rulesInput([{variants:[{name:'Color &amp; Size',value:'Blue &quot;M&quot;'}],sku:'MATCH'}]);
  assert.equal(rule[0]!.variants[0]!.name,'Color & Size');
  assert.equal(resolveMapping(bpVariants,'Shirt-Collection_01-BP',bpRules,bpArtwork).sku,bpRules[0]!.sku);
  assert.equal(resolveMapping(bpVariants,'Shirt-Collection_01-BP',bpRules,bpArtwork).artworkUrl,bpArtwork[0]!.url);
  assert.equal(resolveMapping(bpVariants,'not-BP',[...bpRules,{variants:[bpVariants[0]!],sku:'ambiguous'}],bpArtwork).issues[0]!.code,'ambiguous_variant_rule');
});
test('exact rules reject invalid ignores and preserve case, punctuation and legacy subset semantics',()=>{
  const exact={...bpRules[0]!,matchMode:'exact'};
  for (const ignoredLabels of [[' Color '],['Café','Cafe\u0301'],['&nbsp;'],Array(11).fill('Note')]) {
    assert.throws(()=>rulesInput([{...exact,ignoredLabels}]),{code:'invalid_request'});
  }
  assert.throws(()=>rulesInput([{...bpRules[0],ignoredLabels:['Note']}]),{code:'invalid_request'});
  assert.throws(()=>rulesInput([...bpRules,{...bpRules[0],matchMode:'subset'}]),{code:'duplicate_mapping'});
  const extra=[...bpVariants,{name:'Note',value:'A: B, C=D'}];
  assert.equal(resolveMapping(extra,'',bpRules,[]).sku,exact.sku);
  const rules=rulesInput([exact]);
  for (const pairs of [extra,bpVariants.slice(1),[...bpVariants,bpVariants[0]!],[bpVariants[0]!,{name:'Size',value:'m'}]]) {
    assert.equal(resolveMapping(pairs,'',rules,[]).sku,'');
  }
  const normalized=rulesInput([{...exact,variants:[{name:' Cafe\u0301 ',value:'A: B, C&amp;D'}]}]);
  assert.equal(resolveMapping([{name:'Café',value:'A: B, C&D'}],'',normalized,[]).sku,exact.sku);
});
test('CSV validation blocks formulas without rewriting supplier values and validates typed fields',() => {
  for (const value of ['=HYPERLINK("x")',' +1','@SUM(A1)','-2','\ttext']) assert.equal(fieldIssue('D',value),'unsafe_formula');
  assert.equal(fieldIssue('K','02108'),null); assert.equal(fieldIssue('C','0'),'invalid_value');
  assert.equal(fieldIssue('AS','9007199254740993'),null); assert.equal(fieldIssue('AO','overnight'),'invalid_value');
  assert.equal(fieldIssue('O','http://assets.example.invalid/a.png'),'invalid_value');
});
test('receipt projection rejects malformed and mismatched upstream identities',() => {
  const receipt = bpReceipt(0);
  for (const change of [{receipt_id:null},{receipt_id:'12'},{shop_id:'malformed'},{shop_id:'9'}]) {
    assert.throws(() => selectedReceipt({...receipt,...change},receipt.receipt_id,'8'),{code:'upstream_unavailable'});
  }
});

test('selected import boundaries preserve exact identities and reject unrelated or inconsistent data',() => {
  const selection = [{receiptId:'9007199254740993',transactionId:'9007199254741093'},
    {receiptId:'9007199254740993',transactionId:'9007199254741094'}];
  const fact = {...selection[0]!,shipping:{postalCode:'SW1A 1AA',countryCode:'GB'},variants:bpVariants};
  assert.equal(importedFactsInput([fact],selection)[0]!.shipping!.postalCode,'SW1A 1AA');
  for (const facts of [
    [fact,fact], [{...fact,transactionId:'9007199254741095'}], [{...fact,receiptId:'1'}],
    [{...fact,transactionId:9007199254741093}], [{...fact,rawFile:'private'}],
    [{...fact,shipping:{countryCode:'United Kingdom'}}], [{...fact,shipping:{postalCode:'x'.repeat(2049)}}],
    [{...fact,variants:[]}], [{...fact,variants:[{name:'Color',value:'Blue'},{name:'Color',value:'Red'}]}],
    [fact,{...selection[1]!,shipping:{postalCode:'DIFFERENT'}}],
  ]) assert.throws(()=>importedFactsInput(facts,selection),{code:'invalid_request'});
  const parsed = importedFactsInput([fact,{...selection[1]!,shipping:{postalCode:''}}],selection);
  assert.equal(importedForItem(parsed,selection[1]!)!.shipping!.postalCode,'SW1A 1AA');
  assert.equal(importedForItem(parsed,selection[1]!)!.variants,undefined);
});

test('import projection checks routing impact, joins addresses, preserves manual priority and fingerprints raw authority',() => {
  const receipt = bpReceipt(0), selected = selectedReceipt(receipt,receipt.receipt_id,'8');
  const source = {receiptId:receipt.receipt_id,transactionId:receipt.transactions[0]!.transaction_id,
    item:selected.items[0]!,shipping:selected.shipping,mockup:'https://assets.example.invalid/purchased.png'};
  const configuration = {assignment:{supplier:'bp' as const,shopId:'8',enabled:true,revision:1},rules:bpRules,artwork:bpArtwork,catalog:[]};
  const imported = {receiptId:source.receiptId,transactionId:source.transactionId,
    shipping:{postalCode:'02108',secondLine:'Unit 4'},variants:[...bpVariants,{name:'Personalization',value:'A: B, C=D'}]};
  const partial={...source,item:{...source.item,variations:[...source.item.variations!,{formatted_name:'Style'}]}};
  assert.equal(projectItem(partial,{...configuration,rules:rulesInput([{...bpRules[0],matchMode:'exact'}])},[]).row.cells.E.value,'');
  const projected = projectItem(source,configuration,[],imported);
  assert.equal(projected.row.cells.H.value,'123 Fixture Street, Unit 4');
  assert.equal(projected.row.additionalAddress,'');
  assert.equal(projected.row.cells.K.value,'02108'); assert.deepEqual(projected.row.issues,[]);
  assert.equal(projected.row.cells.O.value,bpArtwork[0]!.url);
  assert.notEqual(projectItem({...source,shipping:{...source.shipping,zip:'02108'}},configuration,[],imported).fingerprint,projected.fingerprint);
  const repeated = projectItem({...source,shipping:{...source.shipping,first_line:'123 Fixture Street, Unit 4',second_line:'Unit 4'}},configuration,[],imported);
  assert.equal(repeated.row.cells.H.value,'123 Fixture Street, Unit 4');
  assert.equal(repeated.row.additionalAddress,'');
  assert.ok(!repeated.row.issues.some(issue=>issue.field==='H'));
  const changed = {...imported,shipping:{city:'Other city'},variants:[{name:'Color',value:'Red'},{name:'Size',value:'M'}]};
  const conflict = projectItem(source,configuration,[],changed);
  assert.ok(conflict.row.issues.some(issue=>issue.field==='E'&&issue.code==='invalid_value'));
  assert.ok(conflict.row.issues.some(issue=>issue.field==='J'&&issue.code==='invalid_value'));
  assert.equal(conflict.row.cells.J.value,'Boston');
  const edits:Schema['FulfillmentEdit'][] = [
    {receiptId:source.receiptId,transactionId:null,field:'J',value:'Manual city'},
    {receiptId:source.receiptId,transactionId:source.transactionId,field:'E',value:'MANUAL-SKU'},
  ];
  const manual = projectItem(source,configuration,edits,changed).row;
  assert.equal(manual.cells.J.value,'Manual city'); assert.equal(manual.cells.E.source,'manual');
  assert.ok(!manual.issues.some(issue=>['E','J'].includes(issue.field)));
  const noApiVariants = {...source,item:{...source.item,variations:[]}};
  assert.equal(projectItem(noApiVariants,configuration,[],imported).row.cells.E.value,bpRules[0]!.sku);
  assert.equal(projectItem(source,configuration,[],{...imported,variants:undefined}).row.cells.E.value,bpRules[0]!.sku);
  const alternate = {...configuration,rules:[...bpRules,{variants:changed.variants,sku:bpRules[0]!.sku}]};
  assert.ok(!projectItem(source,alternate,[],changed).row.issues.some(issue=>issue.field==='E'));
  const distinct = {...configuration,rules:[...bpRules,{variants:changed.variants,sku:'DIFFERENT'}]};
  assert.ok(projectItem(source,distinct,[],changed).row.issues.some(issue=>issue.field==='E'));
  const ambiguous = {...configuration,rules:[...bpRules,{variants:[bpVariants[0]!],sku:'AMBIGUOUS'}]};
  assert.ok(projectItem(source,ambiguous,[],imported).row.issues.some(issue=>issue.field==='E'));
  const legacy = projectItem({...source,shipping:{...source.shipping,second_line:'Unit 4'}},configuration,[]);
  assert.equal(legacy.row.cells.H.value,'123 Fixture Street');
  assert.equal(legacy.row.additionalAddress,'Unit 4');
  assert.ok(legacy.row.issues.some(issue=>issue.code==='additional_address'));
});

test('unrelated imported facts retain Etsy address2 until a missing first line is completed',() => {
  const receipt = bpReceipt(0), selected = selectedReceipt(receipt,receipt.receipt_id,'8');
  const configuration = {assignment:{supplier:'bp' as const,shopId:'8',enabled:true,revision:1},rules:bpRules,artwork:bpArtwork,catalog:[]};
  const identity = {receiptId:receipt.receipt_id,transactionId:receipt.transactions[0]!.transaction_id};
  for (const first_line of ['', '   ']) {
    const source = {...identity,item:selected.items[0]!,shipping:{...selected.shipping,first_line,second_line:'Apt 4'},
      mockup:'https://assets.example.invalid/purchased.png'};
    for (const imported of [{...identity,variants:bpVariants},{...identity,shipping:{postalCode:'02108'}}]) {
      const row = projectItem(source,configuration,[],imported).row;
      assert.equal(row.cells.H.value.trim(),'');
      assert.equal(row.additionalAddress,'Apt 4');
      assert.ok(row.issues.some(issue=>issue.field==='H'&&issue.code==='additional_address'));
      assert.ok(row.issues.some(issue=>issue.field==='H'&&['missing_etsy_shipping','invalid_value'].includes(issue.code)));
      const manual = projectItem(source,configuration,[{receiptId:identity.receiptId,transactionId:null,field:'H',value:'123 Fixture Street, Apt 4'}],imported).row;
      assert.equal(manual.cells.H.value,'123 Fixture Street, Apt 4');
      assert.equal(manual.cells.H.source,'manual'); assert.equal(manual.additionalAddress,'');
      assert.ok(!manual.issues.some(issue=>issue.field==='H'));
    }
    const completed = projectItem(source,configuration,[],{...identity,shipping:{firstLine:'123 Fixture Street'}}).row;
    assert.equal(completed.cells.H.value,'123 Fixture Street, Apt 4');
    assert.equal(completed.additionalAddress,'');
    assert.ok(!completed.issues.some(issue=>issue.field==='H'));
  }
});

test('optional purchased image transport failure remains editable without swallowing abort, auth, cooldown or identity errors',async()=>{
  const tokens:EtsyTokens={accessToken:'7.synthetic',refreshToken:'synthetic',tokenType:'Bearer',scope:ETSY_READ_SCOPE,expiresAt:Date.now()+60000};
  for(const status of [404,500,502,503]) {
    const provider=new EtsyProvider(config,async()=>new Response('{}',{status}));
    assert.equal(await provider.fulfillmentImage(tokens,'123','456',new AbortController().signal),'');
  }
  for(const status of [401,403,429]) {
    const provider=new EtsyProvider(config,async()=>new Response('{}',{status,headers:{'Retry-After':'17'}}));
    await assert.rejects(provider.fulfillmentImage(tokens,'123','456',new AbortController().signal),
      status===429?{code:'upstream_rate_limited',retryAfterSeconds:17}:{code:'reconnect_required'});
  }
  let cancelled=false;
  const delayed=new EtsyProvider(config,async(_url,init)=>{
    try {await delay(3000,undefined,{signal:init.signal!});return new Response('{}');}
    finally {cancelled=init.signal!.aborted;}
  });
  assert.equal(await delayed.fulfillmentImage(tokens,'123','456',new AbortController().signal),'');assert.equal(cancelled,true);
  const controller=new AbortController();
  const aborted=new EtsyProvider(config,async()=>{controller.abort();return new Response('{}',{status:503});});
  await assert.rejects(aborted.fulfillmentImage(tokens,'123','456',controller.signal),{code:'upstream_unavailable'});
  for(const image of [{listing_id:'999',listing_image_id:'456'},{listing_id:'123',listing_image_id:'999'}]) {
    const provider=new EtsyProvider(config,async()=>new Response(JSON.stringify({...image,url_fullxfull:'https://assets.example.invalid/wrong.png'})));
    await assert.rejects(provider.fulfillmentImage(tokens,'123','456',new AbortController().signal),{code:'upstream_unavailable'});
  }
  const receiptFailure=new EtsyProvider(config,async()=>new Response('{}',{status:503}));
  await assert.rejects(receiptFailure.fulfillmentReceipt(tokens,'8','123',new AbortController().signal),{code:'upstream_unavailable'});
});

test('Preview failure logging is bounded, upstream-only and cannot replace the original error',async t=>{
  const logs:string[]=[],secret='SECRET_UNTRUSTED_VALUE',failure=new AppError('upstream_unavailable');
  let loggingFails=false;
  t.mock.method(console,'info',(line:string)=>{if(loggingFails)throw new Error(secret);logs.push(line);});
  await assert.rejects(diagnosePreview(secret,()=>capturePreviewSource('receipt',async()=>{
    ordersDiagnostic.getStore()!.enter('receipt_address','invalid_value',secret);
    ordersDiagnostic.getStore()!.status(Number.NaN);
    throw failure;
  })),error=>error===failure);
  assert.deepEqual(JSON.parse(logs[0]!),{event:'fulfillment_preview_failure',stage:'receipt_address',reason:'invalid_value'});
  assert.equal(logs.join('').includes(secret),false);
  logs.length=0;
  await assert.rejects(diagnosePreview(randomUUID(),async()=>{throw new AppError('invalid_request');}),{code:'invalid_request'});
  assert.deepEqual(logs,[]);
  loggingFails=true;
  await assert.rejects(diagnosePreview(randomUUID(),()=>capturePreviewSource('image',async()=>{throw failure;})),error=>error===failure);
  assert.equal(ordersDiagnostic.getStore(),undefined);
});

function parseCsv(text: string): string[][] {
  const rows:string[][]=[], row:string[]=[], chars:string[]=[]; let quoted=false;
  for (let i=0;i<text.length;i++) {
    const c=text[i]!;
    if (c==='"') { if (quoted && text[i+1]==='"') {chars.push('"');i++;} else quoted=!quoted; }
    else if (!quoted && c===',') {row.push(chars.join(''));chars.length=0;}
    else if (!quoted && c==='\r' && text[i+1]==='\n') {row.push(chars.join(''));chars.length=0;rows.push([...row]);row.length=0;i++;}
    else chars.push(c);
  }
  assert.equal(quoted,false); assert.equal(chars.length,0); return rows;
}

test('real Nest → authenticated PostgreSQL → synthetic Etsy complete fulfillment journey',{
  skip:!process.env.BP_TEST_FIXTURE_DIRECTORY,timeout:120000,
},async t => {
  const f = await etsyFixture(t,config), connection = randomUUID();
  await t.test('populated BP upgrade preserves originals and fences mixed claims', supplierUpgrade);
  const tokens = {accessToken:'7.synthetic',refreshToken:'synthetic-refresh',tokenType:'Bearer',scope:'shops_r listings_r transactions_r',expiresAt:Date.now()+3600000};
  const envelope = new EtsyCredentials(config).seal(JSON.stringify(tokens),`${f.workspace}/${connection}/1/credential`);
  await f.admin.query(`INSERT INTO app_private.etsy_connections(id,workspace_id,app_ref,intended_shop_id,etsy_user_id,shop_id,state,revision,next_version,active_version)
    VALUES($1,$2,$3,8,7,8,'active',1,2,1)`,[connection,f.workspace,config.clientId]);
  await f.admin.query(`INSERT INTO app_private.etsy_credentials(workspace_id,connection_id,version,state,envelope,expires_at,refresh_expires_at)
    VALUES($1,$2,1,'active',$3,clock_timestamp()+interval '1 hour',clock_timestamp()+interval '1 day')`,[f.workspace,connection,envelope]);
  const receipts = Array.from({length:10},(_,index) => bpReceipt(index));
  let providerReads=0, changedTitle=false, wrongImage=false, missingImage=false, revoke=false, rateLimit=false;
  let pickerPage: unknown, batchStatus = 200, batchReads = 0, duringImages: (() => Promise<void>) | undefined;
  let selectedImageStatus=200, selectedImageTimeout=false, selectedImageReads=0;
  let duringSelectedImage: (() => Promise<void>) | undefined;
  let receiptOverride: ((id:string,response:ServerResponse)=>Promise<void>) | undefined;
  const receiptQueries: URLSearchParams[] = [];
  let batchImages: unknown = { results: [{ listing_id: '9007199254742001', images: [
    { listing_image_id: '1', url_170x135: 'https://assets.example.invalid/primary.png' },
    { listing_id: '9007199254742001', listing_image_id: '9007199254742002', url_170x135: 'https://assets.example.invalid/purchased-a.png' },
    { listing_id: '9007199254742001', listing_image_id: '9007199254742003', url_170x135: 'https://assets.example.invalid/purchased-b.png' },
  ] }] };
  f.state.handler = async (req,res) => {
    const url = new URL(req.url!,'https://api.etsy.com');
    if (url.pathname === '/v3/application/shops/8/receipts') {
      providerReads++; receiptQueries.push(url.searchParams);
      const offset=Number(url.searchParams.get('offset')),limit=Number(url.searchParams.get('limit'));
      const eligible=receipts.filter(row=>row.create_timestamp<=Number(url.searchParams.get('max_created')));
      eligible.sort(url.searchParams.get('sort_on')==='created'
        ? (a,b)=>b.create_timestamp-a.create_timestamp
        : (a,b)=>BigInt(a.receipt_id)<BigInt(b.receipt_id) ? -1 : 1);
      res.end(JSON.stringify(pickerPage ?? {count:eligible.length,results:eligible.slice(offset,offset+limit)})); return true;
    }
    if (url.pathname === '/v3/application/listings/batch') {
      batchReads++;
      assert.equal(url.searchParams.get('listing_ids'), '9007199254742001');
      assert.equal(url.searchParams.get('includes'), 'Images');
      if (duringImages) await duringImages();
      res.statusCode = batchStatus;
      if (batchStatus === 429) res.setHeader('Retry-After', '60');
      res.end(JSON.stringify(batchImages)); return true;
    }
    const receipt = /^\/v3\/application\/shops\/8\/receipts\/(\d+)$/.exec(url.pathname);
    if (receipt) {
      providerReads++;
      if(receiptOverride){await receiptOverride(receipt[1]!,res);return true;}
      if (rateLimit) {res.statusCode=429;res.setHeader('Retry-After','1');res.end('{}');return true;}
      if (revoke) {revoke=false;await f.admin.query('DELETE FROM auth.sessions WHERE id=$1',[f.sessions.owner]);}
      const value = structuredClone(receipts.find(row => row.receipt_id === receipt[1]));
      if (!value) {res.statusCode=404;res.end('{}');return true;}
      if (changedTitle) value.transactions[0]!.title='Changed after review';
      res.end(JSON.stringify(value));return true;
    }
    if (url.pathname === '/v3/application/listings/9007199254742001/images/9007199254742002') {
      selectedImageReads++;
      if(duringSelectedImage)await duringSelectedImage();
      if(selectedImageTimeout){await once(res,'close');return true;}
      if(selectedImageStatus!==200){res.statusCode=selectedImageStatus;if(selectedImageStatus===429)res.setHeader('Retry-After','60');res.end('{}');return true;}
      if(missingImage){res.statusCode=404;res.end('{}');return true;}
      providerReads++;res.end(JSON.stringify({listing_id:'9007199254742001',listing_image_id:wrongImage ? '12' : '9007199254742002',url_fullxfull:'https://assets.example.invalid/purchased.png'}));return true;
    }
    return false;
  };
  async function call(path:string,method='GET',body?:unknown,actor:keyof typeof f.tokens='owner',target=f.origin) {
    const response=await fetch(target+'/v1/app/fulfillment'+path,{method,headers:{Authorization:`Bearer ${f.technical}`,'X-App-Access-Token':f.tokens[actor],...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    const value: unknown = await response.json();
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    return {status:response.status,body:value as Record<string,unknown>};
  }
  async function ok<const P extends string>(path:P,method='GET',body?:unknown) {
    const result=await call(path,method,body);assert.equal(result.status,200,JSON.stringify(result.body));
    return parseContract(result.body,responseSchema(path));
  }
  const select=(index:number,item=0)=>({receiptId:receipts[index]!.receipt_id,transactionId:receipts[index]!.transactions[item]!.transaction_id});
  const create=async (selection:unknown)=>await ok('/drafts','POST',{shopId:'8',expectedConnectionRevision:1,selection}) as Schema['FulfillmentDraft'];
  async function preview(draft:Schema['FulfillmentDraft']) {
    for(let i=0;i<6;i++) {draft=await ok(`/drafts/${draft.id}/preview`,'POST',{expectedRevision:draft.revision});if(draft.previewComplete)return draft;}
    assert.fail('Preview did not finish');
  }
  let revision=0;
  await t.test('Owner authority and assignment precede provider reads; invalid owner/member scopes disclose no PII',async()=>{
    const path='/suppliers/bp/layout';
    for(const actor of ['member','foreign'] as const) {
      for(const route of [path,'/suppliers/bp/assignment']) assert.equal((await call(route,'GET',undefined,actor)).status,403);
    }
    assert.deepEqual(await ok(path),bpLayout);
    assert.equal((await call(path+'?shopId=8')).status,400);
    assert.equal((await call(path,'POST',{})).status,400);
    assert.throws(()=>parseContract({...bpLayout,headers:[...bpLayout.headers].reverse()},'FulfillmentBpLayout'));
    assert.equal(providerReads,0);
    assert.equal((await call('/drafts','POST',{shopId:'8',expectedConnectionRevision:1,selection:[select(0)]})).status,403);
    const assignment=await ok('/suppliers/bp/assignment','PUT',{shopId:'8',enabled:true,expectedRevision:0});revision=assignment.revision;
    assert.equal((await call('/suppliers/bp/assignment','PUT',{shopId:'9',enabled:true,expectedRevision:revision})).status,409);
  });
  await t.test('configuration duplicates reject atomically; catalog preview detects affected mappings',async()=>{
    revision=(await ok('/suppliers/bp/mappings','PUT',{expectedRevision:revision,rules:bpRules})).revision;
    const before=await ok('/suppliers/bp/mappings');
    assert.equal((await call('/suppliers/bp/mappings','PUT',{expectedRevision:revision,rules:[...bpRules,...bpRules]})).body.code,'duplicate_mapping');
    assert.deepEqual(await ok('/suppliers/bp/mappings'),before);
    revision=(await ok('/suppliers/bp/artwork','PUT',{expectedRevision:revision,entries:bpArtwork})).revision;
    assert.equal((await call('/suppliers/bp/artwork','PUT',{expectedRevision:revision,entries:[...bpArtwork,...bpArtwork]})).body.code,'duplicate_artwork');
    const sample=await ok('/suppliers/bp/mappings/preview','POST',{variants:[...bpVariants].reverse(),etsySku:'Shirt-Collection_01-BP'});
    assert.equal(sample.designCode,'01');assert.equal(sample.sku,bpRules[0]!.sku);
    const row={sku:bpRules[0]!.sku,product:'Synthetic Shirt',facility:'Synthetic',color:'Blue',size:'M'};
    const bad=await ok('/suppliers/bp/catalog-imports','POST',{expectedRevision:revision,rows:[{...row,sku:'other'}]});
    assert.deepEqual(bad.affectedSkus,[row.sku]);assert.equal(bad.canApply,false);
    assert.equal((await call(`/suppliers/bp/catalog-imports/${bad.id}/apply`,'POST',{expectedRevision:revision})).body.code,'catalog_conflict');
    const duplicate=await ok('/suppliers/bp/catalog-imports','POST',{expectedRevision:revision,rows:[row,row]});assert.deepEqual(duplicate.duplicateSkus,[row.sku]);
    const valid=await ok('/suppliers/bp/catalog-imports','POST',{expectedRevision:revision,rows:[row]});
    revision=(await ok(`/suppliers/bp/catalog-imports/${valid.id}/apply`,'POST',{expectedRevision:revision})).revision;
    assert.deepEqual((await ok('/suppliers/bp/catalog')).items,[row]);
    const many=[row,...Array.from({length:981},(_,index)=>({...row,sku:`SYNTHETIC-${index}`,product:'Synthetic '.repeat(20)}))];
    const bulk=await ok('/suppliers/bp/catalog-imports','POST',{expectedRevision:revision,rows:many});
    revision=(await ok(`/suppliers/bp/catalog-imports/${bulk.id}/apply`,'POST',{expectedRevision:revision})).revision;
    const page=await ok('/suppliers/bp/catalog?offset=900&limit=100');assert.equal(page.items.length,82);assert.equal(page.nextOffset,null);
    assert.equal((await call('/suppliers/bp/catalog?offset=0&offset=1')).status,400);
    assert.equal((await call('/suppliers/bp/artwork?unexpected=1')).status,400);
  });
  await t.test('file mockups round-trip by design code without changing Etsy artwork or image selection',async()=>{
    const path='/suppliers/bp/artwork', mockupFrontUrl='https://assets.example.invalid/file-only.png';
    const replace=async(entries:Schema['FulfillmentArtworkEntry'][])=>{
      const saved=await ok(path,'PUT',{expectedRevision:revision,entries});
      assert.deepEqual(saved,{revision:revision+1,entries});
      revision=saved.revision;
      assert.deepEqual(await ok(path),saved);
    };
    const entry={...bpArtwork[0]!,mockupFrontUrl};
    const entries=[entry,{code:'02',url:'https://assets.example.invalid/other.png'}];
    await replace(entries);
    for (const invalid of [null,'','http://example.org/image','https://localhost/x','https://example.org/'+'a'.repeat(2048)]) {
      assert.equal((await call(path,'PUT',{expectedRevision:revision,entries:[{...entry,mockupFrontUrl:invalid}]})).body.code,'invalid_request');
    }
    assert.equal((await call(path,'PUT',{expectedRevision:revision,entries:[{...entry,code:'@mockup:01'}]})).body.code,'invalid_request');
    assert.equal((await call(path,'PUT',{expectedRevision:revision-1,entries:[]})).body.code,'revision_conflict');
    await f.admin.query(`INSERT INTO app_private.bp_artwork(workspace_id,code,url) VALUES($1,'@mockup:orphan',$2)`,[f.workspace,mockupFrontUrl]);
    assert.deepEqual(await ok(path),{revision,entries});
    const draft=await preview(await create([select(7)]));
    assert.equal(draft.rows[0]!.cells.O.value,entry.url);
    assert.equal(draft.rows[0]!.cells.Q.value,'https://assets.example.invalid/purchased.png');
    missingImage=true;
    try {
      const row=(await preview(await create([select(7)]))).rows[0]!;
      assert.equal(row.cells.Q.value,'');
      assert.ok(row.issues.some(issue=>issue.field==='Q' && issue.code==='unavailable_mockup'));
    } finally { missingImage=false; }
    await replace(bpArtwork);
    await replace(Array.from({length:1000},(_,i)=>({...entry,code:String(i).padStart(4,'0')})));
    await replace([]);
    assert.equal((await f.admin.query('SELECT code FROM app_private.bp_artwork WHERE workspace_id=$1',[f.workspace])).rowCount,0);
    await replace(bpArtwork);
  });
  await t.test('exact mapping persists, matches structured Etsy facts and revalidates E at export',async()=>{
    const exact={...bpRules[0]!,matchMode:'exact',ignoredLabels:['Personalization','Note']};
    const save=async(rules:unknown[])=>{
      revision=(await ok('/suppliers/bp/mappings','PUT',{expectedRevision:revision,rules})).revision;
    };
    const transaction=receipts[7]!.transactions[0]!, original=transaction.variations;
    const extra={...original[0]!,formatted_name:'Personalization',formatted_value:'A: B, C=D'};
    const sample=(variants:typeof bpVariants)=>ok('/suppliers/bp/mappings/preview','POST',{variants,etsySku:transaction.sku});
    try {
      await save([exact]);
      const duplicate={...exact,ignoredLabels:[' Note ','Personalizatio&#110;'],variants:[...bpVariants].reverse()};
      assert.equal((await call('/suppliers/bp/mappings','PUT',{expectedRevision:revision,rules:[exact,duplicate]})).body.code,'duplicate_mapping');
      assert.deepEqual((await ok('/suppliers/bp/mappings')).rules,[exact]);
      assert.equal((await sample(bpVariants)).sku,exact.sku);
      transaction.variations=[extra,...original.toReversed()];
      const pairs=transaction.variations.map(pair=>({name:pair.formatted_name,value:pair.formatted_value}));
      const matched=await sample(pairs);
      const draft=await preview(await create([select(7)]));
      assert.equal(matched.sku,exact.sku);
      assert.equal(draft.rows[0]!.cells.E.value,matched.sku);
      assert.equal(draft.rows[0]!.cells.O.value,bpArtwork[0]!.url);
      transaction.variations.push({...extra,formatted_name:'Style'});
      assert.equal((await call(`/drafts/${draft.id}/export`,'POST',{expectedRevision:draft.revision,idempotencyKey:randomUUID()})).body.code,'stale_preview');
      const missing=await sample([...pairs,{name:'Style',value:extra.formatted_value}]);
      assert.deepEqual(missing.issues,[{field:'E',code:'missing_variant_rule'}]);
      assert.deepEqual((await preview(draft)).rows[0]!.issues,missing.issues);
      transaction.variations=original;
      await save([exact,...bpRules]);
      const ambiguous=await sample(bpVariants);
      assert.equal(ambiguous.sku,'');
      assert.deepEqual(ambiguous.issues,[{field:'E',code:'ambiguous_variant_rule'}]);
      assert.deepEqual((await preview(await create([select(7)]))).rows[0]!.issues,ambiguous.issues);
    } finally {
      transaction.variations=original;
      await save(bpRules);
    }
  });
  await t.test('Preview503 diagnostics identify exact mandatory source failures without disclosing data or trusting caller IDs',async sub=>{
    const logs:string[]=[],secret='SECRET_CUSTOMER_PAYLOAD';
    sub.mock.method(console,'info',(line:string)=>logs.push(line));
    const draft=await create([select(1)]), base=structuredClone(receipts[1]!);
    const invoke=async(current:Schema['FulfillmentDraft'])=>{
      const response=await fetch(f.origin+`/v1/app/fulfillment/drafts/${current.id}/preview`,{method:'POST',
        headers:{Authorization:`Bearer ${f.technical}`,'X-App-Access-Token':f.tokens.owner,'Content-Type':'application/json','X-Request-Id':secret},
        body:JSON.stringify({expectedRevision:current.revision}),signal:AbortSignal.timeout(10000)});
      assert.equal(response.headers.get('cache-control'),'private, no-store');
      return {status:response.status,body:await response.json() as {code:string;requestId:string}};
    };
    const cases:Array<{name:string;stage:string;reason:string;field?:string;status?:number;run:(response:ServerResponse)=>Promise<void>}>=[
      {name:'transport',stage:'receipt_transport',reason:'transport',run:async res=>{res.destroy();}},
      {name:'http',stage:'receipt_transport',reason:'http_status',status:502,run:async res=>{res.statusCode=502;res.end(secret);}},
      {name:'timeout',stage:'receipt_transport',reason:'timeout',run:async res=>{await once(res,'close');}},
      {name:'oversize',stage:'receipt_transport',reason:'body_oversize',status:200,run:async res=>{res.end(JSON.stringify({private:secret.repeat(4000)}));}},
      {name:'parse',stage:'receipt_transport',reason:'json_decode',status:200,run:async res=>{res.end('{'+secret);}},
      {name:'root shape',stage:'receipt_transport',reason:'json_shape',status:200,run:async res=>{res.end('[]');}},
      {name:'receipt identity',stage:'receipt_identity',reason:'invalid_value',field:'receipt_id',status:200,run:async res=>{res.end(JSON.stringify({...base,receipt_id:'1'}));}},
      {name:'shop identity',stage:'receipt_identity',reason:'invalid_value',field:'shop_id',status:200,run:async res=>{res.end(JSON.stringify({...base,shop_id:'9'}));}},
      {name:'receipt shape',stage:'receipt_shape',reason:'array_required',field:'transactions',status:200,run:async res=>{res.end(JSON.stringify({...base,transactions:null}));}},
      {name:'address',stage:'receipt_address',reason:'invalid_value',field:'first_line',status:200,run:async res=>{res.end(JSON.stringify({...base,first_line:{private:secret}}));}},
      {name:'transaction shape',stage:'transaction',reason:'object_required',field:'transactions',status:200,run:async res=>{res.end(JSON.stringify({...base,transactions:[null]}));}},
      {name:'transaction field',stage:'transaction',reason:'array_required',field:'variations',status:200,run:async res=>{res.end(JSON.stringify({...base,transactions:[{...base.transactions[0],variations:null}]}));}},
    ];
    try {
      for(const scenario of cases) {
        logs.length=0;receiptOverride=async(_id,res)=>scenario.run(res);
        const reads=providerReads,result=await invoke(draft);
        assert.equal(result.status,503,scenario.name);assert.equal(result.body.code,'upstream_unavailable');
        assert.equal(providerReads,reads+1);assert.equal(logs.length,1);
        assert.deepEqual(JSON.parse(logs[0]!),{event:'fulfillment_preview_failure',requestId:result.body.requestId,
          stage:scenario.stage,reason:scenario.reason,...(scenario.field?{field:scenario.field}:{}),
          ...(scenario.status?{providerStatus:scenario.status}:{})},scenario.name);
        assert.notEqual(result.body.requestId,secret);
        for(const forbidden of [secret,base.receipt_id,base.transactions[0]!.transaction_id,f.workspace,draft.id,'Fixture Street','https://']) {
          assert.equal(logs.join('').includes(forbidden),false);
        }
        assert.equal((await ok(`/drafts/${draft.id}`)).revision,draft.revision);
      }
      receiptOverride=undefined;logs.length=0;wrongImage=true;
      const image=await invoke(draft);
      assert.equal(image.status,503);
      assert.deepEqual(JSON.parse(logs[0]!),{event:'fulfillment_preview_failure',requestId:image.body.requestId,
        stage:'image_identity',reason:'invalid_value',field:'listing_image_id',providerStatus:200});
      wrongImage=false;logs.length=0;
      const ready=await preview(draft);assert.equal(ready.state,'ready');assert.deepEqual(logs,[]);
      receiptOverride=async(_id,res)=>{res.statusCode=401;res.end(secret);};
      assert.equal((await invoke(ready)).body.code,'reconnect_required');assert.deepEqual(logs,[]);
      receiptOverride=async(_id,res)=>{res.statusCode=503;res.end(secret);};
      assert.equal((await call(`/drafts/${ready.id}/export`,'POST',{expectedRevision:ready.revision,idempotencyKey:randomUUID()})).body.code,'upstream_unavailable');
      assert.deepEqual(logs,[]);
    } finally {receiptOverride=undefined;wrongImage=false;}
  });
  await t.test('parallel receipt failures keep the winning snapshot across sibling cancellation and concurrent Preview requests',async sub=>{
    const logs:string[]=[];
    sub.mock.method(console,'info',(line:string)=>logs.push(line));
    const paired=await create([select(1),select(2)]);
    const started=Promise.withResolvers<void>(),closed=Promise.withResolvers<void>();
    try {
      receiptOverride=async(id,res)=>{
        if(id===select(1).receiptId){await started.promise;res.statusCode=503;res.end('{}');}
        else {started.resolve();await once(res,'close');closed.resolve();}
      };
      const failed=await call(`/drafts/${paired.id}/preview`,'POST',{expectedRevision:paired.revision});
      await closed.promise;
      assert.equal(failed.body.code,'upstream_unavailable');
      assert.deepEqual(logs.map(line=>JSON.parse(line)),[{event:'fulfillment_preview_failure',requestId:failed.body.requestId,
        stage:'receipt_transport',reason:'http_status',providerStatus:503}]);
      logs.length=0;
      const one=await create([select(1)]),two=await create([select(2)]);
      receiptOverride=async(id,res)=>{
        const raw=receipts.find(row=>row.receipt_id===id)!;
        res.end(JSON.stringify(id===select(1).receiptId?{...raw,city:17}:{...raw,transactions:[{...raw.transactions[0],quantity:'invalid'}]}));
      };
      const failures=await Promise.all([one,two].map(current=>call(`/drafts/${current.id}/preview`,'POST',{expectedRevision:current.revision})));
      assert.ok(failures.every(result=>result.status===503&&result.body.code==='upstream_unavailable'));
      const byRequest=new Map(logs.map(line=>{const value=JSON.parse(line);return [value.requestId,value];}));
      assert.equal(byRequest.size,2);
      assert.equal(byRequest.get(failures[0]!.body.requestId).stage,'receipt_address');
      assert.equal(byRequest.get(failures[0]!.body.requestId).field,'city');
      assert.equal(byRequest.get(failures[1]!.body.requestId).stage,'transaction');
      assert.equal(byRequest.get(failures[1]!.body.requestId).field,'quantity');
    } finally {receiptOverride=undefined;}
  });
  await t.test('selected-only file facts are scoped, atomic, privately persisted and revision-bound without changing legacy responses',async()=>{
    const selection=[select(0),select(0,1)], importedFacts=[{...select(0),shipping:{postalCode:'02108',secondLine:'Unit 4'},variants:bpVariants}];
    const body={shopId:'8',expectedConnectionRevision:1,selection,importedFacts}, before=providerReads;
    for(const actor of ['member','foreign'] as const) assert.equal((await call('/drafts','POST',body,actor)).status,403);
    assert.equal((await call('/drafts','POST',{...body,shopId:'9'})).status,403);
    assert.equal((await call('/drafts','POST',{...body,expectedConnectionRevision:0})).body.code,'connection_changed');
    assert.equal((await call('/drafts','POST',{...body,importedFacts:[{...select(1),shipping:{name:'Unselected'}}]})).status,400);
    assert.equal(providerReads,before);
    let draft:Schema['FulfillmentDraft']=await ok('/drafts','POST',body);
    const read=await ok(`/drafts/${draft.id}`);
    assert.equal(Object.hasOwn(read,'importedFacts'),false); assert.deepEqual(read,draft);
    const stored=()=>f.admin.query('SELECT document FROM app_private.bp_drafts WHERE workspace_id=$1 AND id=$2',[f.workspace,draft.id]);
    assert.deepEqual((await stored()).rows[0].document.importedFacts,importedFacts);
    draft=await preview(draft);
    assert.equal(draft.state,'ready');
    for(const row of draft.rows) {
      assert.equal(row.cells.K.value,'02108'); assert.equal(row.cells.H.value,'123 Fixture Street, Unit 4');
      assert.equal(row.cells.K.source,'etsy');
    }
    const priorRevision=draft.revision, priorDocument=(await stored()).rows[0].document;
    const invalid=[{...select(0),shipping:{postalCode:'02108'}},{...select(0,1),shipping:{postalCode:'DIFFERENT'}}];
    assert.equal((await call(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,importedFacts:invalid})).status,400);
    assert.deepEqual((await stored()).rows[0].document,priorDocument);
    draft=await ok(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,importedFacts:[{...select(0),shipping:{postalCode:'10001'}}],
      edits:[{receiptId:select(0).receiptId,transactionId:null,field:'K',value:'90210'}]});
    assert.equal(draft.previewComplete,false);
    assert.equal((await call(`/drafts/${draft.id}/export`,'POST',{expectedRevision:priorRevision,idempotencyKey:randomUUID()})).body.code,'revision_conflict');
    draft=await preview(draft);assert.ok(draft.rows.every(row=>row.cells.K.value==='90210'&&row.cells.K.source==='manual'));
    draft=await ok(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,edits:[{receiptId:select(0).receiptId,transactionId:null,field:'K',value:null}]});
    draft=await preview(draft);assert.ok(draft.rows.every(row=>row.cells.K.value==='10001'));
    draft=await ok(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,selection:[select(0,1)]});
    assert.deepEqual((await stored()).rows[0].document.importedFacts,[]);
    draft=await preview(draft);assert.equal(draft.rows[0]!.cells.K.value,'');
    draft=await ok(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,importedFacts:[{...select(0,1),shipping:{postalCode:'02108'}}]});
    draft=await ok(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,importedFacts:[]});
    assert.deepEqual((await stored()).rows[0].document.importedFacts,[]);
    const mismatched:Schema['FulfillmentDraft']=await ok('/drafts','POST',{...body,selection:[{receiptId:select(0).receiptId,transactionId:select(1).transactionId}],
      importedFacts:[{receiptId:select(0).receiptId,transactionId:select(1).transactionId,shipping:{postalCode:'02108'}}]});
    assert.equal((await call(`/drafts/${mismatched.id}/preview`,'POST',{expectedRevision:mismatched.revision})).body.code,'invalid_request');
  });
  await t.test('unfiltered exact-ID picker omits shipping and purchases only selected siblings',async()=>{
    const page=await ok('/etsy/orders?shopId=8&expectedConnectionRevision=1&limit=5');
    assert.equal(page.orders.length,5);assert.equal(page.orders[1]!.status,'canceled');assert.equal(page.orders[0]!.isPaid,false);
    assert.equal(page.orders[0]!.items[0]!.transactionId,select(0).transactionId);
    assert.equal(JSON.stringify(page).includes('123 Fixture Street'),false);assert.equal(JSON.stringify(page).includes('Synthetic Recipient'),false);
    assert.equal(batchReads,0);
    assert.deepEqual(Object.keys(page.orders[0]!).sort(),['isPaid','isShipped','items','receiptId','status']);
    assert.deepEqual(Object.keys(page.orders[0]!.items[0]!).sort(),['previousBatchId','quantity','receiptId','sku','title','transactionId','variants']);
    let draft=await preview(await create([select(0,1)]));assert.equal(draft.rows.length,1);assert.equal(draft.rows[0]!.transactionId,select(0,1).transactionId);
    assert.ok(draft.rows[0]!.issues.some(issue=>issue.field==='K'&&issue.code==='missing_etsy_shipping'));
    const invalid=await create([{receiptId:select(0).receiptId,transactionId:select(1).transactionId}]);
    assert.equal((await call(`/drafts/${invalid.id}/preview`,'POST',{expectedRevision:invalid.revision})).body.code,'invalid_request');
  });
  await t.test('newest mode is additive, keeps a cutoff across pages and sees later sales only on fresh load',async()=>{
    const original=receipts.map(row=>row.create_timestamp), before=providerReads, imagesBefore=batchReads;
    receipts[8]!.create_timestamp=receipts[9]!.create_timestamp=Math.floor(Date.now()/1000)-1;
    try {
      const first=await ok('/etsy/orders?shopId=8&expectedConnectionRevision=1&sort=newest&include=picker_details');
      assert.deepEqual(first.orders.map(row=>row.receiptId),[8,9,7,6,5].map(index=>select(index).receiptId));
      assert.equal(first.orders[0]!.createdAt,first.orders[1]!.createdAt);
      assert.equal(first.orders[0]!.createdAt,String(receipts[8]!.create_timestamp));
      assert.equal(first.orders[0]!.items[0]!.details?.thumbnail?.imageId,'9007199254742002');
      const inserted={...bpReceipt(10),create_timestamp:Number(first.maxCreated)+1};
      // Exercise the real Nest cutoff alongside PostgreSQL/Auth clocks, not a replaced runtime clock.
      while(Date.now()<inserted.create_timestamp*1000) {
        await new Promise(resolve=>setTimeout(resolve,inserted.create_timestamp*1000-Date.now()));
      }
      receipts.push(inserted);
      const next=await ok(`/etsy/orders?shopId=8&expectedConnectionRevision=1&sort=newest&include=picker_details&offset=${first.nextOffset}&maxCreated=${first.maxCreated}`);
      assert.deepEqual(next.orders.map(row=>row.receiptId),[4,3,2,1,0].map(index=>select(index).receiptId));
      assert.equal(next.orders[3]!.status,'canceled'); assert.equal(next.maxCreated,first.maxCreated);
      assert.equal(first.count,'10'); assert.equal(next.count,'10'); assert.equal(next.nextOffset,null);
      const fresh=await ok('/etsy/orders?shopId=8&expectedConnectionRevision=1&sort=newest&include=picker_details');
      assert.equal(fresh.orders[0]!.receiptId,inserted.receipt_id); assert.equal(fresh.count,'11');
      assert.ok(BigInt(fresh.maxCreated)>BigInt(first.maxCreated));
      assert.equal(providerReads-before,3); assert.equal(batchReads-imagesBefore,3);
      for(const query of receiptQueries.slice(-3)) {
        assert.equal(query.get('sort_on'),'created'); assert.equal(query.get('sort_order'),'desc');
        assert.deepEqual([...query.keys()].sort(),['limit','max_created','offset','sort_on','sort_order']);
      }
      const beforeInvalid=providerReads;
      assert.equal((await call('/etsy/orders?shopId=8&expectedConnectionRevision=1&sort=oldest')).status,400);
      for(const actor of ['member','foreign'] as const) {
        assert.equal((await call('/etsy/orders?shopId=8&expectedConnectionRevision=1&sort=newest','GET',undefined,actor)).status,403);
      }
      assert.equal(providerReads,beforeInvalid);
      const diagnostic=async(body:unknown)=>fetch(f.origin+'/v1/app/integrations/etsy/orders-with-items',{
        method:'POST',headers:{Authorization:`Bearer ${f.technical}`,'X-App-Access-Token':f.tokens.owner,'Content-Type':'application/json'},
        body:JSON.stringify(body),signal:AbortSignal.timeout(10000),
      });
      const request={expectedRevision:1,limit:5,offset:'0',maxCreated:null};
      const legacy=await diagnostic(request); assert.equal(legacy.status,200);
      const page=await legacy.json() as {results:Array<{receipt_id:string}>};
      assert.deepEqual(page.results.map(row=>row.receipt_id),[0,1,2,3,4].map(index=>select(index).receiptId));
      assert.equal(receiptQueries.at(-1)!.get('sort_on'),'receipt_id');
      assert.equal(receiptQueries.at(-1)!.get('sort_order'),'asc');
      assert.equal((await diagnostic({...request,sort:'newest'})).status,400);
      assert.equal(providerReads,beforeInvalid+1);
    } finally {
      receipts.splice(10);
      receipts.forEach((row,index)=>{row.create_timestamp=original[index]!;});
    }
  });
  await t.test('opt-in picker uses one receipt page and one exact image batch, never disclosing full shipping details',async()=>{
    const source = structuredClone(receipts.slice(0,5));
    source[0]!.transactions[1]!.listing_image_id='9007199254742003';
    pickerPage={count:10,results:source};
    const before=providerReads, imagesBefore=batchReads;
    const page=await ok('/etsy/orders?shopId=8&expectedConnectionRevision=1&limit=5&include=picker_details');
    assert.equal(providerReads-before,1);assert.equal(batchReads-imagesBefore,1);
    assert.equal(page.nextOffset,'5');assert.equal(page.orders[1]!.status,'canceled');
    assert.equal(Object.hasOwn(page.orders[0]!,'createdAt'),false);
    assert.deepEqual(page.orders[0]!.deliveryLocality,{city:'Boston',state:'MA',country:'US'});
    assert.deepEqual(page.orders[0]!.items.map(item=>item.details?.thumbnail),[
      {listingId:'9007199254742001',imageId:'9007199254742002',url:'https://assets.example.invalid/purchased-a.png'},
      {listingId:'9007199254742001',imageId:'9007199254742003',url:'https://assets.example.invalid/purchased-b.png'},
    ]);
    assert.equal(page.orders[0]!.items[0]!.details?.shippingMethod,'standard');
    for(const privateValue of ['Synthetic Recipient','123 Fixture Street','02108','first_line','zip','formatted_address']) {
      assert.equal(JSON.stringify(page).includes(privateValue),false);
    }
    const deniedBefore=providerReads;
    for(const actor of ['member','foreign'] as const) assert.equal((await call('/etsy/orders?shopId=8&expectedConnectionRevision=1&include=picker_details','GET',undefined,actor)).status,403);
    assert.equal(providerReads,deniedBefore);
    assert.equal((await call('/etsy/orders?shopId=8&expectedConnectionRevision=1&include=all')).status,400);
    pickerPage=undefined;
  });
  await t.test('missing locality/shipping and partial or failed images preserve selectable rows; image429 retains shared cooldown',async()=>{
    const normalImages=batchImages;
    pickerPage={count:1,results:[{...receipts[0],city:null,state:42,country_iso:undefined,transactions:[
      {...receipts[0]!.transactions[0],shipping_method:null,shipping_upgrade:'express'},
      {...receipts[0]!.transactions[1],listing_image_id:'9007199254742003',shipping_method:null},
    ]}]};
    batchImages={results:[{listing_id:'9007199254742001',images:[
      {listing_image_id:'9007199254742002',url_fullxfull:'https://assets.example.invalid/purchased-a.png'},
    ]}]};
    const partial=await ok('/etsy/orders?shopId=8&expectedConnectionRevision=1&include=picker_details');
    assert.deepEqual(partial.orders[0]!.deliveryLocality,{city:null,state:null,country:null});
    assert.equal(partial.orders[0]!.items[0]!.details?.shippingMethod,null);
    assert.equal(partial.orders[0]!.items[0]!.details?.shippingUpgrade,'express');
    assert.equal(partial.orders[0]!.items[0]!.details?.thumbnail?.imageId,'9007199254742002');
    assert.equal(partial.orders[0]!.items[1]!.details?.thumbnail,null);
    for(const status of [403,404,503,429]) {
      batchStatus=status;
      const page=await ok('/etsy/orders?shopId=8&expectedConnectionRevision=1&include=picker_details');
      assert.deepEqual(page.orders[0]!.items.map(item=>item.transactionId),receipts[0]!.transactions.map(item=>item.transaction_id));
      assert.deepEqual(page.orders[0]!.items.map(item=>item.details?.thumbnail),[null,null]);
    }
    const before=providerReads, imagesBefore=batchReads;
    const limited=await call('/etsy/orders?shopId=8&expectedConnectionRevision=1&include=picker_details');
    assert.equal(limited.status,429);assert.equal(limited.body.code,'upstream_rate_limited');
    assert.equal(providerReads,before);assert.equal(batchReads,imagesBefore);
    await f.admin.query('DELETE FROM app_private.etsy_cooldowns WHERE app_ref=$1',[config.clientId]);
    pickerPage=undefined;batchStatus=200;batchImages=normalImages;
  });
  await t.test('more than100 unique listing IDs skip images without truncating the page or shipping details',async()=>{
    pickerPage={count:2,results:[0,1].map(index=>({...receipts[index],transactions:Array.from({length:index ? 1 : 100},(_,item)=>{
      const id=String(10000+index*100+item);
      return {receipt_id:receipts[index]!.receipt_id,transaction_id:id,listing_id:id,listing_image_id:'1',shipping_method:'standard'};
    })}))};
    const before=providerReads, imagesBefore=batchReads;
    const page=await ok('/etsy/orders?shopId=8&expectedConnectionRevision=1&include=picker_details');
    const items=page.orders.flatMap(order=>order.items);
    assert.deepEqual(items.map(item=>item.transactionId),Array.from({length:101},(_,index)=>String(10000+index)));
    assert.ok(items.every(item=>item.details?.thumbnail===null && item.details.shippingMethod==='standard'));
    assert.equal(page.nextOffset,null);assert.equal(providerReads-before,1);assert.equal(batchReads,imagesBefore);
    pickerPage=undefined;
  });
  await t.test('assignment authority changed during the image batch denies the entire picker response',async()=>{
    duringImages=async()=>{revision=(await ok('/suppliers/bp/assignment','PUT',{shopId:'8',enabled:false,expectedRevision:revision})).revision;};
    const denied=await call('/etsy/orders?shopId=8&expectedConnectionRevision=1&include=picker_details');
    assert.equal(denied.status,403);assert.equal(Object.hasOwn(denied.body,'orders'),false);
    duringImages=undefined;
    revision=(await ok('/suppliers/bp/assignment','PUT',{shopId:'8',enabled:true,expectedRevision:revision})).revision;
  });
  for (const splitReceipt of [true,false]) {
    await t.test(splitReceipt ? 'final slice detects a changed checked sibling on the same receipt'
      : 'expired confirmation rechecks earlier distinct receipts',async()=>{
      const selection=[select(1),select(2),select(3),select(4),splitReceipt ? select(4,1) : select(5)];
      const draft=await preview(await create(selection));
      const path=`/drafts/${draft.id}/export` as const;
      const body={expectedRevision:draft.revision,idempotencyKey:randomUUID()};
      assert.equal((await ok(path,'POST',body)).state,'validating');
      if (!splitReceipt) {
        await f.admin.query(`UPDATE app_private.bp_drafts SET document=jsonb_set(document,'{validation,startedAt}','0')
          WHERE workspace_id=$1 AND id=$2`,[f.workspace,draft.id]);
      }
      const checked=receipts[splitReceipt ? 4 : 1]!.transactions[0]!;
      checked.quantity=5;
      try {
        const before=providerReads;
        assert.equal((await call(path,'POST',body)).body.code,'stale_preview');
        // Synthetic lines share one image. Only the pending receipt or restarted four are read.
        assert.equal(providerReads-before,splitReceipt ? 2 : 5);
        assert.equal((await ok(`/drafts/${draft.id}`)).batchId,null);
      } finally {checked.quantity=1;}
    });
  }
  let batch:Schema['FulfillmentBatch'], exportedBytes:Buffer;
  await t.test('seven receipts, shared edits, resumable review/export and immutable63-header15-field CSV',async()=>{
    let draft=await create([select(0),select(1),select(2),select(3),select(0,1),select(4),select(5),select(6)]);
    draft=await preview(draft);assert.equal(draft.rows.length,8);assert.equal(draft.state,'reviewed');
    draft=await ok(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,edits:[{receiptId:select(0).receiptId,transactionId:null,field:'K',value:'02108'}]});
    draft=await preview(draft);assert.equal(draft.state,'ready');
    for(const row of draft.rows.filter(row=>row.receiptId===select(0).receiptId)){assert.equal(row.cells.K.value,'02108');assert.equal(row.cells.K.source,'manual');}
    assert.equal(receipts[0]!.zip,null);assert.deepEqual((await ok('/suppliers/bp/mappings')).rules,bpRules);
    const key=randomUUID(),body={expectedRevision:draft.revision,idempotencyKey:key};
    const first=await ok(`/drafts/${draft.id}/export`,'POST',body);assert.equal(first.state,'validating');
    await f.admin.query(`UPDATE app_private.bp_drafts SET document=document #- '{validation,version}'
      WHERE workspace_id=$1 AND id=$2`,[f.workspace,draft.id]);
    assert.equal((await call(`/drafts/${draft.id}/export`,'POST',{...body,idempotencyKey:randomUUID()})).body.code,'revision_conflict');
    receipts[0]!.transactions[0]!.quantity=5;
    try { assert.equal((await call(`/drafts/${draft.id}/export`,'POST',body)).body.code,'stale_preview'); }
    finally { receipts[0]!.transactions[0]!.quantity=1; }
    assert.equal((await ok(`/drafts/${draft.id}/export`,'POST',body)).state,'validating');
    assert.equal(Number((await f.admin.query('SELECT count(*) FROM app_private.bp_batches')).rows[0].count),0);
    const concurrent=await Promise.all([call(`/drafts/${draft.id}/export`,'POST',body),call(`/drafts/${draft.id}/export`,'POST',body,'owner',f.secondOrigin)]);
    for(const result of concurrent)assert.equal(result.status,200,JSON.stringify(result.body));
    const outcomes=concurrent.map(result=>parseContract(result.body,'FulfillmentExportResult'));
    for(const result of outcomes)assert.equal(result.state,'exported');
    assert.ok(outcomes[0]!.state==='exported' && outcomes[1]!.state==='exported');
    batch=outcomes[0]!.batch;assert.equal(batch.id,outcomes[1]!.batch.id);assert.equal(batch.orderCount,7);assert.equal(batch.itemCount,8);
    const replay=await ok(`/drafts/${draft.id}/export`,'POST',body);assert.equal(replay.state,'exported');
    assert.ok(replay.state==='exported');assert.equal(replay.batch.id,batch.id);
    assert.equal((await call(`/drafts/${draft.id}/export`,'POST',{...body,idempotencyKey:randomUUID()})).status,409);
    const response=await fetch(`${f.origin}/v1/app/fulfillment/batches/${batch.id}/file`,{headers:{Authorization:`Bearer ${f.technical}`,'X-App-Access-Token':f.tokens.owner}});
    assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'private, no-store');exportedBytes=Buffer.from(await response.arrayBuffer());
    assert.equal(createHash('sha256').update(exportedBytes).digest('hex'),batch.csvSha256);
    const parsed=parseCsv(exportedBytes.toString('utf8'));assert.equal(parsed[0]!.length,63);assert.equal(parsed.length,9);
    const populated=[0,2,3,4,5,6,7,9,10,11,12,14,16,40,44];
    for(const row of parsed.slice(1)){assert.equal(row.length,63);assert.deepEqual(row.flatMap((value,index)=>value?[index]:[]),populated);}
    assert.equal(parsed[1]![10],'02108');assert.equal(parsed[1]![44],select(0).transactionId);assert.equal(parsed[1]![3],'Synthetic, "Blue" Shirt');
    assert.equal(parsed[1]![0],parsed[5]![0]);assert.equal(parsed[5]![44],select(0,1).transactionId);
    assert.equal(exportedBytes.subarray(0,3).equals(Buffer.from([0xef,0xbb,0xbf])),false);
    if(process.env.BP_SYNTHETIC_CSV_OUTPUT)await writeFile(process.env.BP_SYNTHETIC_CSV_OUTPUT,exportedBytes,{flag:'wx'});
    assert.equal(Number((await f.admin.query('SELECT count(*) FROM app_private.bp_export_memberships')).rows[0].count),8);
  });
  await t.test('history remains original after settings change; duplicate second batch refused without pruning picker',async()=>{
    revision=(await ok('/suppliers/bp/artwork','PUT',{expectedRevision:revision,entries:[{code:'01',url:'https://assets.example.invalid/changed.png'}]})).revision;
    const history=await ok('/batches');assert.equal(history.items[0]!.id,batch.id);
    const detail=await ok(`/batches/${batch.id}`);assert.equal(detail.rows[0]!.cells.O.value,bpArtwork[0]!.url);
    const file=await fetch(`${f.origin}/v1/app/fulfillment/batches/${batch.id}/file`,{headers:{Authorization:`Bearer ${f.technical}`,'X-App-Access-Token':f.tokens.owner}});
    assert.deepEqual(Buffer.from(await file.arrayBuffer()),exportedBytes);
    for(const actor of ['member','foreign'] as const)assert.equal((await call(`/batches/${batch.id}`,'GET',undefined,actor)).status,403);
    assert.equal((await call(`/batches/${randomUUID()}`)).status,404);
    const page=await ok('/etsy/orders?shopId=8&expectedConnectionRevision=1');assert.equal(page.orders[0]!.items[0]!.previousBatchId,batch.id);
    let duplicate=await preview(await create([select(1)]));
    assert.equal((await call(`/drafts/${duplicate.id}/export`,'POST',{expectedRevision:duplicate.revision,idempotencyKey:randomUUID()})).body.code,'already_exported');
  });
  await t.test('manual edits clear to automatic, stale facts/config fail, exact image identity is enforced',async()=>{
    let draft=await preview(await create([select(7)]));
    const initial=draft.revision;
    draft=await ok(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,edits:[{...select(7),field:'D',value:'Manual title'}]});
    assert.equal((await call(`/drafts/${draft.id}`,'PATCH',{expectedRevision:initial,edits:[]})).body.code,'revision_conflict');
    draft=await preview(draft);assert.equal(draft.rows[0]!.cells.D.source,'manual');assert.equal(draft.rows[0]!.cells.D.value,'Manual title');
    draft=await ok(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,edits:[{...select(7),field:'D',value:null}]});
    draft=await preview(draft);assert.equal(draft.rows[0]!.cells.D.source,'etsy');
    changedTitle=true;
    assert.equal((await call(`/drafts/${draft.id}/export`,'POST',{expectedRevision:draft.revision,idempotencyKey:randomUUID()})).body.code,'stale_preview');changedTitle=false;
    revision=(await ok('/suppliers/bp/artwork','PUT',{expectedRevision:revision,entries:bpArtwork})).revision;
    assert.equal((await call(`/drafts/${draft.id}/export`,'POST',{expectedRevision:draft.revision,idempotencyKey:randomUUID()})).body.code,'stale_preview');
    wrongImage=true;assert.equal((await call(`/drafts/${draft.id}/preview`,'POST',{expectedRevision:draft.revision})).body.code,'upstream_unavailable');wrongImage=false;
    draft=await preview(draft);assert.equal(draft.state,'ready');
  });
  await t.test('legacy overrides remain visible but cannot silently replace purchased facts',async()=>{
    let draft=await preview(await create([select(7)]));
    assert.equal(draft.state,'ready');
    const edits:Schema['FulfillmentEdit'][]=[
      {...select(7),transactionId:null,field:'A',value:'123'},
      {...select(7),field:'AS',value:'456'},
      {...select(7),field:'C',value:'5'},
    ];
    const path=`/drafts/${draft.id}` as const;
    for(const edit of edits) assert.equal((await call(path,'PATCH',{expectedRevision:draft.revision,edits:[edit]})).body.code,'invalid_request');
    draft.edits=edits;
    for(const edit of edits) draft.rows[0]!.cells[edit.field]={source:'manual',value:edit.value!};
    await f.admin.query(`UPDATE app_private.bp_drafts SET document=jsonb_set(document,'{view}',$3::jsonb)
      WHERE workspace_id=$1 AND id=$2`,[f.workspace,draft.id,JSON.stringify(draft)]);
    const confirm={expectedRevision:draft.revision,idempotencyKey:randomUUID()};
    assert.equal((await call(`${path}/export`,'POST',confirm)).body.code,'stale_preview');
    draft=await preview(await ok(path));
    assert.equal(draft.state,'reviewed');
    assert.deepEqual(draft.edits,edits);
    const row=draft.rows[0]!;
    assert.deepEqual([row.cells.A.value,row.cells.AS.value,row.cells.C.value],[row.receiptId,row.transactionId,'1']);
    for(const edit of edits) assert.ok(row.issues.some(issue=>issue.field===edit.field && issue.code==='invalid_value'));
    draft=await preview(await ok(path,'PATCH',{expectedRevision:draft.revision,edits:edits.map(edit=>({...edit,value:null}))}));
    assert.equal(draft.state,'ready');
    assert.deepEqual(draft.edits,[]);
  });
  await t.test('non-purchased cells accept draft-only corrections and unavailable mockup remains editable',async()=>{
    receipts[7]!.second_line='Unit 4';receipts[7]!.transactions[0]!.shipping_method='unrecognized';missingImage=true;
    let draft=await preview(await create([select(7)]));
    assert.ok(draft.rows[0]!.issues.some(issue=>issue.code==='additional_address'));
    assert.ok(draft.rows[0]!.issues.some(issue=>issue.code==='unavailable_mockup'));
    assert.ok(draft.rows[0]!.issues.some(issue=>issue.code==='unknown_shipping_service'));
    const values:Record<Schema['FulfillmentField'],string>={A:'Manual order',C:'2',D:'Manual Unicode Tên',E:'Manual SKU',F:'Manual ref',
      G:'Synthetic Manual Recipient',H:'123 Fixture Street, Unit 4',J:'Boston',K:'02108',L:'MA',M:'US',
      O:'https://assets.example.invalid/manual-art.png',Q:'https://assets.example.invalid/manual-mock.png',AO:'express',AS:'123'};
    const editable=fields.filter(field=>!['A','AS','C'].includes(field));
    const edits=editable.map(field=>({receiptId:select(7).receiptId,transactionId:receiptFields.includes(field)?null:select(7).transactionId,field,value:values[field]}));
    draft=await ok(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,edits});
    draft=await preview(draft);assert.equal(draft.state,'ready');
    for(const field of editable){assert.equal(draft.rows[0]!.cells[field].value,values[field]);assert.equal(draft.rows[0]!.cells[field].source,'manual');}
    assert.equal(draft.rows[0]!.transactionId,select(7).transactionId);
    assert.equal(receipts[7]!.transactions[0]!.sku,'Shirt-Collection_01-BP');
    draft=await ok(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,edits:[{...select(7),field:'D',value:'=1+1'}]});
    draft=await preview(draft);assert.equal(draft.state,'reviewed');assert.ok(draft.rows[0]!.issues.some(issue=>issue.code==='unsafe_formula'));
    assert.equal((await call(`/drafts/${draft.id}/export`,'POST',{expectedRevision:draft.revision,idempotencyKey:randomUUID()})).body.code,'invalid_export');
    receipts[7]!.second_line='';receipts[7]!.transactions[0]!.shipping_method='standard';missingImage=false;
  });
  await t.test('atomic failure rolls back batch, rows and exact bytes',async()=>{
    const draft=await preview(await create([select(8)]));
    await f.admin.query(`CREATE FUNCTION app_private.bp_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic_fault'; END $$;
      CREATE TRIGGER bp_test_fail BEFORE INSERT ON app_private.bp_export_memberships FOR EACH ROW EXECUTE FUNCTION app_private.bp_test_fail()`);
    const body={expectedRevision:draft.revision,idempotencyKey:randomUUID()};
    assert.equal((await call(`/drafts/${draft.id}/export`,'POST',body)).status,503);
    assert.equal(Number((await f.admin.query('SELECT count(*) FROM app_private.bp_batches')).rows[0].count),1);
    assert.equal((await ok(`/drafts/${draft.id}`)).state,'ready');
    await f.admin.query('DROP TRIGGER bp_test_fail ON app_private.bp_export_memberships; DROP FUNCTION app_private.bp_test_fail()');
    const exported=await ok(`/drafts/${draft.id}/export`,'POST',body);assert.equal(exported.state,'exported');
  });
  await t.test('distinct concurrent drafts cannot export the same transaction and history pages newest-first',async()=>{
    const one=await preview(await create([select(7)])),two=await preview(await create([select(7)]));
    const results=await Promise.all([one,two].map(draft=>call(`/drafts/${draft.id}/export`,'POST',{expectedRevision:draft.revision,idempotencyKey:randomUUID()})));
    assert.deepEqual(results.map(result=>result.status).sort(),[200,409]);
    assert.equal(results.find(result=>result.status===409)!.body.code,'already_exported');
    assert.equal(Number((await f.admin.query('SELECT count(*) FROM app_private.bp_export_memberships WHERE transaction_id=$1',[select(7).transactionId])).rows[0].count),1);
    const page=await call('/batches?limit=1');const first=parseContract(page.body,'FulfillmentBatchList');assert.equal(first.items.length,1);assert.ok(first.nextCursor);
    const next=parseContract((await call(`/batches?limit=1&cursor=${first.nextCursor}`)).body,'FulfillmentBatchList');
    assert.notEqual(next.items[0]!.id,first.items[0]!.id);assert.ok(next.items[0]!.exportedAt<=first.items[0]!.exportedAt);
    revision=(await ok('/suppliers/bp/assignment','PUT',{shopId:'8',enabled:false,expectedRevision:revision})).revision;
    assert.equal((await call(`/batches/${batch.id}`)).status,403);
    revision=(await ok('/suppliers/bp/assignment','PUT',{shopId:'8',enabled:true,expectedRevision:revision})).revision;
  });
  await t.test('import edits restart export preflight; raw API changes cannot hide behind fallback; saved CSV and replay stay immutable',async()=>{
    const originals=[structuredClone(receipts[9]!),structuredClone(receipts[7]!)];
    const selection=[select(9),select(9,1),select(7,1),select(8,1),select(6,1)];
    receipts[9]!.zip=null; receipts[7]!.zip=null;
    const facts=(postalCode:string)=>selection.map(item=>({...item,shipping:{postalCode,secondLine:''}}));
    // Only receipts with missing API postal data receive file postal values.
    const importedFacts=facts('02108');
    let draft:Schema['FulfillmentDraft']=await ok('/drafts','POST',{shopId:'8',expectedConnectionRevision:1,selection,importedFacts});
    draft=await preview(draft);assert.equal(draft.state,'ready');
    let body={expectedRevision:draft.revision,idempotencyKey:randomUUID()};
    assert.equal((await ok(`/drafts/${draft.id}/export`,'POST',body)).state,'validating');
    draft=await ok(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,importedFacts:importedFacts.map(fact=>fact.receiptId===select(9).receiptId?{...fact,shipping:{postalCode:'10001',secondLine:''}}:fact)});
    const persisted=(await f.admin.query('SELECT document FROM app_private.bp_drafts WHERE workspace_id=$1 AND id=$2',[f.workspace,draft.id])).rows[0].document;
    assert.equal(persisted.validation,null);
    assert.equal((await call(`/drafts/${draft.id}/export`,'POST',body)).body.code,'revision_conflict');
    draft=await preview(draft);
    receipts[9]!.zip='10001';
    body={expectedRevision:draft.revision,idempotencyKey:randomUUID()};
    assert.equal((await call(`/drafts/${draft.id}/export`,'POST',body)).body.code,'stale_preview');
    receipts[9]!.zip=null;
    const before=providerReads;
    assert.equal((await ok(`/drafts/${draft.id}/export`,'POST',body)).state,'validating');
    assert.ok(providerReads>before);
    const exported=await ok(`/drafts/${draft.id}/export`,'POST',body);assert.ok(exported.state==='exported');
    const replay=await ok(`/drafts/${draft.id}/export`,'POST',body);assert.deepEqual(replay,exported);
    const headers={Authorization:`Bearer ${f.technical}`,'X-App-Access-Token':f.tokens.owner};
    const url=`${f.origin}/v1/app/fulfillment/batches/${exported.batch.id}/file`;
    const bytes=Buffer.from(await (await fetch(url,{headers})).arrayBuffer()), csv=parseCsv(bytes.toString('utf8'));
    assert.equal(csv[1]![10],'10001'); assert.equal(csv[1]!.length,63);
    assert.deepEqual(csv[1]!.flatMap((value,index)=>value?[index]:[]),[0,2,3,4,5,6,7,9,10,11,12,14,16,40,44]);
    assert.equal(exported.batch.itemCount,5);assert.equal(exported.batch.orderCount,4);
    assert.equal((await call(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,importedFacts:[]})).body.code,'revision_conflict');
    receipts[9]=originals[0]!;receipts[7]=originals[1]!;
    assert.deepEqual(Buffer.from(await (await fetch(url,{headers})).arrayBuffer()),bytes);
    const duplicate=await preview(await create([select(9)]));
    assert.equal((await call(`/drafts/${duplicate.id}/export`,'POST',{expectedRevision:duplicate.revision,idempotencyKey:randomUUID()})).body.code,'already_exported');
  });
  await t.test('optional image outage reaches Review, requires manual Q, and cannot bypass grant, auth, cooldown or immutable export',async()=>{
    let draft=await create([select(5,1)]);
    try {
      for(const mode of ['503','timeout'] as const) {
        selectedImageStatus=mode==='503'?503:200;selectedImageTimeout=mode==='timeout';
        const before=selectedImageReads;
        draft=await preview(draft);
        assert.equal(selectedImageReads,before+1);
        assert.equal(draft.state,'reviewed');assert.equal(draft.rows[0]!.cells.Q.value,'');
        assert.ok(draft.rows[0]!.issues.some(issue=>issue.field==='Q'&&issue.code==='unavailable_mockup'));
        assert.equal((await call(`/drafts/${draft.id}/export`,'POST',{expectedRevision:draft.revision,idempotencyKey:randomUUID()})).body.code,'invalid_export');
      }
      selectedImageTimeout=false;
      for(const status of [401,403,429]) {
        selectedImageStatus=status;
        const denied=await call(`/drafts/${draft.id}/preview`,'POST',{expectedRevision:draft.revision});
        assert.equal(denied.body.code,status===429?'upstream_rate_limited':'reconnect_required');
        assert.equal((await ok(`/drafts/${draft.id}`)).revision,draft.revision);
        if(status===429) {
          const reads=providerReads;
          assert.equal((await call(`/drafts/${draft.id}/preview`,'POST',{expectedRevision:draft.revision})).body.code,'upstream_rate_limited');
          assert.equal(providerReads,reads);
          await f.admin.query('DELETE FROM app_private.etsy_cooldowns WHERE app_ref=$1',[config.clientId]);
        }
      }
      selectedImageStatus=503;
      // Preserve the database's last-active-Owner invariant while revoking this caller.
      await f.admin.query("UPDATE app_private.memberships SET role_code='owner' WHERE workspace_id=$1 AND user_id=$2",[f.workspace,f.member]);
      duringSelectedImage=async()=>{await f.admin.query("UPDATE app_private.memberships SET role_code='member' WHERE workspace_id=$1 AND user_id=$2",[f.workspace,f.owner]);};
      const forbidden=await call(`/drafts/${draft.id}/preview`,'POST',{expectedRevision:draft.revision});
      assert.equal(forbidden.status,403);assert.equal(Object.hasOwn(forbidden.body,'rows'),false);
      await f.admin.query("UPDATE app_private.memberships SET role_code='owner' WHERE workspace_id=$1 AND user_id=$2",[f.workspace,f.owner]);
      await f.admin.query("UPDATE app_private.memberships SET role_code='member' WHERE workspace_id=$1 AND user_id=$2",[f.workspace,f.member]);
      duringSelectedImage=async()=>{await f.admin.query('UPDATE app_private.etsy_connections SET revision=revision+1 WHERE workspace_id=$1',[f.workspace]);};
      assert.equal((await call(`/drafts/${draft.id}/preview`,'POST',{expectedRevision:draft.revision})).body.code,'connection_changed');
      await f.admin.query('UPDATE app_private.etsy_connections SET revision=1 WHERE workspace_id=$1',[f.workspace]);
      duringSelectedImage=undefined;
      assert.equal((await ok(`/drafts/${draft.id}`)).revision,draft.revision);
      draft=await ok(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,edits:[{...select(5,1),field:'Q',value:'https://assets.example.invalid/manual-outage.png'}]});
      draft=await preview(draft);assert.equal(draft.state,'ready');assert.equal(draft.rows[0]!.cells.Q.source,'manual');
      const body={expectedRevision:draft.revision,idempotencyKey:randomUUID()},before=selectedImageReads;
      const exported=await ok(`/drafts/${draft.id}/export`,'POST',body);assert.ok(exported.state==='exported');
      assert.equal(selectedImageReads,before+1);
      assert.deepEqual(await ok(`/drafts/${draft.id}/export`,'POST',body),exported);
      const detail=await ok(`/batches/${exported.batch.id}`);
      assert.equal(detail.rows[0]!.cells.Q.value,'https://assets.example.invalid/manual-outage.png');
      selectedImageStatus=200;
      assert.deepEqual(await ok(`/batches/${exported.batch.id}`),detail);
    } finally {
      selectedImageStatus=200;selectedImageTimeout=false;duringSelectedImage=undefined;
      await f.admin.query("UPDATE app_private.memberships SET role_code='owner' WHERE workspace_id=$1 AND user_id=$2",[f.workspace,f.owner]);
      await f.admin.query("UPDATE app_private.memberships SET role_code='member' WHERE workspace_id=$1 AND user_id=$2",[f.workspace,f.member]);
      await f.admin.query('UPDATE app_private.etsy_connections SET revision=1 WHERE workspace_id=$1',[f.workspace]);
      await f.admin.query('DELETE FROM app_private.etsy_cooldowns WHERE app_ref=$1',[config.clientId]);
    }
  });
  const fileRow=(index=100,item=0):Schema['FulfillmentFileExportRow']=>{
    const receipt=bpReceipt(index),transaction=receipt.transactions[item]!;
    return {receiptId:receipt.receipt_id,transactionId:transaction.transaction_id,values:{
      A:receipt.receipt_id,C:'1',D:'Synthetic, "Blue" Shirt\nTên riêng',E:'OPERATOR-CONFIRMED-SKU',F:transaction.sku,
      G:'Synthetic Recipient',H:'123 Fixture Street, Unit 4',J:'Boston',K:'02108',L:'MA',M:'US',
      O:'https://assets.example.invalid/local-front.png',Q:'https://assets.example.invalid/local-mockup.png',AO:'standard',AS:transaction.transaction_id,
    }};
  };
  const fileRequest=(rows=[fileRow()]):Schema['FulfillmentFileExportRequest']=>({shopId:'8',expectedConfigurationRevision:revision,idempotencyKey:randomUUID(),rows});
  const storedCounts=async()=> (await f.admin.query(`SELECT
    (SELECT count(*)::int FROM app_private.bp_drafts) AS drafts,
    (SELECT count(*)::int FROM app_private.bp_batches) AS batches,
    (SELECT count(*)::int FROM app_private.bp_export_memberships) AS memberships`)).rows[0] as {drafts:number;batches:number;memberships:number};
  let localRequest:Schema['FulfillmentFileExportRequest'],localBatch:Schema['FulfillmentBatch'];
  await t.test('browser-finalized20-row export and History work with Etsy offline and unusable grant, without interim drafts',async()=>{
    const handler=f.state.handler,beforeCalls=f.calls.length,before=await storedCounts();
    f.state.handler=(_req,res)=>{res.statusCode=503;res.end('{}');return true;};
    await f.admin.query("UPDATE app_private.etsy_credentials SET expires_at=clock_timestamp()-interval '2 hours',refresh_expires_at=clock_timestamp()-interval '1 hour' WHERE connection_id=$1",[connection]);
    try {
      const assignment=await ok('/suppliers/bp/assignment');
      assert.equal(assignment.revision,revision);
      assert.equal((await ok('/suppliers/bp/mappings')).revision,revision);
      assert.equal((await ok('/suppliers/bp/artwork')).revision,revision);
      assert.deepEqual(await storedCounts(),before);
      localRequest=fileRequest(Array.from({length:20},(_,i)=>fileRow(100+Math.floor(i/2),i%2)));
      localRequest.rows[0]!.values.C='5';
      parseContract(localRequest,'FulfillmentFileExportRequest');
      localBatch=await ok('/file-exports','POST',localRequest);
      assert.equal(localBatch.itemCount,20);assert.equal(localBatch.orderCount,10);
      assert.deepEqual(await storedCounts(),{drafts:before.drafts+1,batches:before.batches+1,memberships:before.memberships+20});
      const detail=await ok(`/batches/${localBatch.id}`);
      assert.deepEqual(detail.rows.map(row=>({receiptId:row.receiptId,transactionId:row.transactionId,
        values:Object.fromEntries(fields.map(field=>[field,row.cells[field].value]))})),localRequest.rows);
      for(const row of detail.rows){assert.deepEqual(row.issues,[]);assert.equal(row.additionalAddress,'');for(const field of fields)assert.equal(row.cells[field].source,'manual');}
      assert.equal((await ok('/batches')).items[0]!.id,localBatch.id);
      const download=await fetch(`${f.origin}/v1/app/fulfillment/batches/${localBatch.id}/file`,{headers:{Authorization:`Bearer ${f.technical}`,'X-App-Access-Token':f.tokens.owner}});
      assert.equal(download.status,200);assert.equal(download.headers.get('cache-control'),'private, no-store');
      const bytes=Buffer.from(await download.arrayBuffer()),csv=parseCsv(bytes.toString('utf8'));
      assert.equal(createHash('sha256').update(bytes).digest('hex'),localBatch.csvSha256);
      assert.equal(csv.length,21);assert.equal(csv[0]!.length,63);assert.ok(bytes.toString().endsWith('\r\n'));
      const positions=[0,2,3,4,5,6,7,9,10,11,12,14,16,40,44];
      for(const [index,row] of csv.slice(1).entries()){
        assert.equal(row.length,63);assert.deepEqual(row.flatMap((value,i)=>value?[i]:[]),positions);
        assert.deepEqual(positions.map(i=>row[i]),fields.map(field=>localRequest.rows[index]!.values[field]));
      }
      const stored=(await f.admin.query('SELECT actor_id FROM app_private.bp_batches WHERE workspace_id=$1 AND id=$2',[f.workspace,localBatch.id])).rows[0];
      assert.equal(stored.actor_id,f.owner);
      const finalDraft=await ok(`/drafts/${localBatch.draftId}`);
      assert.equal(finalDraft.state,'exported');assert.equal(finalDraft.batchId,localBatch.id);
      assert.equal((await call(`/drafts/${finalDraft.id}`,'PATCH',{expectedRevision:finalDraft.revision,selection:finalDraft.selection.slice(0,1)})).body.code,'revision_conflict');
      assert.deepEqual(await ok('/file-exports','POST',localRequest),localBatch);
      assert.equal(f.calls.length,beforeCalls,'File configuration, final export, replay, History and download must make zero Etsy calls.');
      t.diagnostic(`Local-file actual HTTP smoke:20 items/10 receipts;63-column CSV hash matches History; Etsy calls delta=${f.calls.length-beforeCalls}; no interim draft.`);
    } finally {
      f.state.handler=handler;
      await f.admin.query("UPDATE app_private.etsy_credentials SET expires_at=clock_timestamp()+interval '1 hour',refresh_expires_at=clock_timestamp()+interval '1 day' WHERE connection_id=$1",[connection]);
    }
  });
  await t.test('file export rejects untrusted shape, identities, invalid CSV and stale or unauthorized scope without persistence',async()=>{
    const body=fileRequest([fileRow(200)]),row=body.rows[0]!,before=await storedCounts(),beforeCalls=f.calls.length;
    for(const actor of ['member','foreign'] as const)assert.equal((await call('/file-exports','POST',body,actor)).status,403);
    for(const value of [
      {...body,shopId:'9'},{...body,expectedConfigurationRevision:revision-1},
    ])assert.equal((await call('/file-exports','POST',value)).body.code,value.shopId==='9'?'forbidden':'stale_preview');
    const malformed:unknown[]=[
      {...body,actorId:f.owner},{...body,source:'etsy'},{...body,workspaceId:f.workspace},{...body,file:'unselected private rows'},
      {...body,shopId:8},{...body,rows:[row,row]},{...body,rows:Array.from({length:21},(_,i)=>fileRow(200+i))},
      {...body,rows:[{...row,receiptId:9007199254740993}]},{...body,rows:[{...row,transactionId:'9223372036854775808'}]},
      {...body,rows:[{...row,source:'configuration'}]},{...body,rows:[{...row,values:{...row.values,B:'unexpected'}}]},
      {...body,rows:[{...row,values:{...row.values,H:undefined}}]},
    ];
    for(const value of malformed)assert.equal((await call('/file-exports','POST',value)).body.code,'invalid_request');
    for(const [field,value] of [['A','1'],['AS','2'],['C','0'],['M','us'],['AO','overnight'],['D','=SUM(A1)'],
      ['H',''],['Q','http://assets.example.invalid/mock.png'],['O','https://127.0.0.1/front.png']] as const)
      assert.equal((await call('/file-exports','POST',{...body,rows:[{...row,values:{...row.values,[field]:value}}]})).body.code,'invalid_export');
    assert.equal((await call('/file-exports','POST',{...body,rows:[]})).body.code,'invalid_export');
    const sibling=fileRow(200,1);sibling.values.H='Different address';
    assert.equal((await call('/file-exports','POST',{...body,rows:[row,sibling]})).body.code,'invalid_export');
    await f.admin.query("UPDATE auth.sessions SET not_after=clock_timestamp()-interval '1 second' WHERE id=$1",[f.sessions.owner]);
    try{assert.equal((await call('/file-exports','POST',body)).status,401);}
    finally{await f.admin.query('UPDATE auth.sessions SET not_after=NULL WHERE id=$1',[f.sessions.owner]);}
    assert.deepEqual(await storedCounts(),before);assert.equal(f.calls.length,beforeCalls);
  });
  await t.test('file replay binds exact values and ordering, survives configuration changes, and still checks current assignment',async()=>{
    const before=await storedCounts(),beforeCalls=f.calls.length;
    revision=(await ok('/suppliers/bp/artwork','PUT',{expectedRevision:revision,entries:bpArtwork})).revision;
    const reordered={...localRequest,rows:localRequest.rows.map(row=>({...row,values:Object.fromEntries(Object.entries(row.values).reverse())}))};
    assert.deepEqual(await ok('/file-exports','POST',reordered),localBatch);
    for(const value of [
      {...localRequest,expectedConfigurationRevision:revision},
      {...localRequest,rows:[...localRequest.rows].reverse()},
      {...localRequest,rows:localRequest.rows.map((row,i)=>i===0?{...row,values:{...row.values,D:'Changed title'}}:row)},
    ])assert.equal((await call('/file-exports','POST',value)).body.code,'revision_conflict');
    assert.equal((await call('/file-exports','POST',{...localRequest,idempotencyKey:randomUUID()})).body.code,'stale_preview');
    revision=(await ok('/suppliers/bp/assignment','PUT',{shopId:'8',enabled:false,expectedRevision:revision})).revision;
    assert.equal((await call('/file-exports','POST',localRequest)).body.code,'forbidden');
    revision=(await ok('/suppliers/bp/assignment','PUT',{shopId:'8',enabled:true,expectedRevision:revision})).revision;
    assert.deepEqual(await ok('/file-exports','POST',localRequest),localBatch);
    assert.equal((await call('/file-exports','POST',{...localRequest,idempotencyKey:randomUUID(),expectedConfigurationRevision:revision})).body.code,'already_exported');
    assert.deepEqual(await storedCounts(),before);assert.equal(f.calls.length,beforeCalls);
  });
  await t.test('two independent Nest instances serialize exact file replay and conflicting file exports',async()=>{
    const body=fileRequest([fileRow(300)]),before=await storedCounts(),beforeCalls=f.calls.length;
    const identical=await Promise.all([call('/file-exports','POST',body),call('/file-exports','POST',body,'owner',f.secondOrigin)]);
    assert.deepEqual(identical.map(result=>result.status),[200,200]);assert.deepEqual(identical[0]!.body,identical[1]!.body);
    const different=fileRequest([fileRow(301)]);
    const race=await Promise.all([call('/file-exports','POST',different),call('/file-exports','POST',{...different,idempotencyKey:randomUUID()},'owner',f.secondOrigin)]);
    assert.deepEqual(race.map(result=>result.status).sort(),[200,409]);
    assert.equal(race.find(result=>result.status===409)!.body.code,'already_exported');
    assert.deepEqual(await storedCounts(),{drafts:before.drafts+2,batches:before.batches+2,memberships:before.memberships+2});
    assert.equal(f.calls.length,beforeCalls);
  });
  await t.test('file final transaction rolls back its FK draft, immutable CSV and every membership on failure; same-key retry succeeds',async()=>{
    const body=fileRequest([fileRow(400),fileRow(401)]),before=await storedCounts(),beforeCalls=f.calls.length;
    await f.admin.query(`CREATE FUNCTION app_private.bp_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic_fault'; END $$;
      CREATE TRIGGER bp_test_fail BEFORE INSERT ON app_private.bp_export_memberships FOR EACH ROW
      WHEN (NEW.transaction_id=${body.rows[1]!.transactionId}) EXECUTE FUNCTION app_private.bp_test_fail()`);
    try{assert.equal((await call('/file-exports','POST',body)).status,503);assert.deepEqual(await storedCounts(),before);}
    finally{await f.admin.query('DROP TRIGGER bp_test_fail ON app_private.bp_export_memberships; DROP FUNCTION app_private.bp_test_fail()');}
    const result=await ok('/file-exports','POST',body);
    assert.deepEqual(await ok('/file-exports','POST',body),result);
    assert.deepEqual(await storedCounts(),{drafts:before.drafts+1,batches:before.batches+1,memberships:before.memberships+2});
    assert.equal(f.calls.length,beforeCalls);
  });
  await t.test('API and local-file sources share duplicate prevention and idempotency namespace across concurrent exports',async()=>{
    receipts.push(bpReceipt(10),bpReceipt(11),bpReceipt(12));
    const draft=await preview(await create([select(10)])),entered=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
    const before=await storedCounts(),body=fileRequest([fileRow(10)]);
    receiptOverride=async(id,res)=>{entered.resolve();await release.promise;res.end(JSON.stringify(receipts.find(row=>row.receipt_id===id)));};
    const pending=call(`/drafts/${draft.id}/export`,'POST',{expectedRevision:draft.revision,idempotencyKey:randomUUID()});
    try {
      await entered.promise;
      const file=await ok('/file-exports','POST',body);
      release.resolve();
      const result=await pending;assert.equal(result.status,409);assert.equal(result.body.code,'already_exported');
      assert.equal((await ok(`/batches/${file.id}`)).rows[0]!.transactionId,select(10).transactionId);
      assert.deepEqual(await storedCounts(),{drafts:before.drafts+1,batches:before.batches+1,memberships:before.memberships+1});
    } finally {release.resolve();receiptOverride=undefined;await pending;}
    const apiDraft=await preview(await create([select(11)])),key=randomUUID();
    const apiExport=await ok(`/drafts/${apiDraft.id}/export`,'POST',{expectedRevision:apiDraft.revision,idempotencyKey:key});
    assert.equal(apiExport.state,'exported');
    assert.equal((await call('/file-exports','POST',fileRequest([fileRow(11)]))).body.code,'already_exported');
    assert.equal((await call('/file-exports','POST',{...fileRequest([fileRow(500)]),idempotencyKey:key})).body.code,'revision_conflict');
    const collision=await preview(await create([select(12)]));
    assert.equal((await call(`/drafts/${collision.id}/export`,'POST',{expectedRevision:collision.revision,idempotencyKey:body.idempotencyKey})).body.code,'revision_conflict');
  });
  await t.test('source rate limits and authority revoked during read prevent PII response and mutations',async()=>{
    const draft=await create([select(9)]);rateLimit=true;
    const limited=await call(`/drafts/${draft.id}/preview`,'POST',{expectedRevision:draft.revision});assert.equal(limited.status,429);rateLimit=false;
    await f.admin.query('DELETE FROM app_private.etsy_cooldowns WHERE app_ref=$1',[config.clientId]);
    revoke=true;const denied=await call(`/drafts/${draft.id}/preview`,'POST',{expectedRevision:draft.revision});assert.equal(denied.status,401);
    assert.equal(JSON.stringify(denied.body).includes('Fixture Street'),false);
    const stored=(await f.admin.query('SELECT document FROM app_private.bp_drafts WHERE workspace_id=$1 AND id=$2',[f.workspace,draft.id])).rows[0].document;
    assert.equal(stored.view.revision,draft.revision);assert.deepEqual(stored.view.rows,[]);
  });
  t.diagnostic(`Synthetic source reads=${providerReads}; real Nest/auth/SQL; seven receipts/eight items; no supplier request or provider network.`);
});
