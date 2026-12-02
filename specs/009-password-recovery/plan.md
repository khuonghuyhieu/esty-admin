# Implementation Plan: Owner-Assisted Member Password Reset

**Feature**: `009-password-recovery` · **Status**: T015 native provider proof complete. T016 is blocked by non-commit/late-request reconciliation. The scoped independent Luna review is complete. Application source is unchanged and reset implementation remains blocked.

[Spec](spec.md) · [Tasks](tasks.md) · [005 baseline evidence](../005-app-foundation/quickstart.md#actual-backend-verification-receipt) · [006 session contract](../006-login-session/contracts/session-bff.md) · [007 Team plan](../007-team-invitations/plan.md)

## Dependencies and current implementation

- **005** supplies current membership checks, fixed roles, transactional audit and the database-backed Auth session check. Its historical self-service recovery evidence does not establish Owner-assisted reset or target-session invalidation.
- **006** supplies ordinary password login and local logout, current app admission, encrypted session/context cookies, exact BFF operations, Origin/CSRF, generation and no-store handling. This flow does not use recovery callbacks or issue a session for the Owner or Member.
- **007** supplies the real Team roster and the existing Member-row management surface. The integration depends on that surface. Backend design and local Auth checks can use current fixture memberships independently. Keep the team provisioning and role-change decisions.
- The current [OpenAPI contract](../001-connectivity-foundation/contracts/openapi.json) has no Member password-reset operation. Design the exact protected reset operation and generated types in that same contract under later authorization.

## Proposed Team and backend boundary

| Boundary | Planned behavior |
| --- | --- |
| `/settings/team` | Current Owners see Reset password for Members. Select a member by the canonical roster ID, enter a new password and submit one explicit request. Show safe field errors and separate completed, rejected and unresolved states. |
| Team BFF | Define one exact server-only operation and a bounded request carrying the member identifier, expected current revision, new password and an opaque attempt reference if needed by the approved reconciliation design. Reuse current-session, Origin/CSRF, generation, no-store and fixed upstream rules from 006. |
| Nest API | Check the actor and target in the same workspace using current state. Require active Owner authority and target Member role. Resolve the Auth ID from the trusted membership, never a browser-supplied Auth token or email. Use the existing workspace and membership serialization rules to guard concurrent role changes. |
| Supabase Auth | Evaluate server-side administrative password update for the resolved Auth user ID and a supported means of invalidating that user's prior sessions. Validate exact operation, privileges and effects against the pinned Auth fixture before selecting an implementation. |

Check the actor, target and target revision at the point of effect. Resolve how the existing membership serialization boundary covers both the eligibility check and the provider mutation so a concurrent promotion cannot turn the target into an Owner before the reset. Use bounded provider calls and fail closed when authorization or association cannot be proved. The target's login identifier and membership fields are outside the mutation.

Forward the password only along the protected BFF → API → Auth operation. Apply Auth password policy without placing the password or a password-derived fingerprint in retries, state records, telemetry, request/response capture, audit or database rows. Clear transient password input after a submission. Use sanitized status and request references. Any documented audit effect is scoped to the actor, target and phases confirmed, with no credential content.

## Provider proof and uncertain outcomes

Supabase documents an administrative user update and warns that a revoked session's access token can remain cryptographically valid until expiry. The repo already checks live Auth session state for protected app access. Verify that the chosen Admin operation plus the current admission check can deny old Member access and refresh on the target Auth version. Do not infer all-session revocation from a password update acknowledgement, a provider success code, expired tokens or the behavior of caller-scoped logout. [Supabase admin update](https://supabase.com/docs/reference/javascript/auth-admin-updateuserbyid) · [Supabase sign-out behavior](https://supabase.com/docs/guides/auth/signout)

| Observed outcome | Required behavior |
| --- | --- |
| Confirmed validation or authorization rejection | Return a safe rejection. A separately submitted correction can proceed only after confirmed no effect and current authorization. |
| Password update uncertain | Report unknown and prevent new writes or replay until the attempt is reconciled. Never retain or re-submit the password automatically. |
| Password changed, invalidation unconfirmed | Report the partial result. Design a revocation-only continuation if the provider supports it. Leave completion pending and define the fail-closed behavior for protected admission while invalidation is unresolved. |
| Both effects confirmed | Report completion. Prior Member sessions cannot refresh or read protected operations. The Member signs in through the ordinary 006 route with the new password. |

Before code, settle which server-side credentials and supported interfaces can target the member's sessions without using the Owner's token as the target or collecting Member session tokens in Team. Settle proof of effect, durable non-secret attempt state if needed, concurrency and a safe operator reconciliation path for unknown results. If the provider/current gate cannot establish old-session denial, leave the design open and bring the gap to the coordinator. Do not assume a new API, write directly to managed Auth tables, or claim a workaround that waits for token expiry.

## Future verification and boundaries

- **Real Auth and API:** Exercise Owner reset of a synthetic Member, prior password rejection, new password sign-in with preserved identity and role, immediate protected-route denial and refresh denial for two independent prior Member sessions, and continued access for the Owner and unrelated accounts. Prove Member actor, Owner target, foreign/stale target and concurrent promotion cases leave credentials unchanged. Cover disabled Member status without reactivation.
- **Functional boundaries:** Verify invalid input, CSRF/session/generation denial, safe bounded errors, stale responses, confirmed or uncertain provider effects, no automatic replay and credential redaction. Use labelled fault injection for unknown results and verify absence of false success audit.
- **Browser:** Extend the existing `apps/web/tests/e2e/application.spec.ts` and the 006 isolated Auth fixture. Exercise Owner → Team → Reset password → Member fresh login with the new password. Keep two prior Member contexts to verify protected-route denial. Check the action is unavailable to Members and Owner-row reset controls are absent. Cover keyboard and narrow screens.
- **Ownership and delivery:** Coordinate the shared Team files, generated contract consumers and E2E harness with 007. Use the [006 validation guide](../006-login-session/quickstart.md) and the existing [001 release path](../001-connectivity-foundation/plan.md#future-versioned-production-migration-integration--plan-only) under later grants. T015 native provider evidence is recorded below; recovery design, implementation and hosted acceptance remain open.

The superseded email-recovery design and its evidence references remain at Git revision `97000fac531308f0a4a13e0eee932260dc868650`.

## Native provider proof and design freeze — 2026-12-01

### Scope and provenance

The owner authorized this independent backend workstream in the existing `feat/member-password-reset` worktree from supplied base `118f01f`, preserving the imported owner-approved 009 documentation diff. Initial inspection found only the four 009 documents modified. No application, contract, generated consumer, migration or shared-document source was changed by this increment. No additional worker, worktree or reviewer was started.

Docker preflight failed on all three configured local endpoints: OrbStack, default and Docker Desktop each returned exit 1 because its Unix socket did not exist. No daemon was restarted and no other lane's fixture was adopted. The existing fixture profile rejects `APP_SESSION_E2E_PROFILE=009`; its default 006 fixed resources and 011-owned profile were not reused.

The owner then explicitly allowed a native source-built pinned GoTrue with an owned PostgreSQL cluster. Actual environment:

- Node **24.22.1**, selected with `/Users/khuonghuyhieu/.npm/_npx/ef8b185be06dfeb4/node_modules/node/bin` first in `PATH`, including npm. The initial default Node was 26.10.0; it was not used for the successful application/provider checks.
- Go **1.27.1**, Darwin/arm64, `CGO_ENABLED=0`; Homebrew PostgreSQL **17.11**.
- Upstream [Supabase Auth v2.197.0](https://github.com/supabase/auth/tree/v2.197.0), resolved public commit `4eee58f296d9698a1c2c0ae14d7a0b379c7622d3`. Downloaded source archive SHA-256: `ca50f741e115d970f89d0e6ffe4c75f6ce8cdff7bcfde98c23e862597beee79c`.
- Unmodified upstream source, `-mod=readonly -buildvcs=false`, version linker flag matching the upstream Makefile. Native executable SHA-256: `8be86e11151e72438b140bf7045b22bfc3a330e79991ece91158e7e1bf59053c`; actual `/health` reported `v2.197.0`.
- This is **native Darwin proof**, not execution of the fixture's pinned Linux image digest, hosted Supabase proof or provider-version equivalence beyond the identified source.
- Owned scratch root `.local-reset009/`; fresh database `f005_ea7a81c87946b7638cc4d245c6fbd244`, synthetic identities only, TCP loopback PostgreSQL **51733**, Auth **51734**, Nest **51735**. An ephemeral loopback fault proxy belonged to the marker proof. No SMTP/email, external account or shop operation ran.
- The normal migration runner applied the four current application migrations only inside this disposable cluster, including the existing Etsy migration as schema history, not an Etsy service operation. GoTrue initialized its own managed schema. Application code did not modify managed Auth tables. The late-request fault injection took and rolled back a row lock on one synthetic `auth.users` row; it performed no direct data update.

### Exact commands and observed checks

Commands below are the executed proof sequence, not new canonical production or fixture commands. `ROOT` means this worktree and `SCRATCH="$ROOT/.local-reset009"`. The three proof scripts and sanitized JSON receipts are retained in that owned scratch directory for review; their credential inputs and database have been removed, so they are not immediately rerunnable.

```sh
export PATH=/Users/khuonghuyhieu/.npm/_npx/ef8b185be06dfeb4/node_modules/node/bin:/opt/homebrew/bin:/usr/bin:/bin
node --version
go version
initdb --version
pg_ctl --version
npm ci --workspace=@esty-admin/api --include-workspace-root=false --ignore-scripts --no-audit --no-fund --cache=.local-reset009/npm-cache --userconfig=/dev/null
# cwd: $SCRATCH/upstream/supabase-auth-4eee58f
env HOME="$SCRATCH/home" GOPATH="$SCRATCH/gopath" GOCACHE="$SCRATCH/gocache" CGO_ENABLED=0 GOTOOLCHAIN=local \
  go build -mod=readonly -buildvcs=false \
  -ldflags '-X github.com/supabase/auth/internal/utilities.Version=v2.197.0' -o ../../auth .
# cwd: $ROOT
initdb -D .local-reset009/pgdata -U f005_fixture_admin --auth-local=trust --auth-host=trust --no-locale --encoding=UTF8
postgres -D .local-reset009/pgdata -h 127.0.0.1 -p 51733 -k ''
createdb -h 127.0.0.1 -p 51733 -U f005_fixture_admin f005_ea7a81c87946b7638cc4d245c6fbd244
npm run build --workspace=@esty-admin/api
node .local-reset009/setup.mjs
node .local-reset009/launch.mjs
node .local-reset009/provider-proof.mjs
node .local-reset009/marker-proof.mjs
node .local-reset009/late-proof.mjs
pg_ctl -D .local-reset009/pgdata -m fast -w stop
```

The fixture setup used fresh synthetic signing keys, a `service_role` administrative JWT, the existing fixture role/schema pattern and no real credential inputs. The Auth process used an explicit environment and isolated HOME; Go and npm download/build caches were worktree-local. The setup and launcher were throwaway scripts, not new application entrypoints.

| Check | Actual result |
| --- | --- |
| Scoped Spec Kit prerequisites | Exit 0 using `SPECIFY_FEATURE_DIRECTORY=specs/009-password-recovery SPECIFY_FEATURE_NO_PERSIST=1`; requirements checklist 6/6 checked; no extension hooks file present |
| Locked API dependency installation | Exit 0; 194 packages; no dependency or lockfile source change |
| Native Auth build | Exit 0; unmodified pinned source |
| Existing API build | Exit 0; migration manifest current; TypeScript compilation passed |
| `provider-proof.mjs` | **8/8 scenario groups passed**, real Auth → existing protected Nest admission → owned PostgreSQL |
| `marker-proof.mjs` | **5/5 scenario groups passed**, actual Auth write behind labelled acknowledgement-loss proxy |
| `late-proof.mjs` | **4/4 scenario groups passed**, actual provider request blocked in PostgreSQL and subsequently committed |

These are **17 standalone proof scenario groups**, not 17 permanent test cases or a full application-suite result. No reset endpoint, Team UI, browser E2E, application reset authorization, concurrent role-change implementation or hosted test was implemented or passed.

The provider proof established:

1. Two independent prior Member sessions initially reached protected `/v1/app/me`.
2. A Member token could not perform an administrative password update (403); the old credential remained usable.
3. Administrative `PUT /admin/users/{trusted-user-id}` with `password` changed the credential and invalidated both prior sessions. Both unexpired access tokens received protected-app 401; both refresh attempts returned 400 before token expiry.
4. Old-password login returned 400. New-password login returned 200 and reached Nest as the same user ID with Member role.
5. The Owner and unrelated account retained protected access and refresh capability.
6. A disabled Member could authenticate with the changed credential but still received protected-app 403. All seeded membership columns, roles and statuses were unchanged.
7. Weak-password rejection (422) left the credential and current session intact.

The pinned implementation explains the combined effect: [`adminUserUpdate`](https://github.com/supabase/auth/blob/4eee58f296d9698a1c2c0ae14d7a0b379c7622d3/internal/api/admin.go#L248-L390) invokes `UpdatePassword(tx, nil)` and updates application metadata inside one transaction; [`UpdatePassword`](https://github.com/supabase/auth/blob/4eee58f296d9698a1c2c0ae14d7a0b379c7622d3/internal/models/user.go#L434-L463) invokes all-session logout. A separate revocation-only operation was neither needed for this confirmed transaction nor proven for unresolved outcomes.

Initial failures remain disclosed: the first PostgreSQL launch could not create a Unix-domain socket because this worktree path exceeded 103 bytes; the corrected launch disabled Unix sockets and bound only loopback TCP. The first marker script incorrectly expected a Member's attempted `app_metadata` update to return 200 with ignored metadata; real Auth returned 403. The assertion was corrected to require denial, and all five marker groups then passed. No application-source repair was involved.

### T016 decision: confirmed-commit reconciliation works; absence is not a fence

**Proven candidate, not an implemented application contract:** a fresh opaque `app_metadata.lovora_password_reset_attempt` UUID can be included with the password in the same administrative update. A Member cannot set this admin-owned marker. A successful update preserves unrelated application metadata. After a fault proxy forwards exactly one successful write and destroys the response, read-only `GET /admin/users/{id}` observes that exact marker; the old sessions and password are denied without replaying the password. Weak-password rejection does not commit the proposed marker. This could reconcile a confirmed late commit without storing passwords or password-derived fingerprints.

**Demonstrated gap:** the late-request proof observed an actual Admin update blocked on the synthetic user's database row. Concurrent Admin GET returned an absent attempt marker and unchanged `updated_at`, exactly as it had before submission. After releasing the fixture-only row lock, the **same** request committed the new password and marker. Therefore absent/mismatched marker, unchanged timestamp, an HTTP timeout or elapsed local lease is not proof of no effect.

A durable pre-send reservation can safely distinguish an attempt never claimed for submission, but a process can crash after recording a submission claim and before sending. That state is observationally indistinguishable through this provider interface from a request that is still in flight. Positive marker evidence settles the latter after commit; absent marker cannot prove the former. Automatically replaying a password, clearing the hold on timeout, assuming disconnect cancelled the remote transaction, or manufacturing a rejected outcome would be unsafe. No supported provider operation-status, idempotency/fencing or terminal non-commit observation mechanism was established here.

**Owner decision:** freeze at T015 evidence and the T016 blocker for Luna review. Do not implement an indefinite hold or timeout release. The decision needed is a supported fencing/recovery design that can establish a terminal no-effect outcome, or a separately approved bounded recovery procedure with demonstrable provider quiescence. No such procedure is approved or implemented by this receipt; no cloud change, provider patch, managed-schema mutation or automatic password replay is implied.

### Role/admission boundary and cross-branch compatibility

Source inspection, not a new runtime implementation:

- `AppService.admit()` checks `app_private.has_current_session(session_id,user_id)` and current membership. The existing function proves live session presence and `not_after`, not a pending-reset quarantine.
- Existing membership mutations lock the workspace in both `AppService.updateMember()` and the `lock_membership_workspace` database trigger. A future reset must preserve the deferred last-active-Owner guard.
- The owner permits a narrow durable actor/target role/status hold **only while truly unresolved**, at the database mutation boundary, preserving unrelated member mutations. A controller-only hold would not be compatible with future 007 role integration. No trigger, hold table, admission function or role/status behavior was changed while terminal non-commit recovery remains unproven.
- The existing database transaction deadline is 2500 ms and Auth HTTP deadline is 1500 ms. Merely holding a workspace lock during the request does not establish that an external mutation has terminated when the local transaction releases it.
- The owner approved coordinated additive OpenAPI/generated FE/BE work in this separate worktree, but T017 remains gated on T016. Landing priority is **010 → 007 → 008 → 009**; regenerate shared consumers after synchronization at landing. No shared contract or generated files changed in this increment.
- Current runtime `APP_AUTH_ADMIN_KEY` is allowed only with `APP_EMAIL_ENABLED`; activation-digest configuration rejects privileged Auth authority. Hosted key/settings remain unchanged. Any later reset activation requires an explicitly reviewed deployment/configuration gate, not silently enabling email or adding a service key.
- T020/T021 and full T023–T026 remain deferred until the real 007 roster and integrated acceptance are available. Backend proof does not complete either user story or this feature.

### Evidence retention, cleanup and freeze

Sanitized local receipt: `.local-reset009/receipt.json`; proof outputs:

| Artifact | SHA-256 |
| --- | --- |
| `provider-proof.json` | `f2d4946745f6b4a28e482de307ed6d9113f18649e8ff0c7b2d50d506ac94fde1` |
| `marker-proof.json` | `3e09475d67f161c1ec691116425b2d343639567526c9efc547df8e2dc1462568` |
| `late-proof.json` | `07d33ad798a71ffd5acc6769e7e8e5c7f1fe243a65d9afc162d76e8b8cf319a7` |

The receipt includes the native binary and all three proof-script hashes. The owned Auth service was stopped; `pg_ctl ... -m fast -w stop` exited 0. All three owned ports refused TCP connections afterward. The PG cluster, synthetic credential/configuration files, setup/launcher and unused socket directory were removed. The in-process Nest application, fault proxy and SQL connections were closed by their scenarios. Public upstream source/native binary, isolated download/build caches, sanitized proof artifacts and worktree-local installed dependencies/build output remain for review; none is a release artifact. No shared daemon, volume, host database, private input, Git index/branch, external service or other worktree was modified.

Only `specs/009-password-recovery/plan.md` and `tasks.md` were edited by this increment. The imported `spec.md` and `checklists/requirements.md` remain byte-identical to the received owner-approved versions. **SOURCE_FROZEN / T016_BLOCKED / READY_FOR_SCOPED_LUNA_REVIEW** means provider-evidence/design-blocker review only, not implementation readiness, completed reset, independent review acceptance or hosted authorization. The coordinator alone starts Luna.

Coordinator review receipt: read-only `gpt-6-luna` session `01a23239-b7a1-7683-9f0a-9063c007ef19` found no actionable issues in the pinned native evidence or blocker analysis. T015 is accepted as a source-built local provider proof. T016–T026 remain open, and no application implementation or hosted behavior is inferred.
