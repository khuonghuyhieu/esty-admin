export function up(pgm) {
  pgm.sql(`
    CREATE TABLE app_private.design_catalogs (
      workspace_id uuid NOT NULL REFERENCES app_private.workspaces(id),
      id uuid NOT NULL,
      name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120 AND name = btrim(name)),
      archived boolean NOT NULL DEFAULT false,
      revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
      PRIMARY KEY (workspace_id,id)
    );
    CREATE TABLE app_private.designs (
      workspace_id uuid NOT NULL,
      id uuid NOT NULL,
      catalog_id uuid NOT NULL,
      code text COLLATE "C" NOT NULL CHECK (char_length(code) BETWEEN 1 AND 2048),
      name text CHECK (char_length(name) BETWEEN 1 AND 120),
      design_url text NOT NULL CHECK (char_length(design_url) <= 2048 AND design_url ~* '^https://[^/@?#[:space:]]+([/?#]|$)'),
      mockup_url text CHECK (char_length(mockup_url) <= 2048 AND mockup_url ~* '^https://[^/@?#[:space:]]+([/?#]|$)'),
      archived boolean NOT NULL DEFAULT false,
      revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
      PRIMARY KEY (workspace_id,id),
      FOREIGN KEY (workspace_id,catalog_id) REFERENCES app_private.design_catalogs(workspace_id,id)
    );
    CREATE INDEX designs_by_catalog ON app_private.designs(workspace_id,catalog_id,id);
    -- Fixed UTF-8 conversion, independent of client encoding. Compare code too on every lookup.
    CREATE FUNCTION app_private.design_code_digest(text) RETURNS bytea
      LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = pg_catalog
      AS 'SELECT sha256(convert_to($1, ''UTF8''))';
    REVOKE ALL ON FUNCTION app_private.design_code_digest(text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION app_private.design_code_digest(text) TO app_runtime;
    CREATE UNIQUE INDEX designs_code ON app_private.designs(workspace_id,app_private.design_code_digest(code));
    CREATE TABLE app_private.design_catalog_state (
      workspace_id uuid PRIMARY KEY REFERENCES app_private.workspaces(id),
      revision integer NOT NULL DEFAULT 1 CHECK (revision > 0)
    );
    ALTER TABLE app_private.supplier_groups ADD COLUMN catalog_revision integer CHECK (catalog_revision >= 0);
    REVOKE ALL ON app_private.design_catalogs,app_private.designs,app_private.design_catalog_state FROM PUBLIC,app_runtime;
    GRANT SELECT(workspace_id,id,name,archived,revision), INSERT(workspace_id,id,name,archived,revision),
      UPDATE(name,archived,revision) ON app_private.design_catalogs TO app_runtime;
    GRANT SELECT(workspace_id,id,catalog_id,code,name,design_url,mockup_url,archived,revision),
      INSERT(workspace_id,id,catalog_id,code,name,design_url,mockup_url,archived,revision),
      UPDATE(code,name,design_url,mockup_url,archived,revision) ON app_private.designs TO app_runtime;
    GRANT SELECT(workspace_id,revision), INSERT(workspace_id,revision), UPDATE(revision)
      ON app_private.design_catalog_state TO app_runtime;
    GRANT SELECT(catalog_revision), INSERT(catalog_revision) ON app_private.supplier_groups TO app_runtime;
  `);
}

export function down() {
  throw new Error('Retain catalog records and export bindings; roll back only to a compatible reader.');
}
