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
import { previewAccess } from '../src/platform/preview-access.js';
import { managementFixture } from './management-fixture.js';

test('Owner supplier HTTP lifecycle on disposable PG17:55448 and Nest:4318', async t => {
  const {admin,workspace,repo,owner,member,other} = await managementFixture(t);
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
    const directory = 'directory?shopId=71', management = directory+'&view=management';
    await json(directory+'&view=other','GET',undefined,400);
    assert.equal((await fetch(root+directory)).status,401);
    assert.equal((await fetch(root+directory,{headers:{authorization:`Bearer ${key}`}})).status,401);
    assert.equal((await json(directory,'GET',undefined,403,member)).code,'forbidden');
    for (const path of ['directory',directory+'&shopId=71',directory+'&unknown=1',directory+'&limit=51',directory+'&cursor=foo','versions/abc','directory?shopId=0']) {
      assert.equal((await json(path,'GET',undefined,400)).code,'invalid_request');
    }
    assert.equal((await json('directory?shopId=72','GET',undefined,409)).code,'reconnect_required');
    assert.equal((await request(directory,'HEAD')).status,400);
    const bp = (await json(directory)).suppliers[0];
    assert.equal(bp.builtinBp,true);
    assert.deepEqual(bp.assignment,{enabled:true,revision:9});
    const bpVersion = `versions/${bp.templates[0].currentVersionId}`;
    const legacy = await json(bpVersion);
    assert.equal(legacy.definition.renderer,'bp-v1');
    assert.equal(legacy.supplierRevision,1);
    assert.equal(legacy.configurationRevision,9);
    assert.equal((await json('suppliers/bp/assignment')).revision,9);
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
    const page = await json(directory+'&limit=1');
    assert.match(page.nextCursor,/^[A-Za-z0-9_-]{135}$/);
    await json(management+'&cursor='+page.nextCursor,'GET',undefined,400);
    const last = await json(directory+'&cursor='+page.nextCursor);
    assert.equal(last.nextCursor,null);
    assert.deepEqual([page.suppliers[0].id,last.suppliers[0].id].sort(),[id,bp.id].sort());
    await admin.query('UPDATE suppliers SET configuration_revision=17 WHERE id=$1',[id]);
    const assignment = {expectedRevision:0,enabled:true};
    await json(supplier+'/shops/72','PUT',assignment,409);
    assert.deepEqual(await json(supplier+'/shops/71','PUT',assignment),{supplierId:id,shopId:'71',enabled:true,revision:1});
    const templateId = randomUUID(), template = supplier+'/templates/'+templateId;
    await json(template,'PUT',{expectedRevision:0,name:'Orders',active:true});
    const findSupplier = async (path: string) => (await json(path)).suppliers.find((s:{id:string})=>s.id===id);
    assert.deepEqual((await findSupplier(directory)).templates,[]);
    assert.equal((await findSupplier(management)).templates[0].draftRevision,0);
    const draftPath = `templates/${templateId}/draft`;
    let baseVersionId = null;
    for (const format of ['csv','xlsx']) {
      const definition = {language:1,format,...(format==='xlsx'?{sheet:'Orders'}:{}),headerRow:1,dataStart:2,dataEnd:10,
        excludeRows:[],omissions:[],lookups:{},columns:[{position:1,label:'Qty',map:{op:'source',field:'quantity'}},
          {position:2,label:'Note',map:{op:'manual'},required:true}]};
      const draft = {expectedRevision:0,baseVersionId,definition,mappingsConfirmed:true};
      await json(draftPath,'PUT',{...draft,mappingsConfirmed:false},400);
      const saved = await json(draftPath,'PUT',draft);
      assert.equal(saved.revision,1);
      assert.ok(saved.diff.fields.includes('format'));
      const path = `template-drafts/${saved.draftId}`, sample = {expectedRevision:1,sample:'synthetic-order'};
      await json(path+'/test','POST',{...sample,sampleValues:{manual:{1:'99'}}},400);
      await json(path+'/test','POST',{...sample,sampleValues:{fields:{quantity:'99'}}},400);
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
      assert.equal(version.supplierRevision,1);
      assert.equal(version.configurationRevision,17);
      const entry = await findSupplier(management);
      assert.equal(entry.templates[0].currentVersionId,published.versionId);
      assert.equal(entry.templates[0].draftRevision,0);
      assert.equal(entry.templates[0].format,format);
      if (baseVersionId) assert.equal((await json('versions/'+baseVersionId)).definition.format,'csv');
      baseVersionId = published.versionId;
    }
    await admin.query('REVOKE SELECT ON supplier_template_drafts FROM app_runtime');
    const orders = await findSupplier(directory);
    assert.equal(orders.templates[0].currentVersionId,baseVersionId);
    assert.equal(Object.hasOwn(orders.templates[0],'draftRevision'),false);
    await json(management,'GET',undefined,503);
    await admin.query('GRANT SELECT ON supplier_template_drafts TO app_runtime');
    await json(template,'PUT',{expectedRevision:3,name:'Orders',active:false});
    assert.deepEqual((await findSupplier(directory)).templates,[]);
    assert.equal((await findSupplier(management)).templates[0].active,false);
    await json(supplier,'PUT',{...input,expectedRevision:1,active:false});
    assert.equal(await findSupplier(directory),undefined);
    assert.equal((await findSupplier(management)).active,false);
    assert.equal((await admin.query('SELECT count(*) FROM supplier_test_receipts')).rows[0].count,'2');
    assert.equal((await admin.query('SELECT count(*) FROM supplier_outputs')).rows[0].count,'0');
    await admin.query('DELETE FROM auth.sessions WHERE id=$1',[owner.sessionId]);
    await json(directory,'GET',undefined,401);
  } finally { await app.close(); }
});
