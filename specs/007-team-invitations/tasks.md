# Tasks: Team Account Administration

**Feature**: `007-team-invitations` · **Status**: T017–T029 complete for implementation, local verification, and independent review. Hosted adoption remains open. [Spec](spec.md) · [Plan](plan.md)

T001–T016 belong to the superseded email-invitation plan. Their original wording and checkbox history remain at Git revision `97000fac531308f0a4a13e0eee932260dc868650`. New tasks begin at T017.

## Hosted provisioning increment — source/local only

[Approved scope, contracts and proof plan](plan.md#hosted-provisioning-after-migration-five--sourcelocal-increment), clean base `7922a06da1dd694f155893bd573051a50121f35f`. Preserve T017–T029 as historical local evidence.

- [x] T030 Map the current configuration/transport/release boundary, verify official secret-key header guidance and record the bounded plan before source changes.
- [x] T031 Implement explicit exact-five hosted runtime opt-in, actual-value commitment/protected marker, secret-safe offline preparation and apikey-only secret-key account creation; preserve local and historical no-authority paths.
- [x] T032 Carry independent provisioning intent through the existing protected-main release and require matching candidate/final proof. Correct only the proven post-five historical current-predecessor prerequisite; keep complete lineage and no-effect refusals.
- [x] T033 Run affected config, transport, HTTP, release and packaging regressions plus emitted runtime/release smoke; record exact failures/results and secret-safe negative evidence.
- [x] T034 Exercise existing isolated real 007 account creation for both roles, new login, Owner-session preservation and Member denial, including existing web functional/browser acceptance. Distinguish native Auth from synthetic hosted-gateway transport.
- [x] T035 Record the shortest safe future owner setup, exact source/check freeze and limitations; hand back SOURCE_FROZEN / READY_FOR_REVIEW without publication, provider actions or starting review.
- [ ] T036 Separately authorized coordinator review, publication/new checked artifact, protected release and actual hosted Team acceptance. This operational gate is not completed by local tests or this writer's freeze.

Current local evidence and the owner checklist are in the plan's hosted-increment receipt. T030–T035 are source/local completion only; the new independent review and every hosted operational gate remain T036, unchecked.


## Phase 1 — Foundation and interfaces

- [x] T017 Confirm the implementation grant and shared file/fixture ownership in `specs/007-team-invitations/plan.md`. Validate supported admin create, account confirmation, identifier matching, correlation/reconciliation and credential boundaries against the pinned Auth fixture before depending on them. Record outcomes and approved retention/reconciliation constraints. **FR-010–FR-012, FR-014–FR-015; SC-004, SC-006–SC-007.**
- [x] T018 Define exact roster/create/reconciliation/role-change operations and safe outcomes in `specs/001-connectivity-foundation/contracts/openapi.json`. Require `displayName` in the create schema and document its validation. Coordinate API and web generation through their existing scripts and preserve current Member capabilities and existing invitation contracts. **FR-009–FR-014; SC-004–SC-007.**
- [x] T019 Add bounded fixture coverage in `apps/api/tests/app-foundation.integration.test.ts`, using `apps/api/tests/app-auth-fixture.ts` for real Auth and isolated PostgreSQL. Prove both roles, preservation of existing identities, name validation, same-key changed-name conflict, replay after self-name changes, duplicate and partial-outcome cases, and authorization/secret boundaries. Use focused fault injection for ambiguous effects with explicit fixture labels. **FR-010–FR-015; SC-004–SC-007.**

## Phase 2 — US1: Provision an account and sign in

- [x] T020 [US1] Add an additive migration under `apps/api/migrations/` for the durable provisioning claim and workspace/identifier uniqueness, retaining the validated initial display name for reconciliation under the existing migration history and transaction/ACL conventions. Prove new and preexisting state remain consistent. **FR-011–FR-012, FR-014; SC-006–SC-007.**
- [x] T021 [US1] Add the exact protected create/reconciliation operation in `apps/api/src/app-foundation/transport/controller.ts`, the Owner-only capability in `application/policy.ts` and provisioning in `application/service.ts` and `adapters/auth-admin.ts`. Handle confirmed/unknown effects, recheck current actor authority under the workspace lock, commit the new profile's validated Display name with membership/audit/attempt together, prevent replays from overwriting a later profile edit, and prove errors and diagnostics never expose the password. **FR-010–FR-014; SC-004, SC-006–SC-007.**
- [x] T022 [US1] Wire the canonical roster/create/reconciliation operations through `apps/web/src/features/app-session/app-client.ts` and exact BFF handlers under `apps/web/src/app/api/app/team/`. Exercise CSRF, origin, generation, safe error mapping, bounded input and credential redaction in the existing web functional harness. **FR-009–FR-012, FR-014–FR-015; SC-004, SC-006–SC-007.**
- [x] T023 [US1] Replace the preview in `apps/web/src/features/workspace-foundation/team-screen.tsx` and integrate the protected `apps/web/src/app/(protected)/settings/team/page.tsx`. Show the real roster and capability-aware Create account form with required Login email, Initial password, Display name and Role. Clear transient password state after submission, keep safe operation references, handle errors and provide password-free reconciliation for the same attempt. **FR-009–FR-012, FR-014; SC-004, SC-006–SC-007.**
- [x] T024 [US1] Extend `apps/web/tests/e2e/application.spec.ts` with Owner creation of both roles and actual separate-context sign-in with the supplied Display name visible on first entry, duplicate submission, roster readback, existing-account sign-in and accessible form behavior. Use the existing `app-session-fixture.ts` harness and no mailbox. **FR-009–FR-012, FR-014–FR-015; SC-004, SC-006–SC-007.**

## Phase 3 — US2: Change role and enforce current authority

- [x] T025 [US2] Wire the role-only UI change in `apps/web/src/features/workspace-foundation/team-screen.tsx` and `apps/web/src/app/api/app/team/[memberId]/route.ts`. Preserve upstream revision and last-owner conflict semantics. Extend `apps/web/tests/functional/workspace-foundation.test.ts` for meaningful denial/conflict/reload behavior. **FR-009, FR-011, FR-013–FR-015; SC-005, SC-007.**
- [x] T026 [US2] Extend `apps/web/tests/e2e/application.spec.ts` for separate-context role changes, persisted roster, changed access on the next request and Member read-only/denial. Reuse or extend `apps/api/tests/app-foundation.integration.test.ts` for direct Member/disabled denial, revision conflicts and simultaneous last-owner mutations. **FR-009, FR-011, FR-013–FR-015; SC-005, SC-007.**

## Phase 4 — Integrated verification and handoff

- [x] T027 Run the affected functional and isolated real browser journeys after separate implementation/test authorization. Record exact results, failure handling, redaction evidence and resource cleanup in `specs/007-team-invitations/plan.md`. **FR-015; SC-004–SC-007.**
- [x] T028 Arrange the separately authorized scoped implementation review through the coordinator. Record the result and any fixes/affected reruns in `specs/007-team-invitations/plan.md`. **FR-015; SC-004–SC-007.**
- [x] T029 Close `specs/007-team-invitations/tasks.md` only against evidence for both stories and the success criteria. Record hosted authorization and adoption gates in `plan.md`, including the 001 versioned migration path. **FR-015; SC-004–SC-007.**

## Dependency order

T017 → T018/T019 → T020/T021 → T022/T023 → T024. T025 follows the canonical operation and shared roster integration. T024 and T025 precede T026. T026 → T027 → T028 → T029. Serialize edits to the shared contract, Team UI and browser fixture. A read-only roster is a usable first increment. Completion requires both account creation/sign-in and current role administration.
