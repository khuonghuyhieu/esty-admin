# Product Types implementation tasks

[Plan](plan.md) · [Spec](spec.md) · [Acceptance](quickstart.md). Paths relative to integrated main. The shared D2 release applies 015 before 014 in one transaction. Reallocate the timestamp if taken.

## PR ownership

Follow the [shared release order](../014-design-catalog/plan.md#shared-pr-plan-for-014-and-015). Phase headings below group acceptance cases. They do not prescribe task execution order. Close split tasks only after every listed part passes.

| PR | Task scope |
| --- | --- |
| D1 | T001, T003 compatibility, T014 recovery design |
| D2 | T003 migration and strict target, T014 maintenance proof |
| B1 | T002 |
| B2 | T004 |
| F1 | T005, T007 navigation registration |
| F2 | T006, T007 page, T008, T009, T010, T011, T012, T013, T014 final rollback proof |

## Phase 1 — Setup

- [ ] T001 Verify migration tail, strict release checks and integrated fixture commands in apps/api/scripts/ci-migrations.ts and README.md. Record the accepted starting revision in PROJECT_STATE.md.
- [ ] T002 Specify the three routes, errors and bounded page schemas in specs/001-connectivity-foundation/contracts/openapi.json per [contract](contracts/fulfillment.md). Regenerate API and web clients. FR-01–FR-03.

## Phase 2 — Foundation

- [ ] T003 Register a new exact transition in apps/api/src/config/fulfillment-transition.mjs and schema-transition.ts, preserve historical pins, adapt apps/api/tests/management-fixture.ts and apps/api/scripts/fulfillment-local-check.mjs for the target. Add apps/api/migrations/1796860800004-product-types.mjs per [model](data-model.md), update manifest and release checks in apps/api/scripts/ci-migrations.ts. Prove upgrade from the prior exact history and least-privilege grants in apps/api/tests/supplier-release.test.ts. FR-01, FR-02.
- [ ] T004 Implement authorized records and policy pagination in apps/api/src/fulfillment/product-types.ts and register routes in apps/api/src/fulfillment/fulfillment.module.ts. Test revision races and scope denial in apps/api/tests/supplier-http.test.ts. FR-01, FR-02, FR-03.
- [ ] T005 Extend apps/web/src/features/fulfillment/dynamic-contract.ts and dynamic-client.ts with exact methods, query validation and response checks. Exercise malformed responses in apps/web/tests/functional/dynamic-fulfillment.test.ts. FR-01, FR-05.

## Phase 3 — US1 Enable a product line (P1)

Goal and independent check — With no connected shop, save Handbag, reopen and cancel one edit. Reject duplicate keys. This is the management MVP.

- [ ] T006 [P] [US1] Add Owner, member, keyboard, Save and Cancel cases in apps/web/tests/supplier-preview/setup.spec.ts and probe.ts. FR-01, FR-02.
- [ ] T007 [P] [US1] Add apps/web/src/app/(protected)/product-types/page.tsx, protected route admission and sidebar selection in apps/web/src/features/application-preview/application-shell.tsx and apps/web/src/features/fulfillment/navigation.ts. Implement the editable key list in apps/web/src/features/fulfillment/product-types-screen.tsx. FR-01, FR-02.

## Phase 4 — US2 Filter supported rows (P1)

Goal and independent check — Seed the saved keys and compare the six-item fixture across three inputs. Expect two, then three after enabling Mug.

- [ ] T008 [P] [US2] Cover first token, whitespace, case, no delimiter, original SKU preservation, blocked duplicates and mixed receipts in apps/web/tests/functional/product-types.test.ts. FR-03, FR-04.
- [ ] T009 [P] [US2] Build the shared predicate, snapshot reader and cancellation in apps/web/src/features/fulfillment/product-types.ts. Use it before publishing pages in supplier-orders.tsx and parsed files in file-picker.tsx. Recompute visible counts before order-routing-panel.tsx. FR-03, FR-04, FR-06.
- [ ] T010 [US2] Extend apps/web/tests/order-routing/production.test.ts and production-fixture.ts for the three sources, dirty reload, fresh vs continuation policy and output membership. FR-03, FR-04, FR-06.

## Phase 5 — US3 Empty and failed loads (P2)

Goal and independent check — Exercise an empty workspace, all disabled, no matches, partial failure and a later matching page.

- [ ] T011 [P] [US3] Test absent settings, explicit disablement, continuation, retry, lost session and stale responses in apps/web/tests/order-routing/routing.spec.ts. FR-05, FR-06.
- [ ] T012 [P] [US3] Render distinct empty and retry states in apps/web/src/features/fulfillment/supplier-orders.tsx and item-picker-panel.tsx. Keep continuation reachable and reject incomplete policy snapshots. FR-05, FR-06.

## Phase 6 — Integration

- [ ] T013 Exercise the new policy via apps/web/tests/supplier-preview/probe.ts and run apps/web/tests/supplier-preview/playwright.config.ts with Playwright and extend apps/api/tests/supplier-bff.test.mjs for real local policy writes and exports. Complete [acceptance](quickstart.md) including viewport and SC-01 to SC-03 evidence in PROJECT_STATE.md.
- [ ] T014 Verify reader-first rollout, no-key compatibility and policy-preserving rollback under apps/api/scripts/release.ts. Document actual commands in README.md before separate release authorization.
