export type AppErrorCode = 'invalid_request' | 'unauthenticated' | 'forbidden' | 'not_found'
  | 'too_large' | 'revision_conflict' | 'last_owner' | 'invitation_conflict' | 'account_conflict' | 'delivery_unavailable'
  | 'dependency_unavailable' | 'bootstrap_conflict' | 'configuration_unavailable'
  | 'upstream_unavailable' | 'upstream_rate_limited' | 'reconnect_required'
  | 'outcome_unknown' | 'connection_changed' | 'connection_busy'
  | 'stale_preview' | 'already_exported' | 'invalid_export' | 'duplicate_mapping' | 'duplicate_artwork' | 'catalog_conflict';

const statuses: Record<AppErrorCode, number> = {
  invalid_request: 400, unauthenticated: 401, forbidden: 403, not_found: 404, too_large: 413,
  revision_conflict: 409, last_owner: 409, invitation_conflict: 409, account_conflict: 409,
  delivery_unavailable: 503, dependency_unavailable: 503, bootstrap_conflict: 409,
  configuration_unavailable: 503, upstream_unavailable: 503, upstream_rate_limited: 429,
  reconnect_required: 409, outcome_unknown: 503, connection_changed: 409, connection_busy: 409,
  stale_preview: 409, already_exported: 409, invalid_export: 400,
  duplicate_mapping: 409, duplicate_artwork: 409, catalog_conflict: 409,
};

export class AppError extends Error {
  readonly status: number;
  constructor(readonly code: AppErrorCode) {
    super(code);
    this.name = 'AppError';
    this.status = statuses[code];
  }
}
