import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { test } from 'node:test';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { unzipSync } from 'fflate';
import { AppDatabase } from '../src/app-foundation/adapters/postgres.js';
import { AuthVerifier } from '../src/app-foundation/adapters/auth-verifier.js';
import { AppError } from '../src/app-foundation/application/errors.js';
import { AppAuthGuard } from '../src/app-foundation/transport/auth-guard.js';
import { AppErrorFilter } from '../src/app-foundation/transport/error-filter.js';
import { EtsyService } from '../src/etsy/service.js';
import { FulfillmentModule } from '../src/fulfillment/fulfillment.module.js';
import { fulfillmentIngress } from '../src/fulfillment/ingress.js';
import { loadCurrent } from '../src/fulfillment/operation-snapshots.js';
import { previewAccess } from '../src/platform/preview-access.js';
import { managementFixture } from './management-fixture.js';
import { catalogOrdersHttp } from './fulfillment-orders-http.js';

test('Catalog-dependent Etsy and file exports on the current management fixture', async t => {
  const {admin,workspace,repo,owner} = await managementFixture(t);
  // The management fixture defaults to revision zero; Orders requires a positive connected revision.
  const connected = await admin.query(`UPDATE app_private.etsy_connections SET revision=1
    WHERE workspace_id=$1 AND shop_id=71 AND state='active'`,[workspace]);
  assert.equal(connected.rowCount,1);
  await catalogOrdersHttp(repo,owner);
});

