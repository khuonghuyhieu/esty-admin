# Local acceptance guide — proposed, not executed

Use only after implementation and explicit local test authorization. From the repository root use the [README](../../README.md) prerequisites: Node 24, installed locked workspaces, local Chrome, free loopback 3100, local Docker socket, existing `postgres:17-alpine`, free loopback 55442/4312 for the disposable fulfillment runner. Stop if unavailable. No remote credentials, supplier files, production services or real buyer records. Use synthetic Etsy transport, active Owner and denied sessions, seeded shop North (`71`), BP legacy settings, edited draft, original file and a second authorized shop scenario in isolation.

## Focused checks

```sh
npm run codegen:check --workspace=@esty-admin/api
npm run codegen:check --workspace=@esty-admin/web
npm run typecheck --workspace=@esty-admin/api
npm run typecheck --workspace=@esty-admin/web
npm run test:fulfillment --workspace=@esty-admin/api
(cd apps/web && node --experimental-strip-types --test tests/functional/fulfillment.test.ts tests/functional/fulfillment-bff.test.ts)
npm run test:e2e --workspace=@esty-admin/web -- fulfillment.spec.ts
```

The normal browser run uses synthetic responses. Separately exercise the local integrated profile in `apps/web/tests/e2e/fulfillment-live.ts` with the production web build, Nest and disposable PostgreSQL together, as provisioned by the future runner task. A skipped profile is not integration proof. Do not point either profile at real Etsy.

## Database-first rehearsal

Follow the [access rollout](plan.md#access-rollout) and [role matrix](data-model.md#runtime-access) on disposable fixtures only. Prove execution and setup separately and together, including forbidden operations. These isolated permission tests are not release targets.

1. Start at strict seven. Exercise the SQL-free `supplier-7-to-9` bridge (`supplier-schema-7-to-9-bridge`) against exact seven and nine; reject eight, reordered entries, hash drift and stale predecessors.
2. Run one maintenance packet with 8 then 9 in one transaction. Inject a migration 9 failure and an ACL mismatch separately; require unchanged seven history, data and privileges in both cases. On success verify effective ACLs before commit and independently recheck committed history and rights as part of postflight. Check BP gap repair, future bootstrap and unchanged legacy bytes.
3. Verify bridge identity across maintenance, then strict nine with bridge mode cleared. Confirm both writer capabilities already exist while new routes remain unavailable. Rehearse later API releases without SQL or ACL changes. Local evidence does not authorize maintenance, activation or dependent UI merges.

## Acceptance matrix

1. **US1 / SC-01.** Capture settings, revisions, edits, memberships and original hashes before upgrade. Resume existing drafts and pending confirmation. Compare every BP A–BK header and cell, including 48 blanks, long quoted UTF-8, commas and newlines, to parsed CSV from Etsy, CSV and XLSX. Check AO, O and Q source differences, back/edit, one save and automatic download. Confirm unchanged originals after rollback to compatibility mode.
2. **US2 / SC-02.** Seed two published templates without the setup UI. Follow the [mixed order](user-flow.md). Try moving two of five, duplicate IDs and a hidden unselected row; no quantity split or silent inclusion. Test no, one and multiple templates with either input format, stale edits, unknown/inactive/unassigned suffixes and reassignment. Verify both sheet formats against the preview and ZIP entries against individual hashes. Time five independent ten-line runs from loaded selection to confirmation; record each time and setup visits. Target four under or at 120 seconds with one action and no setup visit.
3. **US3 / SC-03.** Have an Owner publish unfamiliar CSV and XLSX layouts from synthetic examples without developer help. Exercise separate name parts, lookup IDs, flags, ordered URL joins, conditional tax, blank A, repeated headers, excluded instructions and dropdown restrictions. Reject unsafe formulas, errors, external content, invalid archives, ambiguous lookups and missing required values. Verify test downloads create no real claims, compare and cancel changes, then republish and confirm old bytes remain unchanged.
4. **All / SC-04.** Race legacy draft, legacy file and dynamic saves across suppliers for the same shop and exact transaction. Expect one winner; adjacent large IDs and other shops remain distinct. Drop responses before reservation and after commit, close a pending attempt during delayed work, replay changed and identical payloads, and fail ART after BP success. Confirm original retrieval, fenced late writes and retry of failed lines only. Change assignment, code, template, source or session between preview and save. Check access loss at download. Expect zero duplicate memberships, altered originals or leaks.
5. **Privacy and limits.** Inspect local requests, logs and storage using synthetic markers. Before consent no import facts leave the browser; afterward only selected final fields and required identifiers travel. Check each [bound](contracts/fulfillment.md) at and just beyond its limit. Verify keyboard-only correction and horizontal sheet access at 360 and 1440 px.

6. **Upgrade gate.** Follow the [migration order](data-model.md). Exercise both unmodified legacy INSERT shapes and output-only success; reject neither/both references and broken foreign keys. Require compatibility rollback reads and byte equality before enabling dynamic writes.
7. **Replacement and reload.** Add, remove, reorder and duplicate columns with corrections pending. Require explicit destination confirmation, no inferred transfer and unchanged sibling edits. Reload before reservation without the body, then without the key either. Recover issued keys, race closure against late submission in both orders and verify no duplicate or persistent imported facts.
8. **Aggregate bounds.** Use individually small groups crossing 512 KiB together, a 2 MiB whole response, a 2 MiB file and a 40 MiB ZIP including overhead. Check exact and one-byte-over cases. No silent split, truncation or extra save. Before consent only locally known history may flag duplicates.

Record revision, fixture profile, commands, counts, skips, timings, hashes and redacted discrepancies in the established evidence location after execution. No production or supplier acceptance follows from local checks.