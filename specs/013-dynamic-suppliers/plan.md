# Implementation Plan: Dynamic Supplier & Fulfillment

**Branch**: `specs/013-dynamic-suppliers` | **Date**: 2026-12-14 | [Specification](spec.md) | [Owner walkthrough](user-flow.md)

## Summary

**Current BP decision.** Treat the seed and legacy native mappings as historical layouts, not setup defaults. Reuse the existing supplier, assignment, template and revision checks. Publish an ordinary uploaded CSV or XLSX before allowing new BP previews or reservations. Keep old originals and bound pending operations recoverable without a migration or data reset.

Proposed design only. The Owner retains existing access, chooses among multiple templates and assigns whole purchased lines. Other technical choices below are proposals. First preserve BP, then support mixed groups with preconfigured definitions, then expose self-service setup. No provider submission, production state, tracking, cloud work or new infrastructure.

## Technical Context

TypeScript on Node 24, Next.js 16.4.3 protected app and same-origin BFF, NestJS 12.2 modular monolith, PostgreSQL via pg and existing migration history. Node functional tests, disposable PostgreSQL and Playwright production-build journeys. Keep current import and request ceilings; target ten ready lines in two minutes in four of five trials, not a measured result. At most 20 selected lines per proposed run; bounded continuations rather than long requests.

## Constitution Check

Before design: I–II use the committed stack and [observed evidence](research.md); III requires functional, E2E and real local persistence proof; IV keeps one spec and contract; V limits work to protected Orders and setup, accessible controls and BP first. After design: same boundaries, no additional service or shared package. Review dependency, migration, canonical contract and artifact implications before implementation; no approval to install, publish or change hosting. No justified exception required.

## Project Structure

### Documentation (this feature)

[Research](research.md) → [model](data-model.md) and [proposed contract](contracts/fulfillment.md) → [acceptance guide](quickstart.md) and [tasks](tasks.md). [Requirements review](checklists/requirements.md) is not execution evidence.

### Source Code (repository root)

- `apps/api/src/fulfillment/`: keep controller, ingress, repository, drafts, projection, export and history in one module. New definitions, group execution and rendering sit beside them. `apps/api/migrations/` and `apps/api/scripts/migration-manifest.mjs` own additive history.
- `apps/web/src/features/fulfillment/`: reuse picker, editable review, final sheet, supplier settings, history and bounded worker. `apps/web/src/app/api/app/fulfillment/[...operation]/route.ts` remains the sole BFF entry. Extend `handlers.ts` explicitly, not a wildcard proxy.
- `specs/001-connectivity-foundation/contracts/openapi.json` remains canonical at implementation time. Extend both generators' checked outputs and existing `apps/api/tests/`, `apps/web/tests/functional/` and `apps/web/tests/e2e/` suites. No changes to those paths in this proposal.

## Delivery and safeguards

1. **Compatibility first.** Characterize existing outputs and conflicts. Add new storage without rewriting BP files. Route all writers through the same exclusion rule and authorization lock. Deliver a compatibility release able to read both history kinds before enabling new writes. Keep BP v1 available from saved settings without a setup wizard. Preserve old draft IDs and endpoints; never silently convert an in-flight confirmation.
2. **Three steps only.** Select shop/source and whole lines; review exceptions by supplier/version; inspect read-only output then confirm once. Preserve filters, back navigation, keyboard access, focus on errors and horizontal sheet navigation at narrow widths. Only selected ready groups are confirmed. Revalidate before commit, freeze successes and reconcile uncertain results. One output auto-downloads; Download all retrieves originals, not regenerated rows.
3. **Self-service.** Keep multiple templates per supplier, including BP. Save or activate one in Suppliers. Under the workspace lock switch the active row, revision every changed sibling and advance routing. Block ambiguous historical rows in Orders until explicitly resolved. Keep optional unsaved examples and compatibility endpoints.
4. **Rollout and rollback.** Rehearse on synthetic pre-change state. Compare BP counts, assignment revisions, draft edits, membership keys and byte hashes before enabling writes. Stop on mismatch. Disable new setup and new confirmations first; reconcile existing operation keys and retain history reads. Roll back to the compatibility release, not an old binary that assumes every membership has a BP batch. Never drop new references or rerun old migrations. Restore a layout by publishing a tested successor, not mutating a snapshot. Resume only after the same conflict and byte checks pass.

