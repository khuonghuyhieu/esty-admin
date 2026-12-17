# Proposed Product Types contract

Use the canonical Feature 001 OpenAPI contract with generated clients. Nest prefix `/v1/app/fulfillment`, Next prefix `/api/app/fulfillment`. Apply existing session, Owner, workspace, generation, CSRF and no-store checks to every supported request. Never accept workspace or user identity from the payload.

| Method and relative path | Input | 200 result |
| --- | --- | --- |
| GET product-types | optional cursor and limit | Page of {id, key, enabled, revision} including disabled rows |
| PUT product-types/{id} | {expectedRevision, key, enabled} | Saved record including its new revision |
| GET product-types/policy | optional cursor and limit | Page of enabled comparison keys plus configured flag computed across all saved rows |

Use client UUIDs and expectedRevision zero for create. An edit requires the current positive revision. Reserve the literal policy route separately from UUID routes. Reject extra fields and unsupported verbs. No automatic write retry after an uncertain response. Reload and reconcile first.

Pages carry items, revision and nextCursor or null. Default 50, maximum 100. Bind cursors to workspace, collection and snapshot revision in stable UUID order. The policy flag must stay fixed across pages. Reject duplicate, repeated or inconsistent pages. Use the assembled result only after the last page. No configured rows must return configured false and zero keys. All rows disabled returns configured true and zero keys.

Invalid input returns 400, missing session 401, denied access 403, absent scoped record 404, duplicate key or stale revision 409 revision_conflict. Withhold new items until an authorized policy is complete. Offer retry on transient failure. Denial clears private content. Never substitute a previous generation's policy.

## Orders consumer

1. On a fresh Etsy load or accepted CSV/XLSX file obtain the complete current policy. Keep file parsing in the local worker. Do not send file rows to this endpoint.
2. Apply the same pure predicate to each connected page and the validated file result. Keep rows in source order, recompute distinct visible receipts and item counts, preserve blocked states, never select excluded lines.
3. Retain the page cursor and maxCreated even when the visible page is empty. Keep Next page available when further matches are possible. A continuation reuses the original policy. Stop stale responses from replacing newer state.
4. Replacing a dirty selection requires consent. Cancel retains corrections and policy. Changes in settings take effect on a fresh load. No operation payload changes. This is an operational display filter, not a security boundary.
