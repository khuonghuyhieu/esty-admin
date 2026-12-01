# Feature Specification: Account and Workspace Settings

**Feature**: `008-account-workspace-settings` · **Status**: READY_FOR_OWNER_PLAN_REVIEW — planning only, not owner acceptance or implementation.
**Purpose**: An admitted user manages their own profile: Display name and two optional fields, Avatar and Phone number. An Owner can separately change the workspace name.

## Authority and scope

This is one of the owner's four separately manageable FE+BE+integration deliverables. Preserve accepted005 and its sole contract/history. One workspace and fixed Owner/Member are already approved. The owner-approved profile extension applies after sign-in. [007 Create account](../007-team-invitations/spec.md) keeps its existing fields. Avatar and Phone number are optional and are not collected during account creation. No new settings subsystem, email/password editing, timezone/notification persistence, dynamic role editor, account deletion or audit dashboard is added. Source/runtime/resources/shared docs/Git/provider actions require later grants.

## User Scenarios & Testing

### US1 — Manage my profile (P1)

**Value / independent acceptance:** an admitted Member or Owner edits their own profile in `/settings` and sees the saved values after reload. The profile and profile menu show the current name and avatar.

1. Settings loads the actual current profile and displays the Auth identifier as **Login email** in a read-only field. For accounts provisioned in [007](../007-team-invitations/spec.md), the starting name comes from the stored profile and the login identifier may lack a mailbox. The UI makes no mailbox-verification claim.
2. An Owner or Member can replace their own initial or current display name. After a confirmed save, Settings and the profile menu show the stored name and a full reload preserves it.
3. Invalid/blank/overlong or malformed names show an accessible error without a persisted change.
4. Each role can add, replace or remove their own avatar after sign-in. The profile and profile menu show the saved image. Without an avatar, both show an initial derived from the current Display name.
5. Each role can add, replace or clear their own phone number after sign-in. Only the account holder can read it in their profile. Direct attempts to read or write another person's number are denied, including attempts by an Owner. The profile menu and Team never show it. Phone number has no sign-in, MFA or recovery role.
6. Another tab's change produces a conflict. Keep the draft separate from the latest value and require explicit review before reapplying. Reject invalid inputs without persisting them.

### US2 — Save workspace settings as an Owner (P1)

**Value / independent acceptance:** an Owner saves the workspace display name; another admitted user sees the new name after reload. A Member has a real read-only workspace view and cannot mutate it directly.

1. Account and workspace are separate forms/save outcomes. A successful account save is not undone or misreported when workspace save fails.
2. A current Owner can update only the existing workspace display name with its current revision.
3. A Member, or an Owner whose current role was removed, cannot save workspace changes. Losing authority removes stale editing controls after revalidation.
4. Concurrent updates require explicit conflict recovery; rejected or rolled-back changes do not produce successful-change audit records.

### States and edge cases

Loading, ready, dirty draft, saving, saved, invalid input, stale revision, permission lost, signed out, dependency unavailable and outcome unconfirmed. Preserve per-form drafts without persisting sensitive identity to browser storage; prevent double submission. A timeout can hide a committed write, so reload authoritative values before proposing another explicit save. Never fill errors with sample profile/workspace data. Session-generation changes discard late results and old drafts belonging to another identity.

## Requirements

- **FR-001**: Render current profile, the read-only Auth login identifier, workspace and current capabilities; keep both settings forms tied to the current admitted identity.
- **FR-002**: Allow an Owner or Member to save their own display name using current profile validation and revision. Confirm it through a fresh read, a full reload and the profile menu.
- **FR-003**: Allow only current Owners to save workspace display name; Members can read it but direct writes deny. No email, notification, timezone or extra setting is sent or falsely reported persisted.
- **FR-004**: Apply existing name/revision validation and explicit conflict handling to profile and workspace edits, including additions and removals of optional fields; keep draft/latest values distinct and do not automatically overwrite a new revision.
- **FR-005**: Keep account/workspace saves independent; distinguish denied, unavailable and unknown outcomes. Never claim a combined atomic save or automatically retry a mutation.
- **FR-006**: Reuse006's server-only transport, current admission, Origin/CSRF, generation and no-store boundaries; no browser technical key or cross-user cached settings.
- **FR-007**: Preserve existing transactional audit/scoping/redaction behavior for actual successful changes; denied, invalid or rolled-back writes do not create false success records. Verify via existing privileged acceptance reads, not a new audit UI.
- **FR-008**: Complete functional and real browser→BFF→Nest→DB save/reload/denial/conflict journeys before reporting this feature complete.
- **FR-009**: Allow an Owner or Member to add, replace or remove their own optional Avatar. Show the saved image in their profile and profile menu. Derive the fallback initial from the current Display name when Avatar is empty. Accept image input only through the approved avatar flow.
- **FR-010**: Allow an Owner or Member to add, replace or clear their own optional Phone number. Restrict its read and write access to the authenticated account holder and its display to that person's profile. Exclude it from login, MFA, recovery, Team, profile-menu data, audit and logs. Audit may record the field changed without its value.

### Routes and reused or missing API

Existing `/settings` becomes operational. Reuse GET/PATCH `/v1/app/me` and GET/PATCH `/v1/app/workspace` from the [sole OpenAPI](../001-connectivity-foundation/contracts/openapi.json); GET `/v1/app/audit` is an existing Owner-only validation surface, not a new screen. The current backend only supports Display name for profile edits. Adding Avatar and Phone number requires design for the profile contract, persisted schema and image storage before implementation. FE integration must preserve the two forms and synchronize the profile menu with the saved profile.

### Entities and ownership

Reuse the existing profile, read-only Auth identifier, workspace, membership/capabilities, revisions and redacted audit records. Plan additive profile data for the optional fields. FE owns Settings and its narrow 006 caller extensions. BE owns profile validation, self-only access, persistence and audit. One integration owner serializes shared session/menu/tests. Exact files and canonical schemas are in [plan.md](plan.md).

## Success Criteria

- **SC-001**: A Member and an Owner each replace their own valid display name. Settings after full reload and the profile menu show the stored value. The Login email is unchanged and read-only. Owner workspace save persists for another user's reload.
- **SC-002**: Invalid fields, foreign/self-scope violations, stale revisions, Member/current-role denial and dependency/uncertain outcomes never show false success or overwrite another user's state; successful audit effects are scoped/redacted and rejected writes have none.
- **SC-003**: Real browser evidence proves separate save outcomes, explicit conflict recovery and identity isolation while keyboard/mobile settings remain usable and no credentials are exposed.
- **SC-004**: Owner and Member each start with optional fields unset, then add, change and clear Avatar and Phone number. Reload confirms each saved state, including initial fallback in profile and menu after avatar removal. Another account cannot read or change the number, and raw phone values are absent from Team, the menu, audit and logs.

## Dependencies and completion boundary

Requires integrated [006](../006-login-session/plan.md). Existing admitted profiles can prove Settings independently of 007 and 009. Once 007 is available, add a cross-feature check that a provisioned name can be edited in 008 and remains intact on a 007 replay. No mail/provider setup is needed for settings beyond006's local Auth fixture. Actual owner/retention/SMTP and cloud release are not fake local blockers. Production activation links [001's existing migration-delivery prerequisite](../001-connectivity-foundation/plan.md#future-versioned-production-migration-integration--plan-only) without copying tasks. A source-complete FE form or accepted BE unit alone does not close this feature.
