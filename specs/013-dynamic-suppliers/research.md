# Research: committed baseline and proposed choices

Repository inspection at `870a3d5` (#60), not a runtime test. No dependency on local 012 or on the four private examples. Paths below are relative to `apps/api/src/fulfillment/` or `apps/web/src/features/fulfillment/` unless noted.

## Layout and file integrity

**Evidence.** API `export.ts` owns header text, indexes `[0,2,3,4,5,6,7,9,10,11,12,14,16,40,44]`, UTF-8 quoting and final CRLF. Web `csv-columns.ts` independently builds the 63 positions for `draft-screen.tsx`. `preview.ts` and `file-review.ts` differ by source, especially shipping, artwork and mockup. `file-export.ts` checks A/AS against receipt/transaction and hashes ordered values.

**Decision.** Extract one BP v1 ordered descriptor in Nest; project it to clients, including legacy draft preview. Use it for server serialization and dynamic snapshots. Keep source-specific projection and legacy validation, not a second editable BP seed. Compare against independent #60 golden bytes. Reject parallel header arrays and rebuilding historical files from today's configuration.

## Eligibility and atomicity

**Evidence.** `repository.ts` locks the workspace, checks session and active Owner permission, and reads one connected shop and one BP assignment. `apps/api/migrations/1796860800000-burgerprints-fulfillment.mjs` keys membership by workspace/shop/transaction with a mandatory BP batch reference; batches are unique per draft and confirmation key. Both `export.ts` and `file-export.ts` write that membership. `drafts.ts` stores selection, edits and revisions; `export.ts` rechecks source fingerprints four items at a time within 120 seconds.

**Decision.** Keep that unique key, allow exactly one of two file references, and preserve original BP tables. Do not copy BP settings into an independently writable supplier store. A separate duplicate ledger would race old writers; forcing many files into one legacy batch would break history and replay. Use durable per-group receipts, not a long transaction around Etsy reads or an in-memory retry queue. No assumption of multiple simultaneous Etsy connections.

## Privacy and bounded formats

**Evidence.** `etsy-file.ts` limits input to 5 MiB, 5,000 rows, 100 columns, 2,048 characters per cell and 20 selected items. `exactEtsyId` expands exact decimal text, rejects unsafe numeric cells and bounds positive signed bigint. `etsy-workbook.ts` checks claimed and actual expansion (20 MiB, 200 entries) before `read-excel-file`. Web `handlers.ts` and API `ingress.ts` bound ordinary requests to 512 KiB; BFF responses are capped at 2 MiB. `draft-screen.tsx` keeps file review local; `file-export.ts` creates only a final record, not a resumable import draft.

**Decision.** Retain worker isolation and limits. Read sheet/validation metadata separately from cell values; a value reader cannot prove a cached formula is safe. Send only normalized setup definitions and, after consent, selected final export rows. Use a fresh, bounded XLSX package, not workbook round-tripping, external evaluation or macros. Propose the web project's existing `fflate` version as a direct API dependency for ZIP packaging only, subject to separate dependency and release review. No install in this package. Compare golden mapping cases across local and server evaluations instead of sending raw inputs for parity.

## Contract ownership

**Evidence.** `controller.ts` exposes BP-specific routes; `handlers.ts` explicitly allowlists methods, paths and validators. `apps/api/scripts/codegen.mjs` reads `specs/001-connectivity-foundation/contracts/openapi.json`; `apps/api/scripts/artifact.ts` includes that contract. The repository has no dynamic supplier endpoints in that baseline.

**Decision.** Propose extensions to that same contract and generated clients during future implementation. Keep BP history responses BP-only and add a unified history read instead of widening old discriminators. Reject a second contract generator, extra service, browser supplier credentials and vendor branches for the design probes. See [plan](plan.md).