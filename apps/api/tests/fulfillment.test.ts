import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { parseEtsyConfig } from '../src/config/config.js';
import { EtsyCredentials } from '../src/etsy/credentials.js';
import { etsyFixture } from './etsy-fixture.js';
import { bpReceipt, bpRules, bpArtwork, bpVariants } from './fulfillment-fixture.js';
import { rulesInput, artworkInput, resolveMapping, fields, receiptFields, type Schema } from '../src/fulfillment/configuration.js';
import { fieldIssue } from '../src/fulfillment/preview.js';
import { selectedReceipt } from '../src/fulfillment/etsy-source.js';

import { parseContract, responseSchema } from './fulfillment-contract.js';
const config = parseEtsyConfig({ETSY_ENABLED:'true',APP_FOUNDATION_ENABLED:'true',ETSY_CLIENT_ID:'synthetic_bp',
  ETSY_SHARED_SECRET:randomBytes(24).toString('hex'),ETSY_CALLBACK_URL:'https://api.lovora.us/integrations/etsy/callback',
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
  const tokens = {accessToken:'7.synthetic',refreshToken:'synthetic-refresh',tokenType:'Bearer',scope:'shops_r listings_r transactions_r',expiresAt:Date.now()+3600000};
  const envelope = new EtsyCredentials(config).seal(JSON.stringify(tokens),`${f.workspace}/${connection}/1/credential`);
  await f.admin.query(`INSERT INTO app_private.etsy_connections(id,workspace_id,app_ref,intended_shop_id,etsy_user_id,shop_id,state,revision,next_version,active_version)
    VALUES($1,$2,$3,8,7,8,'active',1,2,1)`,[connection,f.workspace,config.clientId]);
  await f.admin.query(`INSERT INTO app_private.etsy_credentials(workspace_id,connection_id,version,state,envelope,expires_at,refresh_expires_at)
    VALUES($1,$2,1,'active',$3,clock_timestamp()+interval '1 hour',clock_timestamp()+interval '1 day')`,[f.workspace,connection,envelope]);
  const receipts = Array.from({length:10},(_,index) => bpReceipt(index));
  let providerReads=0, changedTitle=false, wrongImage=false, missingImage=false, revoke=false, rateLimit=false;
  let pickerPage: unknown, batchStatus = 200, batchReads = 0, duringImages: (() => Promise<void>) | undefined;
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
      if (rateLimit) {res.statusCode=429;res.setHeader('Retry-After','1');res.end('{}');return true;}
      if (revoke) {revoke=false;await f.admin.query('DELETE FROM auth.sessions WHERE id=$1',[f.sessions.owner]);}
      const value = structuredClone(receipts.find(row => row.receipt_id === receipt[1]));
      if (!value) {res.statusCode=404;res.end('{}');return true;}
      if (changedTitle) value.transactions[0]!.title='Changed after review';
      res.end(JSON.stringify(value));return true;
    }
    if (url.pathname === '/v3/application/listings/9007199254742001/images/9007199254742002') {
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
    for(const actor of ['member','foreign'] as const) assert.equal((await call('/suppliers/bp/assignment','GET',undefined,actor)).status,403);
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
  let batch:Schema['FulfillmentBatch'], exportedBytes:Buffer;
  await t.test('seven receipts, shared edits, resumable review/export and immutable63-header15-field CSV',async()=>{
    let draft=await create([select(0),select(0,1),...Array.from({length:6},(_,i)=>select(i+1))]);
    draft=await preview(draft);assert.equal(draft.rows.length,8);assert.equal(draft.state,'reviewed');
    draft=await ok(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,edits:[{receiptId:select(0).receiptId,transactionId:null,field:'K',value:'02108'}]});
    draft=await preview(draft);assert.equal(draft.state,'ready');
    for(const row of draft.rows.filter(row=>row.receiptId===select(0).receiptId)){assert.equal(row.cells.K.value,'02108');assert.equal(row.cells.K.source,'manual');}
    assert.equal(receipts[0]!.zip,null);assert.deepEqual((await ok('/suppliers/bp/mappings')).rules,bpRules);
    const key=randomUUID(),body={expectedRevision:draft.revision,idempotencyKey:key};
    const first=await ok(`/drafts/${draft.id}/export`,'POST',body);assert.equal(first.state,'validating');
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
    assert.equal(parsed[1]![0],parsed[2]![0]);assert.equal(exportedBytes.subarray(0,3).equals(Buffer.from([0xef,0xbb,0xbf])),false);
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
  await t.test('all fifteen cells accept draft-only corrections and unavailable mockup remains editable',async()=>{
    receipts[7]!.second_line='Unit 4';receipts[7]!.transactions[0]!.shipping_method='unrecognized';missingImage=true;
    let draft=await preview(await create([select(7)]));
    assert.ok(draft.rows[0]!.issues.some(issue=>issue.code==='additional_address'));
    assert.ok(draft.rows[0]!.issues.some(issue=>issue.code==='unavailable_mockup'));
    assert.ok(draft.rows[0]!.issues.some(issue=>issue.code==='unknown_shipping_service'));
    const values:Record<Schema['FulfillmentField'],string>={A:'Manual order',C:'2',D:'Manual Unicode Tên',E:'Manual SKU',F:'Manual ref',
      G:'Synthetic Manual Recipient',H:'123 Fixture Street, Unit 4',J:'Boston',K:'02108',L:'MA',M:'US',
      O:'https://assets.example.invalid/manual-art.png',Q:'https://assets.example.invalid/manual-mock.png',AO:'express',AS:'123'};
    const edits=fields.map(field=>({receiptId:select(7).receiptId,transactionId:receiptFields.includes(field)?null:select(7).transactionId,field,value:values[field]}));
    draft=await ok(`/drafts/${draft.id}`,'PATCH',{expectedRevision:draft.revision,edits});
    draft=await preview(draft);assert.equal(draft.state,'ready');
    for(const field of fields){assert.equal(draft.rows[0]!.cells[field].value,values[field]);assert.equal(draft.rows[0]!.cells[field].source,'manual');}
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
