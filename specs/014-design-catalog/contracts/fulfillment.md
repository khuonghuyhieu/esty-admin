# Proposed Design Catalog contract

Extend the canonical Feature 001 OpenAPI document during implementation. Nest prefix `/v1/app/fulfillment`, web prefix `/api/app/fulfillment`. Use existing Owner session, generation, same-origin write checks, no-store transport and strict validation. Workspace comes from the session. Unknown properties are invalid.

| Method and relative path | Request | 200 response |
| --- | --- | --- |
| GET design-catalogs | status, q, cursor, limit | Catalog page including activeDesignCount |
| POST design-catalogs/import | FulfillmentDesignImport | FulfillmentDesignImportResult |
| PUT design-catalogs/{id} | expectedRevision, name, archived | Saved catalog |
| GET design-catalogs/{id}/designs | status, q, cursor, limit | Design page for this catalog |
| PUT design-catalogs/{id}/designs/{designId} | expectedRevision, expectedCatalogRevision (parent row), code, name or null, designUrl, mockupUrl or null, optional extraUrls, archived | Saved design |
| GET design-assets | cursor, limit, optional revision | Active designs across active catalogs: code, designUrl, mockupUrl and optional extraUrls |

`extraUrls` contains up to 50 `{name, url}` objects in addition to `designUrl` and `mockupUrl`. Omit it on empty reads. Omission on PUT preserves existing links (none on create); `[]` clears them. Apply the same HTTPS validation as `designUrl`. Names are trimmed NFC, unique per design by exact case-sensitive comparison, 1–60 Unicode code points without Cc characters.

Record responses include UUID, fields and revision. Create uses client UUID and expectedRevision zero. Reuse the same identity after uncertain outcomes and read back before any explicit retry. Archive and restore use the same PUT. No file endpoints. Management search is scoped to names and codes. Suppress search terms and asset URLs in logs.

Pages carry items, nextCursor or null and workspace revision. Default 25, maximum 50. Scope opaque cursors to workspace, collection, filter, stable UUID order and revision. Bound pages by encoded bytes. Reject repeated cursors and changed snapshots. Never interpret an incomplete download as no match. A revision-only freshness probe may use limit 1.

## Sheet import

`mode` is `preview` or `apply`. Include `expectedRevision` only and always on apply. Send 1–500 rows within 512 KiB, each with a distinct source `row` (2–5001), trimmed exact `catalog` (1–120 characters), literal `code` and optional `name`, `designUrl`, `mockupUrl`, `extraUrls`. Omit blank cells. Unlike PUT, import merges named URLs without clearing omitted links.

Return `revision`, `applied`, `catalogsCreated` (distinct missing groups), `created`, `updated`, `unchanged` and `issues`. Count valid rows only. Report at most one `{row, code}` per invalid row in request order: `duplicate_code` (all occurrences), `ambiguous_catalog`, `archived`, `different_catalog`, `missing_design_url` or `too_many_urls`. Preview and any issues return `applied: false` with no writes. Stale apply returns 409 `revision_conflict`. Successful apply returns `applied: true`; advance the workspace revision once if anything changed.

## Template and export changes

- Top-level `{"op":"designCatalog","field":"extra:Back"}` selects the exact name `Back`, independent of position. Keep `designUrl` and `mockupUrl` unchanged. No catalog ID, predicate or lookup configuration. Keep ordinary source fields unchanged. Strictly validate Save, Edit JSON, presets, reopen and sample generation. Examples use invented HTTPS assets.
- For mapped file groups require `catalogRevision` in the submitted group and include it in request identity. Preserve the allowed key lists for ordinary groups. Continue sending final reviewed cells and existing identifiers only. File inputs cannot be authenticated by the server.
- Etsy previews return the authoritative revision on mapped groups. Include it in the saved run digest and compare with the review snapshot before accepting suggestions. Etsy submit continues to reference the verified run. Carry the revision into both kinds of reservation and check it at commit. A missing revision on a mapped group is invalid. Historical unbound operations retain their original shape.
- Use existing errors for invalid input (400), absent session (401), denied access (403), missing scoped record (404), duplicate or stale write (409 revision_conflict), changed export (409 stale_preview) and excessive size (413). A failed read permits retry without writes. Clear private data on denial. Exact completed replay remains available under existing access checks.
