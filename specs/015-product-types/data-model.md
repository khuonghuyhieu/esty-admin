# Product Types data model

One workspace has zero or more product types. No supplier, shop, variant or design foreign key. Use app_private with the existing workspace boundary.

| Record | Fields and invariants |
| --- | --- |
| product_types | workspace_id, id (UUID), key (display spelling), comparison_key, enabled (boolean), revision. Primary key (workspace_id, id). Unique (workspace_id, comparison_key) including disabled entries. |
| product_type_state | One workspace revision incremented once per successful creation, rename or enablement change. A missing row starts at zero. Read state and keys consistently. |
| Orders policy | Transient workspace generation, revision, configured flag and enabled key set. When configured is false, all otherwise eligible rows pass. An empty enabled set with configured true passes none. |

Trim display keys, reject empty strings, control characters and ASCII hyphens. Proposed maximum 100 Unicode characters. Define comparison as NFC, locale-independent lowercase, then NFC on the extracted trimmed token and saved key. Use identical Node and browser fixtures. Never normalize the source SKU. Compare whole tokens. A missing delimiter, empty prefix or missing SKU gives no key.

Create at revision one. Save edits under the existing workspace lock with optimistic row revision. Reject duplicates and stale writes atomically. Cancel and failed saves leave the current policy intact. No hard delete or reset action in V1. Disable retains the row and key. Restrict runtime grants to workspace-scoped reads and required inserts and updates. No anonymous access.

Hold one validated policy in memory per current selection. Discard on new load, session or shop change, source replacement or unmount, subject to the existing dirty-selection guard. Never persist imported SKU lists. Membership and prior export records are unchanged.
