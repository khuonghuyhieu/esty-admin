// The runtime and maintenance operator must agree on every non-owner ACL entry.
export function expectedGrants(checkpoint: 7 | 8 | 9 | 11 | 12, seed: string): Set<string> {
  const runtime = 'app_runtime', operator = 'app_operator', installed = checkpoint !== 7;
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
  if (checkpoint >= 9) {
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
  if (checkpoint >= 11) {
    for (const [table, keys, mutable] of [
      ['product_types', 'workspace_id id', 'key comparison_key enabled revision'],
      ['product_type_state', 'workspace_id', 'revision'],
      ['design_catalogs', 'workspace_id id', 'name archived revision'],
      ['designs', 'workspace_id id catalog_id', 'code name design_url mockup_url archived revision'],
      ['design_catalog_state', 'workspace_id', 'revision'],
    ] as const) {
      grant(runtime, table, 'SELECT INSERT', `${keys} ${mutable}`);
      grant(runtime, table, 'UPDATE', mutable);
    }
    grant(runtime, 'supplier_groups', 'SELECT INSERT', 'catalog_revision');
    grant(runtime, 'design_code_digest(text)', 'EXECUTE');
  }
  if (checkpoint === 12) grant(runtime, 'designs', 'SELECT INSERT UPDATE', 'extra_urls');
  return expected;
}

export const applicationAclQuery = `WITH relations AS (
      SELECT oid,relowner,relacl,CASE WHEN relnamespace='public'::regnamespace THEN 'public.' ELSE '' END || relname AS object
      FROM pg_class WHERE relnamespace='app_private'::regnamespace OR oid='public.foundation_migrations'::regclass
    ), objects AS (
      SELECT nspowner AS owner,nspname::text AS object,'' AS col,coalesce(nspacl,acldefault('n',nspowner)) AS acl
        FROM pg_namespace WHERE nspname='app_private'
      UNION ALL SELECT relowner,object,'',relacl FROM relations
      UNION ALL SELECT relowner,object,attname,attacl FROM relations JOIN pg_attribute ON attrelid=relations.oid WHERE NOT attisdropped
      UNION ALL SELECT proowner,proname || '(' || replace(oidvectortypes(proargtypes),' ','') || ')','',coalesce(proacl,acldefault('f',proowner))
        FROM pg_proc WHERE pronamespace='app_private'::regnamespace
    ) SELECT (SELECT 'bp_seed_' || oid FROM pg_database WHERE datname=current_database()) AS seed,
      pg_get_userbyid(a.grantee) AS role, object, col, privilege_type, is_grantable
      FROM objects CROSS JOIN LATERAL aclexplode(acl) a WHERE grantee<>owner`;

interface Grant {
  seed: string; role: string; object: string; privilege_type: string; col: string; is_grantable: boolean;
}
export function exactApplicationGrants(rows: readonly Grant[], checkpoint: 7 | 8 | 9 | 11 | 12): boolean {
  if (!rows.length) return false;
  const expected = expectedGrants(checkpoint, rows[0]!.seed);
  for (const row of rows) {
    if (row.is_grantable || !expected.delete(JSON.stringify([row.role,row.object,row.privilege_type,row.col]))) return false;
  }
  return expected.size === 0;
}
