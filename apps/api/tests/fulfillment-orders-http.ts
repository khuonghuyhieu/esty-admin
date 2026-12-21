import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { unzipSync } from 'fflate';
import type { Client } from 'pg';
import { AuthVerifier, type VerifiedIdentity } from '../src/app-foundation/adapters/auth-verifier.js';
import { AppError } from '../src/app-foundation/application/errors.js';
import { AppAuthGuard } from '../src/app-foundation/transport/auth-guard.js';
import { AppErrorFilter } from '../src/app-foundation/transport/error-filter.js';
import { EtsyService } from '../src/etsy/service.js';
import { AppDatabase } from '../src/app-foundation/adapters/postgres.js';
import { FulfillmentModule } from '../src/fulfillment/fulfillment.module.js';
import { fulfillmentIngress } from '../src/fulfillment/ingress.js';
import type { FulfillmentRepository } from '../src/fulfillment/repository.js';
import { previewAccess } from '../src/platform/preview-access.js';
import { gridDigest, runDigest } from '../src/fulfillment/runs.js';
import { templateDigest } from '../src/fulfillment/template-versions.js';
import { loadCurrent, persistReservation } from '../src/fulfillment/operation-snapshots.js';
import { reserveOperation } from '../src/fulfillment/operations.js';
import { OperationStore } from '../src/fulfillment/operation-store.js';
import { bpLayout } from '../src/fulfillment/layout.js';
import { bpDefinition, bpRows } from '../src/fulfillment/order-bp.js';
import { serializeCsv } from '../src/fulfillment/export.js';
import type { Selection } from '../src/fulfillment/configuration.js';

// Substitute only the external boundaries. Controller registration, guards, repository
// creation and all fulfillment providers are the production module's responsibility.
export async function ordersApplication(workspace: string, database: AppDatabase, identity: VerifiedIdentity, source: object) {
  const key = randomBytes(32).toString('hex');
  @Module({
    providers: [AppAuthGuard, { provide: AppDatabase, useValue: database }, { provide: EtsyService, useValue: source },
      { provide: AuthVerifier, useValue: { verify(token: string) {
        if (token !== identity.sessionId) throw new AppError('unauthenticated');
        return identity;
      } } }],
    exports: [AppDatabase, AuthVerifier, AppAuthGuard, EtsyService],
  })
  class FixtureFoundation {}
  @Module({ imports: [FulfillmentModule.register(FixtureFoundation, workspace)] })
  class FixtureApplication {}
  const app = await NestFactory.create(FixtureApplication, { logger: false, abortOnError: false });
  app.use(previewAccess(key, 'http://127.0.0.1:4316'));
  app.use(fulfillmentIngress);
  app.useGlobalFilters(new AppErrorFilter());
  const headers = { authorization: `Bearer ${key}`, 'x-app-access-token': identity.sessionId, 'content-type': 'application/json' };
  return { app, headers, base: 'http://127.0.0.1:4316/v1/app/fulfillment/' };
}

