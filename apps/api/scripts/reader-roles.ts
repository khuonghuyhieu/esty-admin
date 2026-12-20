import type { Client } from 'pg';
import { applicationAclQuery, exactApplicationGrants } from '../src/config/application-grants.js';

export async function verifyReaderRoles(db: Client, installed: boolean): Promise<void> {
  await verifyRoles(db, installed ? 8 : 7);
}

// Only the verified non-superuser needs SET for the new function owner.
export function verifySupplierPreflight(db: Client): Promise<string | undefined> {
  return verifyRoles(db, 7);
}

export async function verifySupplierPostflight(db: Client, checkpoint: 8 | 9 | 11 | 12): Promise<void> {
  if (checkpoint !== 8 && checkpoint !== 9 && checkpoint !== 11 && checkpoint !== 12) throw new Error('Invalid supplier ACL checkpoint.');
  await verifyRoles(db, checkpoint);
}

// Compare the complete application ACL, not a sample of queries that happen to work.
// The only permitted membership is PG17's non-inheriting, non-SET creator administration.
async function verifyRoles(db: Client, checkpoint: 7 | 8 | 9 | 11 | 12): Promise<string | undefined> {
  const installed = checkpoint !== 7;
  const refuse = (): never => { throw new Error('BP reader role contract differs.'); };
  const runtime = 'app_runtime', operator = 'app_operator';
  const state = await db.query(`SELECT 'bp_seed_' || d.oid AS seed, principal.rolsuper,
    current_user='postgres' AND session_user=current_user AND NOT principal.rolsuper AND principal.rolcreaterole
      AND EXISTS (SELECT FROM pg_roles WHERE oid=10 AND rolname='supabase_admin' AND rolsuper)
      AND current_setting('createrole_self_grant')=''
      AND principal.oid=(SELECT nspowner FROM pg_namespace WHERE nspname='app_private')
      AND principal.oid=(SELECT relowner FROM pg_class WHERE oid='public.foundation_migrations'::regclass)
      AS managed
    FROM pg_database d JOIN pg_roles principal ON principal.rolname=current_user WHERE d.datname=current_database()`);
  const { seed, managed, rolsuper } = state.rows[0];
  if (!rolsuper && !managed) refuse();
  const roles = await db.query(`SELECT rolname, rolcanlogin, rolinherit OR rolsuper OR rolcreatedb OR rolcreaterole
      OR rolreplication OR rolbypassrls OR rolvaliduntil IS NOT NULL OR rolname=current_user OR rolconnlimit=0
      OR has_database_privilege(r.oid,current_database(),'CREATE')
      OR (r.rolname<>$2 AND NOT has_database_privilege(r.oid,current_database(),'CONNECT'))
      OR EXISTS (SELECT FROM pg_database WHERE datdba=r.oid)
      -- PUBLIC may provide CONNECT and TEMP. Only the two login roles may
      -- additionally hold direct, non-delegable CONNECT on this database.
      OR EXISTS (SELECT FROM pg_database d CROSS JOIN LATERAL aclexplode(d.datacl) a
        WHERE a.grantee=r.oid AND (a.is_grantable OR a.privilege_type<>'CONNECT'
          OR r.rolname=$2 OR d.datname<>current_database()))
      OR EXISTS (SELECT FROM pg_namespace n WHERE has_schema_privilege(r.oid,n.oid,'CREATE') AND n.nspname !~ '^pg_')
      OR EXISTS (SELECT FROM pg_auth_members WHERE member=r.oid OR (roleid=r.oid AND
        (NOT $3::boolean OR member<>current_user::regrole OR grantor<>10 OR inherit_option OR set_option OR NOT admin_option)))
      OR ($3::boolean AND NOT EXISTS (SELECT FROM pg_auth_members WHERE roleid=r.oid))
      OR EXISTS (SELECT FROM pg_db_role_setting WHERE setrole=r.oid)
      OR EXISTS (SELECT FROM pg_class WHERE relowner=r.oid)
      OR EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE (p.proowner=r.oid AND p.oid<>coalesce(to_regprocedure('app_private.bootstrap_bp()')::oid,0))
          OR (p.prosecdef AND n.nspname NOT IN ('app_private','information_schema') AND n.nspname !~ '^pg_'
            AND has_schema_privilege(r.oid,n.oid,'USAGE') AND has_function_privilege(r.oid,p.oid,'EXECUTE')))
      OR EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname NOT IN ('app_private','information_schema') AND n.nspname !~ '^pg_'
          AND c.oid<>'public.foundation_migrations'::regclass AND CASE
            WHEN c.relkind='S' THEN has_sequence_privilege(r.oid,c.oid,'USAGE,SELECT,UPDATE')
            WHEN c.relkind IN ('r','p','v','m','f') AND has_schema_privilege(r.oid,n.oid,'USAGE') THEN
              has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
              OR has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
            ELSE false END)
      AS unsafe FROM pg_roles r WHERE rolname=ANY($1::text[])`, [[runtime,operator,seed],seed,managed]);
  if (roles.rowCount !== (installed ? 3 : 2) || roles.rows.some(r => r.unsafe || r.rolcanlogin !== (r.rolname !== seed))
    || roles.rows.some(r => r.rolname === seed) !== installed) refuse();

  const acl = await db.query(applicationAclQuery);
  if (!exactApplicationGrants(acl.rows, checkpoint)) refuse();
  const bootstrap = await db.query(`SELECT p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog, pg_temp']
    AND pg_get_userbyid(p.proowner)=$1 AND t.tgenabled='O' AND t.tgtype=5 AND t.tgnargs=0 AND t.tgqual IS NULL
    AND t.tgname='bootstrap_bp' AND t.tgrelid='app_private.workspaces'::regclass AS valid
    FROM pg_proc p LEFT JOIN pg_trigger t ON t.tgfoid=p.oid WHERE p.oid=to_regprocedure('app_private.bootstrap_bp()')`, [seed]);
  if (installed ? bootstrap.rowCount !== 1 || !bootstrap.rows[0].valid : bootstrap.rowCount !== 0) refuse();
  return managed ? seed : undefined;
}
