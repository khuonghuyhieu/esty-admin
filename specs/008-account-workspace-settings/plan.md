# Implementation Plan: Account and Workspace Settings

**Baseline implementation authorized; extended profile design awaiting approval.** The owner authorized this independent workstream in `feat/profile-settings` at base `118f01f`, preserving the supplied unstaged 008 documents. This worktree's OMP is its sole writer; no additional worker, shared documentation, Git mutation or external service is authorized. [Spec](spec.md) · [tasks](tasks.md) · [single session/BFF contract](../006-login-session/contracts/session-bff.md).

## Technical context and decisions

Reuse installed Next16/React19/Node24,006 session/caller/generated consumer, accepted005 Nest settings/audit and one PostgreSQL history. The completed FE gap inventory reports sample local state and inert Save in `settings-screen.tsx`, not API persistence. No FE re-audit, source edit or runtime check was performed for this plan.

Profile and workspace each use their own form and revisioned save. Limit the profile extension to optional Avatar and Phone number. Show the Auth identifier as read-only **Login email**. Its email format establishes no verified mailbox claim for accounts provisioned by [007](../007-team-invitations/spec.md). This bounded plan contains its research rationale, entity/interface mapping and validation guide rather than duplicating006's transport artifacts.

## Journey-to-contract and evidence matrix

