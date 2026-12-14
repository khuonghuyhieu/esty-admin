// Freeze seven's projection here: a migration must not depend on the live renderer.
const declarations = `
  doc CONSTANT jsonb := jsonb_build_object('language',1,'format','csv','renderer','bp-v1',
    'positions',ARRAY[1,3,4,5,6,7,8,10,11,12,13,15,17,41,45],
    'headers',string_to_array('Name,Email,Lineitem quantity,Lineitem name,Lineitem sku,Reference Sku,Shipping Name,Shipping Address1,Shipping Address2,Shipping City,Shipping Zip,Shipping Province,Shipping Country,Shipping Phone,Design front url,Design back url,Mockup front url,Mockup back url,Design left sleeve,Design right sleeve,Design front oversize,Design back oversize,Design neck,Design pouch pocket,Design hood,Design left hem,Design right hem,Design Yoke,Mockup left sleeve,Mockup right sleeve,Mockup front oversize,Mockup back oversize,Mockup neck,Mockup pouch pocket,Mockup hood,Mockup Left Hem,Mockup Right Hem,Mockup Yoke,Unit Amount,Currency,Shipping method,IOSS Number,Store name,Shipping label file,Reference item id,Production Service,Additional Services,Design Left Front Leg,Design Left Back Leg,Design Right Front Leg,Design Right Back Leg,Mockup Front Legs,Mockup Back Legs,Design Visor,Design Left Side,Design Right Side,Mockup Visor,Mockup Left Side,Mockup Right Side,Design Front Layer,Design Background Layer,Mockup Front Layer,Mockup Background Layer',','));
  fingerprint CONSTANT text := encode(sha256(convert_to(doc::text,'UTF8')),'hex');
  workspace uuid; supplier uuid; template uuid; version uuid;`;

const seed = `
  supplier := gen_random_uuid(); template := gen_random_uuid(); version := gen_random_uuid();
  INSERT INTO app_private.suppliers(workspace_id,id,name,code,builtin_bp)
    VALUES(workspace,supplier,'BurgerPrints','BP',true);
  INSERT INTO app_private.supplier_templates(workspace_id,id,supplier_id,name)
    VALUES(workspace,template,supplier,'BurgerPrints v1');
  INSERT INTO app_private.supplier_versions(workspace_id,id,supplier_id,template_id,definition,digest)
    VALUES(workspace,version,supplier,template,doc,fingerprint);
  UPDATE app_private.supplier_templates SET current_version_id=version WHERE workspace_id=workspace AND id=template;`;

export function up(pgm) {
  pgm.sql(`
    SET LOCAL search_path = pg_catalog, pg_temp;
    LOCK TABLE app_private.workspaces, app_private.suppliers, app_private.supplier_templates,
      app_private.supplier_versions IN SHARE ROW EXCLUSIVE MODE;
    DO $$ DECLARE ${declarations}
    BEGIN
      FOR workspace IN SELECT id FROM app_private.workspaces LOOP
        SELECT id INTO supplier FROM app_private.suppliers WHERE workspace_id=workspace AND builtin_bp;
        IF NOT FOUND THEN
          IF EXISTS (SELECT FROM app_private.suppliers WHERE workspace_id=workspace AND code='BP') THEN
            RAISE EXCEPTION 'BP code is occupied without a built-in supplier';
          END IF;
          ${seed}
        ELSE
          -- The built-in can be renamed and its template can point at a newer publication.
          IF NOT (SELECT count(*)=1 AND bool_and(v.definition=doc AND v.digest=fingerprint AND t.current_version_id IS NOT NULL)
            FROM app_private.supplier_versions v JOIN app_private.supplier_templates t
              ON (t.workspace_id,t.supplier_id,t.id)=(v.workspace_id,v.supplier_id,v.template_id)
            WHERE v.workspace_id=workspace AND v.supplier_id=supplier AND v.definition->>'renderer'='bp-v1') THEN
            RAISE EXCEPTION 'Incomplete, ambiguous or inconsistent BP v1 chain';
          END IF;
        END IF;
      END LOOP;
    END $$;

    CREATE FUNCTION app_private.bootstrap_bp() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
      SET search_path = pg_catalog, pg_temp AS $$
    DECLARE ${declarations}
    BEGIN
      IF TG_RELID <> 'app_private.workspaces'::regclass OR TG_OP <> 'INSERT' OR TG_WHEN <> 'AFTER' OR TG_NARGS <> 0 THEN
        RAISE EXCEPTION 'Invalid BP bootstrap context';
      END IF;
      workspace := NEW.id;
      ${seed}
      RETURN NEW;
    END $$;
    REVOKE ALL ON FUNCTION app_private.bootstrap_bp() FROM PUBLIC;
    CREATE TRIGGER bootstrap_bp AFTER INSERT ON app_private.workspaces FOR EACH ROW EXECUTE FUNCTION app_private.bootstrap_bp();

    -- Roles are cluster-wide. Never adopt an existing principal, even in another database.
    DO $$ DECLARE
      principal text := 'bp_seed_' || (SELECT oid FROM pg_database WHERE datname=current_database());
      application text;
    BEGIN
      FOREACH application IN ARRAY ARRAY['app_operator','app_runtime'] LOOP
        IF to_regrole(application) IS NOT NULL THEN
          EXECUTE format('REVOKE ALL ON FUNCTION app_private.bootstrap_bp() FROM %I',application);
        END IF;
      END LOOP;
      IF to_regrole('app_runtime') IS NOT NULL THEN
        GRANT SELECT(workspace_id,shop_id,id,bytes,sha256,filename,content_type) ON app_private.supplier_outputs TO app_runtime;
      END IF;
      EXECUTE format('CREATE ROLE %I NOLOGIN NOINHERIT',principal);
      EXECUTE format('GRANT USAGE, CREATE ON SCHEMA app_private TO %I',principal);
      EXECUTE format('GRANT INSERT(workspace_id,id,name,code,builtin_bp) ON app_private.suppliers TO %I',principal);
      EXECUTE format('GRANT INSERT(workspace_id,id,supplier_id,name), SELECT(workspace_id,id), UPDATE(current_version_id)
        ON app_private.supplier_templates TO %I',principal);
      EXECUTE format('GRANT INSERT(workspace_id,id,supplier_id,template_id,definition,digest)
        ON app_private.supplier_versions TO %I',principal);
      EXECUTE format('ALTER FUNCTION app_private.bootstrap_bp() OWNER TO %I',principal);
      EXECUTE format('REVOKE CREATE ON SCHEMA app_private FROM %I',principal);
    END $$;
    SET LOCAL search_path = public;
  `);
}

export function down() {
  throw new Error('Keep BP identities and originals; use a compatible reader.');
}
