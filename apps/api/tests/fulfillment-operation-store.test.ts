import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import test from 'node:test';
import { Pool } from 'pg';
import { runner } from 'node-pg-migrate';
import { migrationsDirectory } from '../scripts/migrations.js';
import { expectedMigrations } from '../src/generated/migrations.js';
import { ordersHttp } from './fulfillment-orders-http.js';
import { AppDatabase } from '../src/app-foundation/adapters/postgres.js';
import { FulfillmentRepository } from '../src/fulfillment/repository.js';
import { OperationStore } from '../src/fulfillment/operation-store.js';
import { commitGroup, failGroup, issueOperation, reserveOperation } from '../src/fulfillment/operations.js';
import type { Definition } from '../src/fulfillment/definitions.js';
import { lockedAsset } from '../src/fulfillment/design-snapshot.js';
import { gridDigest, runDigest } from '../src/fulfillment/runs.js';
import { readOwnedEtsyFixture, strictDatabaseFixture } from './etsy-fixture.js';

const wire = (value: unknown) => Buffer.from(JSON.stringify(value));
const conflict = { code: 'revision_conflict' };

test('file asset constraints use only nonempty locked URLs and a literal locked SKU', () => {
  const definition: Definition = {language:1,format:'csv',headerRow:1,dataStart:2,dataEnd:20,excludeRows:[],omissions:[],lookups:{},
    columns:[
      {position:1,label:'Art',map:{op:'designCatalog',field:'designUrl'},editable:false},
      {position:2,label:'Mockup',map:{op:'designCatalog',field:'mockupUrl'},editable:false},
      {position:3,label:'Override',map:{op:'designCatalog',field:'designUrl'},editable:true},
      {position:4,label:'SKU',map:{op:'source',field:'sku'},editable:false},
      {position:5,label:'Art copy',map:{op:'designCatalog',field:'designUrl'},editable:false},
    ]};
  const designUrl = 'https://example.invalid/design', mockupUrl = 'https://example.invalid/mockup', code = ' 001-e\u0301 ';
  assert.deepEqual(lockedAsset(definition,[designUrl,mockupUrl,'manual',code,designUrl]),{code,designUrl,mockupUrl});
  assert.deepEqual(lockedAsset(definition,['',mockupUrl,'manual','','']),{code:'',mockupUrl});
  assert.equal(lockedAsset(definition,['','','manual',code,'']),undefined);
  assert.throws(()=>lockedAsset(definition,[designUrl,'','',code,mockupUrl]),{code:'invalid_export'});
  const editable = {...definition,columns:definition.columns.map(col=>col.position === 4 ? {...col,editable:true} : col)};
  assert.deepEqual(lockedAsset(editable,[designUrl,'','manual',code,'']),{designUrl});
  const named = {...definition,columns:definition.columns.map(col=>col.map.op === 'designCatalog'
    ? {...col,map:{op:'designCatalog',field:'extra:Back'} as const} : col)};
  assert.deepEqual(lockedAsset(named,[designUrl,'','manual',code,designUrl]),{code,extraUrls:[{name:'Back',url:designUrl}]});
  assert.throws(()=>lockedAsset(named,[designUrl,'','manual',code,mockupUrl]),{code:'invalid_export'});
});

