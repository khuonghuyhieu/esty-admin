import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request, type IncomingMessage, type Server } from 'node:http';
import type { Socket } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { duplexPair } from 'node:stream';
import { test, type TestContext } from 'node:test';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { PoolClient } from 'pg';
import { AuthVerifier } from '../src/app-foundation/adapters/auth-verifier.js';
import type { AppDatabase } from '../src/app-foundation/adapters/postgres.js';
import { AppAuthGuard } from '../src/app-foundation/transport/auth-guard.js';
import { AppErrorFilter } from '../src/app-foundation/transport/error-filter.js';
import { ProductTypesController, ProductTypesService } from '../src/fulfillment/product-types.js';
import { FulfillmentRepository } from '../src/fulfillment/repository.js';

// Exercise the service SQL locally. SQLite serializes this fixture; PG grants and
// row-lock behavior are separate integrated checks against the migration target.
function database(t: TestContext) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`ATTACH ':memory:' AS app_private;
    CREATE TABLE app_private.product_types (workspace_id TEXT, id TEXT, key TEXT, comparison_key TEXT,
      enabled INTEGER, revision INTEGER DEFAULT 1, PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,comparison_key));
    CREATE TABLE app_private.product_type_state (workspace_id TEXT PRIMARY KEY, revision INTEGER);`);
  const client = {
    query(sql: string, values: (string | boolean | number)[]) {
      if (sql.includes('app_private.workspaces')) return { rowCount: 1 };
      if (sql.includes('has_current_session')) return { rows: [{ active: values[0] !== 'expired' }] };
      if (sql.includes('app_private.memberships')) return { rows: values[1] === 'other' ? [] : [{ role_code: values[1], status: 'active' }] };
      const params = Object.fromEntries(values.map((v, i) => [`$${i + 1}`, typeof v === 'boolean' ? Number(v) : v]));
      try {
        const rows = db.prepare(sql).all(params);
        for (const row of rows) {
          for (const key of ['enabled', 'configured']) if (key in row) Object.assign(row, { [key]: !!row[key] });
        }
        return { rows, rowCount: rows.length };
      } catch (error) {
        if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) throw Object.assign(error, { code: '23505' });
        throw error;
      }
    },
  };
  let tail = Promise.resolve();
  return {
    transaction<T>(_signal: AbortSignal, work: (client: PoolClient) => Promise<T>) {
      const result = tail.then(async () => {
        db.exec('BEGIN');
        try {
          const value = await work(client as unknown as PoolClient);
          db.exec('COMMIT');
          return value;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      });
      tail = result.then(() => {}, () => {});
      return result;
    },
  } as AppDatabase;
}

async function fixture(t: TestContext, db = database(t)) {
  const repo = new FulfillmentRepository(randomUUID(), db);
  @Module({
    controllers: [ProductTypesController],
    providers: [ProductTypesService, AppAuthGuard, { provide: FulfillmentRepository, useValue: repo },
      { provide: AuthVerifier, useValue: { verify: (token: string) => ({ userId: token, sessionId: token }) } }],
  })
  class TestModule {}
  const app = await NestFactory.create(TestModule, { logger: false, abortOnError: false });
  app.useGlobalFilters(new AppErrorFilter());
  await app.init();
  t.after(() => app.close());
  const server: Server = app.getHttpServer();
  return async (suffix = '', body?: unknown, actor = 'owner') => {
    const [client, peer] = duplexPair();
    server.emit('connection', peer);
    try {
      const req = request({ path: `/v1/app/fulfillment/product-types${suffix}`, method: body === undefined ? 'GET' : 'PUT',
        createConnection: () => client as Socket,
        headers: { connection: 'close', 'content-type': 'application/json', ...(actor ? { 'x-app-access-token': actor } : {}) },
      });
      const response = once(req, 'response');
      req.end(JSON.stringify(body));
      const [res] = await response as [IncomingMessage];
      assert.equal(res.headers['cache-control'], 'private, no-store');
      let text = '';
      for await (const chunk of res.setEncoding('utf8')) text += chunk;
      const data: Record<string, unknown> = JSON.parse(text);
      if (res.statusCode !== 200) assert.deepEqual(Object.keys(data).sort(), ['code', 'requestId']);
      return { status: res.statusCode!, data };
    } finally { client.destroy(); peer.destroy(); }
  };
}

const create = (key: string, enabled = true) => ({ expectedRevision: 0, key, enabled });

