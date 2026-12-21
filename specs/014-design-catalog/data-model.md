# Design Catalog data model

Proposed PostgreSQL relations under app_private. Use existing workspace and authorization boundaries. All foreign keys between tenant records include workspace_id.

| Record | Fields and invariants |
| --- | --- |
| design_catalogs | workspace_id, id (UUID), name (1–120 trimmed characters), archived, revision. Primary key (workspace_id, id). Empty catalogs are valid. |
| designs | workspace_id, id (UUID), catalog_id, code, optional name, design_url, optional mockup_url, extra_urls JSONB NOT NULL DEFAULT '[]', archived, revision. One mandatory parent. No cascade deletion. |
| design_catalog_state | One monotonically increasing revision per workspace. No row means revision zero. |
| supplier_groups | Add nullable catalog_revision for catalog-dependent reservations. Old and unrelated groups have null. Preserve historical immutability and existing issuance rights. |

Design Code is literal text. Reject empty or invalid storage strings. Proposed limit 2048 Unicode characters, consistent with file cell bounds. Enforce uniqueness on workspace and the exact UTF-8 bytes across all statuses. Use a fixed-size digest index for candidate lookup to avoid oversized keys, then compare original bytes under the workspace lock. A collision must never match a different code. No lowercasing or Unicode folding. Bound optional name to 120 characters and URLs to 2048 characters. Require absolute HTTPS without embedded credentials. Never fetch the URL during validation.

Create at revision one. Updates and archive/restore require the latest record revision. Lock workspace before record reads and writes. Check expected parent state on row saves. Persist each mutation and increment its row and workspace revisions atomically. Reject stale writes without partial changes. Archive changes effective availability only. Preserve child flags, links and reserved codes. A restored parent exposes only active children.

Only Owner-authorized runtime operations may read or mutate these records. Use existing least-privilege migration patterns, explicit workspace predicates and no public, anonymous or hard-delete rights. Never persist imported SKU collections, discarded files or lookup caches. Existing operation digests and immutable downloads remain authoritative.
