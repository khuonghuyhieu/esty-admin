# Design Catalog implementation tasks

[Plan](plan.md) · [Spec](spec.md) · [Acceptance](quickstart.md). Paths relative to integrated main. The shared D2 release applies 015 before 014 in one transaction. Verify the next exact migration rather than assuming a schema count.

## Sheet import follow-up (FR-02a)

- [x] T023 Define the Owner import endpoint and regenerate API types, web types and runtime schemas.
- [x] T024 Locally verified CSV and first-sheet XLSX parsing, literal codes, headers, blank preservation, link validation and request limits. Fixed and rechecked the review finding about formulas on ignored sheets.
- [x] T025 Locally verified Owner-only transport and transactional preview/apply, issue reporting, no-op imports, rollback and stale revisions.
- [x] T026 Locally verified the import dialog and live BFF → Nest → PostgreSQL journey after catalog export, including reload and retained links.

## Named URL follow-up

- [x] T019 Extend OpenAPI and regenerate API and web clients for optional named links and `extra:<name>` mappings.
- [x] T020 Locally verified migration twelve, legacy PUT preservation, explicit clear, canonical name limits and URL validation through the API and editor.
- [x] T021 Locally verified reordered and missing names, locked Back URL review, SKU-free save payload, exact CSV bytes and immutable downloads after archive.
- [x] T022 Locally verified 50 extra links plus both built-ins, rejection of 51 extras, direct Field selection, manual Other URL name entry and exact locked Back export from the last entry.

## PR ownership