test('empty, disabled and re-enabled policies distinguish configured state and preserve display spelling', async t => {
  const api = await fixture(t), id = randomUUID();
  assert.deepEqual(await api('/policy'), { status: 200, data: { configured: false, items: [], revision: 0, nextCursor: null } });
  const saved = { id, key: 'Cafe\u0301', enabled: false, revision: 1 };
  assert.deepEqual(await api(`/${id}`, create(' Cafe\u0301 ', false)), { status: 200, data: saved });
  assert.deepEqual((await api()).data, { items: [saved], revision: 1, nextCursor: null });
  assert.deepEqual((await api('/policy')).data, { configured: true, items: [], revision: 1, nextCursor: null });
  assert.equal((await api(`/${randomUUID()}`, create('CAFÉ'))).data.code, 'revision_conflict');
  assert.equal((await api(`/${id}`, { ...create(saved.key), expectedRevision: 1 })).data.revision, 2);
  assert.deepEqual((await api('/policy')).data, { configured: true, items: ['café'], revision: 2, nextCursor: null });
});

test('UUID paging binds enabled policy and records to one workspace and snapshot', async t => {
  const db = database(t), api = await fixture(t, db), other = await fixture(t, db);
  const ids = [randomUUID(), randomUUID(), randomUUID()].sort();
  for (const i of [2, 1, 0]) assert.equal((await api(`/${ids[i]}`, create(`Key${i}`, i !== 1))).status, 200);
  const first = (await api('/policy?limit=1')).data;
  assert.deepEqual(first.items, ['key0']);
  assert.equal(first.configured, true);
  const query = `?cursor=${first.nextCursor}`;
  assert.deepEqual((await api(`/policy${query}`)).data, { items: ['key2'], revision: 3, nextCursor: null, configured: true });
  assert.equal((await api(query)).status, 400);
  assert.equal((await other(`/policy${query}`)).status, 400);
  assert.equal((await other('/policy')).data.configured, false);
  const page = (await api('?limit=2')).data;
  assert.deepEqual(page.items, ids.slice(0, 2).map((id, i) => ({ id, key: `Key${i}`, enabled: i === 0, revision: 1 })));
  assert.deepEqual((await api(`?cursor=${page.nextCursor}`)).data.items, [{ id: ids[2], key: 'Key2', enabled: true, revision: 1 }]);
  await api(`/${ids[1]}`, { ...create('Mug'), expectedRevision: 1 });
  for (const path of [`/policy${query}`, `?cursor=${page.nextCursor}`]) assert.equal((await api(path)).data.code, 'revision_conflict');
});

test('competing creates and edits have one winner each and no extra revision', async t => {
  const api = await fixture(t), path = `/${randomUUID()}`;
  for (const expectedRevision of [0, 1]) {
    const results = await Promise.all(['Mug', 'Handbag'].map(key => api(path, { key, enabled: true, expectedRevision })));
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    assert.equal(results.find(r => r.status === 409)!.data.code, 'revision_conflict');
    assert.deepEqual((await api()).data, { revision: expectedRevision + 1, items: [results.find(r => r.status === 200)!.data], nextCursor: null });
  }
});

test('Owner scope, session and strict payload validation fail closed', async t => {
  const api = await fixture(t), path = `/${randomUUID()}`;
  for (const actor of ['', 'expired', 'member', 'other']) {
    const status = !actor || actor === 'expired' ? 401 : 403;
    for (const route of ['', '/policy', path]) assert.equal((await api(route, route === path ? create('Mug') : undefined, actor)).status, status);
  }
  for (const key of ['', ' ', 'A-B', 'A\n', '\u0085', '\ud800', '界'.repeat(101)]) assert.equal((await api(path, create(key))).status, 400);
  for (const body of [{ ...create('Mug'), workspaceId: randomUUID() }, { ...create('Mug'), enabled: 1 }, { ...create('Mug'), expectedRevision: -1 }]) {
    assert.equal((await api(path, body)).status, 400);
  }
  for (const suffix of ['?cursor=x', '?limit=101', '?limit=0', '?workspaceId=x', '/policy?limit=1&limit=2']) assert.equal((await api(suffix)).status, 400);
  assert.equal((await api('/policy', create('Mug'))).status, 400);
  assert.equal((await api(path, { ...create('Mug'), expectedRevision: 1 })).status, 404);
  assert.equal((await api('/policy')).data.revision, 0);
  assert.equal((await api(path, create('界'.repeat(100)))).status, 200);
});
