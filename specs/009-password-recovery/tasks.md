# Tasks: Owner-Assisted Member Password Reset

**Feature**: `009-password-recovery` · **Status**: T015 native provider proof complete; T016 blocked on supported non-commit/late-request recovery. Owner-directed source freeze for scoped Luna review. No reset implementation or feature-completion claim. [Spec](spec.md) · [Plan and evidence](plan.md#native-provider-proof-and-design-freeze--2026-12-01)

T001–T014 belong to the superseded email-recovery plan. Their original wording and unchecked state are available at Git revision `97000fac531308f0a4a13e0eee932260dc868650`.

## Phase 1 — Provider proof and design gates

- [x] T015 Under a later fixture grant, verify supported Supabase Admin password update and target-session invalidation using the pinned Auth fixture in `apps/api/tests/app-auth-fixture.ts` and `apps/api/tests/app-foundation.integration.test.ts`. Record credential scope, password and refresh behavior, denial of unexpired old sessions through app admission, and effects on unrelated sessions in `specs/009-password-recovery/plan.md`. **FR-011–FR-015 · SC-004–SC-006.** Completed under the owner's native-fixture substitution: unmodified GoTrue v2.197.0 source, owned PostgreSQL, existing compiled Nest admission; provider 8/8 scenario groups. The referenced synthetic peer is not real Auth proof. No permanent test/application source was changed.
- [ ] T016 Resolve the exact operations, concurrent role/target checks, fail-closed admission during partial outcomes, attempt state and approved reconciliation in `specs/009-password-recovery/plan.md`. Require evidence for confirmed phases and a safe outcome if the provider cannot support old-session invalidation. Confirm implementation, fixture and shared 007 Team ownership before code. **FR-009–FR-015 · SC-004–SC-007.**
- [ ] T017 Under the coordinated contract grant, define the protected Member reset operation and sanitized outcomes in `specs/001-connectivity-foundation/contracts/openapi.json` and regenerate FE/BE consumers using their existing scripts. **FR-009–FR-014 · SC-004–SC-007.**

## Phase 2 — US1: Reset a Member from Team

- [ ] T018 [US1] Add meaningful backend coverage in `apps/api/tests/app-foundation.integration.test.ts` for active Owner authority, direct Member denial, Owner targets, foreign or stale targets, concurrent target promotion, credential redaction and preserved roles/status. **FR-010–FR-011, FR-013–FR-015 · SC-005–SC-006.**
- [ ] T019 [US1] Implement the approved reset operation in `apps/api/src/app-foundation/transport/controller.ts`, `apps/api/src/app-foundation/application/service.ts` and `apps/api/src/app-foundation/adapters/auth-admin.ts`. Enforce trusted target identity and current roles at the effect boundary, preserve membership and apply safe audit and partial-outcome handling. **FR-010–FR-014 · SC-004–SC-006.**
- [ ] T020 [US1] Wire the approved fixed operation through `apps/web/src/features/app-session/app-client.ts` and the Team BFF under `apps/web/src/app/api/app/team/`. Extend existing functional coverage for protected transport, target/revision validation, no password exposure and safe uncertain outcomes. **FR-009–FR-010, FR-013–FR-015 · SC-005–SC-007.**
- [ ] T021 [US1] Add the Owner-only Member-row action in `apps/web/src/features/workspace-foundation/team-screen.tsx`. Use a transient password field and accessible confirmation, denial and partial-outcome states. Serialize edits with 007. **FR-009–FR-010, FR-013–FR-014 · SC-005–SC-007.**

## Phase 3 — US2: Invalidate prior sessions and prove fresh login

- [ ] T022 [US2] Implement the approved target-session invalidation and reconciliation approach at the existing API Auth and admission boundaries in `apps/api/src/app-foundation/`. Extend `app-foundation.integration.test.ts` to verify two prior sessions, no hidden password replay, lost acknowledgements, protected-access denial before expiry and no effects on unrelated accounts. **FR-011–FR-015 · SC-004–SC-006.**
- [ ] T023 [US2] Extend the existing `apps/web/tests/e2e/application.spec.ts` and 006 fixture for actual Owner reset → old password and prior sessions denied → normal new-password sign-in as the same Member. Verify the role/identifier remain intact, access denial boundaries, safe UI outcomes and keyboard/narrow-screen behavior. **FR-009–FR-015 · SC-004–SC-007.**

## Phase 4 — Integrated evidence and handoff

- [ ] T024 Run authorized affected functional and isolated browser journeys using the existing 006 lifecycle. Record actual results, sanitized evidence, known limits and owned cleanup in `specs/009-password-recovery/plan.md`. **FR-015 · SC-004–SC-007.**
- [ ] T025 Coordinate the separately authorized implementation review, address confirmed findings and record affected rechecks in `specs/009-password-recovery/plan.md`. **FR-015 · SC-004–SC-007.**
- [ ] T026 Close the implemented scope in `specs/009-password-recovery/tasks.md` only with evidence for both stories. Record the separate hosted acceptance and rollout requirements through the existing 001 path. **FR-015 · SC-004–SC-007.**

## Dependencies

T015 → T016 → T017. T017 precedes T018–T022, with backend outcome handling and session invalidation integrated before claiming any completed reset. T020 precedes T021. T019, T021 and T022 precede T023 → T024 → T025 → T026. The real Team UI depends on 007. Serialize shared Team, contract and browser-fixture edits.

## Current gate receipt — 2026-12-01

- **T016 remains open:** marker/lost-ack proof 5/5 and real late-provider-request proof 4/4 establish both a confirmed-commit reconciliation candidate and the missing terminal no-effect fence. An absent marker and unchanged user timestamp can precede a later commit. A submission-record/crash-before-send cannot safely release a hold through that observation alone.
- The owner explicitly directed **no indefinite hold and no timeout release**, then froze this lane at provider evidence plus the documented blocker. A supported fencing/recovery design needs a decision before source implementation. No Auth managed-schema change, hosted action or blind password replay is authorized by that decision gate.
- T017's separate-worktree additive contract/consumer grant is recorded, but its T016 prerequisite is not satisfied. T017/T018/T019/T022 were not implemented. Existing last-owner protection and unrelated membership mutations must survive any future DB-boundary hold. Merge priority is 010 → 007 → 008 → 009; regenerate consumers after synchronization.
- T020/T021 and full T023–T026 remain deferred for the real 007 roster and integrated checks. Coordinator-run review of this provider-proof/blocker increment does not complete T025's implementation review.
- Verification: API build exit 0; provider 8/8, marker 5/5, late-request 4/4 standalone scenario groups; no permanent reset tests or browser E2E. Initial setup/assertion failures, exact commands, native-environment limits, sanitized receipts and owned cleanup are recorded in the plan.
- **SOURCE_FROZEN / T016_BLOCKED / READY_FOR_SCOPED_LUNA_REVIEW.** Only plan/tasks were edited by this increment; imported approved spec/checklist are preserved. Application source, shared contracts/generated consumers, hosted settings and shared documents remain unchanged. Coordinator starts Luna; OMP did not.
