export function up(pgm) {
  pgm.sql(`
    CREATE TABLE app_private.product_types (
      workspace_id uuid NOT NULL REFERENCES app_private.workspaces(id),
      id uuid NOT NULL,
      key text NOT NULL CHECK (char_length(key) BETWEEN 1 AND 100 AND key = btrim(key) AND key !~ '[[:cntrl:]-]'),
      -- The application supplies NFC(lowercase(NFC(key))) independently of database locale.
      comparison_key text COLLATE "C" NOT NULL CHECK (char_length(comparison_key) BETWEEN 1 AND 300),
      enabled boolean NOT NULL,
      revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
      PRIMARY KEY (workspace_id,id), UNIQUE (workspace_id,comparison_key)
    );
    CREATE TABLE app_private.product_type_state (
      workspace_id uuid PRIMARY KEY REFERENCES app_private.workspaces(id),
      revision integer NOT NULL DEFAULT 1 CHECK (revision > 0)
    );
    REVOKE ALL ON app_private.product_types,app_private.product_type_state FROM PUBLIC,app_runtime;
    GRANT SELECT(workspace_id,id,key,comparison_key,enabled,revision),
      INSERT(workspace_id,id,key,comparison_key,enabled,revision), UPDATE(key,comparison_key,enabled,revision)
      ON app_private.product_types TO app_runtime;
    GRANT SELECT(workspace_id,revision), INSERT(workspace_id,revision), UPDATE(revision)
      ON app_private.product_type_state TO app_runtime;
  `);
}

export function down() {
  throw new Error('Retain product policies; roll back only to a compatible reader.');
}
