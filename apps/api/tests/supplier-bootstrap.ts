import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { runner } from 'node-pg-migrate';
import { Client } from 'pg';
import { migrate, migrationsDirectory, migrationStatus, runMigrations } from '../scripts/migrations.js';
import { bpLayout } from '../src/fulfillment/layout.js';
import { expectedMigrations } from '../src/generated/migrations.js';
import { strictDatabaseFixture } from './etsy-fixture.js';

const seven = expectedMigrations.slice(0,7);
async function atSeven(t: TestContext, existing?: string) {
  const fixture = await strictDatabaseFixture(t);
  assert.equal(fixture.owned.port,55442);
  const apply = (count: number) => runner({ dbClient:fixture.client, dir:migrationsDirectory, direction:'up', count,
    migrationsTable:'foundation_migrations', schema:'public', verbose:false });
  if (existing) {
    await apply(6);
    await bootstrap(fixture.client,existing);
    await apply(1);
  } else await apply(7);
  await fixture.client.query('SET search_path=app_private,public');
  return fixture;
}

function bootstrap(client: Client, workspace: string, commit = true) {
  const user = randomUUID();
  return client.query(`BEGIN; SET LOCAL ROLE app_operator;
    INSERT INTO app_private.profiles(user_id,display_name) VALUES ('${user}','Owner');
    INSERT INTO app_private.workspaces(id,bootstrap_request_id,bootstrap_fingerprint,display_name)
      VALUES ('${workspace}',gen_random_uuid(),repeat('a',64),'Synthetic');
    INSERT INTO app_private.memberships(workspace_id,user_id,role_code,status) VALUES ('${workspace}','${user}','owner','active');
    ${commit ? 'COMMIT' : 'RESET ROLE'}`);
}

async function seed(client: Client, workspace: string) {
  const result = await client.query(`SELECT s.id,t.id AS template,v.id AS version,v.definition,
    v.digest=encode(sha256(convert_to(v.definition::text,'UTF8')),'hex') AS valid
    FROM suppliers s JOIN supplier_templates t ON (t.workspace_id,t.supplier_id)=(s.workspace_id,s.id)
    JOIN supplier_versions v ON (v.workspace_id,v.template_id,v.id)=(t.workspace_id,t.id,t.current_version_id)
    WHERE s.workspace_id=$1 AND s.builtin_bp AND s.name='BurgerPrints' AND s.code='BP' AND t.name='BurgerPrints v1'`,[workspace]);
  assert.equal(result.rowCount,1);
  const row = result.rows[0];
  assert.equal(row.valid,true);
  assert.deepEqual(row.definition,{ language:1,format:'csv',renderer:'bp-v1',headers:bpLayout.headers,
    positions:[1,3,4,5,6,7,8,10,11,12,13,15,17,41,45] });
  return row;
}