test('catalog revision binds reserve, commit, retry and completed replay, including revision zero', () => {
  const scope = {workspaceId:randomUUID(),actorId:randomUUID(),shopId:'71'};
  const definition: Definition = {language:1,format:'csv',headerRow:1,dataStart:2,dataEnd:20,excludeRows:[],omissions:[],
    lookups:{},columns:[{position:1,label:'Art',map:{op:'designCatalog',field:'designUrl'},editable:false}]};
  const binding = {supplierId:randomUUID(),versionId:randomUUID(),supplierRevision:1,assignmentRevision:1,configurationRevision:1};
  const version = {...binding,definition,templateRevision:1,routingRevision:1};
  const current = {connectionRevision:1,catalogRevision:0,versions:new Map([[binding.versionId,version]]),retry:()=>undefined};
  const key = issueOperation(scope), groupId = 'art', cells = ['https://example.invalid/art'];
  const group = {...binding,groupId,gridDigest:gridDigest(['Art'],[cells]),rows:[{transactionId:'55',receiptId:'88',quantity:1,cells}]};
  const request = {operationId:key.operationId,shopId:scope.shopId,source:'csv',connectionRevision:1,groups:[{...group,catalogRevision:0}]};
  const changed = {...current,catalogRevision:1};
  const stale = {code:'stale_preview'};
  assert.throws(()=>reserveOperation(scope,key,{...request,groups:[group]},500,()=>current),{code:'invalid_request'});
  assert.throws(()=>reserveOperation(scope,key,request,500,()=>changed),stale);
  const pending = reserveOperation(scope,key,request,500,()=>current);
  const commit = {attemptId:pending.groups[0]!.attemptId,outputId:randomUUID(),current,request,wireBytes:500,now:0,memberships:new Set<string>()};
  assert.throws(()=>commitGroup(scope,pending,groupId,{...commit,current:changed}),stale);
  const ordinary = {...version,versionId:randomUUID(),definition:{...definition,
    columns:[{position:1,label:'Art',map:{op:'manual' as const}}]}};
  const mixedCurrent = {...changed,versions:new Map([...changed.versions,[ordinary.versionId,ordinary] as const])};
  const plain = {...group,groupId:'plain',versionId:ordinary.versionId,rows:[{...group.rows[0]!,transactionId:'56'}]};
  const mixedRequest = {...request,groups:[plain,...request.groups]};
  assert.throws(()=>reserveOperation(scope,key,{...request,groups:[{...plain,catalogRevision:1}]},500,()=>mixedCurrent),{code:'invalid_request'});
  const mixed = reserveOperation(scope,key,mixedRequest,500,()=>({...mixedCurrent,catalogRevision:0}));
  const mixedCommit = {...commit,current:mixedCurrent,request:mixedRequest,attemptId:mixed.groups[0]!.attemptId};
  const ordinaryResult = commitGroup(scope,mixed,'plain',mixedCommit);
  assert.equal(ordinaryResult.operation.groups[0]!.state,'saved');
  assert.throws(()=>commitGroup(scope,ordinaryResult.operation,groupId,{...mixedCommit,attemptId:mixed.groups[1]!.attemptId}),stale);
  const failed = failGroup(scope,pending,groupId,'stale_preview');
  const retry = issueOperation(scope), retryOf = {operationId:key.operationId,groupId};
  const updated = {...request,operationId:retry.operationId,groups:[{...group,catalogRevision:1,retryOf}]};
  const fresh = reserveOperation(scope,retry,updated,500,()=>({...changed,retry:()=>({operation:failed,hasSuccessor:false})}));
  assert.equal(fresh.groups[0]!.catalogRevision,1);
  const saved = commitGroup(scope,pending,groupId,commit);
  assert.equal(saved.bytes?.toString(),`Art\r\n${cells[0]}\r\n`);
  assert.equal(reserveOperation(scope,saved.operation,request,500,()=>changed),saved.operation);
  assert.throws(()=>reserveOperation(scope,saved.operation,{...request,groups:[{...group,catalogRevision:1}]},500,()=>changed),conflict);
  const line = {receiptId:'88',transactionId:'55',quantity:'1',fingerprint:'a'.repeat(64)};
  const runGroup = {...binding,groupId,code:'ART',templateId:randomUUID(),templateRevision:1,gridDigest:group.gridDigest,lines:[line]};
  const preview = {shopId:scope.shopId,revision:1,connectionRevision:1,selection:[line],groups:[{...runGroup,catalogRevision:0}]};
  assert.notEqual(runDigest(preview),runDigest({...preview,groups:[runGroup]}));
  const run = {runId:randomUUID(),preview,digest:runDigest(preview)};
  const etsy = {...request,source:'etsy',runId:run.runId,expectedRevision:1,groups:[{groupId,gridDigest:group.gridDigest}]};
  assert.throws(()=>reserveOperation(scope,key,etsy,500,()=>({...changed,run})),stale);
});

