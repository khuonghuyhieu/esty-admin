# Feature Specification: Team Account Administration

**Feature**: `007-team-invitations` · **Status**: Account-creation scope approved by owner on 2026-11-30. Documentation only. Implementation and acceptance are pending.

## Hosted provisioning increment

The owner authorized source/local preparation of the existing Team account-creation journey for production after migration five. The [hosted provisioning plan](plan.md#hosted-provisioning-after-migration-five--sourcelocal-increment) supersedes only the earlier hosted configuration stop: explicit protected release intent and actual-value runtime attestation are required before privileged account authority is enabled. Historical activation, bridge and off paths remain without that authority; `APP_AUTH_ADMIN_KEY` stays prohibited in the activated runtime. Preserve every Owner/Member, session, duplicate/unknown-outcome and secret boundary below. No new schema, FE behavior or production operation is authorized by this increment.

Current execution status: T030–T035 are implemented and verified locally; see the plan's actual receipt and owner checklist. The earlier approval/status wording is historical. This increment is READY_FOR_REVIEW, not reviewed or deployed; T036 and actual hosted acceptance remain open.


## Scope and historical baseline

An active Owner opens **Team → Create account**, provisions a colleague, and manages current team roles. This replaces email invitations and recipient acceptance for feature 007. The original invitation spec, plan, task IDs T001–T016, and checklist are preserved in Git revision `97000fac531308f0a4a13e0eee932260dc868650`. Existing evidence for those behaviors remains historical.

Keep the single workspace, current Owner/Member policy, existing accounts and admission checks from [005](../005-app-foundation/spec.md), and email/password sign-in and session boundaries from [006](../006-login-session/contracts/session-bff.md). The supersession applies to how this feature provisions new team accounts. Existing roles, accounts, credentials, invitation records and other feature scopes retain their current behavior. Detailed Member business permissions and recovery for identifiers without mailboxes are separate owner decisions. [Feature 009](../009-password-recovery/spec.md) remains a separate scope.

## User scenarios and acceptance

### US1 — Create an account for a colleague (P1)

An active Owner can create an Owner or Member account from Team. The form requires an email-format login identifier accepted by Supabase Auth, an initial password, a required Display name and a role. The identifier can lack a mailbox. In a separate browser context, the colleague signs in through the current login screen with the same identifier and password and sees the supplied display name in the app and the access granted by the assigned role. The account holder can later change their own name in [008 Settings](../008-account-workspace-settings/spec.md).

1. Create one Owner and one Member. Each has one Auth identity, a profile with the validated display name, and one active workspace membership with the selected role. The creating Owner's session remains active and unchanged.
2. Invalid identifiers, rejected passwords, invalid display names and invalid roles receive safe errors. An identifier already belonging to an Auth account or membership receives a conflict. Existing passwords, display names, roles and statuses are preserved.
3. Duplicate and concurrent submissions, replay after a lost response, and retry across partial failure produce at most one Auth identity, membership and successful creation audit event for the account. Reusing the same operation key with a different validated display name is a conflict. Replaying a completed attempt never overwrites the account holder's later profile edits.
4. When Auth succeeds but membership is incomplete, a safe pending outcome tells the Owner that provisioning is incomplete. Login may authenticate the identity, but protected app access requires active membership. Reconciliation can finish the same provisioning attempt after verifying identity and authorization. Unknown Auth outcomes must be resolved before any new create for that identifier. The UI never claims success until both sides are confirmed.

### US2 — Change an existing account's role (P1)

An active Owner can read the current roster and change an existing account between Owner and Member. The new role persists across reload and is enforced on the affected person's next protected request.

1. Active Members retain their existing roster read access. They cannot create accounts or change roles, including by calling the API directly. A disabled or otherwise unadmitted actor cannot manage accounts.
2. Revision conflicts require reloading the affected row. A demotion or other existing membership mutation cannot remove the last active Owner, including under concurrent requests.
3. Role updates leave the target's sign-in credentials and membership status intact. A disabled account is never silently reactivated. Existing disable/reactivate policy remains in force, with no new status-management UI in this scope.

## Requirements

- **FR-009**: Render the real bounded roster in `/settings/team`. Offer Create account and role changes only to currently authorized Owners. Preserve Member read access, accessible keyboard operation, and loading, denied, error and conflict states.
- **FR-010**: Require four user inputs for a new account: an email-format login identifier supported by Supabase Auth, an initial password accepted by the configured Auth policy, Display name, and Owner or Member. Validate Display name using the existing profile rules: trim surrounding whitespace, require 1–100 Unicode code points, and reject control characters and malformed Unicode. Store the validated value on the new profile during provisioning. Use the identifier directly for normal sign-in. This flow requires no mailbox, email delivery, invitation link, recipient acceptance or separate username mapping.
- **FR-011**: Require active Owner authority for create and role changes at the backend. Reuse current workspace membership and capability checks for admission and preserve existing accounts; duplicates cannot adopt, reset, promote or reactivate an existing account.
- **FR-012**: Make provisioning retry-safe. Distinguish definite rejection, partial completion, unknown outcome and success. Admission requires a confirmed Auth identity and a committed active membership. Reconcile the same attempt using trusted identity evidence, current authority and an auditable durable record bound to the validated name along with the other non-secret inputs. Never reapply the initial name after successful provisioning. Do not recreate or delete a user based on an uncertain outcome.
- **FR-013**: Enforce current revision and the last-active-Owner guard for role and existing status mutations, including races. Enforce the new role on subsequent protected requests.
- **FR-014**: Use the existing 006 BFF/session boundary. Keep the password transient and send it only through the protected create path to Auth. Never echo it in a response or persist it in logs, traces, audit, browser storage, application storage or retry records. Use sanitized outcomes and audit details.
- **FR-015**: Verify both stories using focused functional checks and a real local browser → BFF → Nest → Supabase Auth/PostgreSQL journey before implementation acceptance. Preserve existing account sign-in and current membership enforcement.

## Success criteria

- **SC-004**: An Owner creates one account of each role and each signs in through 006 with the supplied display name visible on first entry, the correct current access and one persisted membership.
- **SC-005**: An Owner changes an existing account's role. Member and unadmitted mutations fail, stale revisions cause no overwrite, and concurrent mutations preserve at least one active Owner.
- **SC-006**: Duplicate, replay, partial failure and unknown-result tests prove at most one account, membership and success audit, and no app access while provisioning is incomplete. A changed-name replay conflicts and a completed replay preserves a later self-edited name.
- **SC-007**: Browser and functional evidence verifies accessible Team behavior, existing-account sign-in, and password exclusion from responses, logs and audit.

See the [implementation plan](plan.md) for technical design and the [tasks](tasks.md) for future execution. Hosted acceptance and implementation require separate authorization.
