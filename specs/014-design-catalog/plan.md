# Implementation plan — Design Catalog

Proposed 2026-12-18 · [Requirements](spec.md) · [Decisions](research.md) · [Records](data-model.md) · [Contract](contracts/fulfillment.md) · [Verification](quickstart.md) · [Tasks](tasks.md)

## Summary

Keep manual catalog management and built-in and named URL sources in supplier templates. Preserve the three Orders steps. No template catalog selector, catalog export or image hosting. A missing design is a cell-level result. Product eligibility belongs to [015](../015-product-types/plan.md).

Parse CSV or the first XLSX sheet locally. Send only bounded JSON rows via `DynamicClient.importDesigns` to the Owner-only BFF and Nest endpoint. Preview against one workspace snapshot; save the same rows with its revision. Recheck the revision and all rows in one workspace transaction before writing. Reuse existing catalogs, designs, named links and revision storage. Refresh after success; require a new preview on conflict.

**Named URL follow-up** — Append migration twelve without changing the historical nine-to-eleven rehearsal below. Preserve both built-in fields and old request shapes. Roll out compatible readers before saving named mappings. Generated types represent the patterned field as a string; validate the prefix and canonical name at runtime. Enforce per-design name uniqueness after normalization in addition to schema validation. Reuse catalog revision checks, export locks and historical replay.

## Technical context and project structure

Target main at `8e6534a` or a reviewed successor. Follow ARCH-001 with the existing Next.js web application, NestJS fulfillment module, Node 24 and PostgreSQL. Keep the two Vercel applications. No new service or shared package.

1. Add a protected /design-catalog peer page in apps/web/src/app/(protected) and the existing application shell. Reuse the workspace Owner admission, keyboard navigation, readable tables and compact form controls. A catalog opens its rows. Keep name optional, URLs explicit and preserve input on validation failure. Confirm archive and return focus after cancel. Verify reference layouts at 360, 390 and 1440 pixels.
2. Extend apps/api/src/fulfillment using FulfillmentRepository.transaction, existing lock order and generated contract. Mirror every route in apps/web/src/features/fulfillment via the allowlisted dynamic client and BFF. Use POST-free reads, bounded queries and abort-aware scheduling. Keep session and URL data out of persistent caches and logs.
3. Extend template validation, projection, saved versions, JSON import/edit, examples and editor together. Only the top-level operator reads the catalog. List available names in Design Catalog → Field alongside the two built-ins. Direct selection and manual Other URL name entry save the same `extra:<name>` field. Preserve unlisted names on reopen. Existing Source, Lookup, CSV and XLSX semantics stay unchanged. Reject unsupported mapping shapes before writes.
4. After item selection and routing, load matching assets only for templates using the operator. Walk active asset pages at one revision using the existing request budget. Match in memory against at most 20 selected original strings, keep only matched entries, discard each page and stop on stale scope. Never stream file SKUs to lookup endpoints. Do not show missing-value errors until loading completes. Show a retry on failed reads. Clear results on selection, shop, template or session changes.
5. Project file cells locally. For connected Etsy orders rebuild facts under the existing authorized preview using fresh transaction SKUs and a consistent catalog snapshot. Reconcile with the displayed revision before consent. Explicit editable overrides take precedence and pass ordinary validation. On revision drift, invalidate confirmation, preserve edits as references and request fresh review. Compare the mapped revision under lock at reservation and each commit. Completed groups retain exact replay. Unaffected legacy operations require no new field.

## Shared PR plan for 014 and 015

2026-12-18 · Planning baseline `origin/main@8e6534a`. These labels identify proposed review units. No PR numbers, deployment or SQL execution are implied. Include both planning packages with D1 for review. Recheck the integrated main revision and accepted hosted history before assigning migration IDs.

**Delivery order** — D1 → D2 → B1 → (B2 and B3) → F1 → (F2 and F3). The arrows govern integration and release. Start D1 and D2 together, with D2 based on D1. Freeze candidate migration bytes before pinning the bridge. B1 can prepare both contracts during migration review. Once contracts are stable, BE can use disposable upgraded databases and FE can use generated fixtures in parallel. Neither needs production data. Keep shared edits under one writer per file and replay dependent checks after each merge.

| PR | Scope and review evidence | Release decision |
| --- | --- | --- |
| D1 · Schema compatibility | Package the current nine migrations only. Register a new, narrowly scoped compatibility path for exact nine and eleven. Pin the ordered hashes from the D2 candidate. Test current Orders, Suppliers and immutable downloads on both endpoints, reject ten, wrong grants and drift. | Deploy the approved predecessor-compatible runtime first. Confirm readiness on nine and retain its recovery artifact. No SQL or feature activation. |
| D2 · Both migrations | Append Product Types then Design Catalog as two independently readable files in one atomic maintenance transaction. Include manifest, controller, workflow admission, fixtures and strict target readiness. Rehearse fresh install, upgrade and injected failure of the second file. | Prioritize the maintenance window immediately after D1 readiness. Verify exact eleven before promoting the strict runtime. Do not wait for B1 or UI. |
| B1 · Shared API contract | Own canonical OpenAPI and both generated clients. Include policy pages, catalog records, assets, operator and optional revision. Prove old requests and stored layouts remain readable. | Merge after D2. No separate feature deployment. |
| B2 · Product Types API | Owner-only creation, editing and enablement, workspace uniqueness, revision and policy snapshots. Test races, authorization, empty and disabled cases. | Develop alongside B3. Keep writes unavailable until filtering clients are ready. |
| B3 · Design Catalog API | Owner management, asset pages, exact SKU projection, template validation, stale reservation and commit checks, retry and original replay. Test old and new layouts with both sources. | Deploy B2 and B3 together after integrated checks. Verify API health and old-client compatibility before FE rollout. Keep new mapping writes closed until readers are ready. |
| F1 · Shared web integration | Own BFF and client validation, shared navigation registration and compatible template readers. Prepare protected routes without exposing unfinished pages. Validate malformed pages, access and session changes. | Merge shared code first. Keep navigation hidden for unavailable features. |
| F2 · Product Types UI and Orders filtering | Management page and filtering before selection for API, CSV and XLSX. Verify six-item fixture, dirty reload, later pages, empty and retry states. Preserve the original SKU. | Enable filtering before settings writes. Verify no keys preserves existing behavior. |
| F3 · Design Catalog UI and mapping | Catalog and row management, archive and restore, URL mapping, file projection and stale review. Verify a mixed BG export and exact historical downloads. | Enable mapping saves only once all readers understand them. Run the combined journey below. |