export async function supplierBootstrap(t: TestContext, directory: string) {
  await t.test('an intact pre-seven workspace retains the exact seven seed through eight',async child => {
    const id = randomUUID();
    const { client,database } = await atSeven(child,id);
    const original = await seed(client,id);
    const report = await runMigrations(database,{directory,expectedBefore:seven});
    assert.equal(report.database_outcome,'committed');
    assert.deepEqual(report.after,expectedMigrations.slice(0,8));
    assert.deepEqual(await seed(client,id),original);
  });
  for (const insertFirst of [true,false]) {
    await t.test(`workspace insert races eight: ${insertFirst ? 'backfill' : 'trigger'} wins`,async child => {
      const { client,database } = await atSeven(child);
      const id = randomUUID();
      const peer = new Client(database);
      await peer.connect();
      // Observe the actual lock queue, not elapsed time. The controller holds the
      // first transaction open until the competing statement is demonstrably blocked.
      const blocked = async (relation: string, mode: string) => {
        const deadline = performance.now()+3000;
        do {
          const waiters = await client.query(`SELECT pid FROM pg_locks WHERE database=(SELECT oid FROM pg_database WHERE datname=current_database())
            AND relation=$1::regclass AND mode=$2 AND NOT granted`,[relation,mode]);
          if (waiters.rowCount===1) return;
        } while (performance.now()<deadline);
        assert.fail(`Missing ${mode} waiter on ${relation}`);
      };
      try {
        if (insertFirst) await bootstrap(client,id,false);
        else await client.query('BEGIN; LOCK TABLE suppliers IN SHARE MODE');
        const migration = runMigrations(database,{directory,expectedBefore:seven});
        let insertion;
        try {
          await blocked(insertFirst ? 'workspaces' : 'suppliers','ShareRowExclusiveLock');
          if (!insertFirst) {
            insertion = bootstrap(peer,id);
            await blocked('workspaces','RowExclusiveLock');
          }
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          await Promise.allSettled([migration,insertion]);
          throw error;
        }
        const [report] = await Promise.all([migration,insertion]);
        assert.equal(report.database_outcome,'committed');
        await seed(client,id);
        assert.deepEqual((await client.query(`SELECT (SELECT count(*)::int FROM suppliers) AS suppliers,
          (SELECT count(*)::int FROM supplier_templates) AS templates,
          (SELECT count(*)::int FROM supplier_versions) AS versions`)).rows,[{suppliers:1,templates:1,versions:1}]);
      } finally { await peer.end(); }
    });
  }
  await t.test('repair the post-seven gap once',async child => {
    const { client,database } = await atSeven(child);
    const id = randomUUID();
    await bootstrap(client,id);
    assert.equal((await client.query('SELECT * FROM suppliers')).rowCount,0);
    const report = await runMigrations(database,{directory,expectedBefore:seven});
    assert.equal(report.database_outcome,'committed');
    const before = await seed(client,id);
    assert.equal(await migrate(database,directory),0);
    assert.deepEqual(await seed(client,id),before);
  });
  await t.test('future operator bootstrap is atomic, singleton and cannot delegate trigger authority',async child => {
    const { client,database } = await atSeven(child);
    assert.equal(await migrate(database,directory),1);
    const owner = (await client.query(`SELECT r.rolname FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
      WHERE p.oid='app_private.bootstrap_bp()'::regprocedure AND p.prosecdef AND NOT r.rolcanlogin
      AND NOT r.rolsuper AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolbypassrls
      AND NOT has_schema_privilege(r.oid,'app_private','CREATE')`)).rows[0];
    assert.ok(owner);
    for (const role of ['app_operator','app_runtime']) {
      assert.deepEqual((await client.query(`SELECT has_function_privilege($1,'app_private.bootstrap_bp()','EXECUTE') AS execute,
        pg_has_role($1,$2,'MEMBER') AS member,has_table_privilege($1,'app_private.workspaces','TRIGGER') AS attach`,
        [role,owner.rolname])).rows,[{execute:false,member:false,attach:false}]);
    }
    await client.query(`BEGIN; SET LOCAL ROLE app_operator;
      INSERT INTO workspaces(id,bootstrap_request_id,bootstrap_fingerprint,display_name)
        VALUES(gen_random_uuid(),gen_random_uuid(),repeat('b',64),'Aborted'); ROLLBACK`);
    assert.equal((await client.query('SELECT * FROM suppliers')).rowCount,0);
    const peer = new Client(database);
    await peer.connect();
    try {
      const ids = [randomUUID(),randomUUID()];
      const outcomes = await Promise.allSettled([bootstrap(client,ids[0]!),bootstrap(peer,ids[1]!)]);
      await client.query('ROLLBACK');
      assert.deepEqual(outcomes.map(o => o.status==='fulfilled' ? 'ok' : o.reason.code).sort(),['23505','ok']);
      await seed(client,ids[outcomes.findIndex(o => o.status==='fulfilled')]!);
      assert.equal((await client.query('SELECT * FROM supplier_versions')).rowCount,1);
    } finally { await peer.end(); }
  });
  await t.test('preserve renamed BP and newer publication on an intact chain',async child => {
    const id = randomUUID();
    const { client,database } = await atSeven(child,id);
    await seed(client,id);
    await client.query(`UPDATE suppliers SET code='NEWBP',revision=8,active=false;
      WITH newer AS (INSERT INTO supplier_versions(workspace_id,supplier_id,template_id,definition,digest)
        SELECT workspace_id,supplier_id,id,'{}',encode(sha256(convert_to('{}','UTF8')),'hex') FROM supplier_templates RETURNING id)
      UPDATE supplier_templates SET current_version_id=(SELECT id FROM newer),revision=3`);
    const snapshot = `SELECT to_jsonb(s) AS supplier,to_jsonb(t) AS template,to_jsonb(v) AS version
      FROM suppliers s CROSS JOIN supplier_templates t CROSS JOIN supplier_versions v ORDER BY v.id`;
    const before = await client.query(snapshot);
    assert.equal(await migrate(database,directory),1);
    assert.deepEqual((await client.query(snapshot)).rows,before.rows);
  });
  for (const fault of ['occupied','partial','digest','ambiguous'] as const) {
    await t.test(`${fault} aborts migration without ACL or history drift`,async child => {
      const id = randomUUID();
      const { client,database } = await atSeven(child,id);
      await client.query("UPDATE suppliers SET name='Taken'");
      if (fault==='occupied') await client.query('UPDATE suppliers SET builtin_bp=false');
      if (fault==='partial') await client.query('UPDATE supplier_templates SET current_version_id=NULL');
      if (fault==='digest') await client.query(`ALTER TABLE supplier_versions DISABLE TRIGGER supplier_guard;
        UPDATE supplier_versions SET digest=repeat('a',64); ALTER TABLE supplier_versions ENABLE TRIGGER supplier_guard`);
      if (fault==='ambiguous') await client.query(`INSERT INTO supplier_versions(workspace_id,supplier_id,template_id,definition,digest)
        SELECT workspace_id,supplier_id,template_id,definition,digest FROM supplier_versions`);
      const report = await runMigrations(database,{directory,expectedBefore:seven});
      assert.equal(report.database_outcome,'rolled_back');
      assert.deepEqual((await migrationStatus(database,directory)).applied,seven);
      assert.deepEqual((await client.query(`SELECT name,to_regprocedure('app_private.bootstrap_bp()') AS trigger_fn,
        has_column_privilege('app_runtime','supplier_outputs','bytes','SELECT') AS reader FROM suppliers`)).rows,
        [{name:'Taken',trigger_fn:null,reader:false}]);
    });
  }
}
