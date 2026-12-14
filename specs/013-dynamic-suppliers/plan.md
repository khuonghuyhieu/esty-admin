# Implementation Plan: Dynamic Supplier & Fulfillment

**Branch**: `specs/013-dynamic-suppliers` | **Date**: 2026-12-14 | [Specification](spec.md) | [Owner walkthrough](user-flow.md)

## Summary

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
3. **Self-service.** Inspect a local template, choose sheet/header/data range, confirm suggested mappings, test on synthetic values, compare changes and explicitly publish. Keep complex controls out of Orders. Use one versioned expression vocabulary and shared conformance fixtures, not a user-script engine. No stored source workbook or real test membership.
4. **Rollout and rollback.** Rehearse on synthetic pre-change state. Compare BP counts, assignment revisions, draft edits, membership keys and byte hashes before enabling writes. Stop on mismatch. Disable new setup and new confirmations first; reconcile existing operation keys and retain history reads. Roll back to the compatibility release, not an old binary that assumes every membership has a BP batch. Never drop new references or rerun old migrations. Restore a layout by publishing a tested successor, not mutating a snapshot. Resume only after the same conflict and byte checks pass.

## Complexity Tracking

Two source paths are necessary for file privacy: Etsy facts can be reloaded; local file facts cannot be attested remotely. Treat the latter as Owner-confirmed data, never verified Etsy facts. Independent group commits are necessary for partial recovery; a whole-run transaction would erase useful successes. Scope and test these tradeoffs in [acceptance](quickstart.md).