### Early database release

- Proposed history after nine is `1796860800004-product-types` followed by `1796860800005-design-catalog`. See [Product Types records](../015-product-types/data-model.md) and [Design Catalog records](data-model.md). Add five workspace tables and nullable `supplier_groups.catalog_revision`. Preserve current rows, assignments, claims, templates and files. No seed, backfill or new default filtering.
- D1 and D2 share the migration registry, CI admission and release tooling. Serialize these edits. Use the existing seven-to-nine pattern as a reference only. The current registry has no nine-to-eleven path. Any candidate byte or baseline change requires recalculating pins, rebuilding and rechecking compatibility before maintenance.
- Require a fresh protected release record, approved maintenance and recovery inputs, exact preflight history and grants. Ordinary BE Deploy runs no SQL. On failure before commit, prove nine and unchanged grants. On uncertain commit, inspect the journal and durable state before any retry. Stop on partial history. After commit, independently verify ordered hashes, runtime and denied privileges, strict readiness, unchanged old downloads and the accepted deployment identity. Record evidence in PROJECT_STATE.md. Keep the compatible build available on eleven. Never drop new data to roll back.

### Integration and activation

B1 owns generation. B2 and B3 serialize registration and shared HTTP fixtures. F1 owns shared routes, shell and transport. F2 and F3 serialize Orders panel and integrated fixture changes. Assign the final combined smoke to the last FE merge. Use one FE delivery if both are ready. F2 can ship first provided F3 controls remain hidden. Each release must document how writes stay closed until compatible readers are live, including older sessions. If independent gating is unavailable, bundle the affected components before activation.

Test `Handbag-XMAS_01-BG` through Etsy API, CSV and XLSX. Filter on Handbag, retain the complete literal SKU for design matching and route BG to its sole active template. Verify Design URL and Mockup URL independently, then exclude a disabled type and replay the earlier original. Roll back to compatible readers after activation. Suspend new selections or mapping writes if compatibility cannot be maintained.

The existing fulfillment transition registry pins predecessor and target digests. Derive new digests from the actual ordered manifest, verify runtime rights and supply both predecessor compatibility and strict-target tests. Reject mismatched history, permissions and unsupported jumps. Keep existing strict-nine regression fixtures and historic digests intact. Record actual authorization and readiness separately before any hosted change.

## Constitution check

Pre-design and post-design checks align with the existing monorepo, one contract, authorized workspace access and testable vertical journeys. No structural exception. Local and hosted verification remain future gates.

## Parallel implementation handoffs

One worktree per review unit starts at the common planning commit. All workers consult both feature contracts. Send interface changes to consumers and the coordinator before relying on them. Record exact file paths, revision or hashes, data shapes, tests and remaining assumptions at each handoff. Changes after freeze invalidate affected consumers' results. Integrate dependencies in the order above and rerun checks on the combined tree.

| Producer → consumers | Interface and ownership |
| --- | --- |
| D2 → D1, B2, B3 | D2 owns migration bytes, manifest and staged upgrade fixtures. Share SQL names, types, revision initialization, exact ordered hashes and grants. D1 owns transition registry, validation, bridge and release admission. Both must agree before maintenance. |
| B1 → B2, B3, F1, F2, F3 | B1 alone edits OpenAPI and generated clients. Share type names, page shape, nullable fields, revision conflicts and operator identity. Consumers use matching fixtures until generated files are integrated. |
| B2 → B3, F1, F2 | B2 supplies policy controller registration and tests. B3 owns common Nest registration. An unconfigured workspace passes all otherwise eligible rows. Configured with no enabled keys passes none. |
| B3 → F1, F3 | Distinguish record and workspace revisions. Bind catalog-dependent groups to the workspace snapshot. Preserve the existing shape for unrelated groups. Verify old replay and missing assets separately. |
| F1 → F2, F3 | F1 owns shared transport, validators, route registration and shell. Agree on client methods and route names before wiring pages. Feature owners use separate test files. |
| F2 → F3 | F2 filters upstream of the review panel and preserves literal SKU, identity, pagination and blocked states. F3 owns the panel and full-SKU match. Product prefix normalization never modifies the string used for asset lookup. |

The coordinator owns shared integration suites, final documentation and release evidence. Report blockers without editing a sibling's files. No worker independently publishes, migrates hosted data or changes existing services.
