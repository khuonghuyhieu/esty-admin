import type { Client } from 'pg';

export async function verifyReaderRoles(db: Client, installed: boolean): Promise<void> {
  await verifyRoles(db, installed ? 8 : 7);
}

// Only the verified non-superuser needs SET for the new function owner.
export function verifySupplierPreflight(db: Client): Promise<string | undefined> {
  return verifyRoles(db, 7);
}

export async function verifySupplierPostflight(db: Client, checkpoint: 8 | 9): Promise<void> {
  if (checkpoint !== 8 && checkpoint !== 9) throw new Error('Invalid supplier ACL checkpoint.');
  await verifyRoles(db, checkpoint);
}

// Compare the complete application ACL, not a sample of queries that happen to work.
// The only permitted membership is PG17's non-inheriting, non-SET creator administration.
async function verifyRoles(db: Client, checkpoint: 7 | 8 | 9): Promise<string | undefined> {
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

  const expected = new Set<string>();
  function grant(role: string, objects: string, privileges: string, columns = '') {
    for (const object of objects.split(' ')) for (const privilege of privileges.split(' ')) {
      for (const column of columns.split(' ')) expected.add(JSON.stringify([role,object,privilege,column]));
    }
  }
  for (const role of [runtime,operator]) {
    grant(role,'app_private','USAGE');
    grant(role,'profiles memberships audit_events','SELECT INSERT');
    grant(role,'workspaces invitations account_provisioning','SELECT');
    grant(role,'lock_membership_workspace() require_active_owner()','EXECUTE');
  }
  grant(operator,'workspaces','INSERT');
  grant(operator,'workspaces','UPDATE','display_name');
  grant(operator,'invitations','UPDATE','delivery_state revision');
  grant(runtime,'public.foundation_migrations','SELECT');
  grant(runtime,'has_current_session(uuid,uuid)','EXECUTE');
  grant(runtime,'invitations account_provisioning','INSERT');
  grant(runtime,'profiles workspaces','UPDATE','display_name revision updated_at');
  grant(runtime,'memberships','UPDATE','role_code status revision updated_at disabled_at');
  grant(runtime,'invitations','UPDATE','status delivery_state revision accepted_at accepted_by_user_id revoked_at superseded_by_id');
  grant(runtime,'account_provisioning','UPDATE','auth_user_id state rejection_code updated_at');
  grant(runtime,'etsy_connections etsy_connection_invitations etsy_authorization_attempts etsy_credentials etsy_refresh_attempts etsy_operation_receipts etsy_cooldowns bp_assignments bp_drafts','SELECT INSERT UPDATE');
  grant(runtime,'etsy_credentials','DELETE');
  grant(runtime,'bp_rules bp_artwork bp_catalog bp_catalog_imports','SELECT INSERT DELETE');
  grant(runtime,'bp_batches','SELECT INSERT');
  grant(runtime,'bp_export_memberships','SELECT');
  grant(runtime,'bp_export_memberships','INSERT','workspace_id shop_id transaction_id receipt_id batch_id');
  if (installed) {
    grant(runtime,'supplier_outputs','SELECT','workspace_id shop_id id bytes sha256 filename content_type');
    grant(seed,'app_private','USAGE');
    grant(seed,'suppliers','INSERT','workspace_id id name code builtin_bp');
    grant(seed,'supplier_templates','INSERT','workspace_id id supplier_id name');
    grant(seed,'supplier_templates','SELECT','workspace_id id');
    grant(seed,'supplier_templates','UPDATE','current_version_id');
    grant(seed,'supplier_versions','INSERT','workspace_id id supplier_id template_id definition digest');
  }
  if (checkpoint === 9) {
    grant(runtime,'suppliers','SELECT','workspace_id id name code active builtin_bp revision configuration_revision routing_revision');
    grant(runtime,'suppliers','INSERT','workspace_id id name code active');
    grant(runtime,'suppliers','UPDATE','name code active revision routing_revision');
    grant(runtime,'supplier_assignments','SELECT INSERT','workspace_id supplier_id shop_id enabled revision');
    grant(runtime,'supplier_assignments','UPDATE','enabled revision');
    grant(runtime,'supplier_templates','SELECT','workspace_id id supplier_id name active revision current_version_id');
    grant(runtime,'supplier_templates','INSERT','workspace_id id supplier_id name active');
    grant(runtime,'supplier_templates','UPDATE','name active revision current_version_id');
    grant(runtime,'supplier_template_drafts','SELECT INSERT','workspace_id id template_id base_version_id revision definition digest');
    grant(runtime,'supplier_template_drafts','UPDATE','definition digest revision');
    grant(runtime,'supplier_test_receipts','SELECT INSERT','workspace_id id draft_id actor_id revision digest');
    grant(runtime,'supplier_versions','SELECT','workspace_id id template_id supplier_id digest definition');
    grant(runtime,'supplier_versions','INSERT','workspace_id id supplier_id template_id definition digest test_receipt_id');
    grant(runtime,'supplier_runs','SELECT INSERT','workspace_id id shop_id actor_id revision connection_revision document');
    grant(runtime,'supplier_runs','UPDATE','revision document');
    const issue = 'workspace_id id shop_id actor_id', reserve = 'state source request_digest connection_revision run_id run_revision';
    grant(runtime,'supplier_operations','SELECT',`${issue} issued_at ${reserve}`);
    grant(runtime,'supplier_operations','INSERT',issue);
    grant(runtime,'supplier_operations','UPDATE',reserve);
    const group = 'workspace_id operation_id group_id ordinal attempt_id supplier_id version_id supplier_revision assignment_revision configuration_revision template_revision routing_revision grid_digest identity_digest retry_of';
    const terminal = 'state failure_code output_id';
    grant(runtime,'supplier_groups','SELECT',`${group} ${terminal}`);
    grant(runtime,'supplier_groups','INSERT',group);
    grant(runtime,'supplier_groups','UPDATE',terminal);
    grant(runtime,'supplier_outputs','SELECT','exported_at supplier_name operation_id group_id final_rows');
    grant(runtime,'supplier_outputs','INSERT','workspace_id id shop_id operation_id group_id supplier_name supplier_code layout final_rows filename content_type bytes');
    grant(runtime,'bp_export_memberships','INSERT','output_id quantity');
  }
  const acl = await db.query(`WITH relations AS (
      SELECT oid,relowner,relacl,CASE WHEN relnamespace='public'::regnamespace THEN 'public.' ELSE '' END || relname AS object
      FROM pg_class WHERE relnamespace='app_private'::regnamespace OR oid='public.foundation_migrations'::regclass
    ), objects AS (
      SELECT nspowner AS owner,nspname::text AS object,'' AS col,coalesce(nspacl,acldefault('n',nspowner)) AS acl
        FROM pg_namespace WHERE nspname='app_private'
      UNION ALL SELECT relowner,object,'',relacl FROM relations
      UNION ALL SELECT relowner,object,attname,attacl FROM relations JOIN pg_attribute ON attrelid=relations.oid WHERE NOT attisdropped
      UNION ALL SELECT proowner,proname || '(' || replace(oidvectortypes(proargtypes),' ','') || ')','',coalesce(proacl,acldefault('f',proowner))
        FROM pg_proc WHERE pronamespace='app_private'::regnamespace
    ) SELECT pg_get_userbyid(a.grantee) AS role, object, col, privilege_type, is_grantable
      FROM objects CROSS JOIN LATERAL aclexplode(acl) a WHERE grantee<>owner`);
  for (const row of acl.rows) {
    if (row.is_grantable || !expected.delete(JSON.stringify([row.role,row.object,row.privilege_type,row.col]))) refuse();
  }
  if (expected.size) refuse();
  const bootstrap = await db.query(`SELECT p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog, pg_temp']
    AND pg_get_userbyid(p.proowner)=$1 AND t.tgenabled='O' AND t.tgtype=5 AND t.tgnargs=0 AND t.tgqual IS NULL
    AND t.tgname='bootstrap_bp' AND t.tgrelid='app_private.workspaces'::regclass AS valid
    FROM pg_proc p LEFT JOIN pg_trigger t ON t.tgfoid=p.oid WHERE p.oid=to_regprocedure('app_private.bootstrap_bp()')`, [seed]);
  if (installed ? bootstrap.rowCount !== 1 || !bootstrap.rows[0].valid : bootstrap.rowCount !== 0) refuse();
  return managed ? seed : undefined;
}
