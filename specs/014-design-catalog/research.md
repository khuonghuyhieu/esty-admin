# Design Catalog decisions

Source baseline for all paths is origin/main at `8e6534a`. These are design decisions for implementation.

| Source observation | Decision and reason | Alternative considered |
| --- | --- | --- |
| Web fulfillment `etsy-file.ts` calls `text(get("sku"))`, which trims and stringifies numbers. `etsy-workbook.ts` already reads untrimmed strings and tags numeric cells. | Keep a separate transient original SKU string before conversion. Distinguish duplicate rows differing only in that text. Require text for exact XLSX matches. | Reusing the display SKU could apply another customer's artwork. |
| API `service.ts` returns item.sku. `order-runs.ts` constructs facts from fresh transaction data and derives mockupFront from the purchased image. | Preserve original API text from provider through picker and review. Introduce a distinct catalog mapping. | Reusing mockupFront changes legacy output. Replacing existing lookups breaks saved definitions. |
| File review stays local. `operations.ts` validates final cells and identifiers. Web `dynamic-transport.ts` caps requests at 512 KiB and responses at 2 MiB. | Stream bounded active catalog pages to a session-local exact matcher for catalog columns only. Retain matches for selected items only. | Posting file SKUs would disclose additional file facts. Downloading a single unlimited catalog risks truncation. |
| API `operation-store.ts` reserves and commits separately. `operation-snapshots.ts` persists group bindings. | Use a workspace catalog revision for new mapped groups. Compare under the existing lock on reserve and commit. | A client refresh alone misses concurrent edits. Per-design fingerprints would disclose file associations. Workspace revision may require refresh after unrelated design changes. |
| Nine migrations ship on main. `scripts/migration-files.mjs` verifies exact files and checksums. | Append one migration with new grants and reservation metadata. Exercise release compatibility before rollout. | Rewriting an applied migration invalidates history. |