Historical 005/006 evidence used the [canonical OpenAPI](../001-connectivity-foundation/contracts/openapi.json) at SHA-256 `41bc4c5f0b93085fae607b680a823a32038e07e8b8512fef54223b2d2fc333ad`. The expanded profile will require a coordinated future update to the canonical contract and generated consumers. [Retained005 receipt](../005-app-foundation/quickstart.md#actual-backend-verification-receipt): T041/T042/T043 cover persistence/reload, audit rollback/scoping and denial within config/HTTP28/28 and real Auth→Nest→DB9/9 plus affected9/9. These are historical BE results, not new checks or browser proof.

| Journey | Actual operation/schema/error | Implemented BE evidence | FE task / missing work | Joint acceptance |
|---|---|---|---|---|
| Read/save my profile | GET me → AppMe; PATCH me AppNamePatch → AppProfileResult;400 invalid_request,401,403,409 revision_conflict,503 dependency_unavailable | T041/T042/T043 self-only revisioned update/read | T003–T005: real initial state, exact self PATCH, menu revalidation | Owner and Member each save their own name, then fresh me, full reload and the profile menu agree. Login email stays read-only. |
| Manage my Avatar and Phone number | Proposed profile extension. Exact read, patch and avatar input operations pending design | Current backend profile writes support only `displayName` and revision | T013–T015 define and implement the contract, schema and image lifecycle after approval | Both roles add, replace and clear each optional field, then reload. Profile and menu agree on avatar and initial fallback. The owner of the phone number is its only reader and writer. |
| Read/save workspace | GET/PATCH workspace → AppWorkspaceResult, PATCH AppNamePatch; same errors, current403 capability denial | T041/T042/T043 Owner write/Member read and current authority | T003/T006: separate Owner form, Member read-only state, explicit conflict recovery | Owner save persists for another browser; Member direct write and demoted Owner deny |
| Conflict/partial outcome/audit | Expected revision on each separate patch; GET audit → AppAuditEventPage; scoped cursor/limit, Owner-only read | T041/T042/T043 no orphan audit on rollback, redaction and scoping | T007–T009: draft/latest separation, safe unknown result, approved acceptance reads | Concurrent stale save does not overwrite; one form's success remains true when another fails; persisted successful change has matching scoped/redacted audit |

Canonical app errors retain `{code,requestId}`.006 handles missing/current session and technical guard401 `{status:"unauthorized"}` → safe503 rather than a password loop. The existing workspace and password operations are outside the profile extension.

## Routes, fields and state transitions

| Browser route | Fixed upstream | Exact behavior |
|---|---|---|
| `/settings` | Server current me and workspace reads | Requires current006 admission; no RSC refresh/cookie writes; render sanitized real data only |
| Existing GET and added PATCH `/api/app/me` | GET/PATCH `/v1/app/me` | GET AppMe; Current PATCH body is `{displayName,revision}` and returns AppProfileResult. The profile extension will use the approved self-only contracts. Derive identity from the current session and reject caller-supplied target userId/email/role |
| GET/PATCH `/api/app/workspace` | GET/PATCH `/v1/app/workspace` | Keep AppNamePatch with displayName and revision. Return AppWorkspaceResult. Resolve the workspace from trusted server context |
| No new audit browser route | Existing GET `/v1/app/audit` from approved server-side acceptance caller | Owner-only bounded audit assertions; do not expose technical credentials/operator functions or invent an audit UI |

Reuse generated AppMe/AppProfile/AppWorkspace and result wrappers; do not flatten response envelopes into guessed DTOs. Names use current profile validation shared with 007: trim surrounding whitespace, require 1–100 Unicode code points, and reject controls and malformed Unicode. Expected revision is an integer1–2147483646. Use the email-formatted Auth identifier only for the read-only Login email field. Today's self-profile patch carries only display name and revision. Define the expanded self-profile input separately from the workspace AppNamePatch, with explicit semantics for omitted, set and cleared fields. Keep the profile revision check across all profile updates. Workspace edit authorization remains tied to current Owner authority. Audit records remain the existing redacted entities and opaque scoped cursors; do not invent an audit field/search contract.

Per form: read → pristine → dirty → saving → canonical saved value/new revision;400 → field error;409 → preserve draft and fetch latest, display conflict, require explicit reapply with that revision;403 → remove forbidden controls and reread me;401 →006 session recovery without replaying the write;503/network loss → outcome unknown/unavailable, reread before an explicit retry. Disable duplicate submission for the same form. Never replace another form's state or clear a draft just because a request started. Identity/generation change discards old drafts/results and private UI. Do not store drafts/identity/tokens in localStorage.

After a confirmed profile patch, fetch current me and update sanitized session/profile-menu state under the same identity/generation. A newly provisioned profile follows the same path as an existing profile. Its current stored name takes precedence over 007's initial provisioning record. If revalidation fails, distinguish saved profile from unavailable current context; do not revert a committed save or fabricate current capabilities. Workspace patch updates only its returned canonical workspace state, then verifies by new read. No batch atomicity or automatic compensating mutation is promised.

## Open profile contract, schema and storage design

- **Phone number.** Choose the exact bounded input format, normalization and nullable persistence before implementation. Return it only through an authenticated self-profile read for Settings. Derive the subject from the current session on every request. Deny foreign-target read and write attempts before returning profile data. Keep the number out of Team, the profile menu, shared session context and login/MFA/recovery. Never include raw values in logs, traces, errors or audit. Diagnostics and audit may record permitted change metadata such as the changed field and revision. Keep phone values out of browser storage.
- **Avatar.** Select storage and an authorized image upload/read/removal model before implementation. Choose format, size and dimension bounds, verify that images are owned by the current account, and design replacement and deletion so conflicting or interrupted saves cannot remove the current committed image. The form must accept images through the approved flow and reject arbitrary image URLs. Provider, storage location, asset reference and exact delivery contract remain open. The profile menu consumes only the current avatar projection and display name. An absent avatar yields the current name initial in both surfaces.
- **Schema and compatibility.** Design additive persistence for nullable phone and the eventual approved avatar reference. Existing profiles and accounts provisioned through 007 start with these fields unset. The design must preserve existing display-name callers and the workspace contract, enumerate the exact BFF operation and response fields, and use only the existing canonical OpenAPI and versioned migration history. Resolve these decisions in T013 before starting profile-schema, transport or avatar implementation.

## Exact future file ownership

| Lane | Paths | Responsibility |
|---|---|---|
| FE settings | Existing `apps/web/src/features/workspace-foundation/settings-screen.tsx`, `workspace-foundation.module.css`, `apps/web/src/app/(protected)/settings/page.tsx`; new `apps/web/src/features/workspace-foundation/settings-state.ts` | Real fields/two forms, conflict/outcome transitions; shared CSS edits serialized with007/009 |
| FE BFF integration owner | Existing006 `apps/web/src/app/api/app/me/route.ts`, `features/app-session/app-client.ts`, `session-provider.tsx`; new `apps/web/src/app/api/app/workspace/route.ts` | Fixed generated operations and006 rules; no simultaneous edits with007/009 shared helpers |
| FE identity integration | Existing `apps/web/src/features/workspace-foundation/profile-menu.tsx` | Consume the sanitized current display name and avatar. Keep phone data in the self-profile form. |
| BE | Existing `apps/api/src/app-foundation/application/service.ts`, `apps/api/tests/app-foundation.integration.test.ts` | Extend the protected self-profile contract, persistence and tests after design approval. Preserve workspace and audit semantics. |
| Integration | Existing `apps/web/tests/e2e/application.spec.ts`,006 `tests/e2e/app-session-fixture.ts`, existing `tests/functional/workspace-foundation.test.ts`, new `tests/functional/settings-state.test.ts` | One serial real-Auth harness, observable conflict/denial/state tests, no duplicate suite |

FE generated consumer is `apps/web/src/lib/api/generated.ts`, already refreshed by006. BE generated/canonical source remains BE-owned/frozen, root dependencies untouched. Lane labels designate responsibilities, not invented people or leases.006 owns config/resource machinery;008 does not introduce new framework/library/helper conventions.

## Dependencies and parallel possibilities

Integrated 006 is the shared feature dependency. The extended profile work also requires the T013 design decision. Use existing admitted profiles in the 008 fixture while 007 or 009 is pending. Once 007 is available, cross-check that its provisioned profile can be renamed and that completed provisioning replay preserves the saved 008 name. After later grants, BE scenario support and FE settings-state/UI work are disjoint; settings UI can proceed alongside007 team and009 recovery screens. Common app-client/me/session-provider/menu/CSS, configs and application E2E are one integration writer's serialized paths. No agent or source work is started by this graph.

## Functional and real E2E validation guide

Functional tests cover input and revision validation, omission versus explicit clearing, foreign phone read/write denial, raw-phone redaction and avatar fallback. Verify current capabilities, independent form outcomes, draft/conflict/reapply, denied or uncertain outcomes and stale identity/generation discard. Do not snapshot copy or mock back the same request as proof of persistence.

Real production-browser acceptance extends the 006 application suite. For each role, verify optional fields start empty, add/replace/clear each, reload after each save, verify avatar and fallback in profile/menu, and verify the phone remains self-profile-only. Exercise stale revision or lost session during a profile change. Keep the existing browser checks for self-name save and reload, read-only Login email, Owner workspace save visible in another session and Member or demoted-Owner workspace denial. Exercise stale revisions, independent form outcomes and invalid or foreign-target writes. Use approved backend audit reads to verify scope, redaction and the absence of success events for rejected or rolled-back changes. Use real Auth/Nest/DB for the main journey; fault injection is separately labelled. Audit/UI absence is not replaced by a fake audit panel.

Use [006 quickstart](../006-login-session/quickstart.md) for exact future commands, command-local flags and owned DB/Auth/mail/API→web/browser→reverse cleanup. No extra server/fixture or default3100 build. Preserve owner3000/session6634/default `.next` and shared volumes. Record actual affected functional/E2E commands, exit codes, failures, persisted/audit outcomes,1440/360/390 keyboard/error/overflow evidence and owned cleanup here when authorized. No tests/build/browser/resources were run during planning.

## Constitution and gates

Use one UI/API/history, existing settings entities with the approved additive profile fields, English artifacts and whole-journey acceptance. Local synthetic identities/config/resources and implementation/file grants remain required; actual owner identity, retention, SMTP and hosted release do not block planning or substitute for local evidence. Production activation has the single linked [001 versioned migration-delivery prerequisite](../001-connectivity-foundation/plan.md#future-versioned-production-migration-integration--plan-only).005/source/shared docs remain untouched; no publication/deployment authority or new baseline decision is implied.

## T001/T002 baseline and T013 executable proposal

### Current grant and inspected baseline

The current request authorizes Display name and Workspace Settings implementation and isolated local verification with existing synthetic admitted accounts. Integrated006's accepted local interface is recorded in its quickstart T015/T016; this is reused evidence, not hosted acceptance. The 008 requirements checklist has 11 checked items and no unchecked items. The command-local prerequisite check resolved this feature without changing the shared pointer. No extension hooks are installed. The working tree initially contains only the four owner-supplied 008 document changes.

Source inspection confirms `AppService.updateProfile` and `updateWorkspace` already provide current-session/capability checks, expected revisions and transactional metadata-only audit. `SettingsScreen` is still sample local state with an inert button; `/api/app/me` is GET-only. Baseline implementation therefore changes FE transport/UI and focused acceptance, not canonical API, migration or BE production logic. Existing `AppNamePatch`, `AppProfileResult` and `AppWorkspaceResult` remain unchanged. T002/T008 proof will use fresh owned native PostgreSQL17 and pinned GoTrue v2.197.0 plus canonical Nest; no shared fixed fixture or Docker operation. Test profile and port changes must be additive and preserve006/011 defaults.

Shared-file integration changes in this diff are limited to the session handler/client/controller/provider and the existing application E2E/fixture/isolation helpers. They must be merged with007/009 by their integration owner, not overwrite their independent additions. Do not regenerate the canonical/generated API for baseline names. README and PROJECT_STATE remain untouched under the current no-shared-doc grant; this feature owns command/results evidence.

Visual direction: retain the existing application's paper, ink outlines/sketch corners, readable sans-serif and peach action accents. The public application reference was inspected at1440×1000/light before implementation. Two separate account/workspace cards and in-card save/status controls communicate independent outcomes; no new visual system or decorative feature. Match mobile readability rather than reproduce reference overflow. Visual fidelity is not claimed from reference inspection alone.

### T013 proposed contract and storage decision — NOT APPROVED

**Decision required:** approve the following private Supabase Storage design and additive schema/decoder dependency before T014/T015 or optional-field UI begins. The selected architecture already names Supabase Storage; no bucket, permission, credential, paid resource or production service is enabled by this proposal. A PostgreSQL binary-image alternative would avoid Storage setup but put image delivery/retention in the transactional database; do not silently select it. Baseline name/workspace work does not depend on this decision.

1. **Private self profile.** Add `GET /v1/app/me/settings` → `AppSelfSettingsResult {profile: AppSelfSettings}` and fixed GET `/api/app/me/settings`. `AppSelfSettings` contains `userId`, `displayName`, `revision`, nullable `phoneNumber` and nullable `avatar` (`id`, `revision`). Only this self-settings response contains phone. Keep existing `AppMe` and `AppProfileResult` shapes unchanged: their current exact-key validators would reject even an additive avatar field. The profile menu obtains only current self-avatar bytes from the fixed avatar GET, never the phone-bearing Settings response. Every operation derives the subject from the verified session; no userId/email/target query or path selector. Reject unknown inputs rather than ignore a foreign target. Owner authority never grants another profile's phone access.
2. **Phone.** Store nullable E.164 text: trim outer whitespace; accept `+` followed by 8–15 ASCII digits, first digit1–9; no local-region guessing, separators, extensions or verification claim. Empty string is invalid; `null` clears; omission preserves. Phone is contact data only, not Auth metadata, login, MFA or recovery. Never put it in Team, shared session context, browser storage, logs, errors, traces or audit. Settings requests/responses are private/no-store. Diagnostics use field names and revisions only.
3. **Patch compatibility.** Keep `AppNamePatch` for workspace unchanged. Expand only profile PATCH to `AppSelfProfilePatch {revision, displayName?, phoneNumber?, avatarId?}`; require at least one changed field. Omission preserves, `null` clears the optional fields, displayName cannot be null. Old `{displayName,revision}` callers still work. One profile revision covers every field, with the current integer bounds and409 on stale writes. The response is the existing sanitized `AppProfileResult`, never phone; Settings follows with the dedicated self read. No foreign target, URL, storage path or bucket accepted.
4. **Schema.** One additive migration adds nullable `phone_number` and `avatar_id` to `app_private.profiles`; a new private `profile_avatars` table holds UUID asset ID, subject UUID, opaque random object key, state (`pending`/`committed`/`retired`), MIME, byte count, nullable `uploaded_at` and creation/retirement timestamps. Only a successfully stored sanitized object gets `uploaded_at`; an incomplete pending row cannot attach. Add a composite owner/asset foreign key so cross-owner references cannot commit. Existing and007-created rows stay null by default. Existing runtime role receives only required table/column permissions; no direct browser SQL grants or Auth-admin widening. Storage policies are explicitly subject to section5 approval. Canonical schema/generated clients update together only after approval.
5. **Upload and delivery.** Fixed POST `/v1/app/me/avatar` and BFF `/api/app/me/avatar` accept image bytes only, with current session, Origin/CSRF/generation headers and no-store. Bound request to2MiB, JPEG or PNG, dimensions1–2048 each and at most4,194,304 pixels; reject unsupported formats, animation and malformed/truncated image data. Decode the complete image and persist only a fresh metadata-free256×256 PNG; never serve the original bytes or trailing payloads. Promote the repository's locked Next image decoder `sharp@0.35.5` to an explicitly approved API dependency. Its current transitive availability is not permission to edit the dependency/lock. Use a private, explicitly configured Supabase bucket. Storage HTTP uses the verified current user's access token; bucket policies allow INSERT/SELECT only under that subject's UUID prefix and deny UPDATE, cross-subject and anonymous access. Only the API can create the validated asset row in `app_private`; arbitrary direct Storage objects cannot be attached or delivered. The BFF never exposes a storage token/key or listing route. Return201 with only an opaque pending `avatarId`; no caller URL or storage key accepted.
6. **Lifecycle and partial outcomes.** Upload first reserves a pending row with a random immutable object key, then stores the sanitized bytes; failed upload leaves an unattachable pending row. Profile PATCH transaction locks profile/asset, checks completed upload, expected revision and same subject, commits the new reference and marks the previous asset retired in the same transaction. A conflict leaves the current committed asset untouched. Removal commits null before deletion. GET `/v1/app/me/avatar`/BFF GET returns only current self committed bytes, or204 if absent, with no-store/nosniff and fixed PNG MIME; never redirects or signed/public URLs. Use bounded decode/storage requests within existing platform limits. A separately approved bounded operator command uses an explicitly supplied storage-maintenance credential to delete unreferenced pending/retired objects older than24h; this credential is never a runtime/Auth-admin permission. Recheck references under the asset lock, record metadata-only outcome and retain failed deletions for explicit retry. No scheduler, delete-before-commit or automatic profile replay. The24h retention and operator privilege are part of the owner approval, not existing policy.
7. **UI, compatibility and proof.** Settings alone loads phone. The profile menu fetches fixed self-avatar bytes into a generation-bound Blob URL, revokes it on replacement/unmount/invalidation, and uses the current name initials on204. No arbitrary input URL, shared phone context or browser persistence. After a confirmed profile save, refresh both self settings and menu avatar; distinguish saved outcome from unavailable reads. Existing name-only clients and all workspace schemas remain compatible; deploy additive schema/API first, then new FE, and roll back FE without dropping data. Extend the same real Auth→Nest→DB→browser suite for both roles' unset/set/replace/clear/reload, old-caller compatibility, stale revisions, Owner foreign-phone refusal, redaction and interrupted upload/commit/delete safety. Storage transport faults are labeled synthetic; genuine owned local Storage acceptance is a separate prerequisite, not hosted proof. Keep baseline E2E independent.

T013 is ready for coordinator/owner design review, **not complete/approved**. T014/T015 and the optional-field parts of T003–T005/T009 remain frozen. No phone/avatar schema, API field, upload service or production permission is introduced in this baseline increment.

## Baseline source-local verification — 2026-12-01

**BASELINE LOCAL VERIFICATION AND INDEPENDENT REVIEW COMPLETE.** This is the separately authorized baseline increment, not completion of extended US1 or SC-004. T001/T002/T006/T007/T008/T010 are complete for this scope. T003/T004/T005/T009/T011 retain explicit partial status because their optional-field/whole-feature criteria remain gated. The coordinator alone starts Luna review; OMP started no reviewer or additional worker.

### Implemented behavior and integration boundaries

- `/settings` now renders admitted current profile/workspace data, separate revisioned forms and read-only **Login email**. Unsupported sample email editing, sample values and inert Save All behavior were removed. Optional Avatar/Phone controls are intentionally absent pending T013, not nonfunctional placeholders.
- Fixed PATCH `/api/app/me` and GET/PATCH `/api/app/workspace` use the existing generated contracts, current server-only technical/user credentials, body allowlists, exact name/revision bounds, same-origin/CSRF/generation and private/no-store. Technical401 remains503; email, foreign IDs, phone and extra fields cannot reach the write adapter. No arbitrary proxy, browser token, canonical schema or BE production change.
- SessionController serializes writes under006's existing Web Lock and rejects stale identity/generation completions. Confirmed writes revalidate current me for the menu/capabilities. A non-private, epoch-bound saved-outcome receipt distinguishes committed writes from failed revalidation without exposing stale profile data. Drafts/results are discarded when the admitted identity/generation leaves the screen.
- Each form independently retains its draft on409, shows authoritative latest data and requires an explicit reapply before another save. Unknown results require a read and explicit choice; no automatic replay. Current role loss removes workspace editing controls. A successful profile save remains true while workspace conflict/denial is handled.
- Shared integration files changed: app-session client/handler/controller/provider; application shell Settings notice; existing application E2E/fixture; isolated session profiles/runner. Baseline `profile-menu.tsx`, canonical/generated OpenAPI, BE service/controllers/migrations,007/009/010/011 source, root dependency manifests and shared documentation were not changed.006/activation001/011 defaults remain separate. The only BE changes are test-fixture008 profile selection and owned receipt placement.

### Actual commands and results

Installed runtime: Node24.22.1 from `/Users/khuonghuyhieu/.npm/_npx/ef8b185be06dfeb4/node_modules/node/bin`; locked workspace installation was this checkout's `npm ci --ignore-scripts --no-audit --no-fund` (530 packages, exit0; upstream ESLint deprecation warning retained, no upgrade). All commands below ran in this worktree. No default3100/owner3000 web server or shared `.next` was used.

```sh
SPECIFY_FEATURE_DIRECTORY=specs/008-account-workspace-settings SPECIFY_FEATURE_NO_PERSIST=1 bash .specify/scripts/bash/check-prerequisites.sh --json --require-tasks --include-tasks
npm run build --workspace @esty-admin/api
node --experimental-strip-types --test apps/web/tests/functional/settings-state.test.ts apps/web/tests/functional/app-session.test.ts apps/web/tests/functional/workspace-foundation.test.ts
node node_modules/typescript/bin/tsc --project apps/web/tsconfig.json --noEmit --incremental false
npm exec --workspace @esty-admin/web -- eslint . --max-warnings=0
```

- Prerequisites: exit0; checklist11/11. API migration manifest/compiler: corrected exit0. FE final affected functional57/57,0 failed/0 skipped; typecheck and lint exit0. Existing member-search tests remain unchanged because their behavior is unrelated; session generation/transport regressions belong in the existing session suite.
- Native actual GoTrue→canonical Nest→fresh PostgreSQL settings smoke:4/4 scenarios passed. Owner/Member self-save/read and stale409; Member workspace/audit403 and foreign-subject400; real SQL audit INSERT denial produces503 and rolls back profile with no success event; Owner workspace save is read by Member and audit contains metadata, not raw names. This reused the current scenarios from the existing foundation integration suite without copying permanent BE tests.
- Browser final selection: **58 passed,0 failed,3 existing connectivity-mode skips**,61 selected,56.4s, exit0. All24 settings viewport cases passed. This includes Owner and Member self-name/full reload/menu/read-only Login email, Owner workspace/other browser persistence, Member and currently demoted Owner denial, real revision conflict/explicit reapply, independent outcomes, rejected-field/no-audit writes, and two labeled synthetic response-failure scenarios around real committed writes. Existing profile/logout, application, Team-inert and public/privacy/redirect/404 checks passed in the same selection. It is not a full application suite rerun.
- Actual keyboard skip/focus/input outline,200% text reflow, reduced motion and document overflow checks passed at1440×1000,360×800 and390×844. Final screenshots were inspected at all three sizes. The corrected circular initial agrees with the existing menu convention. An independent managed-browser inspection observed read-only Login email, empty local/session storage,360/390 scroll width equal to viewport and no browser errors. Its first screenshot caught transient session checking and is not claimed as admitted UI proof.
- Isolated final runner verification:120 current/staged public inputs match; all nine protected inputs unchanged (including pointer absence), no output symlinks. Canonical/generated contracts, root package/lock, shared README/PROJECT_STATE, live next-env/tsconfig were preserved through staging/build/test.

The throwaway native launcher used Homebrew PostgreSQL17.11, a fresh initialized cluster bound only to127.0.0.1, a loopback SMTP sink and the owner-supplied GoTrue2.197.0 executable. Its SHA-256 matched `4a97b07731c1f4d67610c753d6174b490760dda489896b1cb06e60a5e72a2cf2` before execution; supplied source identity is `4eee58f296d9698a1c2c0ae14d7a0b379c7622d3`. Synthetic emails/passwords/keys were newly generated. No Docker command, existing database, real account/shop, remote service or owner credential was used.

Run nonce `8a64089c0b26d3f217978647ec69c3b9`; owned DB/Auth/SMTP/API/web ports53602/53603/53604/53605/53606. The native launcher and smoke commands were `node apps/api/.openai/profile008-native.mjs` and `node apps/api/.openai/profile008-smoke.mjs`. The temporary wrapper `node apps/api/.openai/profile008-check.mjs` supplied the owned nonce/port/config environment to the existing runner for `stage`, `restage`, `build`, `test` and `verify`; those three throwaway scripts were removed after cleanup.

Equivalent exact final runner inputs and selection (the synthetic fixture has since been removed):

```sh
export APP_SESSION_E2E_PROFILE=008
export APP_SESSION_E2E_RUN_ID=8a64089c0b26d3f217978647ec69c3b9
export F005_WEB_PORT=53606 F005_API_PORT=53605 F005_AUTH_PORT=53603
export APP_SESSION_FIXTURE_PATH=/private/var/folders/4h/l740s8vn7j543mbxnnjwnw200000gn/T/esty008-tZ2sfZ/fe-session.json
export PLAYWRIGHT_BROWSERS_PATH=/Users/khuonghuyhieu/Library/Caches/ms-playwright
node apps/web/scripts/app-session-run.mjs restage
node apps/web/scripts/app-session-run.mjs build
node apps/web/scripts/app-session-run.mjs test tests/e2e/application.spec.ts tests/e2e/website.spec.ts --grep 'settings|foundation direct routes|current profile menu|public|privacy|home|unknown|sample project and Team'
node apps/web/scripts/app-session-run.mjs verify
```

These are execution evidence, not instructions to recreate/adopt the removed fixture or reuse those ports without fresh ownership.

### Failed attempts, retained evidence and cleanup

1. Initial API compile exited2 with18 TypeScript errors because the new008 profile literal omitted its port properties. Declaring all five numeric fields resolved inference; corrected build exit0. No production API behavior changed.
2. Initial fresh PostgreSQL startup refused with `postmaster became multithreaded during startup` and the explicit LC_ALL hint. A new owned run with `LC_ALL=C`/`LANG=C` started successfully. The failed cluster was never reused; its log is retained.
3. First browser selection:21 passed/3 failed out of24. All three demotion cases sent an unsupported `identity: owner` field to the strict test-only control API. The correction promotes the existing synthetic Member through the authorized `target: member` fixture operation, signs that account in as Owner, then demotes it through the current real API. The original Owner is never removed or bypassed. Corrected demotion cases passed at all three widths.
4. A new focused regression first failed0/1 because confirmed save information disappeared when current-context revalidation failed. The epoch-bound, value-free receipt fix passed in the final57/57 and actual browser outage journey. No mutation is retried.
5. A managed visual tab's logout fetch ran after Playwright had stopped its owned web server and failed with a fetch error; the tab was explicitly closed. Final native identity cleanup removed all four synthetic identities and their sessions, so no managed session remains.

Durable local-only evidence: `apps/web/.openai/profile008-evidence/` contains exact hc command/exit/log receipts, failed/successful PG logs, all19 identity lifecycle receipts and guarded cleanup. The isolated run at `apps/web/.openai/app-session-8a64089c0b26d3f217978647ec69c3b9/` retains prior failed attempts,120-input manifest, protected baseline, final `build-1796139592586.json` and `test-1796139649695.json`. Final visual files are each `settings.png` beneath the three `application-foundation-dir-2d9cf-e-reflow-and-keyboard-focus-*` result directories.

Owned API/control shut down, all four identity removals confirmed with zero failures, then native GoTrue/SMTP/PG stopped; fixture terminal exited0/CLEANED. All five owned loopback ports refused connection after shutdown. Both fresh scratch clusters, private synthetic handoff/socket and throwaway scripts were removed. Only this worktree's dependencies/build/evidence remain for review. No other lane's service, fixed resource, volume, checkout, index, branch or file was changed; no reviewer, publication, PR or deployment started.

Remaining gates: coordinator-run Luna review and any confirmed fixes; explicit T013 storage/schema/decoder/retention/operator authorization; T014/T015 and optional-field acceptance/SC-004;007-created-account replay cross-check when that lane is available; hosted/owner visual acceptance and any publication/deployment. No ongoing runtime or background task remains in this lane.

Coordinator review receipt: read-only `gpt-6-luna` session `01a2324b-5033-7060-80f1-f33d660445ee` found no actionable issues in the baseline or the T013 proposal. The proposal remains an approval gate for Avatar and Phone number.

## PR16 rebase onto merged Team — 2026-12-02

**REBASE LOCAL VERIFICATION COMPLETE; FOCUSED COORDINATOR REVIEW PENDING; PUSH HELD.** The owner authorized rebasing only the existing `feat/profile-settings` branch for PR #16 after PR #17 merged. The clean starting local and remote head was `82abed7ee0667bd9239c87bbc9f4de77eb179de3`. `git ls-remote` and the explicit main fetch both established `origin/main` as `4e74bf6941b78fc719c64b1595072138efabba8b`. One Settings commit was replayed. The final head/range and source hashes are in the local freeze receipt, rather than embedding a self-referential commit hash here. The previous Luna receipt above does not cover this rebase; the coordinator owns the new focused review. Push requires an explicit post-review `PUSH` and a lease against the starting remote SHA, not an updated tracking ref.

### Exact conflict resolutions

- `apps/api/scripts/app-fixture-profile.mjs`: retain separate007 and008 branches, nonce variables, project/purpose identifiers, bounds and reserved-port rules; neither replaces the other.
- `apps/api/tests/app-fixture-lifecycle.ts`: include both007 and008 in the existing private owned-report-directory guard. Preserve007-only provisioning authority;008 does not gain it.
- `apps/web/scripts/app-session-run.mjs`: forward the three explicit loopback port inputs for either007 or008, retaining all other profiles' behavior.
- `apps/web/src/features/app-session/app-client.ts`: retain007's generated Team operation types/adapter and008's Settings validation/adapter together. Existing current-me transport remains shared.
- `apps/web/src/features/application-preview/application-shell.tsx`: keep the live Team notice and the independent Settings-save notice.
- `apps/web/src/features/workspace-foundation/fixtures.ts`: remove the now-unreferenced file.007 removed the sample Team consumers and008 removed the sample Settings consumer; retaining either side would resurrect dead fixtures.
- `apps/web/tests/e2e/app-session-fixture.ts`: combine both distinct profile/purpose unions, retain Team control operations and the existing server-only Settings audit reader.
- `apps/web/tests/e2e/application.spec.ts`: retain the real Team and Settings journeys. The no-business-effects test now covers only the still-sample project controls; obsolete inert Team and Settings assertions are removed.

Cleanly merged isolation/session/CSS changes were exercised together, including the007 positioned table scroller and008 form styles. No product contract, migration, provisioning privilege, dependency, Avatar/Phone implementation or other feature scope was added. The existing Team E2E was extended—not duplicated—to prove both newly provisioned roles can edit their name through Settings, retain read-only Login email, and survive a completed account-create replay with the edited name and profile revision unchanged. A subsequent Team reload shows the edited names. This closes the baseline007/008 replay cross-check; it does not close optional-field acceptance.

### Actual checks and reproducible selection

All checks used installed Node24.22.1 in this worktree; no install or dependency changes were needed.

```sh
export PATH=/Users/khuonghuyhieu/.npm/_npx/ef8b185be06dfeb4/node_modules/node/bin:$PATH
npm run codegen:check --workspace=@esty-admin/api
npm run codegen:check --workspace=@esty-admin/web
npm run build --workspace=@esty-admin/api
node --experimental-strip-types --test apps/web/tests/functional/settings-state.test.ts apps/web/tests/functional/app-session.test.ts apps/web/tests/functional/workspace-foundation.test.ts
node node_modules/typescript/bin/tsc --project apps/web/tsconfig.json --noEmit --incremental false
npm run lint --workspace=@esty-admin/web
npm exec --workspace=@esty-admin/web -- eslint tests/e2e/application.spec.ts --max-warnings=0
```

Both generated consumers and the five-entry migration manifest were current without regeneration edits. API build, FE typecheck and lint exited0. Combined functional selection: **63 passed,0 failed,0 skipped**. The final E2E-only addition passed its focused lint and the production build's TypeScript check. A throwaway executable profile probe passed **15/15** groups:007/008 retain separate purposes/projects and reject missing nonce, duplicate/reserved/out-of-range ports;006 defaults remain unchanged.

The prior supplied GoTrue binary had deliberately been removed. The owner then explicitly authorized a fresh public-source build. GitHub's tag ref resolved `v2.197.0` to `4eee58f296d9698a1c2c0ae14d7a0b379c7622d3`; the tag archive matched SHA-256 `d21291c281604ccc6272c81c6506c8d521bc38d3141b0d339cb1a5988b1d461d`. Unmodified source built with Go1.27.1/Darwin-arm64, isolated HOME/GOCACHE/GOMODCACHE, `GOTOOLCHAIN=local CGO_ENABLED=0 go build -mod=readonly -buildvcs=false -ldflags=-X=github.com/supabase/auth/internal/utilities.Version=v2.197.0 -o /tmp/esty-pr16-auth-X2NGr3/auth .`. Binary SHA-256: `00db0c83a0cf9f3a0a95ac3c3204a90cf5502ed5157ba18ab89c1ffbc0cc4072`. This is native local evidence, not Linux-container or hosted acceptance.

A fresh PostgreSQL17.11 cluster used the existing fixture bootstrap SQL and current migrations; GoTrue applied its native migrations. The existing `createSessionSupport` supplied canonical Nest, current sessions and run-owned accounts with profile007, which alone enables the existing test provisioning credential. DB/Auth/SMTP/API/web bound only to127.0.0.1 on63329/63330/63331/63332/63333; no shared database, Docker, provider, owner credential or other worktree was used. The following exact inputs describe the completed run, not permission to recreate/adopt its now-removed fixture:

```sh
export APP_SESSION_E2E_PROFILE=007
export APP_SESSION_E2E_RUN_ID=0505e873f2514126363601aa54d6ddd7
export F005_WEB_PORT=63333 F005_API_PORT=63332 F005_AUTH_PORT=63330
export APP_SESSION_FIXTURE_PATH=/private/var/folders/4h/l740s8vn7j543mbxnnjwnw200000gn/T/esty007-8QJEjd/fe-session.json
export PLAYWRIGHT_BROWSERS_PATH=/Users/khuonghuyhieu/Library/Caches/ms-playwright
node apps/web/scripts/app-session-run.mjs stage
node apps/web/scripts/app-session-run.mjs build
node apps/web/scripts/app-session-run.mjs test tests/e2e/application.spec.ts --grep '007 Owner creates|settings|foundation direct routes|current profile menu|sample project controls|fresh menus and tab returns|persistent protected navigation|rapid fresh sample navigation|page-cache restoration'
node apps/web/scripts/app-session-run.mjs verify
```

Next16.4.3 production build exited0 with both Team and Settings BFF routes. **44 browser tests passed,0 failed,0 skipped** in1.1m: all24 Settings cases, three combined Team/create/self-edit/replay/role cases, profile-menu/logout, keyboard/reflow, sample-project inertness and shared navigation/session-generation regressions at1440/360/390. Security-desktop cases intentionally run only on desktop. Synthetic response-loss/outage cases remain explicitly labeled; all persisted saves, account creation, replay and role checks use real local Auth→Nest→PostgreSQL. Screenshots captured all three widths; inspected desktop Team,390 Team and360 Settings show the current live surfaces without claiming new reference fidelity. No mutation experiment or full-suite/hosted run is claimed.

Final isolated verification: **123 source inputs match**, all nine protected inputs unchanged, no output symlinks. Tested source-manifest SHA-256: `e75579ed2b32facde4a629954ef8e8addffb26b2b508dafce7af762cd9a264cc`. Build/test receipts are `apps/web/.openai/app-session-0505e873f2514126363601aa54d6ddd7/build-1796152402196.json` and `test-1796152470242.json`; screenshots remain under that run's `project/test-results/session-run/`. Commands, compiler/public-source provenance, profile probe, throwaway-script source proof and cleanup receipts are retained at `apps/web/.openai/pr16-rebase-evidence/`.

All selected checks passed on their first execution in this rebase increment. The initially absent old Auth executable was a prerequisite, not a failed application check; the authorized fresh build resolved it. Final owned cleanup confirmed **10 registered synthetic identities**, no failures (`identity-reports/esty005-identities-oJywZx/043.json`). API/control, GoTrue, SMTP and PostgreSQL stopped; all five ports refused connections. The fresh cluster/private handoff/socket, public Auth scratch/isolated Go caches and both throwaway launchers were removed after preserving proof. Existing dependencies, prior evidence and the tested staged build remain. No workers/reviewers, merge, deployment, shared-resource cleanup or push were started. Avatar/Phone/T013–T015 remain gated; publication and new focused review are still separate.
