export function up(pgm) {
  pgm.sql(`
    SET LOCAL search_path = app_private, pg_catalog;
    CREATE TABLE suppliers (
      workspace_id uuid NOT NULL REFERENCES workspaces(id), id uuid NOT NULL DEFAULT gen_random_uuid(),
      name text NOT NULL CHECK (btrim(name) <> ''), code text COLLATE "C" NOT NULL CHECK (code ~ '^[A-Z0-9]{1,32}$'),
      active boolean NOT NULL DEFAULT true, builtin_bp boolean NOT NULL DEFAULT false,
      revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
      configuration_revision integer NOT NULL DEFAULT 1 CHECK (configuration_revision > 0),
      routing_revision integer NOT NULL DEFAULT 1 CHECK (routing_revision > 0),
      PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,code), UNIQUE(workspace_id,id,builtin_bp)
    );
    CREATE UNIQUE INDEX suppliers_one_bp ON suppliers(workspace_id) WHERE builtin_bp;
    CREATE TABLE supplier_assignments (
      workspace_id uuid NOT NULL, supplier_id uuid NOT NULL, shop_id bigint NOT NULL CHECK (shop_id > 0),
      builtin_bp boolean GENERATED ALWAYS AS (false) STORED,
      enabled boolean NOT NULL, revision integer NOT NULL CHECK (revision > 0),
      PRIMARY KEY(workspace_id,supplier_id,shop_id),
      FOREIGN KEY(workspace_id,supplier_id,builtin_bp) REFERENCES suppliers(workspace_id,id,builtin_bp)
    );
    CREATE TABLE supplier_templates (
      workspace_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), supplier_id uuid NOT NULL,
      name text NOT NULL CHECK (btrim(name) <> ''), active boolean NOT NULL DEFAULT true,
      revision integer NOT NULL DEFAULT 1 CHECK (revision > 0), current_version_id uuid,
      PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,supplier_id,id),
      FOREIGN KEY(workspace_id,supplier_id) REFERENCES suppliers(workspace_id,id)
    );
    CREATE TABLE supplier_template_drafts (
      workspace_id uuid NOT NULL, id uuid NOT NULL, template_id uuid NOT NULL, base_version_id uuid,
      revision integer NOT NULL CHECK (revision > 0), definition jsonb NOT NULL CHECK (jsonb_typeof(definition)='object'),
      digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'), PRIMARY KEY(workspace_id,id),
      FOREIGN KEY(workspace_id,template_id) REFERENCES supplier_templates(workspace_id,id)
    );
    CREATE TABLE supplier_test_receipts (
      workspace_id uuid NOT NULL, id uuid NOT NULL, draft_id uuid NOT NULL, actor_id uuid NOT NULL,
      revision integer NOT NULL CHECK (revision > 0), digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
      tested_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(workspace_id,id),
      FOREIGN KEY(workspace_id,draft_id) REFERENCES supplier_template_drafts(workspace_id,id)
    );
    CREATE TABLE supplier_versions (
      workspace_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), supplier_id uuid NOT NULL, template_id uuid NOT NULL,
      definition jsonb NOT NULL CHECK (jsonb_typeof(definition)='object'), digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
      test_receipt_id uuid, published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,supplier_id,id), UNIQUE(workspace_id,template_id,id),
      UNIQUE(workspace_id,test_receipt_id),
      FOREIGN KEY(workspace_id,supplier_id,template_id) REFERENCES supplier_templates(workspace_id,supplier_id,id),
      FOREIGN KEY(workspace_id,test_receipt_id) REFERENCES supplier_test_receipts(workspace_id,id)
    );
    ALTER TABLE supplier_templates ADD FOREIGN KEY(workspace_id,id,current_version_id)
      REFERENCES supplier_versions(workspace_id,template_id,id);
    ALTER TABLE supplier_template_drafts ADD FOREIGN KEY(workspace_id,template_id,base_version_id)
      REFERENCES supplier_versions(workspace_id,template_id,id);

    -- Pin the legacy renderer and its ordered projection. BP assignment/configuration remain in bp_*.
    INSERT INTO suppliers(workspace_id,name,code,builtin_bp) SELECT id,'BurgerPrints','BP',true FROM workspaces;
    INSERT INTO supplier_templates(workspace_id,supplier_id,name) SELECT workspace_id,id,'BurgerPrints v1' FROM suppliers;
    WITH layout AS (SELECT jsonb_build_object('language',1,'format','csv','renderer','bp-v1',
      'positions',ARRAY[1,3,4,5,6,7,8,10,11,12,13,15,17,41,45],
      'headers',string_to_array('Name,Email,Lineitem quantity,Lineitem name,Lineitem sku,Reference Sku,Shipping Name,Shipping Address1,Shipping Address2,Shipping City,Shipping Zip,Shipping Province,Shipping Country,Shipping Phone,Design front url,Design back url,Mockup front url,Mockup back url,Design left sleeve,Design right sleeve,Design front oversize,Design back oversize,Design neck,Design pouch pocket,Design hood,Design left hem,Design right hem,Design Yoke,Mockup left sleeve,Mockup right sleeve,Mockup front oversize,Mockup back oversize,Mockup neck,Mockup pouch pocket,Mockup hood,Mockup Left Hem,Mockup Right Hem,Mockup Yoke,Unit Amount,Currency,Shipping method,IOSS Number,Store name,Shipping label file,Reference item id,Production Service,Additional Services,Design Left Front Leg,Design Left Back Leg,Design Right Front Leg,Design Right Back Leg,Mockup Front Legs,Mockup Back Legs,Design Visor,Design Left Side,Design Right Side,Mockup Visor,Mockup Left Side,Mockup Right Side,Design Front Layer,Design Background Layer,Mockup Front Layer,Mockup Background Layer',',')) AS doc)
    INSERT INTO supplier_versions(workspace_id,supplier_id,template_id,definition,digest)
      SELECT workspace_id,supplier_id,id,doc,encode(sha256(convert_to(doc::text,'UTF8')),'hex') FROM supplier_templates CROSS JOIN layout;
    UPDATE supplier_templates t SET current_version_id=v.id FROM supplier_versions v
      WHERE (t.workspace_id,t.id)=(v.workspace_id,v.template_id);

    CREATE TABLE supplier_runs (
      workspace_id uuid NOT NULL REFERENCES workspaces(id), id uuid NOT NULL, shop_id bigint NOT NULL CHECK (shop_id>0),
      actor_id uuid NOT NULL, revision integer NOT NULL CHECK (revision>0), connection_revision integer NOT NULL CHECK (connection_revision>0),
      document jsonb NOT NULL CHECK (jsonb_typeof(document)='object'), PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,shop_id,id)
    );
    CREATE TABLE supplier_operations (
      workspace_id uuid NOT NULL REFERENCES workspaces(id), id uuid NOT NULL DEFAULT gen_random_uuid(),
      shop_id bigint NOT NULL CHECK (shop_id>0), actor_id uuid NOT NULL, issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      state text NOT NULL DEFAULT 'issued' CHECK (state IN ('issued','closed','reserved')),
      source text CHECK (source IN ('etsy','csv','xlsx')), request_digest text CHECK (request_digest ~ '^[a-f0-9]{64}$'),
      connection_revision integer CHECK (connection_revision>0), run_id uuid, run_revision integer CHECK (run_revision>0),
      PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,shop_id,id), UNIQUE(workspace_id,id,state),
      FOREIGN KEY(workspace_id,shop_id,run_id) REFERENCES supplier_runs(workspace_id,shop_id,id),
      CHECK ((state='reserved')=(source IS NOT NULL) AND (state='reserved')=(request_digest IS NOT NULL)
        AND (state='reserved')=(connection_revision IS NOT NULL)
        AND (source IS NOT DISTINCT FROM 'etsy')=(run_id IS NOT NULL) AND (run_id IS NULL)=(run_revision IS NULL))
    );
    CREATE TABLE supplier_groups (
      workspace_id uuid NOT NULL, operation_id uuid NOT NULL, group_id text NOT NULL CHECK (group_id<>''),
      ordinal integer NOT NULL CHECK (ordinal BETWEEN 1 AND 20), attempt_id uuid NOT NULL DEFAULT gen_random_uuid(),
      reservation text GENERATED ALWAYS AS ('reserved'::text) STORED,
      supplier_id uuid NOT NULL, version_id uuid NOT NULL, supplier_revision integer NOT NULL CHECK (supplier_revision>0),
      assignment_revision integer NOT NULL CHECK (assignment_revision>0), configuration_revision integer NOT NULL CHECK (configuration_revision>0),
      template_revision integer NOT NULL CHECK (template_revision>0), routing_revision integer NOT NULL CHECK (routing_revision>0),
      grid_digest text NOT NULL CHECK (grid_digest ~ '^[a-f0-9]{64}$'), identity_digest text NOT NULL CHECK (identity_digest ~ '^[a-f0-9]{64}$'),
      state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','failed','saved')), failure_code text, output_id uuid,
      retry_of uuid, prior_state text GENERATED ALWAYS AS ('failed'::text) STORED,
      PRIMARY KEY(workspace_id,operation_id,group_id), UNIQUE(workspace_id,operation_id,ordinal), UNIQUE(workspace_id,attempt_id),
      UNIQUE(workspace_id,attempt_id,state,identity_digest), UNIQUE(workspace_id,retry_of),
      UNIQUE(workspace_id,operation_id,group_id,output_id),
      FOREIGN KEY(workspace_id,retry_of,prior_state,identity_digest) REFERENCES supplier_groups(workspace_id,attempt_id,state,identity_digest),
      FOREIGN KEY(workspace_id,operation_id,reservation) REFERENCES supplier_operations(workspace_id,id,state),
      FOREIGN KEY(workspace_id,supplier_id,version_id) REFERENCES supplier_versions(workspace_id,supplier_id,id),
      CHECK ((state='failed')=(failure_code IS NOT NULL) AND (state='saved')=(output_id IS NOT NULL))
    );
    CREATE TABLE supplier_outputs (
      workspace_id uuid NOT NULL, id uuid NOT NULL, shop_id bigint NOT NULL, operation_id uuid NOT NULL, group_id text NOT NULL,
      exported_at timestamptz NOT NULL DEFAULT clock_timestamp(), supplier_name text NOT NULL, supplier_code text NOT NULL,
      layout jsonb NOT NULL, final_rows jsonb NOT NULL CHECK (jsonb_array_length(final_rows) BETWEEN 1 AND 20),
      filename text NOT NULL, content_type text NOT NULL, bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 2097152),
      sha256 bytea GENERATED ALWAYS AS (sha256(bytes)) STORED,
      PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,shop_id,id), UNIQUE(workspace_id,operation_id,group_id,id),
      FOREIGN KEY(workspace_id,shop_id,operation_id) REFERENCES supplier_operations(workspace_id,shop_id,id),
      FOREIGN KEY(workspace_id,operation_id,group_id,id) REFERENCES supplier_groups(workspace_id,operation_id,group_id,output_id)
        DEFERRABLE INITIALLY DEFERRED
    );
    ALTER TABLE supplier_groups ADD FOREIGN KEY(workspace_id,operation_id,group_id,output_id)
      REFERENCES supplier_outputs(workspace_id,operation_id,group_id,id) DEFERRABLE INITIALLY DEFERRED;

    -- Keep the original membership PK and legacy FK. Validate all existing claims before relaxing batch_id.
    ALTER TABLE bp_batches ADD UNIQUE(workspace_id,shop_id,id);
    ALTER TABLE bp_export_memberships ADD COLUMN output_id uuid, ADD COLUMN quantity integer,
      ADD FOREIGN KEY(workspace_id,shop_id,output_id) REFERENCES supplier_outputs(workspace_id,shop_id,id),
      ADD FOREIGN KEY(workspace_id,shop_id,batch_id) REFERENCES bp_batches(workspace_id,shop_id,id);
    ALTER TABLE bp_export_memberships ADD CONSTRAINT bp_claim_parent CHECK (
      num_nonnulls(batch_id,output_id)=1 AND (output_id IS NULL)=(quantity IS NULL) AND (quantity IS NULL OR quantity>0)) NOT VALID;
    ALTER TABLE bp_export_memberships VALIDATE CONSTRAINT bp_claim_parent;
    ALTER TABLE bp_export_memberships ALTER COLUMN batch_id DROP NOT NULL;

    CREATE FUNCTION supplier_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
    BEGIN
      IF TG_OP='INSERT' THEN
        IF (TG_TABLE_NAME='supplier_operations' AND NEW.state='issued') OR
           (TG_TABLE_NAME='supplier_groups' AND NEW.state='pending') THEN RETURN NEW; END IF;
      ELSIF TG_OP='UPDATE' THEN
        IF TG_TABLE_NAME='supplier_operations' THEN
          IF OLD.state='issued' AND NEW.state IN ('closed','reserved') AND
            (NEW.workspace_id,NEW.id,NEW.actor_id,NEW.shop_id,NEW.issued_at)=(OLD.workspace_id,OLD.id,OLD.actor_id,OLD.shop_id,OLD.issued_at)
            THEN RETURN NEW; END IF;
        ELSIF TG_TABLE_NAME='supplier_groups' THEN
          IF OLD.state='pending' AND NEW.state IN ('saved','failed') AND
            to_jsonb(NEW)-ARRAY['state','failure_code','output_id','reservation','prior_state'] =
            to_jsonb(OLD)-ARRAY['state','failure_code','output_id','reservation','prior_state'] THEN RETURN NEW; END IF;
        END IF;
      END IF;
      RAISE EXCEPTION 'Immutable supplier record or invalid transition' USING ERRCODE='23514';
    END $$;
    REVOKE ALL ON FUNCTION supplier_guard() FROM PUBLIC;
    CREATE TRIGGER require_issuance BEFORE INSERT ON supplier_operations FOR EACH ROW EXECUTE FUNCTION supplier_guard();
    CREATE TRIGGER require_pending BEFORE INSERT ON supplier_groups FOR EACH ROW EXECUTE FUNCTION supplier_guard();
    DO $$ DECLARE target text; BEGIN
      FOREACH target IN ARRAY ARRAY['supplier_versions','supplier_test_receipts','supplier_operations','supplier_groups',
        'supplier_outputs','bp_export_memberships','bp_batches'] LOOP
        EXECUTE format('CREATE TRIGGER supplier_guard BEFORE UPDATE OR DELETE ON app_private.%I FOR EACH ROW EXECUTE FUNCTION app_private.supplier_guard()',target);
      END LOOP;
    END $$;
    REVOKE ALL ON suppliers,supplier_assignments,supplier_templates,supplier_template_drafts,supplier_test_receipts,
      supplier_versions,supplier_runs,supplier_operations,supplier_groups,supplier_outputs FROM PUBLIC;
    DO $$ BEGIN
      IF to_regrole('app_runtime') IS NOT NULL THEN
        REVOKE ALL ON suppliers,supplier_assignments,supplier_templates,supplier_template_drafts,supplier_test_receipts,
          supplier_versions,supplier_runs,supplier_operations,supplier_groups,supplier_outputs FROM app_runtime;
        REVOKE INSERT ON bp_export_memberships FROM app_runtime;
        GRANT INSERT(workspace_id,shop_id,transaction_id,receipt_id,batch_id) ON bp_export_memberships TO app_runtime;
      END IF;
    END $$;
    SET LOCAL search_path = public;
  `);
}

export function down() {
  throw new Error('Retain shared claims and originals; roll back only to a compatible reader.');
}
