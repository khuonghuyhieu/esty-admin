# Specification Quality: Owner-Assisted Member Password Reset

Planning checklist for `009-password-recovery`. [Spec](../spec.md) · [Plan](../plan.md) · [Tasks](../tasks.md)

- [x] The approved Team action restricts password reset to a current Owner targeting an existing same-workspace Member. Member actors and Owner targets are denied.
- [x] Fresh sign-in with the new password preserves the Member's identifier, role and status. The old password and old sessions must fail.
- [x] The provider operation, target-session invalidation and reconciliation are explicitly open until verified against the pinned Auth fixture. Unknown and partial outcomes cannot claim completion or replay a password write.
- [x] The app's existing session, transport and audit boundaries cover the new flow. Passwords never enter app storage, logs, audit or responses.
- [x] FR-009–FR-015 and SC-004–SC-007 map to future implementation and evidence tasks. All execution boxes remain open.
- [x] The current journey uses Team and ordinary password login. The previous email, SMTP and self-service recovery proposal remains in Git history at `97000fac531308f0a4a13e0eee932260dc868650`.

This checklist covers documentation quality. Runtime and hosted acceptance are pending.