export async function catalogOrdersHttp(repo: FulfillmentRepository, identity: VerifiedIdentity) {
  const sku = ' 001A-e\u0301 ', designUrl = 'https://example.invalid/original.png';
  const selection = [{receiptId:'73',transactionId:'72'},{receiptId:'73',transactionId:'74'}];
  const transactions = selection.map(({transactionId},index) => ({
    transaction_id:transactionId,quantity:'1',sku:index ? sku.trim() : sku,
  }));
  const source = {
    async ordersWithItems() { return {shopId:'71',revision:1,results:[{receipt_id:'73',transactions}]}; },
    async fulfillmentRead() {
      return {currentGrant:async () => {},items:selection.map((row,index)=>({...row,item:transactions[index],shipping:{},mockup:''}))};
    },
  };
  const {app,base,headers} = await ordersApplication(repo.workspaceId,repo.database,identity,source);
  async function call(path: string, body?: unknown, method = body ? 'POST' : 'GET', status = 200) {
    const response = await fetch(base+path,{method,headers,body:JSON.stringify(body)});
    const data = JSON.parse(await response.text());
    assert.equal(response.status,status,`${path}: ${JSON.stringify(data)}`);
    if (status >= 400) assert.deepEqual(Object.keys(data).sort(),['code','requestId']);
    return data;
  }
  try {
    await app.listen(4316,'127.0.0.1');
    const catalog = `design-catalogs/${randomUUID()}`, path = `${catalog}/designs/${randomUUID()}`;
    const back = 'https://example.invalid/back.png', otherBack = 'https://example.invalid/other-back.png';
    const input = {expectedRevision:0,expectedCatalogRevision:1,name:null,code:sku,designUrl,mockupUrl:null,archived:false,
      extraUrls:[{name:'back',url:otherBack},{name:'Back',url:back}]};
    await call(catalog,{expectedRevision:0,name:'Art',archived:false},'PUT');
    await call(path,input,'PUT');
    const supplierId = randomUUID(), supplier = `directory/${supplierId}`;
    await call(supplier,{expectedRevision:0,name:'Art',code:'ART',active:true},'PUT');
    const definition = {language:1,format:'csv',headerRow:1,dataStart:2,dataEnd:20,excludeRows:[],omissions:[],lookups:{},
      columns:[{position:1,label:'Art',map:{op:'designCatalog',field:'designUrl'},editable:false},
        {position:2,label:'Back',map:{op:'designCatalog',field:'extra:Back'},editable:false}]};
    const {versionId} = await call(`${supplier}/templates/${randomUUID()}/version`,{expectedRevision:0,baseVersionId:null,definition},'PUT');
    await call(`${supplier}/shops/71`,{expectedRevision:0,enabled:true},'PUT');
    const picker = await call('etsy/orders?shopId=71&expectedConnectionRevision=1');
    assert.deepEqual(picker.orders[0].items.map((row:{sku:string})=>row.sku),[sku,sku.trim()]);
    const {runId} = await call('runs',{shopId:'71',expectedConnectionRevision:1,selection});
    const groupId = 'art';
    await call(`runs/${runId}`,{expectedRevision:1,selection,groups:[{groupId,supplierId,versionId,transactionIds:['72','74'],edits:[]}]},'PATCH');
    const preview = await call(`runs/${runId}/preview`,{expectedRevision:2});
    const group = preview.groups[0];
    assert.equal(group.catalogRevision,2);
    assert.deepEqual(group.grid,[[designUrl,back],['','']]);
    const issue = async () => ({...await call('operation-keys',{shopId:'71'}),shopId:'71',connectionRevision:1});
    const etsy = {...await issue(),source:'etsy',runId,expectedRevision:preview.revision,groups:[{groupId,gridDigest:group.gridDigest}]};
    const fileGroup = {supplierId,versionId,groupId,supplierRevision:group.supplierRevision,configurationRevision:group.configurationRevision,
      assignmentRevision:group.assignmentRevision,catalogRevision:2,gridDigest:gridDigest(['Art','Back'],[[designUrl,back]]),
      rows:[{transactionId:'75',receiptId:'76',quantity:1,cells:[designUrl,back]}]};
    const file = {...await issue(),source:'xlsx',groups:[fileGroup]};
    assert.equal(JSON.stringify(file).includes(sku),false);
    await call('operations',{...file,groups:[{...fileGroup,catalogRevision:undefined}]},'POST',400);
    await call('operations',{...file,groups:[{...fileGroup,sku}]},'POST',400);
    const saved = await call('operations',file);
    const download = async () => {
      const response = await fetch(`${base}outputs/${saved.groups[0].outputId}/file`,{headers});
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.equal(response.headers.get('x-content-sha256'),createHash('sha256').update(bytes).digest('hex'));
      return bytes.toString();
    };
    assert.equal(await download(),`Art,Back\r\n${designUrl},${back}\r\n`);
    const store = new OperationStore(repo,identity,'71',new AbortController().signal);
    const pending = {...file,...await issue(),groups:[{...fileGroup,rows:[{...fileGroup.rows[0],transactionId:'77'}]}]};
    const wire = Buffer.from(JSON.stringify(pending));
    assert.equal((await store.reserve(wire)).status,202);
    await call(path,{...input,expectedRevision:1,extraUrls:[]},'PUT');
    assert.deepEqual((await store.commit(wire,groupId)).body.groups,[{groupId,state:'failed',code:'stale_preview'}]);
    for (const request of [etsy,{...file,...await issue()}]) {
      assert.equal((await call('operations',request,'POST',409)).code,'stale_preview');
    }
    assert.deepEqual(await call('operations',file),saved);
    assert.equal(await download(),`Art,Back\r\n${designUrl},${back}\r\n`);

    const art = 'https://example.invalid/print.png', mockup = 'https://example.invalid/mockup.png';
    const otherArt = 'https://example.invalid/other.png', otherMockup = 'https://example.invalid/other-mockup.png';
    await call(path,{...input,expectedRevision:2,designUrl:art,mockupUrl:mockup},'PUT');
    await call(`${catalog}/designs/${randomUUID()}`,{...input,code:'other',designUrl:otherArt,mockupUrl:otherMockup,
      extraUrls:[{name:'Back',url:otherBack}]},'PUT');
    await call(`${catalog}/designs/${randomUUID()}`,{...input,code:'retired',designUrl,mockupUrl:mockup,archived:true},'PUT');
    const snapshot = (await call('design-assets')).revision;
    for (const withSku of [false,true]) {
      const columns = [
        {...definition.columns[0]!,required:true},
        {position:2,label:'Mockup',map:{op:'designCatalog',field:'mockupUrl'},editable:false},
        {position:3,label:'Override',map:{op:'designCatalog',field:'designUrl'},editable:true},
        {...definition.columns[1]!,position:4},
        ...(withSku ? [{position:5,label:'SKU',map:{op:'source',field:'sku'},editable:false}] : []),
      ];
      const published = await call(`${supplier}/templates/${randomUUID()}/version`,
        {expectedRevision:0,baseVersionId:null,definition:{...definition,columns}},'PUT');
      const version = await call(`versions/${published.versionId}`);
      const key = await issue();
      async function submit(design: string, image: string, status: number, code = sku, named = back) {
        const cells = [design,image,'https://example.invalid/owner-edit.png',named,...(withSku ? [code] : [])];
        const row = {transactionId:withSku ? '81' : '80',receiptId:'82',quantity:1,cells};
        const attempt = {...fileGroup,versionId:published.versionId,supplierRevision:version.supplierRevision,
          configurationRevision:version.configurationRevision,catalogRevision:snapshot,
          gridDigest:gridDigest(columns.map(col=>col.label),[cells]),rows:[row]};
        const result = await call('operations',{...key,source:'csv',groups:[attempt]},'POST',status);
        if (status === 400) assert.equal(result.code,'invalid_export');
        else assert.equal(result.groups[0].state,'saved');
      }
      await submit('',mockup,400);
      await submit('https://example.invalid/arbitrary.png',mockup,400);
      await submit(designUrl,mockup,400);
      await submit(mockup,art,400);
      await submit(art,otherMockup,400);
      await submit(art,mockup,400,sku,otherBack);
      if (withSku) {
        await submit(otherArt,otherMockup,400,sku,otherBack);
        await submit(art,mockup,400,sku.trim());
      }
      await submit(art,withSku ? mockup : '',200);
    }
  } finally { await app.close(); }
}

