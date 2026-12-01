# Specification Quality: Team Account Administration

Planning checklist for `007-team-invitations`. [Spec](../spec.md) · [Plan](../plan.md) · [Tasks](../tasks.md)

- [x] US1 covers creation and normal sign-in for both Owner and Member using the email-format identifier without requiring a mailbox. It covers required Display name, current profile validation and the saved name on first app entry. US2 covers role changes, denied Member writes and the last-active-Owner guard.
- [x] FR-009–FR-015 and SC-004–SC-007 map to future implementation and verification tasks. Runtime tasks remain unchecked.
- [x] Direct provisioning supersedes invitation delivery and acceptance for 007. Existing accounts and the 005 policy and 006 sign-in boundaries are carried forward.
- [x] Duplicate, partial, unknown and completed attempts have explicit behavior. Retries are bound to the validated name and preserve later self-edits made in 008. The password is excluded from responses, logs, audit and persisted retry state.
- [x] The plan identifies the canonical contract, existing migration history, real local Auth/DB and browser acceptance, and later hosted gates.
- [x] Recovery without a mailbox and detailed Member business permissions remain separate decisions.

The previous invitation checklist and its evidence references are retained at Git revision `97000fac531308f0a4a13e0eee932260dc868650`.