## Access rollout

The merged source is not evidence of the live history. [Migration seven](../../apps/api/migrations/1796860800001-dynamic-suppliers.mjs) and the [transition pins](../../apps/api/src/config/fulfillment-transition.mjs) are fixed. [Access tests](../../apps/api/tests/supplier-access.test.ts) use fixture authority for mixed data and roll back the reader grant. They do not implement provisioning, authenticated history or production access.

**Owner decision: one database-first maintenance release from seven to nine.** This replaces the split rollout. Keep legacy BP available. No new API or UI activation is part of maintenance.

1. Review the privileged bootstrap and exact [permission sets](data-model.md#runtime-access) against planned queries before maintenance. Prove PR7 execution alone, PR9 setup alone and both together on disposable targets. Require independent approval of both capabilities, including early access by the existing runtime. If any proof or approval is missing, stop at seven; do not ship a reader-only target.
2. Apply migration 8 (BP gap repair, future bootstrap and scoped downloads) then 9 (execution and setup grants) in one transaction. Verify effective ACLs before commit; any mismatch or migration failure rolls back both entries and their effects. Both writer capabilities become available to `app_runtime` at commit, even with routes disabled.
3. After strict-nine acceptance, release PR5A and later in-scope APIs through routine BE Deploy only while the pinned history, ACLs and database contracts remain unchanged. Stop for separate review if they change. Prove SC-01 and compatible rollback before mixed writes. Require separate release and activation approvals; verify hosted APIs before merging dependent frontend changes.

**T002 (2026-12-14):** The owner approved a direct local API pin of `fflate@0.8.4` matching web and the minimal lockfile change. Implementation and artifact verification remain pending; complete both before XLSX packaging.

**Release invariant.** Establish exact live history and accepted artifact first. If still on six, follow the [README bridge](../../README.md#supplier-six-to-seven-bridge-separate-approvals-required); verify an eligible retained six build and approvals or stop for a reviewed recovery path. Never infer installation from merge, skip seven or append work to its packet. From accepted strict seven ship a separately reviewed SQL-free `supplier-7-to-9` bridge (`supplier-schema-7-to-9-bridge`). Pin only exact seven and nine histories, ordered filenames and hashes across hosted-v1, readiness, CI, artifact and packet checks. Reject eight, drift, wrong modes and stale predecessors.

Under release exclusion verify the accepted bridge identity before and after the single explicitly approved maintenance packet. Require independent postflight of committed history and effective ACLs before promoting the independently approved strict-nine artifact with bridge mode cleared. Stop on mismatch. Verify protected readiness, provisioning, alias and same deployment ID. Routine BE Deploy cannot change privileges.

**Rollback checkpoint.** Before each writer activation retain and rehearse a PR5-capable reader built for that exact target history and ACLs, not the original strict-seven binary. Freeze setup, issuance and confirmations, drain in-flight work and reconcile unknown keys against durable receipts under the compatible writer before switching to read-only recovery. If unresolved, keep writes frozen; never infer failure or retry from timeout. Verify both originals and exclusions after rollback. A code rollback does not revoke grants: isolate affected access and require reviewed forward correction for privilege drift. On uncertain migration stop and reconcile journal, alias and history before any recovery.

## Complexity Tracking

Two source paths are necessary for file privacy: Etsy facts can be reloaded; local file facts cannot be attested remotely. Treat the latter as Owner-confirmed data, never verified Etsy facts. Independent group commits are necessary for partial recovery; a whole-run transaction would erase useful successes. Scope and test these tradeoffs in [acceptance](quickstart.md).