# Product Types decisions

Reviewed origin/main at `8e6534a`. Paths below refer to apps/web/src/features/fulfillment.

| Evidence | Decision and rationale | Alternative considered |
| --- | --- | --- |
| `supplier-orders.tsx` uses loadItems(false) for a fresh load and passes nextCursor and maxCreated for continuation. | Capture one policy at the start of each list. Filter each page before display and keep its original continuation. | Hiding the next button on zero visible items loses later matches. Auto-scanning all pages adds unbounded upstream work. |
| `file-picker.tsx` launches the same local worker for CSV and XLSX. `etsy-file.ts` validates exact IDs, conflicting duplicate lines and shipping consistency. | Keep whole-file validation first. Filter valid normalized items locally before display. Recompute visible counts from surviving rows. | Filtering raw input first can mask identity conflicts or invalid files. Separate parsers cause drift. |
| `supplier-routing.ts` handles the last hyphen. Feature 014 requires the complete source SKU. | Extract a separate first-token comparison key. Treat Product Types as a picker filter. | Rewriting sku would affect supplier assignment and artwork. Filtering at reservation would invalidate existing reviews. |
| Existing settings can be absent in a live workspace. | A verified empty configuration passes every eligible line. A saved configuration with all switches off passes none. Failures allow retry. | Treating a failed read as no configuration exposes excluded rows. |
