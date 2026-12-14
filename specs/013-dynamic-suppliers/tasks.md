# Tasks: Dynamic Supplier & Fulfillment

Proposed backlog only. [Spec](spec.md) · [Plan](plan.md) · [Evidence](research.md) · [Model](data-model.md) · [Contract](contracts/fulfillment.md) · [Acceptance](quickstart.md)

## PR dependency map

Logical review units, not GitHub numbers. PR0 is documentation only. Start PR1–PR3 independently from #60; downstream work uses local prerequisites, not a hosted deploy per PR.

| PR | Requires | Scope and checks |
| --- | --- | --- |
| PR1 `test/013-bp-baseline` | #60 | T001 BP golden fixtures and regression tests; T002 dependency assessment only. |
| PR2 `feat/013-supplier-db` | #60 locally; PR4 merged before merge | T003–T004 migration, generated manifest and database compatibility tests. Freeze the local candidate for PR4. Strict-seven target controls are not in this candidate; integrate and verify them after PR4 merges and before PR2 merges. |
| PR3 `feat/013-bp-layout` | #60 | T011 pure BP descriptor extraction, T006 schema and codegen only; golden layout/byte tests, no endpoint. |
| PR4 | Frozen PR2 hashes, six-entry base | Separate deployment bridge prerequisite below; no seventh migration in this PR. |
| PR5 | PR1–PR4 | T005, BP T006–T007, T008–T010, remaining T011 endpoint and T012–T014 API/BFF/web. Verify BP for existing workspaces and those created after migration. Require SC-01 and compatibility rollback proof before mixed writes. |
| PR6 | PR5 | T018/T020 evaluator and renderer; T015/T016 conformance, parsed bytes and bounds. Complete T002, including artifact verification, before XLSX packaging. |
| PR7 | PR6 | T019/T021, T022 directory/version reads, runs, preview, operations, keys, close, history and outputs through API/BFF/client. T015 races/recovery, T016 BFF limits and T026 read cases. |
| PR8 | PR7 | T023–T025 Orders and history UI with seeded definitions; remaining T016 browser cases, T017 E2E and SC-02. |
| PR9 | PR7, PR6 renderer | T029/T030 setup API/BFF/client: supplier, assignment, template, draft, diff, test and publish; remaining T026 and T027 BFF cases. |
| PR10 | PR9 and PR8 | T031–T032 setup UI, remaining T027 import/validation, T028 E2E and SC-03. |
| PR11 | PR8 and PR10 | T033–T034 integrated persistence, rollback, all journeys and SC-04. |

**Physical PRs.** Split each of PR5, PR7 and PR9 into A (backward-compatible backend and inert schemas) and B (dependent BFF, client and web). Split T006/T007/T022/T030 by endpoint with contract, ingress, BFF and negative tests in the owning slice; never register a future route. PR8 and PR9 may overlap only on disjoint paths. Serialize handoffs for shared repository/controller, OpenAPI and generated files, handlers/client, suites, lockfile and release controls.

**Merge gates.** Require BE required checks on the PR, then BE CI on updated `main` after merge. Group compatible backend changes for release; CI does not deploy. Manually authorize BE Deploy for unchanged schema or BE maintenance for migration with approved packet, artifact and window. Vercel Git may deploy frontend on merge: do not merge PR5B, PR7B, PR9B, PR8 or PR10 until every API it needs is served and verified on the hosted backend.

**Release gates after #68 and #71.** The PR4/PR2 rows describe source order, not pending edits to seven. Strict seven and the six-to-seven bridge are distinct builds. Follow the [access rollout](plan.md#access-rollout) for predecessor verification, approval choices and each new bridge/strict pair. Never reuse the six-to-seven selector for a successor. Keep migration seven unchanged.

