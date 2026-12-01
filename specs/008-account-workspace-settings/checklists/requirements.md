# Specification Quality: Account and Workspace Settings

**Planning-only**, not implementation acceptance. [Spec](../spec.md) · [plan](../plan.md) · [tasks](../tasks.md).

- [x] US1 verifies both roles can save their own Display name, add/replace/clear optional Avatar and Phone number, and see saved values after reload. The profile and menu show the avatar or name initial. US2 retains Owner workspace editing and Member denial.
- [x] FR-001–FR-010 and SC-001–SC-004 map to future FE/BE/integration tasks; all implementation boxes remain unchecked.
- [x] Approved Owner/Member/one-workspace policy is reused; Login email stays read-only without a mailbox-verification claim and no new preference persistence, password store or audit UI is invented.
- [x] Phone number is private to the account holder's profile. Read and write attempts by another account are denied. Login, MFA, recovery, Team and the profile menu exclude it, and audit/log entries omit raw values.
- [x] The current BE profile write supports Display name only. T013 requires a profile contract, schema and approved avatar storage decision before implementation. The plan excludes arbitrary image URLs.
- [x] Both fields are optional and outside the 007 Create account form.
- [x] Name/revision validation, separate saves, conflict/draft recovery, current permission loss and uncertain outcomes are explicit.
- [x] Canonical result wrappers and existing audit/redaction behavior are mapped;006 alone owns session/cookie/CSRF transport.
- [x] Small research/model/interface/validation decisions are embedded in the plan rather than copied schemas/trackers.
- [x] Exact shared-file serialization and inherited isolated resource lifecycle preserve owner preview/default build paths.
- [x] Integrated 006 is the dependency. Existing admitted profiles suffice for local Settings acceptance. Add the 007 cross-feature name/replay check when available.

The 006 planning handoff preserves the original planning evidence. The optional profile fields are covered by the current 008 artifacts. No runtime check, independent reviewer or owner acceptance is claimed.