export async function ordersHttp(admin: Client, repo: FulfillmentRepository, identity: VerifiedIdentity,
  binding: { supplierId: string; versionId: string }, definition: object,
  access: 'execution-only' | 'strict-nine' = 'strict-nine') {
  const template = randomUUID(), xlsx = randomUUID(), workbookSupplier = randomUUID();
  await admin.query(`INSERT INTO suppliers(workspace_id,id,name,code) VALUES($1,$2,'Workbook Studio','BOOK')`,
    [repo.workspaceId, workbookSupplier]);
  await admin.query(`INSERT INTO supplier_assignments(workspace_id,supplier_id,shop_id,enabled,revision) VALUES($1,$2,8,true,1)`,
    [repo.workspaceId, workbookSupplier]);
  await admin.query(`INSERT INTO supplier_templates(workspace_id,id,supplier_id,name) VALUES($1,$2,$3,'Workbook')`,
    [repo.workspaceId, template, workbookSupplier]);
  await admin.query(`INSERT INTO supplier_versions(workspace_id,id,supplier_id,template_id,definition,digest)
    VALUES($1,$2,$3,$4,$5,repeat('b',64))`, [repo.workspaceId, xlsx, workbookSupplier, template,
    { ...definition, format: 'xlsx', sheet: 'Orders' }]);
  await admin.query('UPDATE supplier_templates SET current_version_id=$1 WHERE id=$2', [xlsx, template]);
  let drift = false, unavailable = false;
  const reads: number[] = [];
  const source = {
    async fulfillmentRead(_: unknown, revision: number, shopId: string, selection: Selection[]) {
      if (unavailable) throw new AppError('upstream_unavailable');
      reads.push(selection.length);
      const items = selection.map(row => ({ ...row, shipping: { name: 'Buyer',
        first_line: row.transactionId === '207' ? 'Two Street' : 'One Street', second_line: 'Unit 2',
        city: 'City', state: 'CA', country_iso: 'us', zip: '00123' }, mockup: 'https://example.invalid/purchased',
        item: { transaction_id: row.transactionId, quantity: drift && row.transactionId === '105' ? '4' : '3',
          title: 'Original', sku: 'Shirt-Collection_01-BP', shipping_method: 'Express',
          variations: [{ formatted_name: 'Size', formatted_value: 'M' }] } }));
      return { revision, items, receipts: items.map(row => [row.receiptId, { items: [row.item] }]),
        currentGrant: async () => assert.equal(shopId, '8') };
    },
  };
  const { app, base, headers } = await ordersApplication(repo.workspaceId, repo.database, identity, source);
  async function call(path: string, body?: unknown, status = 200, method = body ? 'POST' : 'GET') {
    const response = await fetch(base + path, { method, headers, body: JSON.stringify(body) });
    const data = JSON.parse(await response.text());
    assert.equal(response.status, status, `${path}: ${JSON.stringify(data)}`);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    if (status >= 400) assert.deepEqual(Object.keys(data).sort(), ['code', 'requestId']);
    return data;
  }
  try {
    await app.listen(4316, '127.0.0.1');
    assert.equal((await fetch(base + 'operations?shopId=8')).status, 401);
    const selection = ['101', '102', '103', '104', '105'].map(transactionId => ({ transactionId, receiptId: `9${transactionId}` }));
    const { runId } = await call('runs', { shopId: '8', expectedConnectionRevision: 1, selection });
    const path = `runs/${runId}`;
    const groups = [{ groupId: 'book', supplierId: workbookSupplier, versionId: xlsx, transactionIds: ['101', '102', '103', '104'], edits: [] },
      { groupId: 'csv', supplierId: binding.supplierId, versionId: binding.versionId, transactionIds: ['105'], edits: [] }];
    const patch = { selection, groups, expectedRevision: 1 };
    await call(path, { ...patch, groups: groups.slice(0, 1) }, 400, 'PATCH');
    await call(path, { ...patch, groups: [...groups, { ...groups[0], groupId: 'duplicate' }] }, 400, 'PATCH');
    await call(path, patch, 200, 'PATCH');
    await call(path, patch, 409, 'PATCH');
    assert.deepEqual(await call(`${path}/preview`, { expectedRevision: 2 }, 202), { remaining: 1 });
    const preview = await call(`${path}/preview`, { expectedRevision: 2 });
    assert.deepEqual(await call(path), preview);
    assert.deepEqual(preview.groups[0].grid, [['3'], ['3'], ['3'], ['3']]);
    const key = await call('operation-keys', { shopId: '8' });
    const op = `operations/${key.operationId}`;
    assert.deepEqual((await call('operations?shopId=8&limit=1')).items, [{ ...key, state: 'issued' }]);
    const request = { ...key, shopId: '8', connectionRevision: 1, source: 'etsy', runId, expectedRevision: preview.revision,
      groups: preview.groups.map(({ groupId, gridDigest }: { groupId: string; gridDigest: string }) => ({ groupId, gridDigest })) };
    unavailable = true;
    await call('operations', request, 503);
    assert.equal((await call(op)).groups[0].state, 'pending');
    unavailable = false; drift = true;
    await call('operations', request, 202);
    const result = await call('operations', request);
    assert.deepEqual(reads, [4, 1, 4, 1]);
    assert.equal(result.groups[0].state, 'saved');
    assert.deepEqual(result.groups[1], { groupId: 'csv', state: 'failed', code: 'stale_preview' });
    assert.deepEqual(await call('operations', request), result);
    assert.deepEqual(await call(`${op}/groups/book/close`, { expectedState: 'pending' }), result);
    const outputId = result.groups[0].outputId;
    const detail = await call(`outputs/${outputId}`);
    assert.equal(detail.membership[0].quantity, 3);
    assert.equal(detail.output.versionId, xlsx);
    const file = await fetch(`${base}outputs/${outputId}/file`, { headers });
    const bytes = Buffer.from(await file.arrayBuffer());
    assert.equal(file.headers.get('x-content-sha256'), createHash('sha256').update(bytes).digest('hex'));
    assert.equal(file.headers.get('content-disposition'), `attachment; filename="BOOK-${outputId}.xlsx"`);
    assert.match(Buffer.from(unzipSync(bytes)['xl/worksheets/sheet1.xml']!).toString(), />3<\/t>/);
    const issued = await call('operation-keys', { shopId: '8' });
    const fileRequest = { ...issued, shopId: '8', source: 'xlsx', connectionRevision: 1,
      groups: ['101', '105'].map(transactionId => ({ ...binding, groupId: `g-${transactionId}`, gridDigest: gridDigest(['Units'], [['3']]),
        rows: [{ transactionId, receiptId: `9${transactionId}`, quantity: 3, cells: ['3'] }] })) };
    const mixed = await call('operations', fileRequest);
    assert.equal(mixed.groups[0].code, 'already_exported');
    assert.equal(mixed.groups[1].state, 'saved');
    const page = await call('outputs?shopId=8&limit=1');
    assert.equal(page.items[0].id, mixed.groups[1].outputId);
    assert.equal((await call(`outputs?shopId=8&cursor=${page.nextCursor}`)).items[0].id, outputId);
    assert.equal(await (await fetch(`${base}outputs/${mixed.groups[1].outputId}/file`, { headers })).text(), 'Units\r\n3\r\n');
    const bp = (await admin.query(`SELECT s.id AS "supplierId",t.current_version_id AS "versionId"
      FROM suppliers s JOIN supplier_templates t ON t.supplier_id=s.id WHERE s.builtin_bp`)).rows[0];
    const cells = Array<string>(63).fill('');
    const values = { A: '19', C: '5', D: 'Café, \"print\"', E: 'A3', F: 'ART-10-BP', G: 'Synthetic', H: 'Test St',
      J: 'City', K: '00123', L: 'CA', M: 'US', O: 'https://example.invalid/design', Q: 'https://example.invalid/mockup',
      AO: 'standard', AS: '201' };
    for (const [field, value] of Object.entries(values)) cells[bpLayout.positions[field as keyof typeof values] - 1] = value;
    const bpKey = await call('operation-keys', { shopId: '8' });
    const bpBody = { ...bpKey, shopId: '8', source: 'csv', connectionRevision: 1, groups: [{ ...bp, supplierRevision: 1,
      configurationRevision: 1, assignmentRevision: 1, groupId: 'bp', gridDigest: gridDigest(bpLayout.headers, [cells]),
      rows: [{ receiptId: '19', transactionId: '201', quantity: 5, cells }] },
    { ...binding, supplierId: workbookSupplier, versionId: xlsx, groupId: 'art', gridDigest: gridDigest(['Units'], [['2']]),
      rows: [{ receiptId: '19', transactionId: '203', quantity: 2, cells: ['2'] }] }] };
    assert.equal((await call('operations', bpBody, 409)).code, 'stale_preview');
    // Reconstruct the old reservation boundary. Recovery must use the exact pinned
    // request and render v1 bytes without admitting the same version for new work.
    const scope = { workspaceId: repo.workspaceId, actorId: identity.userId, shopId: '8' };
    await repo.transaction(identity, new AbortController().signal, async client => {
      const current = await loadCurrent(client, scope, 1, [xlsx]);
      current.versions.set(bp.versionId, { ...bp, name: 'BurgerPrints', code: 'BP', builtinBp: true,
        templateId: (await admin.query('SELECT template_id FROM supplier_versions WHERE id=$1', [bp.versionId])).rows[0].template_id,
        supplierRevision: 1, assignmentRevision: 1, configurationRevision: 1, templateRevision: 1, routingRevision: 1,
        definition: bpDefinition });
      const reserved = reserveOperation(scope, { ...scope, operationId: bpKey.operationId, state: 'issued' },
        bpBody, Buffer.byteLength(JSON.stringify(bpBody)), () => current);
      await persistReservation(client, reserved);
    });
    const confirmed = await call('operations', bpBody);
    assert.deepEqual(confirmed.groups.map((group: { state: string }) => group.state), ['saved', 'saved']);
    const bpOutput = confirmed.groups[0].outputId, artOutput = confirmed.groups[1].outputId;
    const workbook = await fetch(`${base}outputs/${artOutput}/file`, { headers });
    const workbookBytes = Buffer.from(await workbook.arrayBuffer());
    assert.equal(workbook.headers.get('x-content-sha256'), createHash('sha256').update(workbookBytes).digest('hex'));
    assert.match(Buffer.from(unzipSync(workbookBytes)['xl/worksheets/sheet1.xml']!).toString(), />2<\/t>/);
    const original = serializeCsv(bpRows([cells]));
    assert.deepEqual(Buffer.from(await (await fetch(`${base}outputs/${bpOutput}/file`, { headers })).arrayBuffer()), original);
    cells[44] = '202';
    const csv = serializeCsv(bpRows([cells]));
    const legacyRequest = { shopId: '8', expectedConfigurationRevision: 1, idempotencyKey: randomUUID(),
      rows: [{ receiptId: '19', transactionId: '202', values: { ...values, AS: '202' } }] };
    const { id: legacyId, csvSha256 } = await call('file-exports', legacyRequest);
    assert.equal(csvSha256, createHash('sha256').update(csv).digest('hex'));
    for (const transactionId of ['201', '202', '203']) {
      const conflict = await call('file-exports', { ...legacyRequest, idempotencyKey: randomUUID(),
        rows: [{ receiptId: '19', transactionId, values: { ...values, AS: transactionId } }] }, 409);
      assert.equal(conflict.code, 'already_exported');
    }
    const seed = await call(`versions/${bp.versionId}`);
    const chosen = [{ receiptId: '9204', transactionId: '204' }];
    const historicalId = randomUUID();
    const historical = { ...bpDefinition, columns: bpDefinition.columns.map(column => column.position === 4
      ? { ...column, map: { op: 'bpDefault' }, editable: true } : column) };
    async function blockedVersion(versionId: string, templateRevision: number) {
      const directory = await call('directory?shopId=8');
      assert.deepEqual(directory.suppliers.find((s: { builtinBp: boolean }) => s.builtinBp).templates, []);
      const { runId } = await call('runs', { shopId: '8', expectedConnectionRevision: 1, selection: chosen });
      await call(`runs/${runId}`, { expectedRevision: 1, selection: chosen, groups: [{ supplierId: bp.supplierId,
        versionId, groupId: 'bp', transactionIds: ['204'], edits: [] }] }, 200, 'PATCH');
      assert.equal((await call(`runs/${runId}/preview`, { expectedRevision: 2 }, 409)).code, 'stale_preview');
      const key = await call('operation-keys', { shopId: '8' });
      const digest = gridDigest(bpLayout.headers, [cells]);
      const binding = { supplierId: bp.supplierId, supplierRevision: 1, versionId, assignmentRevision: 1, configurationRevision: 1 };
      const group = { ...binding, groupId: 'bp', gridDigest: digest };
      const request = { ...key, shopId: '8', connectionRevision: 1 };
      assert.equal((await call('operations', { ...request, source: 'csv', groups: [{ ...group,
        rows: [{ ...chosen[0], quantity: 3, cells }] }] }, 409)).code, 'stale_preview');
      // A genuine pre-cutover preview is not a reservation.
      const line = { ...chosen[0]!, quantity: '3' };
      const preview = { shopId: '8', revision: 2, connectionRevision: 1, selection: [{ ...line, fingerprint: 'old' }],
        groups: [{ ...group, code: 'BP', templateId: seed.templateId, templateRevision, lines: [line] }] };
      await admin.query(`UPDATE supplier_runs SET document=document || $1::jsonb WHERE id=$2`,
        [{ preview, digest: runDigest(preview) }, runId]);
      assert.equal((await call('operations', { ...request, source: 'etsy', runId, expectedRevision: 2,
        groups: [{ groupId: 'bp', gridDigest: digest }] }, 409)).code, 'stale_preview');
      await call(`operations/${key.operationId}/close-unseen`, { shopId: '8' });
    }
    await blockedVersion(bp.versionId, 1);
    await admin.query(`INSERT INTO supplier_versions(workspace_id,id,supplier_id,template_id,definition,digest)
      VALUES($1,$2,$3,$4,$5,$6)`, [repo.workspaceId, historicalId, bp.supplierId, seed.templateId, historical, templateDigest(historical)]);
    await admin.query('UPDATE supplier_templates SET current_version_id=$1,revision=2 WHERE id=$2', [historicalId, seed.templateId]);
    await blockedVersion(historicalId, 2);
    assert.deepEqual((await call(`versions/${historicalId}`)).definition, historical);
    const layout = { ...definition, columns: [
      { position: 1, label: 'Order', map: { op: 'source', field: 'receiptId' } },
      { position: 2, label: 'SKU', map: { op: 'source', field: 'sku' } },
      { position: 3, label: 'Qty', map: { op: 'source', field: 'quantity' } },
      { position: 4, label: 'Note', map: { op: 'empty' } },
    ] };
    let versionId: string;
    if (access === 'execution-only') {
      // Stage publication as fixture owner; all Orders requests still use app_runtime.
      versionId = randomUUID();
      await admin.query(`INSERT INTO supplier_versions(workspace_id,id,supplier_id,template_id,definition,digest)
        VALUES($1,$2,$3,$4,$5,$6)`, [repo.workspaceId, versionId, bp.supplierId, seed.templateId, layout, templateDigest(layout)]);
      const staged = await admin.query(`UPDATE supplier_templates SET current_version_id=$1,active=true,revision=revision+1
        WHERE workspace_id=$2 AND supplier_id=$3 AND id=$4 AND current_version_id=$5 RETURNING revision`,
        [versionId, repo.workspaceId, bp.supplierId, seed.templateId, historicalId]);
      assert.deepEqual(staged.rows, [{ revision: 3 }]);
      const routed = await admin.query(`UPDATE suppliers SET routing_revision=routing_revision+1
        WHERE workspace_id=$1 AND id=$2 RETURNING routing_revision`, [repo.workspaceId, bp.supplierId]);
      assert.deepEqual(routed.rows, [{ routing_revision: 2 }]);
    } else {
      const draftPath = `templates/${seed.templateId}/draft`;
      const draftBody = { expectedRevision: 0, baseVersionId: historicalId, mappingsConfirmed: true };
      await call(draftPath, { ...draftBody, definition: historical }, 400, 'PUT');
      const draft = await call(draftPath, { ...draftBody, definition: layout }, 200, 'PUT');
      assert.deepEqual(draft.diff.columns.map((c: { kind: string }) => c.kind), ['added','added','added','added']);
      const draftUrl = `template-drafts/${draft.draftId}`;
      const sample = await fetch(`${base}${draftUrl}/test`, { headers, method: 'POST',
        body: JSON.stringify({ expectedRevision: 1, sample: 'synthetic-order' }) });
      assert.equal(sample.status, 200);
      assert.equal(await sample.text(), 'Order,SKU,Qty,Note\r\n10001,POSTER-A3-BP,2,\r\n');
      const publish = { expectedRevision: 1, expectedCurrentVersionId: historicalId, testReceipt: sample.headers.get('x-test-receipt'),
        acknowledgeDownload: true, acceptDiff: true };
      ({ versionId } = await call(`${draftUrl}/publish`, publish));
      await call(`${draftUrl}/publish`, publish, 409);
    }
    assert.deepEqual((await call(`versions/${versionId}`)).definition, layout);
    assert.deepEqual((await call(`versions/${bp.versionId}`)).definition, seed.definition);
    assert.deepEqual((await call(`versions/${historicalId}`)).definition, historical);
    const ready = (await call('directory?shopId=8')).suppliers.find((s: { builtinBp: boolean }) => s.builtinBp);
    assert.equal(ready.templates[0].id, seed.templateId);
    assert.equal(ready.templates[0].currentVersionId, versionId);
    // Existing BP settings must not supply the template SKU or add artwork.
    await call('suppliers/bp/mappings', { expectedRevision: 1, rules: [{ variants: [{ name: 'Size', value: 'M' }], sku: 'Mapped' }] }, 200, 'PUT');
    await call('suppliers/bp/artwork', { expectedRevision: 2, entries: [{ code: '01', url: 'https://example.invalid/config' }] }, 200, 'PUT');
    const editedRun = await call('runs', { shopId: '8', expectedConnectionRevision: 1, selection: chosen });
    const editedPath = `runs/${editedRun.runId}`;
    await call(editedPath, { expectedRevision: 1, selection: chosen, groups: [{ supplierId: bp.supplierId, versionId,
      groupId: 'edited', transactionIds: ['204'], edits: [] }] }, 200, 'PATCH');
    const edited = await call(`${editedPath}/preview`, { expectedRevision: 2 });
    const expected = ['9204','Shirt-Collection_01-BP','3',''];
    assert.deepEqual(edited.issues, []);
    assert.deepEqual(edited.groups[0].grid, [expected]);
    const editedKey = await call('operation-keys', { shopId: '8' });
    const editedResult = await call('operations', { ...editedKey, shopId: '8', connectionRevision: 1, source: 'etsy',
      runId: editedRun.runId, expectedRevision: edited.revision, groups: [{ groupId: 'edited', gridDigest: edited.groups[0].gridDigest }] });
    const fileKey = await call('operation-keys', { shopId: '8' });
    const labels = layout.columns.map(column => column.label);
    const fileCells = ['9204', 'FILE-BP', '3', ''];
    function bpFile(row: string[], id = versionId) {
      return { operationId: fileKey.operationId, source: 'csv', connectionRevision: 1, shopId: '8', groups: [{
        supplierId: bp.supplierId, versionId: id, supplierRevision: 1, assignmentRevision: 3, configurationRevision: 3,
        groupId: 'replacement', gridDigest: gridDigest(labels, [row]), rows: [{ receiptId: '9204', transactionId: '205', quantity: 3, cells: row }] }] };
    }
    await call('operations', bpFile(fileCells, historicalId), 409);
    for (const [index, value] of [[0,'1'],[1,'=unsafe'],[2,'7'],[3,'forged']] as const) {
      await call('operations', bpFile(fileCells.with(index,value)), 400);
    }
    const imported = bpFile(fileCells);
    const fileResult = await call('operations', imported);
    const replacements = [];
    for (const [result, rows] of [[editedResult, [{ ...chosen[0]!, quantity: 3, cells: expected }]],
      [fileResult, imported.groups[0]!.rows]] as const) {
      const id = result.groups[0].outputId;
      const bytes = Buffer.from([labels, ...rows.map(row => row.cells)].map(row => row.join(',') + '\r\n').join(''));
      assert.deepEqual(Buffer.from(await (await fetch(`${base}outputs/${id}/file`, { headers })).arrayBuffer()), bytes);
      const detail = await call(`outputs/${id}`);
      assert.deepEqual(detail.rows, rows);
      assert.deepEqual(detail.membership, rows.map(({ receiptId, transactionId, quantity }) => ({ receiptId, transactionId, quantity })));
      replacements.push({ kind: 'output' as const, id, bytes, transactions: rows.map(row => row.transactionId) });
    }
    await call('suppliers/bp/assignment', { shopId: '8', enabled: false, expectedRevision: 3 }, 200, 'PUT');
    const legacy = await call(`outputs/${legacyId}`);
    assert.equal(legacy.output.kind, 'legacy');
    assert.deepEqual(legacy.rows[0].cells, cells);
    assert.deepEqual(Buffer.from(await (await fetch(`${base}outputs/${legacyId}/file`, { headers })).arrayBuffer()), csv);
    assert.deepEqual(Buffer.from(await (await fetch(`${base}outputs/${bpOutput}/file`, { headers })).arrayBuffer()), original);
    const unseen = await call('operation-keys', { shopId: '8' });
    assert.equal((await call(`operations/${unseen.operationId}/close-unseen`, { shopId: '8' })).state, 'closed');
    await call('operations', { ...fileRequest, ...unseen }, 409);
    // Stop initiating work. Read back durable outcomes, including keys whose responses could have been lost.
    const receipts = await call('operations?shopId=8&limit=100');
    assert.deepEqual(await call(`operations/${bpKey.operationId}`), confirmed);
    await admin.query(`UPDATE memberships SET role_code='member' WHERE user_id=$1`, [identity.userId]);
    await call(`outputs/${outputId}/file`, undefined, 403);
    await call('operations', request, 403);
    return { receipts, originals: [
      ...replacements,
      { kind: 'output', id: outputId, bytes, transactions: ['101', '102', '103', '104'] },
      { kind: 'output', id: mixed.groups[1].outputId, bytes: Buffer.from('Units\r\n3\r\n'), transactions: ['105'] },
      { kind: 'output', id: bpOutput, bytes: original, transactions: ['201'] },
      { kind: 'output', id: artOutput, bytes: workbookBytes, transactions: ['203'] },
      { kind: 'legacy', id: legacyId, bytes: csv, transactions: ['202'] },
    ] as const };
  } finally { await app.close(); }
}