test('execution-only operation store on owned PostgreSQL', { skip: !process.env.BP_TEST_FIXTURE_DIRECTORY }, async t => {
  assert.equal((await readOwnedEtsyFixture()).port, 55446);
  const { database, client: admin } = await strictDatabaseFixture(t);
  const password = randomBytes(24).toString('hex');
  await admin.query(`CREATE ROLE app_runtime LOGIN PASSWORD '${password}' NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB`);
  // This historical test exercises execution-only privileges, not nine's combined writer.
  const baseline = await runner({ dbClient: admin, dir: migrationsDirectory, direction: 'up', count: 8,
    migrationsTable: 'foundation_migrations', schema: 'public', verbose: false });
  assert.deepEqual(baseline.map(entry => entry.name), expectedMigrations.slice(0, 8));
  const pool = new Pool({ ...database, user: 'app_runtime', password, max: 6 });
  const workspace = randomUUID(), owner = randomUUID(), session = randomUUID(), other = randomUUID(), otherSession = randomUUID();
  const supplierId = randomUUID(), versionId = randomUUID(), templateId = randomUUID(), batch = randomUUID();
  const identity = { userId: owner, sessionId: session, email: 'owner@example.invalid' };
  const signal = new AbortController().signal;
  const repo = new FulfillmentRepository(workspace, new AppDatabase(pool));
  const store = new OperationStore(repo, identity, '8', signal);
  const second = new OperationStore(repo, identity, '8', signal);
  const definition = { language: 1, format: 'csv', headerRow: 1, dataStart: 2, dataEnd: 21, excludeRows: [],
    omissions: [], lookups: {}, columns: [{ position: 1, label: 'Units', map: { op: 'source', field: 'quantity' } }] };
  const binding = { supplierId, versionId, supplierRevision: 1, assignmentRevision: 1, configurationRevision: 1 };
  function group(groupId: string, ...ids: string[]) {
    const rows = ids.map(transactionId => ({ transactionId, receiptId: '19', quantity: 3, cells: ['3'] }));
    return { ...binding, groupId, rows, gridDigest: gridDigest(['Units'], rows.map(row => row.cells)) };
  }
  async function request(...groups: ReturnType<typeof group>[]) {
    return { ...await store.issue(), shopId: '8', source: 'csv', connectionRevision: 1, groups };
  }
  async function receipt(id: string) {
    const result = await second.get(id);
    assert.ok(result.groups);
    return result.groups;
  }
  try {
    await admin.query(`SET search_path=app_private,public;
      CREATE SCHEMA auth; CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,not_after timestamptz);
      BEGIN;
      INSERT INTO profiles(user_id,display_name) VALUES ('${owner}','Owner'),('${other}','Other');
      INSERT INTO workspaces(id,bootstrap_request_id,bootstrap_fingerprint,display_name)
        VALUES ('${workspace}',gen_random_uuid(),repeat('a',64),'Synthetic');
      INSERT INTO memberships(workspace_id,user_id,role_code,status) VALUES
        ('${workspace}','${owner}','owner','active'),('${workspace}','${other}','owner','active');
      INSERT INTO auth.sessions(id,user_id) VALUES ('${session}','${owner}'),('${otherSession}','${other}');
      INSERT INTO etsy_connections(id,workspace_id,app_ref,intended_shop_id,etsy_user_id,shop_id,state,revision,next_version,active_version)
        VALUES(gen_random_uuid(),'${workspace}','synthetic_bp',8,7,8,'active',1,2,1);
      INSERT INTO bp_assignments VALUES ('${workspace}',8,true,1);
      INSERT INTO bp_drafts VALUES ('${workspace}',gen_random_uuid(),8,1,'{}');
      INSERT INTO bp_batches(workspace_id,id,draft_id,shop_id,actor_id,confirmation_key,draft_revision,summary,rows,csv)
        SELECT workspace_id,'${batch}',id,8,'${owner}',gen_random_uuid(),1,'{}','[]','legacy' FROM bp_drafts;
      INSERT INTO suppliers(workspace_id,id,name,code) VALUES ('${workspace}','${supplierId}','Synthetic','ART');
      INSERT INTO supplier_assignments(workspace_id,supplier_id,shop_id,enabled,revision) VALUES ('${workspace}','${supplierId}',8,true,1);
      INSERT INTO supplier_templates(workspace_id,id,supplier_id,name) VALUES ('${workspace}','${templateId}','${supplierId}','Layout');
      INSERT INTO supplier_versions(workspace_id,id,supplier_id,template_id,definition,digest)
        VALUES ('${workspace}','${versionId}','${supplierId}','${templateId}','${JSON.stringify(definition)}',repeat('a',64));
      UPDATE supplier_templates SET current_version_id='${versionId}' WHERE id='${templateId}'; COMMIT`);
    assert.equal((await pool.query('SELECT current_user')).rows[0].current_user, 'app_runtime');
    await assert.rejects(pool.query('SELECT id FROM app_private.supplier_operations'), { code: '42501' });
    await admin.query(`GRANT SELECT(workspace_id,id,name,code,active,builtin_bp,revision,configuration_revision,routing_revision) ON suppliers TO app_runtime;
      GRANT SELECT(workspace_id,supplier_id,shop_id,enabled,revision) ON supplier_assignments TO app_runtime;
      GRANT SELECT(workspace_id,id,supplier_id,active,revision,current_version_id) ON supplier_templates TO app_runtime;
      GRANT SELECT(workspace_id,id,template_id,definition) ON supplier_versions TO app_runtime;
      GRANT SELECT(workspace_id,id,actor_id,shop_id,revision,connection_revision,document),
        INSERT(workspace_id,id,actor_id,shop_id,revision,connection_revision,document),UPDATE(revision,document) ON supplier_runs TO app_runtime;
      GRANT SELECT,INSERT(workspace_id,id,actor_id,shop_id),UPDATE(state,source,request_digest,connection_revision,run_id,run_revision)
        ON supplier_operations TO app_runtime;
      GRANT SELECT(workspace_id,operation_id,group_id,ordinal,attempt_id,supplier_id,version_id,supplier_revision,assignment_revision,
        configuration_revision,template_revision,routing_revision,grid_digest,identity_digest,retry_of,state,failure_code,output_id),
        INSERT(workspace_id,operation_id,group_id,ordinal,attempt_id,supplier_id,version_id,supplier_revision,assignment_revision,
        configuration_revision,template_revision,routing_revision,grid_digest,identity_digest,retry_of),UPDATE(state,failure_code,output_id)
        ON supplier_groups TO app_runtime;
      GRANT SELECT(exported_at,supplier_name,operation_id,group_id,final_rows),
        INSERT(workspace_id,id,shop_id,operation_id,group_id,supplier_name,supplier_code,layout,final_rows,filename,content_type,bytes)
        ON supplier_outputs TO app_runtime;
      GRANT INSERT(output_id,quantity) ON bp_export_memberships TO app_runtime`);
    for (const sql of ['SELECT layout FROM app_private.supplier_outputs','DELETE FROM app_private.supplier_groups',
      'UPDATE app_private.supplier_groups SET ordinal=1','UPDATE app_private.suppliers SET active=false']) {
      await assert.rejects(pool.query(sql), { code: '42501' });
    }

    await t.test('lost key pagination, actor isolation, session and Owner revocation, close before and after reservation', async () => {
      const first = await request(group('a', '1')), last = await request(group('b', '2'));
      const page = await store.list(undefined, 1);
      assert.deepEqual(page.items, [{ operationId: last.operationId, state: 'issued' }]);
      assert.deepEqual((await store.list(page.nextCursor!, 1)).items, [{ operationId: first.operationId, state: 'issued' }]);
      const foreign = new OperationStore(repo, { ...identity, userId: other, sessionId: otherSession }, '8', signal);
      await assert.rejects(foreign.get(first.operationId), { code: 'not_found' });
      await assert.rejects(foreign.list(page.nextCursor!), { code: 'invalid_request' });
      await assert.rejects(new OperationStore(repo, identity, '9', signal).get(first.operationId), { code: 'reconnect_required' });
      await store.closeUnseen(first.operationId);
      await assert.rejects(second.reserve(wire(first)), conflict);
      await store.reserve(wire(last));
      assert.deepEqual(await second.closeUnseen(last.operationId), await store.get(last.operationId));
      await admin.query(`UPDATE memberships SET role_code='member' WHERE user_id=$1`, [owner]);
      await assert.rejects(store.reserve(wire(last)), { code: 'forbidden' });
      await admin.query(`UPDATE memberships SET role_code='owner' WHERE user_id=$1`, [owner]);
      await admin.query('DELETE FROM auth.sessions WHERE id=$1', [session]);
      await assert.rejects(store.commit(wire(last), 'b'), { code: 'unauthenticated' });
      await admin.query('INSERT INTO auth.sessions(id,user_id) VALUES($1,$2)', [session, owner]);
      await store.closeGroup(last.operationId, 'b');
      await second.commit(wire(last), 'b');
      assert.deepEqual(await receipt(last.operationId), [{ groupId: 'b', state: 'failed', code: 'closed' }]);
    });

    await t.test('malformed, oversized and interrupted reservations never consume the issued key', async () => {
      const body = await request(group('first', '31'), group('last', '32'));
      await assert.rejects(store.reserve(Buffer.alloc(512 * 1024 + 1)), { code: 'too_large' });
      await assert.rejects(store.reserve(wire({ ...body, groups: [body.groups[0], group('other', '31')] })), { code: 'invalid_request' });
      await admin.query(`CREATE FUNCTION fail_manifest() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
          IF NEW.ordinal=2 THEN RAISE EXCEPTION 'synthetic'; END IF; RETURN NEW; END $$;
        CREATE TRIGGER fail_manifest BEFORE INSERT ON supplier_groups FOR EACH ROW EXECUTE FUNCTION fail_manifest()`);
      await assert.rejects(store.reserve(wire(body)), { code: 'dependency_unavailable' });
      await admin.query('DROP TRIGGER fail_manifest ON supplier_groups');
      assert.deepEqual(await second.get(body.operationId), { operationId: body.operationId, state: 'issued' });
      assert.equal((await admin.query('SELECT 1 FROM supplier_groups WHERE operation_id=$1', [body.operationId])).rowCount, 0);
      assert.equal((await second.reserve(wire(body))).status, 202);
    });
    await t.test('independent close/reserve and close/commit races leave one durable result', async () => {
      const body = await request(group('race', '3'));
      const [closed, reserved] = await Promise.allSettled([store.closeUnseen(body.operationId), second.reserve(wire(body))]);
      assert.equal(closed.status, 'fulfilled');
      if (reserved.status === 'rejected') {
        assert.equal(reserved.reason.code, 'revision_conflict');
        assert.deepEqual(await store.get(body.operationId), { operationId: body.operationId, state: 'closed' });
      } else assert.equal((await receipt(body.operationId))[0]!.state, 'pending');
      const next = await request(group('race', '4'));
      await store.reserve(wire(next));
      const [commit, close] = await Promise.all([store.commit(wire(next), 'race'), second.closeGroup(next.operationId, 'race')]);
      assert.deepEqual(commit.body, close);
      assert.deepEqual(await store.get(next.operationId), close);
      assert.equal(commit.status, 200);
    });

    await t.test('concurrent duplicate delivery, stale sibling, lost response, ordered replay and one successor', async () => {
      const a = group('a', '9007199254740992'), b = group('b', '9007199254740993');
      const body = await request(a, b);
      await Promise.all([store.reserve(wire(body)), second.reserve(wire(body))]);
      await assert.rejects(store.reserve(wire({ ...body, groups: [b, a] })), conflict);
      await Promise.all([store.commit(wire(body), 'a'), second.commit(wire(body), 'a')]);
      const updated = await admin.query('UPDATE suppliers SET routing_revision=2 WHERE workspace_id=$1 AND id=$2',
        [workspace, supplierId]);
      assert.equal(updated.rowCount, 1);
      await second.commit(wire(body), 'b');
      const replay = await store.reserve(wire(body));
      assert.equal(replay.status, 200);
      const groups = await receipt(body.operationId);
      assert.deepEqual(replay.body.groups, groups);
      assert.equal(groups[0]!.state, 'saved');
      assert.deepEqual(groups[1], { groupId: 'b', state: 'failed', code: 'stale_preview' });
      assert.deepEqual(await store.closeGroup(body.operationId, 'a'), replay.body);
      const outputs = await admin.query('SELECT * FROM supplier_outputs WHERE operation_id=$1', [body.operationId]);
      assert.equal(outputs.rowCount, 1);
      const output = outputs.rows[0];
      assert.deepEqual(output.bytes, Buffer.from('Units\r\n3\r\n'));
      assert.deepEqual(output.sha256, createHash('sha256').update(output.bytes).digest());
      assert.deepEqual(output.final_rows, a.rows);
      assert.deepEqual(output.layout, { format: 'csv', headers: ['Units'] });
      await assert.rejects(admin.query(`UPDATE supplier_outputs SET filename='changed' WHERE id=$1`, [output.id]), { code: '23514' });
      const retry = { ...b, retryOf: { operationId: body.operationId, groupId: 'b' } };
      const x = await request(retry), y = await request(retry);
      const attempts = await Promise.allSettled([store.reserve(wire(x)), second.reserve(wire(y))]);
      assert.equal(attempts.filter(item => item.status === 'fulfilled').length, 1);
      const loser = attempts.find(item => item.status === 'rejected');
      assert.equal(loser?.reason.code, 'revision_conflict');
      await store.commit(wire(attempts[0]!.status === 'fulfilled' ? x : y), 'b');
      assert.deepEqual((await admin.query(`SELECT transaction_id,quantity FROM bp_export_memberships WHERE transaction_id>=9007199254740992 ORDER BY transaction_id`)).rows,
        [{ transaction_id: '9007199254740992', quantity: 3 }, { transaction_id: '9007199254740993', quantity: 3 }]);
    });

    await t.test('legacy unique winner rolls back the original and every sibling claim before failure', async () => {
      const body = await request(group('mix', '50', '51'));
      await store.reserve(wire(body));
      await admin.query('BEGIN');
      await admin.query(`INSERT INTO bp_export_memberships(workspace_id,shop_id,transaction_id,receipt_id,batch_id) VALUES($1,8,51,19,$2)`, [workspace, batch]);
      const pending = Promise.allSettled([store.commit(wire(body), 'mix')]);
      // Wait for the dynamic INSERT to reach the uncommitted legacy index entry.
      try {
        await admin.query(`DO $$ DECLARE deadline timestamptz := clock_timestamp()+interval '400 milliseconds'; BEGIN
          WHILE NOT EXISTS (SELECT FROM pg_stat_activity WHERE pg_backend_pid()=ANY(pg_blocking_pids(pid))) LOOP
            IF clock_timestamp()>deadline THEN RAISE EXCEPTION 'missing claim race'; END IF;
            PERFORM pg_stat_clear_snapshot(); PERFORM pg_sleep(0.005);
          END LOOP; END $$`);
        await admin.query('COMMIT');
      } catch (error) {
        await admin.query('ROLLBACK');
        await pending;
        throw error;
      }
      assert.equal((await pending)[0].status, 'fulfilled');
      assert.deepEqual(await receipt(body.operationId), [{ groupId: 'mix', state: 'failed', code: 'already_exported' }]);
      assert.equal((await admin.query('SELECT id FROM supplier_outputs WHERE operation_id=$1', [body.operationId])).rowCount, 0);
      assert.deepEqual((await admin.query('SELECT transaction_id,batch_id FROM bp_export_memberships WHERE transaction_id IN (50,51)')).rows,
        [{ transaction_id: '51', batch_id: batch }]);
    });

    await t.test('unexpected SQL failure after membership leaves pending, no output; concurrent new writers claim once', async () => {
      const x = await request(group('x', '60')), y = await request(group('y', '60'));
      await Promise.all([store.reserve(wire(x)), second.reserve(wire(y))]);
      await admin.query(`CREATE FUNCTION fail_settle() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic'; END $$;
        CREATE TRIGGER fail_settle BEFORE UPDATE ON supplier_groups FOR EACH ROW EXECUTE FUNCTION fail_settle()`);
      await assert.rejects(store.commit(wire(x), 'x'), { code: 'dependency_unavailable' });
      await admin.query('DROP TRIGGER fail_settle ON supplier_groups');
      assert.equal((await receipt(x.operationId))[0]!.state, 'pending');
      assert.equal((await admin.query('SELECT id FROM supplier_outputs WHERE operation_id=$1', [x.operationId])).rowCount, 0);
      assert.equal((await admin.query('SELECT transaction_id FROM bp_export_memberships WHERE transaction_id=60')).rowCount, 0);
      await Promise.all([store.commit(wire(x), 'x'), second.commit(wire(y), 'y')]);
      assert.deepEqual([(await receipt(x.operationId))[0]!.state, (await receipt(y.operationId))[0]!.state].sort(), ['failed', 'saved']);
    });

    await t.test('locked Etsy run uses original quantities and server refresh; changed revision fails separately', async () => {
      const line = { transactionId: '80', receiptId: '19', quantity: '3', fingerprint: 'synthetic' };
      const runId = randomUUID(), grid = gridDigest(['Units'], [['3']]);
      const preview = { shopId: '8', revision: 1, connectionRevision: 1, selection: [line], groups: [
        { ...binding, templateId, templateRevision: 1, code: 'ART', lines: [line], groupId: 'etsy', gridDigest: grid }] };
      const digest = runDigest(preview);
      await admin.query(`INSERT INTO supplier_runs VALUES ($1,$2,8,$3,1,1,$4)`, [workspace, runId, owner, { preview, digest }]);
      const body = { ...await store.issue(), shopId: '8', source: 'etsy', connectionRevision: 1, runId, expectedRevision: 1,
        groups: [{ groupId: 'etsy', gridDigest: grid }] };
      const stale = { ...body, ...await store.issue() };
      await store.reserve(wire(body)); await store.reserve(wire(stale));
      const proof = { refresh: { digest, revision: 1, startedAt: Date.now(), checked: 1 }, rows: [{ transactionId: '80', cells: ['3'] }] };
      assert.equal((await store.commit(wire(body), 'etsy')).status, 202);
      assert.equal((await store.commit(wire(body), 'etsy', { ...proof, refresh: { ...proof.refresh, checked: 0 } })).status, 202);
      await store.commit(wire(body), 'etsy', proof);
      assert.equal((await receipt(body.operationId))[0]!.state, 'saved');
      await admin.query('UPDATE supplier_runs SET revision=2');
      await store.commit(wire(stale), 'etsy', proof);
      assert.deepEqual(await receipt(stale.operationId), [{ groupId: 'etsy', state: 'failed', code: 'stale_preview' }]);
    });
    await t.test('Orders Nest HTTP: authorizations, continuations, recovery and immutable originals', async () => {
      // Orders reads template names and version bindings, never management drafts or receipts.
      await admin.query(`GRANT SELECT(name) ON supplier_templates TO app_runtime;
        GRANT SELECT(supplier_id,digest) ON supplier_versions TO app_runtime`);
      const writers = await pool.query(`SELECT relname FROM pg_class
        WHERE relnamespace='app_private'::regnamespace
          AND relname IN ('suppliers','supplier_assignments','supplier_templates','supplier_versions',
            'supplier_template_drafts','supplier_test_receipts')
          AND (has_any_column_privilege(oid,'INSERT, UPDATE') OR has_table_privilege(oid,'DELETE'))`);
      assert.deepEqual(writers.rows, []);
      await ordersHttp(admin, repo, identity, binding, definition, 'execution-only');
    });
  } finally { await pool.end(); }
});