Follow the [shared release order](plan.md#shared-pr-plan-for-014-and-015). Phase headings below group acceptance cases. They do not prescribe task execution order. Close split tasks only after every listed part passes.

| PR | Task scope |
| --- | --- |
| D1 | T001, T003 compatibility, T018 recovery design |
| D2 | T003 migration and strict target, T018 maintenance proof |
| B1 | T002 |
| B3 | T004, T006, T009 API, T010, T012 API, T015, T016 |
| F1 | T005, T007 navigation registration, T011 compatible readers |
| F3 | T007 page, T008, T009 web, T011 editor, T012 web, T013, T014, T017, T018 final rollback proof |

## Phase 1 — Setup

- [ ] T001 Record the integrated predecessor and schema transition prerequisites from apps/api/scripts/ci-migrations.ts in PROJECT_STATE.md. Verify compatible readers for persisted mappings before enabling writes.
- [ ] T002 Add catalog, design, asset paging, operator and optional group revision schemas to specs/001-connectivity-foundation/contracts/openapi.json per [contract](contracts/fulfillment.md). Generate API and web types, preserving old shapes. FR-01, FR-05, FR-06.

## Phase 2 — Foundation

- [ ] T003 Register a new exact transition in apps/api/src/config/fulfillment-transition.mjs and schema-transition.ts, preserve historical pins, adapt apps/api/tests/management-fixture.ts and apps/api/scripts/fulfillment-local-check.mjs for the target. Add apps/api/migrations/1796860800005-design-catalog.mjs per [model](data-model.md), regenerate manifest and update migration admission in apps/api/scripts/ci-migrations.ts. Test prior history, immutable groups and grants in apps/api/tests/supplier-release.test.ts. FR-01, FR-03, FR-06.
- [ ] T004 Implement authorized storage and snapshot paging in apps/api/src/fulfillment/design-catalog.ts. Register controllers in apps/api/src/fulfillment/fulfillment.module.ts. Enforce exact code identity across catalogs, parent state and concurrency under lock. FR-01, FR-02, FR-03.
- [ ] T005 Extend apps/web/src/features/fulfillment/dynamic-contract.ts and dynamic-client.ts with route, query, generation and response guards. Add denial and cursor tests in apps/web/tests/functional/dynamic-fulfillment.test.ts. FR-01, FR-06.

## Phase 3 — US1 Manage designs manually (P1)

Goal and independent check — Create a catalog and unnamed design, reopen, edit and reject exact cross-catalog duplicates without a shop.

- [ ] T006 [P] [US1] Cover concurrent creation, authorization, archive code reservation and exact text in apps/api/tests/supplier-http.test.ts. FR-01, FR-03.
- [ ] T007 [P] [US1] Add apps/web/src/app/(protected)/design-catalog/page.tsx and navigation in apps/web/src/features/application-preview/application-shell.tsx and apps/web/src/features/fulfillment/navigation.ts. Build the two-level manual editor, search, URL checks and Cancel in apps/web/src/features/fulfillment/design-catalog-screen.tsx. FR-01, FR-02, FR-03.
- [ ] T008 [US1] Extend apps/web/tests/supplier-preview/setup.spec.ts and probe.ts for disconnected management, optional fields, keyboard access and absence of catalog export. FR-01, FR-02, FR-03.

## Phase 4 — US2 Populate supplier cells (P1)

Goal and independent check — Map O and Q once. Use seeded designs from two catalogs and compare reviewed and downloaded cells across three sources.

- [ ] T009 [P] [US2] Test exact string, Unicode, numeric XLSX, blank, locked, editable, mockup isolation and lookup failure cases in apps/web/tests/functional/design-catalog.test.ts and apps/api/tests/fulfillment-projection.test.ts. FR-04, FR-05.
- [ ] T010 [P] [US2] Extend apps/api/src/fulfillment/definitions.ts, projection.ts, management-definition.ts and order-runs.ts with explicit operator validation, fictitious examples, fresh SKU matching and bound preview revision. FR-04, FR-05, FR-06.
- [ ] T011 [P] [US2] Add built-in and named URL mapping in apps/web/src/features/fulfillment/template-rules.tsx, supplier-setup.ts and dynamic-setup.ts. Verify validation, preset JSON, example and reopen in apps/web/tests/functional/template-json.test.ts. FR-05.
- [ ] T012 [US2] Verify unmodified API text through apps/api/src/fulfillment/service.ts and apps/web/src/features/fulfillment/client.ts. Preserve literal text in apps/web/src/features/fulfillment/etsy-file.ts, distinguish conflicting duplicates, and resolve paged assets in order-projection.ts and order-routing-panel.tsx. Handle pending, retry and stale state. Carry the revision in order-operations.ts and dynamic-orders.ts. FR-04, FR-05, FR-06.
- [ ] T013 [US2] Extend apps/web/tests/order-routing/production.test.ts and apps/web/tests/supplier-preview/setup.spec.ts for BG mapping, newly added catalogs, field validation and privacy. FR-04, FR-05, FR-06.

## Phase 5 — US3 Retire designs and protect history (P2)

Goal and independent check — Archive and restore a seeded parent and child. Race an edit against a review and verify prior downloads.

- [ ] T014 [P] [US3] Add restore, retained child flags, archive confirmation and stale edit handling in apps/web/src/features/fulfillment/design-catalog-screen.tsx and apps/web/tests/supplier-preview/setup.spec.ts. FR-02, FR-03.
- [ ] T015 [P] [US3] Persist and compare catalog revisions in apps/api/src/fulfillment/runs.ts, operations.ts, operation-snapshots.ts and operation-store.ts. Test stale reserve, mid-commit change, retry and exact replay in apps/api/tests/fulfillment-operation-store.test.ts. FR-04, FR-06.
- [ ] T016 [US3] Verify old and new HTTP payloads, stale file and Etsy operations, privacy and original hashes in apps/api/tests/fulfillment-orders-http.ts. FR-06.

## Phase 6 — Integration

- [ ] T017 Extend apps/api/tests/supplier-bff.test.mjs with an authorized manual save through mixed export. Run [acceptance](quickstart.md) and record SC-01 to SC-03, viewport and access evidence in PROJECT_STATE.md.
- [ ] T018 Prove compatible rollback and migration checks in apps/api/scripts/release.ts and document repeatable validation in README.md before separate release authorization.
