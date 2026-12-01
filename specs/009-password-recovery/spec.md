# Feature Specification: Owner-Assisted Member Password Reset

**Feature**: `009-password-recovery` · **Status**: Owner-approved scope. Documentation only. Implementation and acceptance are pending.

## Scope and historical baseline

The workspace Owner resets a password from **Team → Reset password** for an existing Member. The Member next signs in with the same login identifier and the new password. This owner decision replaces the public email-based recovery and self-service password-change journey for 009. The original spec, plan, tasks T001–T014 and checklist remain in Git revision `97000fac531308f0a4a13e0eee932260dc868650`.

Reuse the single workspace and current role checks in [005](../005-app-foundation/spec.md), the existing sign-in and session boundaries in [006](../006-login-session/contracts/session-bff.md), and the Team roster and shared mutation surface in [007](../007-team-invitations/spec.md). The flow has no reset for an Owner account, Member self-service password change or reset, email delivery, SMTP, recovery link or public recovery entry.

## User scenarios and acceptance

### US1 — Reset a Member's password from Team (P1)

1. A currently authorized Owner selects an existing Member in Team and enters a new password. The backend resolves and checks the current actor and target membership before changing the credentials through Supabase Auth.
2. A Member cannot reset their own password or anyone else's. An Owner cannot reset any Owner account, including their own. Unknown, foreign or no-longer-eligible targets cause no password mutation. Reject invalid passwords with a safe error.
3. The Member keeps the same login identifier, role and membership status. A disabled Member remains disabled after a reset. The actor's own session and other accounts are unaffected.

### US2 — Sign in afresh with the new password (P1)

1. For an active Member, fresh sign-in with the new password reaches the app as the same Member. Fresh sign-in with the old password fails.
2. Previously established Member sessions cannot refresh or access protected app operations after the reset is complete, including with an otherwise unexpired access token. A subsequent attempt uses the regular 006 login path.
3. The Owner sees a clear distinction between completed reset, confirmed rejection and incomplete or uncertain outcome. Confirmation of a password change alone cannot be shown as completion. An uncertain request is never automatically replayed.

## Requirements

- **FR-009**: Offer an accessible Reset password action for Member rows in the authenticated Team UI. Collect the new password from an authorized Owner through the protected mutation flow.
- **FR-010**: Check the current actor's active Owner authority and the same-workspace target's current Member role in the backend. Deny Member actors, Owner targets, stale or ineligible targets and unauthorized requests without a provider mutation.
- **FR-011**: Apply the new password through Supabase Auth for the existing identity. Preserve the login identifier, membership, role and status. Use the existing password sign-in flow for subsequent login.
- **FR-012**: Invalidate prior sessions for the target before reporting success. Verify that old sessions cannot refresh or reach protected app operations. Leave the actor's session and other users' sessions outside the reset.
- **FR-013**: Reuse 006's current session, same-origin transport, CSRF, generation and no-store protections. Handle the password transiently and keep it out of application storage, logs, traces, audit records, errors and responses.
- **FR-014**: Distinguish confirmed rejection, unknown password outcome, confirmed password change with session invalidation unconfirmed, and complete reset. Block unsafe resubmission, preserve the facts that are known and reconcile through an approved procedure.
- **FR-015**: Use real local Auth, API, database and browser checks for the main journey. Cover old password and session denial, new password admission, authority and role boundaries, redaction and uncertain outcomes before feature acceptance.

## Success criteria

- **SC-004**: An Owner resets an active Member from Team. The Member signs in with the new password under the same identifier and Member role. The old password fails and two previously established sessions fail protected access and refresh before natural expiry.
- **SC-005**: A Member actor and an Owner target are rejected without a password or membership change. Owner and Member roles and membership statuses are preserved, including disabled Member denial.
- **SC-006**: Failed or uncertain provider outcomes produce no false completion or automatic password replay. Responses, logs, audit and application persistence contain no passwords.
- **SC-007**: The Team reset form works by keyboard and on narrow screens. Session scope, protected transport and stale-response handling are verified.

The Team action depends on the real roster from 007, while independent backend verification can use existing fixture memberships. See the [plan](plan.md) for the open provider and session-invalidation design and the [tasks](tasks.md) for future work.
