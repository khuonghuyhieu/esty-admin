export function up(pgm) {
  pgm.sql(`
    CREATE TABLE app_private.bp_assignments (
      workspace_id uuid PRIMARY KEY REFERENCES app_private.workspaces(id),
      shop_id bigint NOT NULL CHECK (shop_id > 0), enabled boolean NOT NULL,
      revision integer NOT NULL CHECK (revision > 0)
    );
    CREATE TABLE app_private.bp_rules (
      workspace_id uuid NOT NULL REFERENCES app_private.bp_assignments(workspace_id),
      combination text NOT NULL, rule jsonb NOT NULL, PRIMARY KEY(workspace_id,combination)
    );
    CREATE TABLE app_private.bp_artwork (
      workspace_id uuid NOT NULL REFERENCES app_private.bp_assignments(workspace_id),
      code text NOT NULL, url text NOT NULL, PRIMARY KEY(workspace_id,code)
    );
    CREATE TABLE app_private.bp_catalog (
      workspace_id uuid NOT NULL REFERENCES app_private.bp_assignments(workspace_id),
      sku text NOT NULL, facts jsonb NOT NULL, PRIMARY KEY(workspace_id,sku)
    );
    CREATE TABLE app_private.bp_catalog_imports (
      workspace_id uuid NOT NULL REFERENCES app_private.bp_assignments(workspace_id),
      id uuid NOT NULL, revision integer NOT NULL, rows jsonb NOT NULL,
      PRIMARY KEY(workspace_id,id)
    );
    CREATE TABLE app_private.bp_drafts (
      workspace_id uuid NOT NULL REFERENCES app_private.bp_assignments(workspace_id),
      id uuid NOT NULL, shop_id bigint NOT NULL CHECK (shop_id > 0),
      revision integer NOT NULL CHECK (revision > 0), document jsonb NOT NULL,
      PRIMARY KEY(workspace_id,id)
    );
    CREATE TABLE app_private.bp_batches (
      workspace_id uuid NOT NULL REFERENCES app_private.workspaces(id), id uuid NOT NULL,
      draft_id uuid NOT NULL, shop_id bigint NOT NULL CHECK (shop_id > 0),
      actor_id uuid NOT NULL, confirmation_key uuid NOT NULL, draft_revision integer NOT NULL,
      exported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      summary jsonb NOT NULL, rows jsonb NOT NULL, csv bytea NOT NULL,
      PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,draft_id), UNIQUE(workspace_id,confirmation_key),
      FOREIGN KEY(workspace_id,draft_id) REFERENCES app_private.bp_drafts(workspace_id,id)
    );
    CREATE TABLE app_private.bp_export_memberships (
      workspace_id uuid NOT NULL, shop_id bigint NOT NULL CHECK (shop_id > 0),
      transaction_id bigint NOT NULL CHECK (transaction_id > 0), receipt_id bigint NOT NULL CHECK (receipt_id > 0),
      batch_id uuid NOT NULL, PRIMARY KEY(workspace_id,shop_id,transaction_id),
      FOREIGN KEY(workspace_id,batch_id) REFERENCES app_private.bp_batches(workspace_id,id)
    );
    REVOKE ALL ON app_private.bp_assignments, app_private.bp_rules, app_private.bp_artwork,
      app_private.bp_catalog, app_private.bp_catalog_imports, app_private.bp_drafts,
      app_private.bp_batches, app_private.bp_export_memberships FROM PUBLIC;
    DO $grants$ BEGIN
      IF to_regrole('app_runtime') IS NOT NULL THEN
        GRANT SELECT,INSERT,UPDATE ON app_private.bp_assignments, app_private.bp_drafts TO app_runtime;
        GRANT SELECT,INSERT,DELETE ON app_private.bp_rules, app_private.bp_artwork, app_private.bp_catalog,
          app_private.bp_catalog_imports TO app_runtime;
        GRANT SELECT,INSERT ON app_private.bp_batches, app_private.bp_export_memberships TO app_runtime;
      END IF;
    END; $grants$;
  `);
}
export function down() {
  throw new Error('Fulfillment customer-data retention requires separately approved recovery.');
}
