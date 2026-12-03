import { Client } from 'pg';
import type { ClientConfig } from 'pg';
import { bridgeHistoryRole } from './team-bridge-policy.mjs';
import { teamTransitionSchema } from '../src/config/schema-transition.js';

export interface BridgeHistoryAuthority {
  version: 1; role: string; project: string; host: string; database: string; port: number; caDigest: string;
}
function refuse(): never { throw new Error('Dedicated bridge history authority or exact four-entry history differs.'); }
// Retained direct-reader privilege regression; the HTTP installation route has no SQL authority.
export async function readBridgeHistory(database: ClientConfig, authority: BridgeHistoryAuthority, signal: AbortSignal): Promise<readonly string[]> {
  const client = new Client({ ...database, connectionTimeoutMillis: 5000, statement_timeout: 10000,
    query_timeout: 12000, lock_timeout: 5000 });
  client.on('error', () => {});
  const abort = () => { void client.end().catch(() => {}); };
  signal.throwIfAborted(); signal.addEventListener('abort', abort, { once: true });
  try {
    await client.connect(); signal.throwIfAborted();
    await client.query('BEGIN READ ONLY');
    const identity = await client.query(`SELECT current_user AS role, session_user AS session_role,
      current_database() AS database, current_setting('transaction_read_only') AS read_only,
      r.rolsuper, r.rolinherit, r.rolcreaterole, r.rolcreatedb, r.rolreplication, r.rolbypassrls,
      EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members WHERE member = r.oid) AS member
      FROM pg_catalog.pg_roles r WHERE r.rolname = current_user`);
    const row = identity.rows[0];
    if (identity.rows.length !== 1 || authority.role !== bridgeHistoryRole || row.role !== authority.role
      || row.session_role !== authority.role || row.database !== authority.database || row.read_only !== 'on'
      || ['rolsuper', 'rolinherit', 'rolcreaterole', 'rolcreatedb', 'rolreplication', 'rolbypassrls', 'member'].some(key => row[key] !== false)) refuse();
    // PUBLIC TEMP is not persistent-write authority. This fresh read-only transaction cannot
    // CREATE even temporary tables; fixed qualified queries never use preexisting temp objects.
    const privileges = await client.query(`SELECT
      has_database_privilege(current_user, current_database(), 'CONNECT') AS connect,
      has_database_privilege(current_user, current_database(), 'CREATE') AS database_write,
      has_table_privilege(current_user, 'public.foundation_migrations', 'SELECT') AS history_select,
      EXISTS (SELECT 1 FROM pg_catalog.pg_namespace n WHERE has_schema_privilege(current_user, n.oid, 'CREATE')) AS schema_write,
      EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'
        AND c.relkind IN ('r','p','v','m','f') AND
          (has_table_privilege(current_user, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
           OR has_any_column_privilege(current_user, c.oid, 'INSERT,UPDATE,REFERENCES')
           OR (c.oid <> 'public.foundation_migrations'::regclass AND
             (has_table_privilege(current_user, c.oid, 'SELECT') OR has_any_column_privilege(current_user, c.oid, 'SELECT'))))) AS other_table,
      EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind = 'S' AND n.nspname NOT IN ('pg_catalog', 'information_schema')
        AND has_sequence_privilege(current_user, c.oid, 'USAGE,SELECT,UPDATE')) AS sequence_access,
      EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
        AND has_function_privilege(current_user, p.oid, 'EXECUTE')) AS routine_access`);
    const rights = privileges.rows[0];
    if (privileges.rows.length !== 1 || rights.connect !== true || rights.history_select !== true
      || ['database_write', 'schema_write', 'other_table', 'sequence_access', 'routine_access'].some(key => rights[key] !== false)) refuse();
    const history = await client.query('SELECT name FROM public.foundation_migrations ORDER BY id');
    const names: unknown[] = history.rows.map(row => row.name);
    if (names.length !== teamTransitionSchema.beforeNames.length
      || names.some((name, index) => name !== teamTransitionSchema.beforeNames[index])) refuse();
    signal.throwIfAborted(); await client.query('COMMIT'); signal.throwIfAborted();
    return names as string[];
  } finally {
    signal.removeEventListener('abort', abort);
    await client.end().catch(() => {});
  }
}