**Access acceptance within existing tasks** ([role matrix](data-model.md#runtime-access)): On 2026-12-14 the owner selected two transitions for development: BP gap repair, future bootstrap and scoped downloads first; simultaneous PR7 and PR9 database authority second, subject to the proofs below. Exact grants, SQL execution, releases and activation still require specific approvals.

- PR5A — T005/T012 implement the approved successor seed and reader rights; T013 implements authenticated dual history. T003/T008 extend `apps/api/tests/supplier-access.test.ts` and API coverage beyond the temporary grant: verify durable postflight, fresh and gap bootstrap, exact hashes, disabled assignments, wrong scope, both legacy inserts and denied dynamic writes. Do not count fixture SQL as a working endpoint.
- PR7A — T019/T021/T022 map execution queries to columns. T015 proves authorized transitions, concurrent exclusion, recovery and denied setup under execution-only rights. PR9A — T029/T030 map setup queries separately; T026 proves publication races, stale receipts and immutable records. Verify PR7 alone, PR9 alone and both together on disposable targets before granting both at one commit. Require independent approval for each capability. Use the [three-transition fallback](plan.md#access-rollout) only if approvals diverge, including when PR9 authority requires hosted PR7 proof.
- T033/T034 rehearse each chosen transition, effective role checks and strict-target rollback with saved mixed data before activation. Repeat under real runtime/operator identities on disposable fixtures, not migration authority. Require expected denials (`42501` for forbidden SQL), unchanged hashes and no reopened claims. Hosted verification and owner approvals remain separate.

## Format and path conventions

Unchecked means not implemented or verified. Paths are repository-relative; new files are proposed. `[P]` marks independent work within a phase. Use the contract's exact bounds, closed shapes and errors for every endpoint. Test first; no production or external actions.

## Phase 1: Setup

- [ ] T001 Capture synthetic #60 golden CSV bytes, complete headers, two adjacent large transaction IDs, assignments, catalog, edits, pending confirmation and history in `apps/api/tests/fulfillment-fixture.ts` and `apps/web/tests/e2e/fulfillment-fixture.ts`.
- [ ] T002 Approved for local work on 2026-12-14: pin `fflate@0.8.4` directly in `apps/api/package.json` to match web, limit `package-lock.json` changes to that pin and verify the packaged dependency with `apps/api/scripts/artifact.ts` before XLSX packaging.

## Phase 2: Foundational prerequisites

- [ ] T003 In `apps/api/tests/fulfillment.test.ts` gate migration on both unchanged legacy INSERT shapes, output-only success, both-null/both-set rejection, old and new foreign keys, cross-workspace denial, session revocation and shared exclusion. Verify compatibility rollback reads and hashes before enabling writes.
- [ ] T004 Preserve the merged `apps/api/migrations/1796860800001-dynamic-suppliers.mjs` and its manifest prefix. For approved successors only, append versioned changes and refresh `apps/api/src/generated/migrations.ts` through `apps/api/scripts/migration-manifest.mjs`. Preserve all existing rows; enforce “exactly one of legacy batch or new output” and “identity = workspace + shop + exact Etsy transaction ID; quantity is a positive whole number, indivisible.”
- [ ] T005 Extend `apps/api/src/fulfillment/repository.ts` with workspace-first locking, existing active Owner/session checks, separate connected-shop versus historical reads, exact decimal IDs through `9223372036854775807`, both membership kinds and race-safe conflict handling.
- [ ] T006 Extend `specs/001-connectivity-foundation/contracts/openapi.json` with approved operations from the proposal and regenerate using `apps/api/scripts/codegen.mjs` and `apps/web/scripts/codegen.mjs`. Keep old discriminators and validators; do not expose unimplemented routes.
- [ ] T007 Enforce method/query allowlists, CSRF, session generation, no-store, exact response validation, cancellation and 512 KiB request/2 MiB response limits in `apps/api/src/fulfillment/ingress.ts` and `apps/web/src/features/fulfillment/handlers.ts`. Register operations only as each story lands.

## Phase 3: US1 — Keep BP working (P1, first release gate)

Goal: preserve the configured shop. Independent test: restore T001 state, resume, export one item and retrieve the original without any new supplier.

### Tests

- [ ] T008 [P] [US1] Extend `apps/api/tests/fulfillment-contract.ts` and `apps/api/tests/fulfillment.test.ts` for unchanged legacy routes, v1 layout, exact byte hashes, stale edits, changed quantity, replay and old/new membership conflicts.
- [ ] T009 [P] [US1] Extend `apps/web/tests/functional/fulfillment.test.ts` and `apps/web/tests/functional/fulfillment-bff.test.ts` for source-specific O/Q and AO, protected identities/quantity, stale sessions and withheld file facts.
- [ ] T010 [P] [US1] Extend `apps/web/tests/e2e/fulfillment.spec.ts` to resume drafts, compare all 63 cells for each source, correct/backtrack, auto-download once and retrieve unchanged history after a lost response.

### Implementation

- [ ] T011 [US1] Extract BP v1 from `apps/api/src/fulfillment/export.ts` into `apps/api/src/fulfillment/layout.ts`; serve its immutable descriptor through `apps/api/src/fulfillment/controller.ts`. Keep 15 populated positions, 48 blanks and golden UTF-8 CRLF bytes.
- [ ] T012 [US1] Project existing assignment, rules, artwork, catalog and revision in `apps/api/src/fulfillment/configuration.ts` and `apps/api/src/fulfillment/repository.ts`; retain BP identity, settings edits and disabled-state checks rather than copying them.
- [ ] T013 [US1] Protect line quantities and IDs in `apps/api/src/fulfillment/drafts.ts`, `apps/api/src/fulfillment/preview.ts`, `apps/api/src/fulfillment/export.ts` and `apps/api/src/fulfillment/file-export.ts`; reconcile incompatible draft edits, pending keys and source fingerprints. Preserve original history via `apps/api/src/fulfillment/history.ts`.
- [ ] T014 [US1] Replace independent headers in `apps/web/src/features/fulfillment/csv-columns.ts` with the served descriptor via `apps/web/src/features/fulfillment/client.ts` and `apps/web/src/features/fulfillment/handlers.ts`. Update `apps/web/src/features/fulfillment/draft-screen.tsx` and `apps/web/src/features/fulfillment/file-review.ts` for protected quantity, review, consent and single-file recovery. Run T008–T010 and gate on SC-01.

## Phase 4: US2 — Prepare several files (P1)

Goal: confirm mixed whole lines once. Independent test: use seeded published definitions in the [walkthrough](user-flow.md), without the setup editor.

### Tests

- [ ] T015 [P] [US2] Add run, preview, scoped key issuance/listing, close, replay and output contracts to `apps/api/tests/fulfillment-contract.ts`; in `apps/api/tests/fulfillment.test.ts` race both orders of close versus late reservation/commit, lost responses, reordered requests, partial failure, revoked access, stale changes and concurrent old/new writers.
- [ ] T016 [P] [US2] Test suffix, regrouping, exact ID, mapping parity, known-history-only local checks, grid digests and exact/over-limit cases in `apps/web/tests/functional/fulfillment.test.ts` and `apps/web/tests/functional/fulfillment-bff.test.ts`: 512 KiB combined request, 2 MiB whole response and individual file, 20 ZIP entries and 40 MiB each for inputs combined and archive. Assert no automatic splitting.
- [ ] T017 [P] [US2] Extend `apps/web/tests/e2e/fulfillment.spec.ts` with mixed groups, overrides, no/one/many templates, five indivisible units, deferral, stale review, partial recovery, ZIP hashes and single-output fast path. Reload before reservation with body lost, then with both body and key lost; recover without reimport or persistent file facts.

### Implementation

- [ ] T018 [US2] Add read models and versioned projection in `apps/api/src/fulfillment/definitions.ts` and `apps/api/src/fulfillment/projection.ts`. Resolve active assignments and current versions independently of input format. Implement all language-1 operators, immutable lookups, conditions and exact choice/required validation against synthetic conformance examples.
- [ ] T019 [US2] Implement Etsy runs in `apps/api/src/fulfillment/runs.ts` with revision checks, bounded four-item refresh and 120-second validation window, ordered digest and pinned group bindings. Enforce “Each selected line occurs once with its entire purchased quantity.”
- [ ] T020 [US2] Implement CSV/XLSX emission in `apps/api/src/fulfillment/render.ts` using the same ordered grid for preview and save; reject unsafe output, cap bytes and verify parsed output against independent fixtures. Reuse BP v1 serialization.
- [ ] T021 [US2] Implement `apps/api/src/fulfillment/operations.ts` and `apps/api/src/fulfillment/history.ts`: “Group state: pending → saved or failed; unknown is an observer state, not a failure.” Issue and list scoped keys before reservation, atomically fence unreserved keys and pending groups, preflight aggregate sizes, reserve disjoint manifests, lock and commit per group, freeze originals, link definite retries and expose scoped history and exact downloads.
- [ ] T022 [US2] Connect directory/version reads, runs, operations, close and outputs in `apps/api/src/fulfillment/controller.ts`, `apps/api/src/fulfillment/fulfillment.module.ts`, `apps/web/src/features/fulfillment/handlers.ts` and `apps/web/src/features/fulfillment/client.ts`; validate file types, hashes, status and continuation limits.
- [ ] T023 [US2] Implement browser-local matching and language-1 projection in `apps/web/src/features/fulfillment/file-review.ts` and `apps/web/src/features/fulfillment/etsy-file.worker.ts`. Preserve exact identifiers, reject unsafe numeric IDs over 15 digits, keep imports in memory and submit only selected final rows after consent.
- [ ] T024 [US2] Update `apps/web/src/features/fulfillment/item-picker-panel.tsx` and `apps/web/src/features/fulfillment/draft-screen.tsx`: three steps, suffix exceptions, temporary overrides, explicit whole-item subsets, exact grids and one guarded action. Preflight all groups together, persist only the issued key before submit and recover from scoped receipts. Keep old-version edits reference-only, reconfirm by destination and preserve unrelated edits.
- [ ] T025 [US2] Extend `apps/web/src/features/fulfillment/history-screen.tsx` and `apps/web/src/features/fulfillment/export-summary.tsx` for saved/failed/unknown states, safe retry, progress and original-only individual/ZIP downloads. Run T015–T017 and measure SC-02.

## Phase 5: US3 — Publish a reusable template (P1)

Goal: onboard an unfamiliar supplier independently. Independent test: configure, compare, test and publish two layouts using synthetic inputs without saving an order.

### Tests

- [ ] T026 [P] [US3] Add directory, assignment, draft/test/publish contract and functional cases in `apps/api/tests/fulfillment-contract.ts` and `apps/api/tests/fulfillment.test.ts`: duplicate codes, invalid expressions, concurrent publication, stale receipt, no membership and unauthorized access.
- [ ] T027 [P] [US3] Add bounded import, validation, suggestion ambiguity, formula/error, archive attack, conditional and lookup cases in `apps/web/tests/functional/fulfillment.test.ts` and setup allowlists in `apps/web/tests/functional/fulfillment-bff.test.ts`.
- [ ] T028 [P] [US3] Exercise sample download, omissions, compare/cancel, replacement and original retrieval in `apps/web/tests/e2e/fulfillment.spec.ts` with synthetic probes. Add, remove, reorder and duplicate columns; assert no automatic correction transfer by label/index, explicit reconfirmation and unchanged unrelated edits.

### Implementation

- [ ] T029 [US3] Implement management writes in `apps/api/src/fulfillment/definitions.ts` and `apps/api/src/fulfillment/repository.ts`. “Code: trim, uppercase ASCII, 1–32 letters or digits, unique per workspace including inactive codes.” Enforce assignment scope, version-owned lookup snapshots and “One current version per template; draft → tested → published → superseded.”
- [ ] T030 [US3] Add definition validation, normalized diffs, synthetic test generation and revision-bound publication to `apps/api/src/fulfillment/controller.ts` and `apps/api/src/fulfillment/definitions.ts`. Wire setup operations through `apps/web/src/features/fulfillment/handlers.ts` and `apps/web/src/features/fulfillment/client.ts`.
- [ ] T031 [US3] Add `apps/web/src/features/fulfillment/template.worker.ts` using bounded archive checks from `apps/web/src/features/fulfillment/etsy-workbook.ts`. Enforce 5 MiB input, 20 MiB expansion, 200 entries, 5,000 rows, 100 columns and 2,048 characters per cell. Detect formulas, validation and unsupported content before value extraction.
- [ ] T032 [US3] Extend `apps/web/src/features/fulfillment/suppliers-screen.tsx` and `apps/web/src/features/fulfillment/configuration-screen.tsx` for active assignments, version selection, sheet/range controls, ordered blanks, confirmed mappings, examples, diagnostics, download acknowledgment, diff and publish. Run T026–T028 and observe SC-03.

## Phase 6: Cross-cutting acceptance

- [ ] T033 Extend `apps/api/scripts/fulfillment-local-check.mjs`, `apps/web/tests/e2e/fulfillment-live-session.mjs` and `apps/web/tests/e2e/fulfillment-live.ts` with an isolated synthetic connected profile. Preserve existing profile safeguards. Run all three journeys through Next, Nest and PostgreSQL, including cold reload, parallel legacy saves and rollback to compatibility mode.
- [ ] T034 Run `specs/013-dynamic-suppliers/quickstart.md` including limits, redaction, keyboard, 360/1440 px, timings and SC-04. Record actual checks, skips and remaining gates in `PROJECT_STATE.md`; update `README.md` with approved runner commands only after implementation. Do not treat synthetic-only results as integrated proof.

## Dependencies and execution order

Follow the [PR dependency map](#pr-dependency-map), not numeric task order. Write failing tests first in each slice and rerun the complete story checks at its gate. US2 uses seeded definitions; US3 reuses its evaluator and renderer.

### Parallel examples

Independent test files: US1 T008/T009/T010; US2 T015/T016/T017; US3 T026/T027/T028. Keep the three sets sequential because they extend the same suites.

## Implementation strategy and traceability

US1 is the minimum compatibility increment, not completion. Enable mixed writes only after migration and rollback rehearsal. Enable setup only after test/publication and safe workbook checks. The final gate covers all stories.

| Requirements | Delivery and tests | Outcome |
| --- | --- | --- |
| FR-01, FR-02 | T001, T003–T014, T033 | SC-01, SC-04 |
| FR-03, FR-04, FR-05 | T018, T026–T032 | SC-03 |
| FR-06, FR-07, FR-08 | T016, T018, T020, T026–T032 | SC-03, SC-04 |
| FR-09, FR-10, FR-11 | T015–T020, T022–T025 | SC-02 |
| FR-12, FR-13 | T003–T005, T008, T013, T015–T017, T021–T025, T033–T034 | SC-04 |