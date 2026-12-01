export function up(pgm) {
  pgm.sql(`
    CREATE TABLE app_private.account_provisioning (
      id uuid PRIMARY KEY,
      workspace_id uuid NOT NULL REFERENCES app_private.workspaces(id),
      actor_user_id uuid NOT NULL,
      idempotency_key uuid NOT NULL,
      email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254 AND email = lower(email)),
      initial_display_name text NOT NULL CHECK (char_length(initial_display_name) BETWEEN 1 AND 100),
      role_code text NOT NULL CHECK (role_code IN ('owner','member')),
      expected_auth_user_id uuid NOT NULL UNIQUE,
      auth_user_id uuid UNIQUE,
      state text NOT NULL CHECK (state IN ('unknown','confirmed','complete','rejected')),
      rejection_code text CHECK (rejection_code IN ('invalid_request','account_conflict','configuration_unavailable')),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY (workspace_id,actor_user_id) REFERENCES app_private.memberships(workspace_id,user_id),
      UNIQUE (workspace_id,idempotency_key),
      CHECK ((state IN ('confirmed','complete')) = (auth_user_id IS NOT NULL)),
      CHECK (auth_user_id IS NULL OR auth_user_id = expected_auth_user_id),
      CHECK ((state = 'rejected') = (rejection_code IS NOT NULL))
    );
    CREATE UNIQUE INDEX account_provisioning_identifier_claim
      ON app_private.account_provisioning(workspace_id,email) WHERE state <> 'rejected';
    ALTER TABLE app_private.audit_events DROP CONSTRAINT audit_events_action_check;
    ALTER TABLE app_private.audit_events ADD CONSTRAINT audit_events_action_check CHECK (action IN (
      'workspace.bootstrap','profile.update','workspace.update','membership.update','invitation.create','invitation.revoke',
      'invitation.accept','invitation.delivery','invitation.reconcile','etsy.invitation.create','etsy.invitation.cancel',
      'etsy.attempt.start','etsy.callback','etsy.sync','etsy.refresh','etsy.disconnect','etsy.prune','account.create'));
    REVOKE ALL ON app_private.account_provisioning FROM PUBLIC;
    DO $grants$ BEGIN
      IF to_regrole('app_runtime') IS NOT NULL THEN
        GRANT SELECT,INSERT ON app_private.account_provisioning TO app_runtime;
        GRANT UPDATE(auth_user_id,state,rejection_code,updated_at) ON app_private.account_provisioning TO app_runtime;
      END IF;
      IF to_regrole('app_operator') IS NOT NULL THEN
        GRANT SELECT ON app_private.account_provisioning TO app_operator;
      END IF;
    END; $grants$;
  `);
}

export function down() {
  throw new Error('Provisioning claims must remain fenced; rollback requires an approved reconciliation and retention procedure.');
}
