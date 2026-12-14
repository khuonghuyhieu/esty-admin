// Independently testable deltas. Both become effective at the same migration commit.
export function up(pgm) {
  // PR7: operation snapshots, run edits and immutable output claims.
  pgm.sql(`
    GRANT SELECT(workspace_id,id,name,code,active,builtin_bp,revision,configuration_revision,routing_revision)
      ON app_private.suppliers TO app_runtime;
    GRANT SELECT(workspace_id,supplier_id,shop_id,enabled,revision) ON app_private.supplier_assignments TO app_runtime;
    GRANT SELECT(workspace_id,id,supplier_id,name,active,revision,current_version_id) ON app_private.supplier_templates TO app_runtime;
    GRANT SELECT(workspace_id,id,template_id,supplier_id,digest,definition) ON app_private.supplier_versions TO app_runtime;
    GRANT SELECT(workspace_id,id,shop_id,actor_id,revision,connection_revision,document),
      INSERT(workspace_id,id,shop_id,actor_id,revision,connection_revision,document),UPDATE(revision,document)
      ON app_private.supplier_runs TO app_runtime;
    GRANT SELECT(workspace_id,id,shop_id,actor_id,issued_at,state,source,request_digest,connection_revision,run_id,run_revision),
      INSERT(workspace_id,id,shop_id,actor_id),UPDATE(state,source,request_digest,connection_revision,run_id,run_revision)
      ON app_private.supplier_operations TO app_runtime;
    GRANT SELECT(workspace_id,operation_id,group_id,ordinal,attempt_id,supplier_id,version_id,supplier_revision,
        assignment_revision,configuration_revision,template_revision,routing_revision,grid_digest,identity_digest,retry_of,state,failure_code,output_id),
      INSERT(workspace_id,operation_id,group_id,ordinal,attempt_id,supplier_id,version_id,supplier_revision,
        assignment_revision,configuration_revision,template_revision,routing_revision,grid_digest,identity_digest,retry_of),
      UPDATE(state,failure_code,output_id) ON app_private.supplier_groups TO app_runtime;
    GRANT SELECT(exported_at,supplier_name,operation_id,group_id,final_rows),
      INSERT(workspace_id,id,shop_id,operation_id,group_id,supplier_name,supplier_code,layout,final_rows,filename,content_type,bytes)
      ON app_private.supplier_outputs TO app_runtime;
    GRANT INSERT(output_id,quantity) ON app_private.bp_export_memberships TO app_runtime;
  `);

  // PR9: setup, draft testing and publication. No built-in identity or receipt edits.
  pgm.sql(`
    GRANT SELECT(workspace_id,id,name,builtin_bp,code,active,revision,configuration_revision,routing_revision),
      INSERT(workspace_id,id,name,code,active),
      UPDATE(name,code,active,revision,routing_revision) ON app_private.suppliers TO app_runtime;
    GRANT SELECT(workspace_id,supplier_id,shop_id,enabled,revision),INSERT(workspace_id,supplier_id,shop_id,enabled,revision),
      UPDATE(enabled,revision) ON app_private.supplier_assignments TO app_runtime;
    GRANT SELECT(workspace_id,id,supplier_id,name,active,revision,current_version_id),INSERT(workspace_id,supplier_id,id,name,active),
      UPDATE(name,active,revision,current_version_id) ON app_private.supplier_templates TO app_runtime;
    GRANT SELECT(workspace_id,id,template_id,base_version_id,revision,definition,digest),
      INSERT(workspace_id,id,template_id,base_version_id,revision,definition,digest),UPDATE(definition,digest,revision)
      ON app_private.supplier_template_drafts TO app_runtime;
    GRANT SELECT(workspace_id,id,draft_id,actor_id,revision,digest),INSERT(workspace_id,id,draft_id,actor_id,revision,digest)
      ON app_private.supplier_test_receipts TO app_runtime;
    GRANT SELECT(workspace_id,id,template_id,supplier_id,digest,definition),
      INSERT(workspace_id,id,supplier_id,template_id,definition,digest,test_receipt_id)
      ON app_private.supplier_versions TO app_runtime;
  `);
}

export function down() {
  throw new Error('Freeze writers and reconcile pending operations before a separately reviewed ACL change.');
}
