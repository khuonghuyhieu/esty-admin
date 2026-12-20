import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { runner } from 'node-pg-migrate';
import { Client, Pool } from 'pg';
import { migrationsDirectory } from '../scripts/migrations.js';
import { AppDatabase } from '../src/app-foundation/adapters/postgres.js';
import { FulfillmentRepository } from '../src/fulfillment/repository.js';
import { expectedMigrations } from '../src/generated/migrations.js';

// Never accept a URL, existing data directory or alternate port. A bind failure stops before any client connects.
export async function managementFixture(t: TestContext, connected = true,
  beforeUpgrade?: (repo: FulfillmentRepository, owner: { userId:string;sessionId:string;email:string }) => Promise<void>) {
  const env = { PATH:process.env.PATH,LC_ALL:'C' };
  const run = (command: string, args: string[]) => execFileSync(command,args,{ env,encoding:'utf8',timeout:20000 });
  assert.match(run('initdb',['--version']),/PostgreSQL\) 17\./);
  const root = realpathSync(mkdtempSync(join(tmpdir(),'supplier-management-')));
  const data = join(root,'data'), password = randomUUID(), passwordFile = join(root,'password');
  const config = { host:'127.0.0.1',port:55448,user:'postgres',database:'postgres',password,ssl:false,connectionTimeoutMillis:2000 };
  const admin = new Client(config);
  const pool = new Pool({ ...config,user:'app_runtime',max:5 });
  let started = false;
  t.after(async () => {
    try { await Promise.all([pool.end(),admin.end()]); } finally {
      if (started) run('pg_ctl',['-D',data,'-m','fast','-w','stop']);
      rmSync(root,{ recursive:true });
    }
  });
  writeFileSync(passwordFile,password,{ mode:0o600 });
  run('initdb',['-D',data,'-U','postgres','--auth=scram-sha-256',`--pwfile=${passwordFile}`,'--encoding=UTF8','--no-locale']);
  run('pg_ctl',['-D',data,'-l',join(root,'log'),'-o',"-h 127.0.0.1 -p 55448 -c unix_socket_directories=''",'-w','start']);
  started = true;
  await admin.connect();
  assert.equal((await admin.query('SHOW data_directory')).rows[0].data_directory,data);
  await admin.query(`CREATE ROLE app_runtime LOGIN NOINHERIT PASSWORD '${password}'; CREATE ROLE app_operator NOLOGIN NOINHERIT`);
  const migrate = (count: number) => runner({ dbClient:admin,dir:migrationsDirectory,direction:'up',count,
    migrationsTable:'foundation_migrations',schema:'public',verbose:false });
  // Only legacy issuance needs a schema-six pause. Other callers exercise a fresh install.
  const applied = await migrate(beforeUpgrade ? 6 : expectedMigrations.length);
  const workspace = randomUUID();
  const identity = () => ({ userId:randomUUID(),sessionId:randomUUID(),email:'example@example.invalid' });
  const owner = identity(), other = identity(), member = identity();
  await admin.query(`CREATE SCHEMA auth; CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,not_after timestamptz);
    BEGIN;
    INSERT INTO app_private.workspaces(id,bootstrap_request_id,bootstrap_fingerprint,display_name)
      VALUES('${workspace}',gen_random_uuid(),repeat('a',64),'Synthetic');
    ${[owner,other,member].map(actor => `INSERT INTO app_private.profiles(user_id,display_name) VALUES('${actor.userId}','Synthetic');
      INSERT INTO app_private.memberships(workspace_id,user_id,role_code,status)
        VALUES('${workspace}','${actor.userId}','${actor === member ? 'member' : 'owner'}','active');
      INSERT INTO auth.sessions(id,user_id) VALUES('${actor.sessionId}','${actor.userId}');`).join('\n')}
    COMMIT`);
  const connectShop = () => admin.query(`
    INSERT INTO app_private.etsy_connections(id,workspace_id,app_ref,intended_shop_id,etsy_user_id,shop_id,state)
      VALUES(gen_random_uuid(),'${workspace}','synthetic',71,1,71,'active');
    INSERT INTO app_private.bp_assignments VALUES('${workspace}',71,true,9)`);
  if (connected) await connectShop();
  const repo = new FulfillmentRepository(workspace,new AppDatabase(pool));
  if (beforeUpgrade) {
    await beforeUpgrade(repo,owner);
    applied.push(...await migrate(3), ...await migrate(2), ...await migrate(1));
  }
  assert.deepEqual(applied.map(entry => entry.name),expectedMigrations);
  await admin.query('SET search_path=app_private,public');
  // Exercise only the shipped column privileges, never a broader fixture grant.
  const access = await pool.query(`SELECT current_user AS role,
    has_column_privilege('app_private.supplier_template_drafts','definition','SELECT') AS read_draft,
    has_column_privilege('app_private.supplier_versions','definition','INSERT') AS publish,
    has_column_privilege('app_private.supplier_versions','definition','UPDATE') AS rewrite_version,
    has_column_privilege('app_private.supplier_test_receipts','digest','UPDATE') AS rewrite_receipt,
    has_column_privilege('app_private.suppliers','builtin_bp','UPDATE') AS change_builtin`);
  assert.deepEqual(access.rows,[{role:'app_runtime',read_draft:true,publish:true,
    rewrite_version:false,rewrite_receipt:false,change_builtin:false}]);
  return { admin,owner,member,other,workspace,connectShop,repo,pool };
}