test('Owner supplier HTTP lifecycle with strict-nine runtime rights on disposable PG17:55448 and Nest:4318', async t => {
  const {admin,workspace,repo,owner,member,other,connectShop} = await managementFixture(t,false);
  const key = randomBytes(32).toString('hex');
  const identities = new Map<string,typeof owner>([owner,member,other].map(actor => [actor.sessionId,actor]));
  @Module({
    providers:[AppAuthGuard,{provide:AppDatabase,useValue:repo.database},
      {provide:AuthVerifier,useValue:{verify(token: string) {
        const actor = identities.get(token);
        if (!actor) throw new AppError('unauthenticated');
        return actor;
      }}}, {provide:EtsyService,useValue:Object.freeze({})}],
    exports:[AppAuthGuard,AppDatabase,AuthVerifier,EtsyService],
  })
  class FixtureFoundation {}
  @Module({imports:[FulfillmentModule.register(FixtureFoundation,workspace)]})
  class FixtureApplication {}
  const app = await NestFactory.create(FixtureApplication,{ logger:false,abortOnError:false });
  app.use(previewAccess(key,'http://127.0.0.1:4318'));
  app.use(fulfillmentIngress);
  app.useGlobalFilters(new AppErrorFilter());
  try {
    await app.listen(4318,'127.0.0.1');
    const root = 'http://127.0.0.1:4318/v1/app/fulfillment/';
    const request = (path: string,method = 'GET',body?: unknown,actor = owner) => fetch(root+path,{
      method,headers:{authorization:`Bearer ${key}`,'x-app-access-token':actor.sessionId,'content-type':'application/json'},
      body:JSON.stringify(body),redirect:'error',
    });
    async function json(path: string,method = 'GET',body?: unknown,status = 200,actor = owner) {
      const response = await request(path,method,body,actor);
      assert.equal(response.headers.get('cache-control'),'private, no-store');
      const result = JSON.parse(await response.text());
      assert.equal(response.status,status,`${path}: ${JSON.stringify(result)}`);
      if (status !== 200) assert.deepEqual(Object.keys(result).sort(),['code','requestId']);
      return result;
    }
    await t.test('Disconnected design catalogs serialize exact codes and protect snapshots',async () => {
      const catalogs = 'design-catalogs', assets = 'design-assets';
      const a = `${catalogs}/${randomUUID()}`, b = `${catalogs}/${randomUUID()}`;
      const create = {expectedRevision:0,name:' Winter ',archived:false};
      await json(catalogs,'GET',undefined,403,member);
      await json(assets,'GET',undefined,403,member);
      await json(a,'PUT',create,403,member);
      assert.deepEqual(await json(assets),{items:[],revision:0,nextCursor:null});
      assert.equal((await json(a,'PUT',create)).name,'Winter');
      await json(b,'PUT',{...create,name:'Summer'});
      const code = ' 001A-e\u0301 ', designUrl = 'https://example.invalid/image.png';
      const input = {expectedRevision:0,expectedCatalogRevision:1,code,designUrl,mockupUrl:null,name:null,archived:false};
      const paths = [a,b].map(path => `${path}/designs/${randomUUID()}`);
      for (const bad of ['http://example.invalid/a','https://user@example.invalid/a','https://','https://example.invalid/a b']) {
        await json(paths[0]!,'PUT',{...input,mockupUrl:bad},400);
        await json(paths[0]!,'PUT',{...input,extraUrls:[{name:'Back',url:bad}]},400);
      }
      const results = await Promise.all(paths.map(path => request(path,'PUT',input)));
      assert.deepEqual(results.map(result => result.status).sort(),[200,409]);
      const winner = results.findIndex(result => result.ok);
      const saved = JSON.parse(await results[winner]!.text());
      assert.equal(saved.code,code);
      assert.equal(saved.name,null);
      const own = paths[winner]!, other = paths[1-winner]!, catalog = own.split('/designs/')[0]!;
      await json(other,'PUT',{...input,code:code.normalize('NFC')});
      const first = await json(`${assets}?limit=1`);
      assert.equal(first.revision,4);
      const next = await json(`${assets}?cursor=${first.nextCursor}&revision=4`);
      assert.deepEqual([...first.items,...next.items].map(row => row.code).sort(),[code,code.normalize('NFC')].sort());
      assert.deepEqual(Object.keys(first.items[0]).sort(),['code','designUrl','mockupUrl']);
      await json(`${catalogs}?cursor=${first.nextCursor}`,'GET',undefined,400);
      await json(own,'PUT',{...input,expectedRevision:1,archived:true});
      await json(`${assets}?cursor=${first.nextCursor}`,'GET',undefined,409);
      await json(`${assets}?revision=4`,'GET',undefined,409);
      await json(`${a}/designs/${randomUUID()}`,'PUT',input,409);
      await json(catalog,'PUT',{...create,expectedRevision:1,archived:true});
      await json(own,'PUT',{...input,expectedRevision:2,expectedCatalogRevision:2},409);
      await json(catalog,'PUT',{...create,expectedRevision:2});
      assert.equal((await json(`${catalog}/designs?status=archived&q=001`)).items[0].code,code);
      await json(own,'PUT',{...input,expectedRevision:2},409);
      await json(own,'PUT',{...input,expectedRevision:2,expectedCatalogRevision:3});
      assert.equal((await json(assets)).items.length,2);
      const update = {...input,expectedRevision:3,expectedCatalogRevision:3};
      const entry = (name:string) => ({name,url:designUrl});
      for (const extraUrls of [null,{},[entry(' ')],[entry('x\n')],[entry('x'.repeat(61))],
        [entry('é'),entry(' e\u0301 ')],[{...entry('Back'),other:true}],Array.from({length:51},(_,i)=>entry(String(i)))]) {
        await json(own,'PUT',{...update,extraUrls},400);
      }
      const extraUrls = [entry('É'),entry('é'),entry('𐐀'.repeat(60))];
      assert.deepEqual((await json(own,'PUT',{...update,extraUrls:[entry(' E\u0301 '),...extraUrls.slice(1)]})).extraUrls,extraUrls);
      assert.deepEqual((await json(own,'PUT',{...update,expectedRevision:4})).extraUrls,extraUrls);
      assert.deepEqual((await json(`${catalog}/designs`)).items[0].extraUrls,extraUrls);
      assert.deepEqual((await json(assets)).items.find((item:{code:string})=>item.code===code).extraUrls,extraUrls);
      const cleared = await json(own,'PUT',{...update,expectedRevision:5,extraUrls:[]});
      assert.equal(Object.hasOwn(cleared,'extraUrls'),false);
      const prefix = 'https://a/';
      const url = prefix+'𐐀'.repeat(2048-prefix.length);
      const large = Array.from({length:50},(_,i)=>({name:'𐐀'.repeat(59)+String.fromCodePoint(0x10400+i),url}));
      const codes = ['𐐀'.repeat(2048),'𐐁'.repeat(2048)];
      for (const code of codes) {
        const path = `${catalog}/designs/${randomUUID()}`;
        const legacy = {...input,expectedCatalogRevision:3,code,name:'𐐀'.repeat(120),designUrl:url,mockupUrl:url};
        const body = {...legacy,extraUrls:large};
        assert.ok(Buffer.byteLength(JSON.stringify(body)) <= 512*1024);
        assert.deepEqual((await json(path,'PUT',body)).extraUrls,large);
        assert.deepEqual((await json(path,'PUT',{...legacy,expectedRevision:1})).extraUrls,large);
      }
      for (const path of [assets,`${catalog}/designs`]) {
        const page = await json(`${path}?limit=50`);
        assert.ok(page.nextCursor);
        const rest = await json(`${path}?limit=50&cursor=${page.nextCursor}`);
        assert.equal(rest.nextCursor,null);
        for (const part of [page,rest]) assert.ok(Buffer.byteLength(JSON.stringify(part)) <= 512*1024);
        const rows = [...page.items,...rest.items];
        assert.deepEqual(rows.map(row=>row.code).sort(),[code,...codes,...(path===assets ? [code.normalize('NFC')] : [])].sort());
        assert.equal(Object.hasOwn(rows.find(row=>row.code===code),'extraUrls'),false);
        for (const key of codes) assert.deepEqual(rows.find(row=>row.code===key).extraUrls,large);
      }
    });
    await t.test('Owner sheet preview and atomic apply preserve literal codes, galleries and revisions',async () => {
      const path = 'design-catalogs/import', catalog = 'Sheet A', designUrl = 'https://example.invalid/a';
      const code = ' 001é ', back = {name:'Back',url:designUrl}, sleeve = {name:'Sleeve',url:designUrl};
      const row = {row:2,catalog,code,designUrl,name:'One',mockupUrl:designUrl,extraUrls:[back,sleeve]};
      const rows = [row,{row:5001,catalog,code:code.normalize('NFD'),designUrl}];
      const preview = {mode:'preview',rows};
      const list = () => json('design-catalogs?q=Sheet');
      const before = (await list()).revision;
      await json(path,'POST',preview,403,member);
      await json(path,'POST',{mode:'apply',expectedRevision:before,rows},403,member);
      await json(path,'GET',undefined,400);
      await json(path+'?limit=1','POST',preview,400);
      await json(path,'POST',{...preview,padding:'x'.repeat(512*1024)},413);
      assert.deepEqual(await json(path,'POST',preview),{revision:before,applied:false,catalogsCreated:1,created:2,updated:0,unchanged:0,issues:[]});
      assert.deepEqual((await list()).items,[]);
      const apply = (expectedRevision:number,items:unknown[],status=200) => json(path,'POST',{mode:'apply',expectedRevision,rows:items},status);
      const race = await Promise.all([1,2].map(()=>request(path,'POST',{mode:'apply',expectedRevision:before,rows})));
      assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
      assert.partialDeepStrictEqual(await race.find(r=>r.status===409)!.json(),{code:'revision_conflict'});
      assert.deepEqual(await race.find(r=>r.ok)!.json(),{revision:before+1,applied:true,catalogsCreated:1,created:2,updated:0,unchanged:0,issues:[]});
      const group = (await list()).items[0], designs = `design-catalogs/${group.id}/designs`;
      const read = async () => (await json(designs)).items.find((item:{code:string})=>item.code===code);
      const changed = {...back,url:designUrl+'2'}, extraUrls = Array.from({length:48},(_,i)=>({name:`Side${i}`,url:designUrl}));
      const patch = [{row:3,catalog,code,extraUrls:[changed,...extraUrls]},rows[1],{...row,row:4,code:'new'}];
      const revision = before+2;
      assert.deepEqual(await apply(before+1,patch),{revision,applied:true,catalogsCreated:0,created:1,updated:1,unchanged:1,issues:[]});
      assert.deepEqual(await apply(revision,patch),{revision,applied:true,catalogsCreated:0,created:0,updated:0,unchanged:3,issues:[]});
      const saved = await read();
      assert.deepEqual(saved,{id:saved.id,catalogId:group.id,code,name:'One',designUrl,mockupUrl:designUrl,extraUrls:[changed,sleeve,...extraUrls],revision:2,archived:false});
      const rejected = await apply(revision,[{...row,catalog:'Sheet B',code:'valid'}, {row:3,catalog,code:'missing'},
        {...row,row:4,extraUrls:[{name:'Overflow',url:designUrl}]},{...row,row:5,code:'dup'},
        {...row,row:6,code:'dup',catalog:'Sheet B'},{...row,row:7,code:'new',catalog:'Sheet B'}]);
      assert.deepEqual(rejected,{revision,applied:false,catalogsCreated:1,created:1,updated:0,unchanged:0,issues:[
        {row:3,code:'missing_design_url'},{row:4,code:'too_many_urls'},{row:5,code:'duplicate_code'},
        {row:6,code:'duplicate_code'},{row:7,code:'different_catalog'}]});
      assert.equal((await list()).items.length,1);
      assert.deepEqual(await read(),saved);
      await json(`${designs}/${saved.id}`,'PUT',{expectedRevision:2,expectedCatalogRevision:1,archived:true,code,designUrl,name:null,mockupUrl:null});
      assert.deepEqual((await apply(revision+1,[row])).issues,[{row:2,code:'archived'}]);
      await json(`design-catalogs/${group.id}`,'PUT',{expectedRevision:1,name:catalog,archived:true});
      assert.deepEqual((await apply(revision+2,[rows[1]])).issues,[{row:5001,code:'archived'}]);
      await json(`design-catalogs/${randomUUID()}`,'PUT',{expectedRevision:0,name:catalog,archived:false});
      assert.deepEqual((await apply(revision+3,[row])).issues,[{row:2,code:'ambiguous_catalog'}]);
      // Force the final snapshot update to fail after the catalog and design inserts.
      const setRevision = (value:number) => admin.query('UPDATE app_private.design_catalog_state SET revision=$2 WHERE workspace_id=$1',[workspace,value]);
      await setRevision(2147483647);
      try {
        assert.equal((await apply(2147483647,[{...row,catalog:'Sheet rollback',code:'rollback'}],409)).code,'revision_conflict');
        assert.equal((await list()).items.length,2);
      } finally { await setRevision(revision+3); }
    });
    await t.test('Green reimports append designs and preserve omitted SKUs and IDs',async () => {
      const path = 'design-catalogs/import', catalogs = 'design-catalogs?q=Green';
      const rows = Array.from({length:5},(_,i)=>({
        row:i+2,catalog:'Green',code:`Green-${i+1}`,designUrl:`https://example.invalid/green/${i+1}`,
      }));
      const first = rows.slice(0,2);
      const preview = await json(path,'POST',{mode:'preview',rows:first});
      assert.deepEqual(preview,{revision:(await json(catalogs)).revision,applied:false,catalogsCreated:1,created:2,updated:0,unchanged:0,issues:[]});
      const apply = (expectedRevision:number,items:typeof rows) => json(path,'POST',{mode:'apply',expectedRevision,rows:items});
      const initial = await apply(preview.revision,first);
      assert.deepEqual(initial,{...preview,revision:preview.revision+1,applied:true});
      const group = (await json(catalogs)).items[0], designs = `design-catalogs/${group.id}/designs`;
      const original = (await json(designs)).items;
      assert.equal(original.length,2);
      const expanded = await apply(initial.revision,rows);
      assert.deepEqual(expanded,{revision:initial.revision+1,applied:true,catalogsCreated:0,created:3,updated:0,unchanged:2,issues:[]});
      const full = await json(designs);
      assert.equal(full.items.length,5);
      assert.deepEqual(full.items.map((item:{code:string})=>item.code).sort(),rows.map(row=>row.code));
      for (const item of original) assert.deepEqual(full.items.find((entry:{id:string})=>entry.id===item.id),item);
      assert.deepEqual((await json(catalogs)).items,[{...group,activeDesignCount:5}]);
      assert.deepEqual(await apply(expanded.revision,rows),{...expanded,created:0,unchanged:5});
      assert.deepEqual(await json(designs),full);
      const retained = rows.slice(1), changed = {...retained[0]!,designUrl:'https://example.invalid/green/revised'};
      retained[0] = changed;
      assert.deepEqual(await apply(expanded.revision,retained),{...expanded,revision:expanded.revision+1,created:0,updated:1,unchanged:3});
      assert.deepEqual((await json(catalogs)).items,[{...group,activeDesignCount:5}]);
      assert.deepEqual((await json(designs)).items,full.items.map((item:{code:string;revision:number}) =>
        item.code === changed.code ? {...item,designUrl:changed.designUrl,revision:item.revision+1} : item));
    });
    const directory = 'directory?shopId=71', management = directory+'&view=management';
    const workspaceView = 'directory?view=management', neutral = {enabled:false,revision:0};
    assert.equal((await fetch(root+workspaceView,{headers:{authorization:`Bearer ${key}`}})).status,401);
    assert.equal((await json(workspaceView,'GET',undefined,403,member)).code,'forbidden');
    for (const path of [workspaceView+'&shopId=',workspaceView+'&shopId=0',workspaceView+'&view=management',
      'directory?view=orders','directory?limit=1',workspaceView+'&workspaceId='+randomUUID()]) {
      await json(path,'GET',undefined,400);
    }
    for (const path of [directory,management]) {
      assert.equal((await json(path,'GET',undefined,409)).code,'reconnect_required');
    }
    await json(directory+'&view=other','GET',undefined,400);
    assert.equal((await fetch(root+directory)).status,401);
    assert.equal((await fetch(root+directory,{headers:{authorization:`Bearer ${key}`}})).status,401);
    assert.equal((await json(directory,'GET',undefined,403,member)).code,'forbidden');
    for (const path of ['directory',directory+'&shopId=71',directory+'&unknown=1',directory+'&limit=51',directory+'&cursor=foo','versions/abc','directory?shopId=0']) {
      assert.equal((await json(path,'GET',undefined,400)).code,'invalid_request');
    }
    assert.equal((await json('directory?shopId=72','GET',undefined,409)).code,'reconnect_required');
    assert.equal((await request(directory,'HEAD')).status,400);
    const bp = (await json(workspaceView)).suppliers[0];
    assert.equal(bp.builtinBp,true);
    assert.deepEqual(bp.assignment,neutral);
    const bpVersion = `versions/${bp.templates[0].currentVersionId}`;
    const seed = await json(bpVersion);
    assert.equal(seed.configurationRevision,0);
    assert.equal(seed.definition.renderer,'bp-v1');
    const bpDirect = `directory/${bp.id}/templates/${seed.templateId}/version`;
    const bpMetadata = `directory/${bp.id}/templates/${seed.templateId}`;
    const activateBp = {expectedRevision:seed.templateRevision,name:bp.templates[0].name,active:true};
    await json(bpMetadata,'PUT',activateBp,403);
    const bpDefinition = {language:1,format:'xlsx',sheet:'Print',headerRow:1,dataStart:2,dataEnd:21,
      excludeRows:[],omissions:[],lookups:{},columns:[
        {position:1,label:'Order',map:{op:'source',field:'receiptId'}},
        {position:2,label:'Text',map:{op:'fixed',value:'Template only'}},
        {position:3,label:'',map:{op:'empty'}},
        {position:4,label:'Design',map:{op:'source',field:'sku'}},
      ]};
    const saveBp = {expectedRevision:seed.templateRevision,baseVersionId:seed.versionId,definition:bpDefinition};
    await json(bpDirect,'PUT',saveBp,403,member);
    await json(bpDirect,'PUT',{...saveBp,definition:seed.definition},400);
    await json(bpDirect,'PUT',{...saveBp,baseVersionId:null},409);
    await json(bpDirect,'PUT',{...saveBp,acknowledgeDownload:true},400);
    await json(bpDirect,'POST',saveBp,400);
    await json(bpDirect+'?shopId=71','PUT',saveBp,400);
    for (const map of [{op:'bpDefault'}, {op:'if',when:{field:'title',op:'present'},then:{op:'bpDefault'},else:{op:'manual'}}]) {
      const columns = [...bpDefinition.columns.slice(0,3),{position:4,label:'Design',map}];
      await json(bpDirect,'PUT',{...saveBp,definition:{...bpDefinition,columns}},400);
    }
    const example = 'templates/example';
    const exampleCsv = {language:1,format:'csv',headerRow:1,dataStart:2,dataEnd:21,excludeRows:[],omissions:[],
      lookups:{sizes:[{size:'XL',code:'XL-1'}]},columns:[
        {position:1,label:'Units',map:{op:'source',field:'quantity'}},
        {position:2,label:'Input',map:{op:'manual'},required:true},
        {position:3,label:'Code',map:{op:'lookup',table:'sizes',keys:['size'],return:'code'},required:true},
        {position:4,label:'Tail',map:{op:'empty'}},
      ]};
    await json(example,'POST',{definition:exampleCsv},403,member);
    await json(example,'PUT',{definition:exampleCsv},400);
    await json(example,'POST',{definition:exampleCsv,sampleValues:{}},400);
    await json(example,'POST',{definition:{...exampleCsv,columns:[]}},400);
    for (const definition of [exampleCsv,bpDefinition]) {
      const response = await request(example,'POST',{definition});
      assert.equal(response.status,200);
      assert.equal(response.headers.get('cache-control'),'private, no-store');
      assert.equal(response.headers.get('x-test-receipt'),null);
      assert.equal(response.headers.get('content-disposition'),`attachment; filename="sample.${definition.format}"`);
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.equal(response.headers.get('x-content-sha256'),createHash('sha256').update(bytes).digest('hex'));
      assert.equal(Number(response.headers.get('content-length')),bytes.length);
      if (definition.format==='csv') assert.equal(bytes.toString(),'Units,Input,Code,Tail\r\n2,,,\r\n');
      else assert.match(Buffer.from(unzipSync(bytes)['xl/worksheets/sheet1.xml']!).toString(),/Template only/);
    }
    const fresh = {expectedRevision:0,baseVersionId:null,definition:exampleCsv};
    const optionLayout = {...exampleCsv,columns:[
      {position:1,label:'Variant',map:{op:'lookup',keys:['variation:Pack','variation:Style'],table:'options',return:'code'}},
      {position:2,label:'Name',map:{op:'source',field:'variation:Enter Your Name'}},
    ],lookups:{options:[{'variation:Pack':'No Box - Pack 1','variation:Style':'Heart shape & Blue',code:'ORN-HEART-BLUE'}]}};
    const unsaved = await request(example,'POST',{definition:optionLayout});
    assert.equal(unsaved.status,200);
    assert.equal(await unsaved.text(),'Variant,Name\r\n,\r\n');
    await json(example,'POST',{definition:{...optionLayout,lookups:{options:[{Pack:'One',Style:'Blue',code:'bad'}]}}},400);
    const bpExtra = `directory/${bp.id}/templates/${randomUUID()}/version`;
    await json(bpExtra,'PUT',fresh,409);
    assert.equal((await json(workspaceView)).suppliers[0].templates[0].currentVersionId,seed.versionId);
    const bpPublished = await json(bpDirect,'PUT',saveBp);
    assert.equal(bpPublished.revision,seed.templateRevision+1);
    assert.deepEqual((await json(`versions/${bpPublished.versionId}`)).definition,bpDefinition);
    await json(bpDirect,'PUT',saveBp,409);
    for (const field of ['variation:', 'variation: Pack', 'variation:Pa\nck', 'variation:'+'x'.repeat(101)]) {
      await json(bpExtra,'PUT',{...fresh,definition:{...optionLayout,columns:[{position:1,label:'Name',map:{op:'source',field}}]}},400);
    }
    const bpSecond = await json(bpExtra,'PUT',{...fresh,definition:optionLayout});
    assert.equal(bpSecond.revision,1);
    assert.deepEqual((await json(`versions/${bpSecond.versionId}`)).definition,optionLayout);
    for (const table of ['supplier_template_drafts','supplier_test_receipts']) {
      assert.equal((await admin.query(`SELECT FROM ${table}`)).rowCount,0);
    }
    assert.equal((await admin.query('SELECT FROM supplier_versions WHERE test_receipt_id IS NOT NULL')).rowCount,0);
    await json(bpVersion+'?shopId=71','GET',undefined,400);
    await json(`versions/${randomUUID()}`,'GET',undefined,404);
    const id = randomUUID(), supplier = `directory/${id}`, input = {expectedRevision:0,name:'Studio',code:' art ',active:true};
    await json(supplier,'PUT',input,403,member);
    await json(supplier,'POST',input,400);
    await json(supplier,'PUT',{...input,raw:'private'},400);
    assert.equal((await json(supplier,'PUT',{...input,name:'a'.repeat(524288)},413)).code,'too_large');
    const upload = httpRequest(root+supplier,{method:'PUT',headers:{authorization:`Bearer ${key}`,
      'x-app-access-token':owner.sessionId,'content-type':'application/json','transfer-encoding':'chunked'}});
    assert.equal(upload.hasHeader('content-length'),false);
    const received = once(upload,'response');
    upload.write('{"name":"');
    for (let i=0;i<8;i++) upload.write('a'.repeat(65536));
    upload.end('"}');
    const chunked: IncomingMessage = (await received)[0];
    let errorBody = '';
    for await (const chunk of chunked) errorBody += chunk;
    assert.equal(chunked.statusCode,413);
    assert.equal(chunked.headers['cache-control'],'private, no-store');
    const error = JSON.parse(errorBody);
    assert.deepEqual(Object.keys(error).sort(),['code','requestId']);
    assert.equal(error.code,'too_large');
    assert.deepEqual(await json(supplier,'PUT',input),{id,name:'Studio',code:'ART',revision:1,active:true});
    await json(supplier,'PUT',input,409);
    const findSupplier = async (path: string) => (await json(path)).suppliers.find((s:{id:string})=>s.id===id);
    await json(supplier,'PUT',{...input,expectedRevision:1,name:'Studio revised',active:false});
    const inactive = await findSupplier(workspaceView);
    assert.equal(inactive.name,'Studio revised');
    assert.equal(inactive.active,false);
    assert.deepEqual(inactive.assignment,neutral);
    const page = await json(workspaceView+'&limit=1');
    assert.match(page.nextCursor,/^[A-Za-z0-9_-]{135}$/);
    const last = await json(workspaceView+'&cursor='+page.nextCursor);
    assert.equal(last.nextCursor,null);
    assert.deepEqual([page.suppliers[0].id,last.suppliers[0].id].sort(),[id,bp.id].sort());
    await admin.query('UPDATE suppliers SET configuration_revision=17 WHERE id=$1',[id]);
    const assignment = {expectedRevision:0,enabled:true};
    await json(supplier+'/shops/71','PUT',assignment,409);
    const create = {expectedRevision:0,name:'Default',active:false};
    const templateId = randomUUID(), template = supplier+'/templates/'+templateId;
    await json(template,'PUT',create);
    await json(template,'PUT',create,409);
    const unpublished = (await findSupplier(workspaceView)).templates[0];
    assert.equal(unpublished.active,false);
    assert.equal(unpublished.currentVersionId,null);
    assert.equal(unpublished.draftRevision,0);
    await json(template,'PUT',{expectedRevision:1,name:'Orders revised',active:true});
    const draftPath = `templates/${templateId}/draft`;
    await json(draftPath,'PUT',{...fresh,mappingsConfirmed:true,definition:{...bpDefinition,
      columns:[{position:1,label:'Invalid',map:{op:'bpDefault'}}]}},400);
    let baseVersionId = null;
    for (const format of ['csv','xlsx']) {
      const definition = {language:1,format,...(format==='xlsx'?{sheet:'Orders'}:{}),headerRow:1,dataStart:2,dataEnd:10,
        excludeRows:[],omissions:[],lookups:{},columns:[{position:1,label:'Qty',map:{op:'source',field:'quantity'}},
          {position:2,label:'Note',map:{op:'manual'},required:true}]};
      const draft = {expectedRevision:0,baseVersionId,definition,mappingsConfirmed:true};
      await json(draftPath,'PUT',{...draft,mappingsConfirmed:false},400);
      const saved = await json(draftPath,'PUT',draft);
      assert.equal(saved.revision,1);
      assert.equal((await findSupplier(workspaceView)).templates[0].draftRevision,1);
      assert.ok(saved.diff.fields.includes('format'));
      const path = `template-drafts/${saved.draftId}`, sample = {expectedRevision:1,sample:'synthetic-order'};
      await json(path+'/test','POST',{...sample,sampleValues:{manual:{1:'99'}}},400);
      await json(path+'/test','POST',{...sample,sampleValues:{fields:{quantity:'99'}}},400);
      await json(path+'/test','POST',{...sample,sampleValues:{fields:{'variation:Enter Your Name':'Owen'}}},400);
      await json(path+'/test','POST',{...sample,expectedRevision:2},409);
      const response = await request(path+'/test','POST',{...sample,sampleValues:{manual:{2:'Synthetic only'}}});
      assert.equal(response.status,200);
      assert.equal(response.headers.get('cache-control'),'private, no-store');
      assert.equal(response.headers.get('content-disposition'),`attachment; filename="sample.${format}"`);
      assert.equal(response.headers.get('content-type'),format==='csv'?'text/csv; charset=utf-8':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.equal(Number(response.headers.get('content-length')),bytes.length);
      assert.equal(response.headers.get('x-content-sha256'),createHash('sha256').update(bytes).digest('hex'));
      if (format==='csv') assert.equal(bytes.toString(),'Qty,Note\r\n2,Synthetic only\r\n');
      else assert.match(Buffer.from(unzipSync(bytes)['xl/worksheets/sheet1.xml']!).toString(),/Synthetic only/);
      const publish = {expectedRevision:1,expectedCurrentVersionId:baseVersionId,testReceipt:response.headers.get('x-test-receipt'),
        acknowledgeDownload:true,acceptDiff:true};
      await json(path+'/publish','POST',publish,409,other);
      const published = await json(path+'/publish','POST',publish);
      await json(path+'/publish','POST',publish,409);
      const version = await json('versions/'+published.versionId);
      assert.deepEqual(version.definition,definition);
      assert.equal(version.digest,saved.digest);
      assert.equal(version.templateRevision,published.revision);
      assert.equal(version.supplierId,id);
      assert.equal(version.supplierRevision,2);
      assert.equal(version.configurationRevision,17);
      const entry = await findSupplier(workspaceView);
      assert.deepEqual(entry.assignment,neutral);
      assert.equal(entry.templates[0].name,'Orders revised');
      assert.equal(entry.templates[0].currentVersionId,published.versionId);
      assert.equal(entry.templates[0].draftRevision,0);
      assert.equal(entry.templates[0].format,format);
      if (baseVersionId) assert.equal((await json('versions/'+baseVersionId)).definition.format,'csv');
      baseVersionId = published.versionId;
    }
    await json(supplier,'PUT',{...input,expectedRevision:2});
    await connectShop();
    const legacy = await json(bpVersion);
    assert.equal(legacy.definition.renderer,'bp-v1');
    assert.equal(legacy.supplierRevision,1);
    assert.equal(legacy.configurationRevision,9);
    assert.equal((await json('suppliers/bp/assignment')).revision,9);
    const configuredBp = (await json(directory)).suppliers.find((s:{id:string})=>s.id===bp.id);
    assert.deepEqual(configuredBp.assignment,{enabled:true,revision:9});
    assert.deepEqual(configuredBp.templates.map((t:{currentVersionId:string})=>t.currentVersionId),[bpSecond.versionId]);
    const switchBp = {...activateBp,expectedRevision:bpPublished.revision+1};
    await json(bpMetadata,'PUT',{...switchBp,name:'Renamed'},403);
    await json(bpMetadata,'PUT',{...switchBp,active:false},403);
    await json(bpMetadata,'PUT',switchBp,403,member);
    await json(bpMetadata,'PUT',{...switchBp,expectedRevision:bpPublished.revision},409);
    assert.equal((await json(bpMetadata,'PUT',switchBp)).revision,switchBp.expectedRevision+1);
    const bpRows = async (view:string) => (await json(view)).suppliers.find((s:{id:string})=>s.id===bp.id).templates;
    assert.deepEqual((await bpRows(directory)).map((t:{currentVersionId:string})=>t.currentVersionId),[bpPublished.versionId]);
    const off = (await bpRows(management)).find((t:{id:string})=>t.id!==seed.templateId);
    assert.equal(off.active,false);
    assert.equal(off.revision,2);
    await admin.query('UPDATE supplier_templates SET active=true WHERE supplier_id=$1',[bp.id]);
    assert.deepEqual(await bpRows(directory),[]);
    assert.equal((await bpRows(management)).filter((t:{active:boolean})=>t.active).length,2);
    await json(bpMetadata,'PUT',{...switchBp,expectedRevision:switchBp.expectedRevision+1});
    assert.equal((await bpRows(directory))[0].format,'xlsx');
    assert.equal((await bpRows(management)).find((t:{id:string})=>t.id===off.id).revision,3);
    const bpPath = `directory/${bp.id}`;
    const remove = {expectedRevision:bp.revision,name:bp.name,code:bp.code,active:false};
    const currentBp = () => repo.transaction(owner,new AbortController().signal,async client =>
      (await loadCurrent(client,{workspaceId:workspace,actorId:owner.userId,shopId:'71'},1,[bpPublished.versionId]))
        .versions.get(bpPublished.versionId));
    const before = await currentBp();
    assert.ok(before);
    await json(bpPath,'PUT',remove,403,member);
    await json(bpPath,'PUT',{...remove,name:'Other'},409);
    await json(bpPath,'PUT',{...remove,code:'OTHER'},409);
    await json(bpPath,'PUT',{...remove,code:' bp '},409);
    const legacyFile = (transactionId:string) => ({shopId:'71',expectedConfigurationRevision:9,idempotencyKey:randomUUID(),
      rows:[{receiptId:'108',transactionId,values:{A:'108',C:'1',D:'Print',E:'A3',F:'Print-BP',G:'Test',
        H:'Test St',J:'City',K:'00123',L:'CA',M:'US',O:'https://example.invalid/design',Q:'https://example.invalid/mockup',
        AO:'standard',AS:transactionId}}]});
    const original = legacyFile('201'), newFile = legacyFile('202');
    const batch = await json('file-exports','POST',original);
    const draft = await json('drafts','POST',{shopId:'71',expectedConnectionRevision:0,
      selection:[{receiptId:'109',transactionId:'203'}]});
    const removed = await json(bpPath,'PUT',remove);
    assert.deepEqual(removed,{id:bp.id,name:bp.name,code:'BP',revision:bp.revision+1,active:false});
    await json(bpPath,'PUT',remove,409);
    await json(`directory/${randomUUID()}`,'PUT',{...remove,expectedRevision:0},409);
    assert.equal((await json(directory)).suppliers.some((s:{id:string})=>s.id===bp.id),false);
    assert.equal(await currentBp(),undefined);
    assert.deepEqual(await json('file-exports','POST',original),batch);
    assert.equal((await json('file-exports','POST',newFile,403)).code,'forbidden');
    assert.equal((await json(`drafts/${draft.id}/export`,'POST',{expectedRevision:draft.revision,
      idempotencyKey:randomUUID()},403)).code,'forbidden');
    const download = await request(`batches/${batch.id}/file`);
    assert.equal(download.status,200);
    assert.equal(createHash('sha256').update(Buffer.from(await download.arrayBuffer())).digest('hex'),batch.csvSha256);
    const inactiveBp = (await json(management)).suppliers.find((s:{id:string})=>s.id===bp.id);
    assert.equal(inactiveBp.builtinBp,true);
    assert.equal(inactiveBp.active,false);
    assert.deepEqual(inactiveBp.assignment,configuredBp.assignment);
    assert.deepEqual((await json(`versions/${bpPublished.versionId}`)).definition,bpDefinition);
    assert.equal((await json(bpVersion)).definition.renderer,'bp-v1');
    const restore = {...remove,active:true,expectedRevision:removed.revision};
    await json(bpPath,'PUT',restore,403,member);
    await json(bpPath,'PUT',restore);
    await json(bpPath,'PUT',restore,409);
    await json('file-exports','POST',newFile);
    assert.deepEqual(await bpRows(management),inactiveBp.templates);
    assert.deepEqual(await bpRows(directory),inactiveBp.templates.filter((t:{active:boolean})=>t.active)
      .map(({draftRevision: _,...template}:{draftRevision:number})=>template));
    assert.deepEqual(await currentBp(),{...before,supplierRevision:before.supplierRevision+2,routingRevision:before.routingRevision+2});
    await json(workspaceView+'&shopId=72','GET',undefined,409);
    await json(supplier+'/shops/72','PUT',assignment,409);
    assert.deepEqual((await findSupplier(management)).assignment,neutral);
    assert.deepEqual(await json(supplier+'/shops/71','PUT',assignment),{supplierId:id,shopId:'71',enabled:true,revision:1});
    assert.deepEqual((await findSupplier(management)).assignment,{enabled:true,revision:1});
    for (const entry of (await json(workspaceView)).suppliers) assert.deepEqual(entry.assignment,neutral);
    for (const scope of [workspaceView,management,directory]) {
      const first = await json(scope+'&limit=1');
      const second = await json(scope+'&cursor='+first.nextCursor);
      assert.deepEqual([first.suppliers[0].id,second.suppliers[0].id].sort(),[id,bp.id].sort());
      for (const target of [workspaceView,management,directory]) {
        if (target !== scope) await json(target+'&cursor='+first.nextCursor,'GET',undefined,400);
      }
    }
    const orders = await findSupplier(directory);
    assert.deepEqual(orders.assignment,{enabled:true,revision:1});
    assert.equal(orders.templates[0].currentVersionId,baseVersionId);
    assert.equal(Object.hasOwn(orders.templates[0],'draftRevision'),false);
    assert.equal((await findSupplier(management)).templates[0].draftRevision,0);
    await json(template,'PUT',{expectedRevision:4,name:'Orders',active:false});
    assert.deepEqual((await findSupplier(directory)).templates,[]);
    assert.equal((await findSupplier(management)).templates[0].active,false);
    const another = `directory/${randomUUID()}`;
    await json(another,'PUT',{...input,name:'Another studio',code:'NEW'});
    const paths = [randomUUID(),randomUUID()].map(candidate=>`${another}/templates/${candidate}/version`);
    await json(paths[0]!,'PUT',{...fresh,definition:{...exampleCsv,columns:[]}},400);
    await json(paths[0]!,'PUT',{...fresh,name:'  '},400);
    const created = await Promise.all(paths.map(path=>json(path,'PUT',fresh)));
    const listed = (await json(workspaceView)).suppliers.find((s:{id:string})=>`directory/${s.id}`===another);
    assert.deepEqual(listed.templates.map((t:{name:string})=>t.name).sort(),['Template 1','Template 2']);
    assert.equal(listed.templates.filter((t:{active:boolean})=>t.active).length,1);
    assert.deepEqual(listed.templates.map((t:{revision:number})=>t.revision).sort(),[1,2]);
    const target = listed.templates.find((t:{currentVersionId:string})=>t.currentVersionId===created[0].versionId);
    const edit = {expectedRevision:target.revision,baseVersionId:created[0].versionId,definition:bpDefinition,name:'Revised'};
    await json(paths[0]!,'PUT',{...edit,baseVersionId:created[1].versionId},409);
    await json(paths[0]!.replace(another,supplier),'PUT',edit,409);
    const race = await Promise.all([owner,other].map(actor=>request(paths[0]!,'PUT',edit,actor)));
    assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
    assert.equal((await race.find(r=>r.status===200)!.json() as {revision:number}).revision,target.revision+1);
    assert.equal((await race.find(r=>r.status===409)!.json() as {code:string}).code,'revision_conflict');
    assert.deepEqual((await json(`versions/${created[0].versionId}`)).definition,exampleCsv);
    // Older workspaces can have more than one template. Never choose or remove one implicitly.
    const historical = randomUUID();
    await admin.query(`INSERT INTO supplier_templates(workspace_id,supplier_id,id,name)
      VALUES($1,$2,$3,'Historical')`,[workspace,id,historical]);
    await json(`${supplier}/templates/${historical}`,'PUT',{expectedRevision:1,name:'Archived',active:false});
    await json(template,'PUT',{expectedRevision:5,name:'Revised',active:true});
    const retained = (await findSupplier(management)).templates;
    assert.deepEqual(retained.map((item:{id:string})=>item.id).sort(),[templateId,historical].sort());
    assert.equal(retained.find((item:{id:string})=>item.id===templateId).currentVersionId,baseVersionId);
    assert.equal(retained.find((item:{id:string})=>item.id===historical).name,'Archived');
    const reactivated = await json(`${supplier}/templates/${historical}/version`,'PUT',{...fresh,expectedRevision:2});
    assert.equal(reactivated.revision,3);
    assert.deepEqual((await findSupplier(directory)).templates.map((t:{currentVersionId:string})=>t.currentVersionId),
      [reactivated.versionId]);
    const staleActivate = {expectedRevision:6,name:'Revised',active:true};
    await json(template,'PUT',staleActivate,409);
    await json(template,'PUT',{...staleActivate,expectedRevision:7});
    assert.equal((await findSupplier(directory)).templates[0].currentVersionId,baseVersionId);
    assert.equal((await findSupplier(management)).templates.find((t:{id:string})=>t.id===historical).revision,4);
    await json(supplier,'PUT',{...input,expectedRevision:3,active:false});
    assert.equal(await findSupplier(directory),undefined);
    assert.equal((await findSupplier(management)).active,false);
    assert.equal((await admin.query('SELECT count(*) FROM supplier_test_receipts')).rows[0].count,'2');
    assert.equal((await admin.query('SELECT count(*) FROM supplier_outputs')).rows[0].count,'0');
    await admin.query('DELETE FROM auth.sessions WHERE id=$1',[owner.sessionId]);
    await json(directory,'GET',undefined,401);
    await json(workspaceView,'GET',undefined,401);
  } finally { await app.close(); }
});
