# Implementation plan — Product Types

Proposed 2026-12-18 · [Requirements](spec.md) · [Decisions](research.md) · [Records](data-model.md) · [Contract](contracts/fulfillment.md) · [Verification](quickstart.md) · [Tasks](tasks.md)

## Summary

Add one workspace control for product coverage. Apply it before Select items on connected Etsy pages, CSV and XLSX. An empty workspace retains current behavior. No extra picker, template edits, variant tables or catalog dependency.

## Technical context and project structure

Target main at `8e6534a` or a reviewed successor. Follow ARCH-001 with Node 24, existing Next.js and NestJS workspaces, PostgreSQL and the current Vercel projects. No new framework or shared package.

1. In apps/api/src/fulfillment add workspace-scoped key management and a consistent policy read via FulfillmentRepository.transaction. Use existing Owner checks, write serialization and canonical OpenAPI generation. No Etsy credentials or shop needed for settings. Expose through the existing authenticated dynamic web client, BFF route matcher and response guards.
2. In apps/web/src/app/(protected) add /product-types alongside Orders and Suppliers in the Fulfillments group. Show key, enabled switch and edit action. Stage one create or edit locally. Save explicitly, retain edits on validation error, Cancel discards them. Return focus to the list. A switch alone cannot change a live policy. Check keyboard and matched reference widths 360, 390 and 1440.
3. In apps/web/src/features/fulfillment share one policy reader and one pure predicate. Use the existing two-request budget. Bind pending reads to generation, shop, source and load identity. Clear stale results before showing retry. A fresh load commits items and policy together. Continue connected pages with that snapshot. Avoid automatic page scanning. Preserve current selected rows across continuation.
4. Keep file limits, validation and conflicting-duplicate checks in the worker. Filter its validated result before storing visible rows. Keep only permitted row details and recompute visible counts. Keep full input validation errors private to the local user. Preserve existing quantity, selection cap and historical claims. Never alter SKU text used by [014](../014-design-catalog/plan.md).
5. Distinguish an unreadable policy, all switches off, a page with more results and a terminal empty list. Make a fresh-load discard cancellable. No setting changes invalidate a review already in progress. Existing server authorization and export checks remain mandatory.

## Delivery and rollback

Use the [shared layer and PR plan](../014-design-catalog/plan.md#shared-pr-plan-for-014-and-015). D1 prepares compatibility. D2 deploys both migrations together with Product Types first in SQL order only. B1 freezes both contracts. B2 and B3 can proceed concurrently. F1 owns shared web integration, then F2 delivers management and filtering alongside F3 catalog work.

Keep policy consumers active before exposing writes. An empty workspace must retain all eligible items. Rolling back to an unfiltered picker could expose excluded items. Retain a compatible reader or suspend new selection during recovery. Production maintenance and deployment require separate authorization.

The existing fulfillment transition registry pins predecessor and target digests. Derive new digests from the actual ordered manifest, verify runtime rights and supply both predecessor compatibility and strict-target tests. Reject mismatched history, permissions and unsupported jumps. Keep existing strict-nine regression fixtures and historic digests intact. Record actual authorization and readiness separately before any hosted change.

## Constitution check

Pre-design and post-design checks align with ARCH-001 and the existing app boundaries, generated contract and independently testable journeys. No structural exception. Verify source, local integration and hosted acceptance separately.
