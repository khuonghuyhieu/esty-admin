import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { managementFixture } from './management-fixture.js';

test('catalog target starts empty, reserves disabled keys and exact codes, and limits runtime mutations', async t => {
  const { admin, pool, workspace } = await managementFixture(t);
  const mutable = {
    product_types: ['key', 'comparison_key', 'enabled', 'revision'],
    product_type_state: ['revision'],
    design_catalogs: ['name', 'archived', 'revision'],
    designs: ['code', 'name', 'design_url', 'mockup_url', 'extra_urls', 'archived', 'revision'],
    design_catalog_state: ['revision'],
  };
  for (const [table, updates] of Object.entries(mutable)) {
    const relation = `app_private.${table}`;
    assert.equal((await pool.query(`SELECT * FROM ${relation}`)).rowCount, 0);
    const rights = await pool.query(`SELECT attname,
      has_column_privilege(attrelid,attnum,'SELECT') AS readable,
      has_column_privilege(attrelid,attnum,'INSERT') AS writable,
      has_column_privilege(attrelid,attnum,'UPDATE') AS editable,
      has_column_privilege('app_operator',attrelid,attnum,'SELECT,INSERT,UPDATE,REFERENCES') AS operator_access
      FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped`, [relation]);
    assert.deepEqual(rights.rows.filter(row => row.editable).map(row => row.attname).sort(), updates.sort());
    assert.ok(rights.rows.every(row => row.readable && row.writable && !row.operator_access), table);
    await assert.rejects(pool.query(`DELETE FROM ${relation}`), { code: '42501' });
  }
  await assert.rejects(pool.query('UPDATE app_private.supplier_groups SET catalog_revision=0'), { code: '42501' });
  const product = await pool.query(`INSERT INTO app_private.product_types(workspace_id,id,key,comparison_key,enabled)
    VALUES ($1,gen_random_uuid(),'Á','á',false) RETURNING revision`, [workspace]);
  assert.deepEqual(product.rows, [{ revision: 1 }]);
  await assert.rejects(pool.query(`INSERT INTO app_private.product_types(workspace_id,id,key,comparison_key,enabled)
    VALUES ($1,gen_random_uuid(),'á','á',true)`, [workspace]), { code: '23505' });
  const first = randomUUID(), second = randomUUID();
  await pool.query(`INSERT INTO app_private.design_catalogs(workspace_id,id,name,archived)
    VALUES ($1,$2,'First',true),($1,$3,'Second',false)`, [workspace, first, second]);
  const insert = `INSERT INTO app_private.designs(workspace_id,id,catalog_id,code,design_url,archived)
    VALUES ($1,gen_random_uuid(),$2,$3,$4,$5) RETURNING code,app_private.design_code_digest(code) AS digest`;
  const url = 'https://example.invalid/art.png';
  const long = '𐐀'.repeat(2048);
  for (const code of ['é', 'e\u0301', 'É', ' é ', long]) {
    const saved = await pool.query(insert, [workspace, first, code, url, true]);
    assert.deepEqual(saved.rows, [{ code, digest: createHash('sha256').update(code).digest() }]);
    await assert.rejects(pool.query(insert, [workspace, second, code, url, false]), { code: '23505' });
  }
  for (const [code, link] of [['', url], [long + 'x', url], ['bad', 'https://user:pass@example.invalid/file'], ['bad', 'http://example.invalid']]) {
    await assert.rejects(pool.query(insert, [workspace, second, code, link, false]), { code: '23514' });
  }
  const extras = Array.from({ length: 50 }, (_, index) => ({ name: `Link ${index}`, url }));
  const update = 'UPDATE app_private.designs SET extra_urls=$1 WHERE workspace_id=$2 RETURNING extra_urls';
  assert.deepEqual((await pool.query('SELECT DISTINCT extra_urls FROM app_private.designs')).rows, [{ extra_urls: [] }]);
  assert.deepEqual((await pool.query(update, [JSON.stringify(extras), workspace])).rows[0].extra_urls, extras);
  await assert.rejects(pool.query(update, [JSON.stringify([...extras, { name: 'Overflow', url }]), workspace]), { code: '23514' });
  await assert.rejects(pool.query(update, [null, workspace]), { code: '23502' });
  await assert.rejects(pool.query(insert, [randomUUID(), first, 'foreign', url, false]), { code: '23503' });
  await assert.rejects(admin.query('DELETE FROM design_catalogs WHERE id=$1', [first]), { code: '23503' });
});
