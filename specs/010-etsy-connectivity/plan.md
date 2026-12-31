# Implementation Plan: Existing Etsy Connectivity

## Shipping presence diagnostic — bounded Owner action

**Problem / authority.** Sole source writer on `feat/etsy-shipping-diagnostic`, verified clean base `35dc9b391087aef2dcc5c06333505ada60ec5377`. The owner requests a rapid production-test-page diagnostic, not a picker/CSV change or production execution. Preserve the historical sibling receipt-check worktree without reading or copying its unpublished changes.

**Solution before code.** Add fixed `POST /v1/app/integrations/etsy/shipping-check` and matching same-origin BFF, accepting only `expectedRevision` and a positive int64 `receiptId` (browser adds existing generation/CSRF). Reuse the exact saved three-scope grant, bound shop, Owner/session/revision/refresh/cooldown and final authority checks. Fetch `getShopReceipt` once, then at most one `getShopReceipts` page with `min_created=max_created` from the single receipt, `limit=5`, `offset=0`, ascending receipt ID. Recheck authority/cooldown before the second GET. No scan, retries or per-item calls. Each GET retains 1500ms/64KiB and enclosing deadlines. An unmatched truncated window is `window_incomplete`, not missing shipping values; no usable creation second or single404 makes comparison explicitly `not_attempted`. Other provider failures retain safe errors and429 cooldown.

**Privacy / UI.** Project only exact safe receipt/transaction IDs and per-field `populated`, `null`, `blank`, `missing` or `invalid` states: recipient name, first/second line, city/state/zip/country/formatted address, receipt total shipping cost, item method/upgrade/shipping cost/expected ship date. Distinguish missing/null/invalid/empty transaction arrays. No actual values, contact data, raw payloads, diagnostic logs or result persistence. Add explicit Shipping check to the existing Owner form and memory-only result/watcher lifecycle; preserve readable existing cards/form/JSON styles, existing receipt selector, picker and CSV. The canonical OpenAPI generates both transport consumers.

**Evidence / limits.** Read the installed Postman API Engineer and MCP guidance; use the existing canonical contract, without new Postman resources or publication. The [official Etsy OpenAPI](https://www.etsy.com/openapi/generated/oas/3.0.0.json) confirms both receipt operations, creation-second filters, nested transactions and selected field types; address availability may depend on regional partner access, which these states do not diagnose. The application reference and local React/UI skills were read; no visual-fidelity claim. No configured LSP is available. The owner explicitly excludes local suites/build/E2E; run generation and `git diff --check` only and disclose that runtime, visual and hosted acceptance remain unverified. Coordinator owns review/push/PR; no dependencies, Git mutations, deployment, live shop calls or other agents.

### Shipping diagnostic freeze — READY_FOR_REVIEW

Implementation is frozen on the assigned base; no independent review or runtime acceptance is claimed. The comparison adds at most one bounded provider read after the single receipt, not an expensive full-shop scan. More than five same-second receipts can leave the exact-ID comparison visibly incomplete. Provider size/deadline failures remain safe errors rather than partial field reports.

**Actual checks.** Default Node was26.10.0. Direct `node apps/api/scripts/codegen.mjs` initially failed with `ERR_MODULE_NOT_FOUND` for `openapi-typescript`; the chained web generation did not start. Both existing generation entrypoints then completed, exit0, using an in-memory `node:module` resolver for the already installed `../esty-admin-fulfillment-fe/node_modules/openapi-typescript/dist/index.mjs` version7.13.0. No install, dependency symlink, package/lock change or sibling write. `git diff --check` exited0; the same inventory command reported12 tracked changes and three new source files. The existing generated fulfillment schema remained byte-identical.

**Failed smoke attempt / explicit stop.** A single stdin/in-memory synthetic provider→projection→BFF smoke was attempted, but Node26 rejected `stripTypeScriptTypes(..., {mode: 'transform'})` in the loader and exited1 before application modules executed. It produced no behavioral evidence, no network/socket/DB call and no retained harness. The owner's intervening freeze instruction stopped further harness/validation attempts; it was not retried. Local suites, compilation/build, lint, E2E, browser/screenshots, actual Nest authorization and hosted/live Etsy checks were NOT RUN. Source inspection and generation are not runtime or production proof.

**Inventory (15 paths).** API: `apps/api/src/etsy/{controller,provider,service,shipping-check}.ts`, `apps/api/src/generated/api.ts`. Web: `apps/web/src/features/etsy-connection/{client,handlers,model,shipping-check,etsy-endpoint-test-screen}.tsx?` (only the screen is `.tsx`; the other four are `.ts`), `apps/web/src/app/api/app/integrations/etsy/shipping-check/route.ts`, `apps/web/src/lib/api/generated.ts`. Contract: `specs/001-connectivity-foundation/contracts/openapi.json`. Documentation: this plan and feature010 `tasks.md`. The three new files are the API/web shipping projectors/validator and fixed BFF route.

Existing picker/CSV, receipt selector, shared README/PROJECT_STATE, root dependencies and historical sibling source remain unchanged. No agent, service, container, background job, live shop call, private credential read, Git mutation, publication or deployment occurred. **READY_FOR_REVIEW / STOP WRITES / NO_INFLIGHT.** Source ownership returns to the coordinator for review/push/PR; production verification remains separate.


## Optional receipt status compatibility — bounded fix

**Authority and observed failure.** Sole-writer source/local increment on `fix/etsy-orders-receipt-status` from verified clean `origin/main@99af35d9747fe66354d7621c0ba6c9652af9dd76`. Coordinator reports BE deploy48025458446 succeeded and deployment `dpl_8tn8i6KSM3A3YwpKXB68aGBYD4n3` correlated requestId `6d19d3e5-5570-4d2a-826f-f95f957cc994` with `receipt/invalid_value/status/providerStatus200` and backend503. The raw provider status is intentionally unavailable; do not infer its value or repeat live traffic.

**Decision before code.** Receipt status is optional display metadata. Preserve exactly the existing seven recognized strings; omit absent, unknown or malformed status without coercion or forwarding unsupported raw data. Preserve the receipt and full nested items. Keep required identity/timestamp/items, boolean fields, pagination, body/deadline, saved-grant/Owner/final-authority and diagnostic privacy checks unchanged. The existing optional contract/BFF needs no change or regeneration; no FE, workflow, settings, secrets, publication, deployment or worker.

**Focused proof.** Extend existing provider successes for every recognized value, absence and unsupported string/null/number/boolean/array/object values with exact receipt/item preservation. Remove status from fatal-field fixtures; retain other failures, including malformed status alongside malformed `is_paid`, producing the existing correlated private log and503. Extend the existing native loopback diagnostic journey for successful omission/no logs, known/missing values and preserved nested items. Run installed Node24 build and only affected provider/diagnostic tests; record actual evidence and return SOURCE FROZEN to `t1ph` for coordinator-owned Luna review.

**Actual verification — SOURCE FROZEN / READY_FOR_REVIEW.** Node24.22.1/Darwin-arm64, isolated temporary source copy with existing dependencies, task-local HOME/TMPDIR0700 and no install/shared-service use. Before the source fix, the extended existing provider test failed with `EtsyFailure upstream_unavailable / 503` on unsupported status; baseline build exited0. After the minimal projection change, native build/migration-manifest check exited0 and the focused selection passed **36/36, zero failures/skips**. All seven known strings remain exact;18 provider status cases cover known/missing/unknown/malformed values without coercion, receipt loss or nested-item loss.

The existing native loopback Nest journey exercised29 failure subcases and24 successful combinations of item shapes and known/missing/unsupported statuses. Unsupported status produced200, omitted the property and emitted no failure log. Malformed status alongside invalid `is_paid` still produced503 and exactly one correlated `receipt/invalid_value/is_paid/providerStatus200` diagnostic without raw-value disclosure. Existing required-field/item/pagination, authorization/final-demotion, transport/timeout, cooldown and log-isolation checks passed. The loopback server closed via its existing teardown. Auth verification, database responses and provider transport were synthetic; no PostgreSQL or hosted/provider acceptance is claimed.

A separate stdin smoke executed emitted `projectOrders` under `diagnoseOrders`: malformed status was absent while exact receipt/transaction IDs and nullable product data survived; invalid `is_paid` still threw503 with the correct private field diagnostic and no unsupported-status content. No transport was invoked and no smoke script was retained.

Evidence root: `/private/var/folders/4h/l740s8vn7j543mbxnnjwnw200000gn/T/esty-receipt-status-86nz1fxr`; `freeze.json` binds the four changed paths and retained logs, and `commands.json` records the exact environment/argv and stdin smoke recipe. Commands used the installed `/Users/khuonghuyhieu/.npm/_npx/ef8b185be06dfeb4/node_modules/node/bin/node` first on PATH in the isolated source root:

```sh
npm run build --workspace=@esty-admin/api
node --test --test-name-pattern='orders with items paginate' apps/api/build/tests/etsy.test.js # failing before
npm run build --workspace=@esty-admin/api
node --test --test-name-pattern='orders diagnostics|orders with items|order items preserve|order items reject|Etsy samples use' apps/api/build/tests/etsy.test.js
node --input-type=module # emitted projector/diagnostic smoke supplied on stdin
```

No incidental build/test failure occurred beyond the expected failing-before regression. The change is confined to `apps/api/src/etsy/orders.ts`, existing `apps/api/tests/etsy.test.ts` and this feature's plan/tasks. Existing optional schema/BFF and generated contracts, FE, shared README/PROJECT_STATE, required-field/auth/item/pagination guards and prior evidence remain unchanged. No extensive unrelated suite, secret/settings read, live traffic, publication, deployment, additional worker or reviewer. **STOP WRITES / NO_INFLIGHT**; return ownership to coordinator `t1ph` for Luna review.


## Orders-with-items private diagnostics — approved bounded increment

**Problem:** Coordinator t1ph reports four production503 responses on the PR29 deployment, while saved status and read-sample return200; no matching runtime log, including the limit1 fault `f0b8f363-17e0-45e4-99ac-e6f2be50065b`. The production cause is unknown and will not be inferred from synthetic data. The clean task worktree was checked and branch `fix/etsy-orders-with-items-diagnostics` created from supplied/authenticated `origin/main@3f9f0238c6c111c2120d6b2df0f55a7248d2887c`.

**Solution:** Reuse the existing private diagnostic pattern: request-isolated AsyncLocalStorage, static allowlisted structural labels, one guarded JSON console record on failure only. Scope the context to this controller operation and correlate with the existing guard-generated requestId used by the unchanged error filter. Record provider HTTP/transport/timeout/cancellation/size/JSON distinctions; projection pagination/receipt/transaction stage, known reason and closed field labels; and coarse grant/final-authority/cooldown stage for otherwise unexpected failures. Never serialize an exception, cause, body, token, URL, configuration, provider ID or raw value. Only bounded HTTP status numerics may enter the record. Shared validators remain behavior-identical and silent outside this operation.

**Impact / proof plan:** No public response, status, schema, field validation, page/body/deadline limit, GET/retry behavior, authorization, FE, workflow or shared-document change. Use synthetic provider inputs and a loopback native Nest HTTP error-envelope check without DB or new persistent fixture services; prove exact requestId correlation, one record, representative structural reasons, redaction sentinels, unchanged successes and logger-failure isolation. Run affected Node24 build/tests. No production/provider/credential/env reads, commit/push/deploy or worker. Coordinator owns independent Luna review.

**Actual source/local evidence — READY_FOR_REVIEW:** Node24.22.1 API build/migration-manifest check passed (exit0); focused tests **36/36 passed, zero failures/skips**. Seven top-level tests include29 native HTTP failure subcases. The ephemeral Nest server used the actual controller, request-ID-generating auth guard, Etsy service/provider/projections and public error filter, with explicitly synthetic auth verification, in-memory database responses and provider transport; it listened only on loopback and closed at test completion. This is not PostgreSQL or hosted acceptance.

- Actual HTTP responses retained exact existing status/code/body shape and no-store headers; each failure produced exactly one private record with the same generated requestId. A supplied request-ID header was not trusted.
- Provider502/403/429, real1500ms provider timeout, transport/read failure, missing/oversized body, invalid JSON/root shape, pagination count/array, receipt timestamp/status/items and transaction identity/nested-field failures were distinguished.429 retained Retry-After17 and one provider GET; successful cooldown persistence preserves `provider/http_status/429`, while failed persistence records `cooldown/unexpected`. This incorporates coordinator t1ph's pre-freeze observation.
- Synthetic grant/final-database failures and final Owner demotion retained the existing error envelope and final-authority rejection. No result leaked after demotion.
- Secret/PII sentinels in token/header/body/key/exception/cause and configuration/identity values were absent from captured records. Each captured native failure record was below320 bytes. HTTP status is an integer bounded100–599; unknown field labels and invalid numeric statuses are omitted.
- Concurrent failure contexts stayed isolated; caller cancellation was distinct from provider timeout. A throwing console sink did not replace the original public error. Empty transactions, nullable product data/full items and existing sample/individual-item/multi-page successes remained valid without failure records.

Executed commands (existing Node24 first on PATH):

```sh
npm run build --workspace=@esty-admin/api
node --test --test-name-pattern='orders diagnostics|orders with items|order items preserve|order items reject|Etsy samples use' apps/api/build/tests/etsy.test.js
```

Exact scope: six API source files (`etsy/orders-diagnostics.ts`, `controller.ts`, `service.ts`, `provider.ts`, `orders.ts`, `order-items.ts`), existing `tests/etsy.test.ts`, and this feature's `plan.md`/`tasks.md`. No source contract, generated client, dependency, FE, workflow, shared document or existing fixture-service change. No failed build/test run in this increment. Existing unrelated suites and production behavior were not rerun. **STOP SOURCE WRITES / NO_INFLIGHT** after freeze; return ownership to t1ph for the separate Luna review. Production root cause remains unknown until an actual correlated hosted diagnostic exists.



Independent read-only review on `gpt-6-luna` (Herdr `t1pq`, turn 6) found no actionable issues in request isolation, log correlation, redaction, or unchanged public behavior. The reviewer did not rerun tests. Production diagnosis remains open.

## All orders with nested items — approved source/local design

**Problem / authority:** The owner, through coordinator t1ph, authorized this sole-writer increment on `feat/etsy-orders-with-items`, supplied base `e231131` (#28 nullable compatibility fix). The existing Orders sample and receipt-specific Order items reads remain unchanged. Enhance only `/test-endpoint-etsy`; no import, persistence, supplier, live shop call, shared-document change, publication, deployment or worker.

**Contract-first decision:** Add `POST /v1/app/integrations/etsy/orders-with-items` and its same-origin BFF. Request: `expectedRevision`, `limit` (1–5), decimal-string `offset`, fixed decimal-string `maxCreated`. Response: bound `shopId`, current `revision`, exact total `count`, echoed page inputs, nullable `nextOffset`, and `results`. Each receipt explicitly projects `receipt_id`, `status`, `is_paid`, `is_shipped`, `create_timestamp`, and complete `transactions`; item projection reuses `projectOrderItems`, including nullable `product_data`. Required receipt identity/creation/items and malformed supplied fields fail closed. Missing/null transactions are incomplete, not empty; an explicit empty array is valid. No raw receipt contact/address/buyer fields cross the boundary.

**Clock-skew correction (coordinator t1ph):** The first production browser run reached3 Member passes but failed all3 Owner scans after the existing watcher test advanced browser time60 seconds. Client-selected cutoffs can exceed server time in real use too. Initial offset0 now sends `maxCreated: null`; BE captures server epoch seconds once and returns the exact string. Every continuation must echo it; null is rejected for nonzero offsets. Keep the skewed browser as the regression, rather than reset its clock. The official alternate `created_timestamp` is accepted when `create_timestamp` is absent; both must agree when supplied, and output normalizes to `create_timestamp`.

**Official evidence:** Inspected the current [Etsy OpenAPI](https://www.etsy.com/openapi/generated/oas/3.0.0.json): `getShopReceipts` supports limit, offset, `max_created`, `sort_on=receipt_id`, `sort_order=asc`, and `ShopReceipt.transactions` is an array of `ShopReceiptTransaction`. One fixed bound-shop receipts GET per page; never an item GET per receipt. Require strictly ascending unique receipt IDs, globally unique transaction IDs within each page, matching item receipt IDs, timestamps at/before cutoff, exact expected page length from count/offset/limit, and lossless int64s. Count changes, cross-page duplicates/backtracking, no progress or inconsistent exhaustion stop the browser scan as incomplete. A fixed creation cutoff reduces churn but cannot provide a consistent snapshot of mutable Etsy data; explicitly disclose that limitation.

**Boundaries:** Reuse `readGrant`, saved exact three-scope policy, current Owner/workspace/session, revision/epoch/version and final authority checks, refresh fencing and persisted cooldown. Provider1500ms/64KiB; enclosing BE/BFF/client deadlines remain unchanged. Bound each page, not total orders. Oversized single responses fail honestly; the Owner may restart with a smaller page size. No autonomous retry, including429; display Retry-After. No migration/configuration/dependency changes. Canonical OpenAPI remains the sole transport source and both consumers are regenerated.

**UI:** One explicit “Load all orders with items” starts sequential pages at offset0 and a fixed start cutoff; Stop aborts in-flight work and marks retained safe pages incomplete. Progressive page/order/item counts and a single-page inspector avoid an unbounded JSON DOM. Keep results in page memory only, reuse the existing saved-status watcher and session-key reset, check stable connection identity between pages, clear on lost authority/connection uncertainty and reject late results after stop/reset. Preserve current application typography/card/form tokens rather than introduce a visual redesign; reference application content was inspected. All links/file URLs remain inert JSON text. Existing individual reads and receipt selection are retained.

**Verification scope:** Extend existing provider and BFF tests for multiple pages, null/empty/missing/duplicate transactions, exact IDs, cutoff/count/exhaustion, bounded bodies, one GET per page and authorization. Extend the existing Playwright Owner journey for progressive loading, selected-page full item inspection, stop, incomplete error, current-shop invalidation and authority loss; reuse the isolated production fixture runner and synthetic Etsy only. Actual results and limitations follow. Coordinator alone runs review after freeze; local simulation is not hosted/provider acceptance.

**Skill adaptation:** API Engineer contract-first workflow uses the repository's canonical OpenAPI and existing runnable synthetic tests, not a new Postman workspace/publication or duplicate contract. No configured language server is available. Shared README/PROJECT_STATE and original checkout remain untouched.

### All-orders source/local verification — READY_FOR_REVIEW

Completed T056–T059 on the supplied `e231131` base without Git mutation, dependency changes, shared README/PROJECT_STATE edits, original-checkout writes, live Etsy, publication, deployment or workers. Existing sample/item reads remain compatible. Initial cutoff is server-selected; subsequent pages retain that exact cutoff. Rendered page/count state is React-owned; the full page inventory is event-only memory, not a ref read during rendering or an unbounded JSON DOM.

Independent read-only review against `e231131` completed on `gpt-6-luna` (Herdr `t1pq`, turn 5). No actionable findings on Owner/shop binding, pagination completeness, nested item projection, cancellation or rate-limit handling. The reviewer did not rerun tests. Live Etsy acceptance remains open.

Actual Node24.22.1 results:

- API workspace build and migration-manifest verification: exit0.
- Focused provider tests: **5/5 passed**, zero skips. Existing item/sample cases plus full nested multi-page one-GET-per-page, exact unsafe-number IDs, nullable product data, empty arrays, missing/null/misbound/duplicate items, short/empty/nonascending pages, both timestamp aliases/conflicts, cutoff validation, oversized bodies, cancellation and429 without retry.
- Web Etsy BFF/client functional tests: **14/14 passed**, zero skips. Includes exact fixed new route, strict input/CSRF/session generation, complete multi-page output, server-selected initial cutoff, continuation binding, nested PII exclusion, malformed/oversized refusal, current-access error and Retry-After propagation.
- Web TypeScript, both canonical codegen drift checks and changed-file ESLint: exit0.
- Isolated production Playwright: **6/6 passed** in one final run, at1440×1000,360×800,390×844. Actual browser→BFF→Nest→owned GoTrue/PostgreSQL with synthetic Etsy. The main journey keeps the existing sampling/receipt selection and reauthorization checks, then exercises two pages/three orders/three items, selected-page exact nested fields, empty transactions, nullable product data, no per-receipt item GETs, fixed server cutoff despite browser clock60s ahead, missing/null/duplicate/count failures,429/no autonomous retry, progressive Stop, cached-state invalidation without another load, current-Member denial before provider work and Owner demotion during a later provider page with no returned data.
- Final stage verification: **130 inputs matched**, protected inputs unchanged, no output symlinks. The run-owned API, browser server, forwarder and fixture stopped; no session-created worker or browser tab remains.

Final evidence: `apps/web/.openai/app-session-99e906f6e6915a46c85e5ee20a256818/` contains production build/build-retry/browser logs and source manifest. Screenshots are under `project/test-results/etsy-integration-evidence/*-orders-with-items.png`. Desktop and360px screenshots were inspected; existing readable application tokens remain, page controls wrap, nested IDs/items are inert JSON text, and automated mobile overflow assertions pass. This is not whole-frame visual fidelity or owner visual acceptance.

Failures retained:

1. `4e3b023bf3215f41098a9352632307b4`:3 Owner failures/3 Member passes. The client-derived cutoff failed with the intentionally advanced browser clock. Fixed the actual clock-skew design with server-selected initial cutoff; the skew remains in the regression.
2. Nullable-cutoff TypeScript inference exposed TS7022/TS7006 in the scan loop; explicit canonical `OrdersPage` annotation fixed it. Subsequent types and functional checks passed.
3. `3abc818b01df0ab2002ca067bb04eff9`:3 Owner failures/3 Member passes; filling page size produced one page rather than the required two. Native keyboard entry, blur and assertions on both the field and exact outgoing limit now prove the two-page path; the expected page count was not weakened.
4. `4ba3a3597b533a7e5920cf9d5ec06555`:all3 Owner journeys passed the new scan scenarios but later failed the existing authenticated-observation assertion because the new demotion segment reloaded the original page and cleared its intentional memory-only observation. Moved only the demotion segment after those original observation/reauthorization checks, preserving their assertions and runtime behavior.
5. The pinned Next16.4.3 security advisory stopped the first production-build invocation; the coordinator-provided same-command retry completed. No upgrade was performed. One final ESLint invocation from the repository root lacked the web configuration; retrying only ESLint from `apps/web` passed. These setup failures are not application passes.

Executed commands (installed Node24 first on PATH):

```sh
npm run build --workspace=@esty-admin/api
node --test --test-name-pattern='orders with items|order items preserve|order items reject|Etsy samples use' apps/api/build/tests/etsy.test.js
node --experimental-strip-types --test apps/web/tests/functional/etsy-connection.test.ts apps/web/tests/functional/etsy-client.test.ts
node node_modules/typescript/bin/tsc -p apps/web/tsconfig.json --noEmit
node apps/api/scripts/codegen.mjs --check
node apps/web/scripts/codegen.mjs --check
bash /tmp/esty-orders-list-browser.0P1FLV
```

ESLint used the existing web configuration on the changed feature/route/functional/E2E files; later narrowed reruns covered only changed files. The temporary runner belongs to coordinator t1ph and is retained. Do not add overlapping run counts. The known unrelated baseline Etsy failures were not rerun, and the separate full lifecycle suite was not claimed; actual new-route Owner/Member/final-authority behavior was exercised in the browser fixture.

Frozen key SHA-256 identities: canonical OpenAPI `ce3c0598c23b3d7a312c2574008a7a2a5c160040b173cd580cbcb26b172a7c94`; BE generated `191417bff3f287368aad28407167947bb73f17538ab98060d097d694b7965b02`; FE generated `6bc0583edb77f46f24db94163cffd33bf0cd79ea20a5a5c7d1832750147e3157`; endpoint UI `1b44713d8409725ec7dbc136d889da4e86a0086555c84b138ecc9dc6aaba6bb9`; browser journey `7afe2dc4307b7be34293d7a337e203c159bcae493671d4dc5953313274c49ec4`.

**READY_FOR_REVIEW / STOP SOURCE WRITES / NO_INFLIGHT.** Return source ownership to t1ph; only the coordinator starts the separate reviewer. Hosted/provider acceptance, compatible FE/BE release, existing dependency security upgrade and owner visual acceptance remain separate. A validated cutoff scan never claims a fully consistent snapshot of mutable Etsy data.


## Nullable order product data — scoped compatibility correction

The owner reported Order items returning `503 upstream_unavailable`. The public transaction sample in [Etsy discussion1235](https://github.com/etsy/open-api/discussions/1235) explicitly contains `product_data: null`. Coordinator t1ph reproduced the deployed-version projector accepting `[]` and rejecting `null` with that error. This confirms a compatibility defect, not the exact cause of the owner's unseen payload.

Only `product_data` now accepts explicit null: the canonical OpenAPI property is nullable, both transport types are regenerated, and the API projector/web validator preserve null rather than converting it to an empty array or omitting it. Existing populated/empty arrays and absent optional fields remain supported. Object/string/number/boolean values and null array elements still fail; other fields, int64 precision, required IDs, count equality, receipt binding, duplicate rejection, authority and UI behavior are unchanged.

Actual Node24.22.1 verification:

- `npm run build --workspace=@esty-admin/api`: exit0, including migration-manifest verification and TypeScript compilation.
- `node --test --test-name-pattern='order items preserve|order items reject|Etsy samples use' apps/api/build/tests/etsy.test.js`: **3/3 passed**, no skips. Existing tests now assert exact null/empty-array preservation and reject the additional wrong types; existing populated-array, missing-field and binding cases remain.
- `node --experimental-strip-types --test apps/web/tests/functional/etsy-connection.test.ts apps/web/tests/functional/etsy-client.test.ts`: **13/13 passed**, no skips. BFF null/array responses survive unchanged; malformed product data and `variations: null` remain rejected.
- `node node_modules/typescript/bin/tsc -p apps/web/tsconfig.json --noEmit`, both `node apps/{api,web}/scripts/codegen.mjs --check` commands, and ESLint from `apps/web` on `src/features/etsy-connection/order-items.ts tests/functional/etsy-connection.test.ts`: exit0.
- Throwaway stdin smoke exercised the emitted API projector → actual BFF handler with synthetic session/CSRF and injected transport: null, empty array and populated array each returned200 with exact product-data preservation. No sockets or network calls. The first smoke invocation had a bracket typo and failed parsing before execution; corrected invocation exited0. No smoke file was retained.

The historical `/tmp/esty-order-items-browser.fPgmtD` runner is absent. Per the coordinator's narrow-fix direction, no large fixture/browser runner was recreated; browser E2E, Next production build, hosted behavior and the owner's actual payload were not exercised in this correction. No UI source, live Etsy/data, dependencies, shared README/PROJECT_STATE, publication, PR, deployment or new worker was involved. No service/container was started; finite checks completed. **SOURCE FROZEN / READY_FOR_REVIEW / NO_INFLIGHT**; source ownership returns to t1ph.

## Order items — approved source/local design

Problem: the shop-wide transaction sample cannot inspect all purchased items of one selected order. The owner approved the receipt-bound flow on the existing protected page; existing sample callers remain unchanged.

Solution: add fixed `POST /v1/app/integrations/etsy/order-items` and same-origin BFF with only `{expectedRevision, receiptId}` (plus existing browser generation/CSRF). Call `GET /v3/application/shops/{boundShop}/receipts/{receiptId}/transactions` without limit/offset or additional requests. Reuse `readGrant`, final current-grant recheck and cooldown handling. Require count equal to the full results length and every returned receipt ID equal to the requested ID. Keep the 64 KiB provider body cap, 1500 ms provider call, and existing enclosing deadlines; overflow/incompleteness is a safe failure, not partial success.

Contract evidence: the [official Etsy OpenAPI](https://www.etsy.com/openapi/generated/oas/3.0.0.json) was fetched and its `ShopReceiptTransaction`, `Money`, `TransactionVariations` and `ListingPropertyValue` schemas match the supplied read-only original-checkout snapshot. The operation is named `getShopReceiptTransactionsByReceipt`, needs `transactions_r`, and documents no limit/offset. All 30 top-level fields are projected explicitly. All int64 fields, including count, timestamps, quantities, Money and product `value_ids`, become bounded decimal strings; preserve signed values where the schema has no minimum, listing ID zero, documented nullable values and missing optional properties. Require transaction/receipt IDs for identity/completeness. Coupons remain finite float numbers. Unexpected upstream properties are discarded, never forwarded; malformed allowed properties fail. BFF/browser validators reject unexpected output properties at every nesting level.

The [personalization migration guide](https://developers.etsy.com/documentation/tutorials/personalization-migration/) confirms multiple `property_id: 54` entries, seller-defined labels and file URLs in `formatted_value`. The richer current reference also documents `question_id` and nullable enumerated `mime_type`; preserve both. Render only escaped JSON text with no asset navigation, caching, logging or persistence.

UI: preserve the existing application typography, card/form tokens and scope-group radios, inspected against the application reference at 1440 px. Add an accessible receipt selector from the current successful Orders result and a text receipt-ID input; default to the first loaded receipt, allow pasted IDs, and hide Limit only for Shop info/Order items. No new global/session store or automatic Etsy read; existing keyed session reset clears page data, supplemented by the saved-status invalidation correction below. Retain mobile wrapping, focus states and status/error announcements.

Verification plan: focused provider boundary/numeric/null/unknown-field tests; actual owned Nest/PostgreSQL route success with multiple items, Member denial and identity binding; BFF contract rejection and projection tests; existing Playwright journey extended through Orders → selected receipt → Order items at desktop/mobile. Reuse existing fixtures, no Postman publication/setup or new worker. No rerun of the known 13 unrelated baseline Etsy failures. Coordinator alone owns independent Luna review and later publication/hosted gates.

### Confirmed review P2 — cached receipt visibility correction

The original Luna pass confirmed one P2: the page only discovered a disconnected or changed shop on Send, so cached receipt IDs and item JSON could remain visible afterward. The coordinator authorized this fix only; the original review must not be described as no-findings.

Reuse the existing saved-state status API, not Etsy reads: while cached receipt choices or a successful item response exist, recheck on window focus and visible-document return, plus one 30-second visible-tab interval for changes made elsewhere. Skip concurrent observations and submissions. Abort/fence any earlier observation when a newer explicit request starts, and remove listeners/timer/in-flight work on unmount or after clearing cached data. Inactive connection, changed stable connectionId/shopId or failed current-authority verification conceals cached data with a safe notice; revision alone does not invalidate it. No new endpoint, storage, Etsy polling or shared session policy change.

The existing production browser journey now covers simulated saved-state revision-only, stale-observation, changed-shop and disconnected observations. The coordinator's targeted gpt-6-luna rereview found no remaining actionable issue in the P2 correction. It verified the saved-status watcher, stale-observation fencing, cleanup, and focused browser coverage by inspection. The reviewer did not rerun tests. Fix-only checks are recorded below. API source, contract and earlier checks are unchanged.

Fix-only evidence:

- `node node_modules/typescript/bin/tsc -p apps/web/tsconfig.json --noEmit`: exit 0.
- From `apps/web`, `node ../../node_modules/eslint/bin/eslint.js src/features/etsy-connection/etsy-endpoint-test-screen.tsx tests/e2e/etsy-connection.spec.ts`: exit 0. Both commands used the installed Node24 binary.
- `bash /tmp/esty-order-items-browser.fPgmtD`: exit 0; isolated production Playwright **6/6 passed** at1440×1000,360×800,390×844. This is the existing Owner journey plus Member/revocation journey, not a new duplicate suite. The first build stopped on the existing Next16.4.3 security advisory; the permitted same-command retry passed without an upgrade.
- With actual browser/BFF/Nest/session fixtures and synthetic Etsy, page-scoped saved-status response injection retained cached IDs/items for revision-only focus checks, fenced a delayed disconnected observation after a newer successful Send, cleared cached JSON/receipt choices on changed shop through the 30-second timer, and cleared them on a disconnected visibility event without Send. Playwright accelerated the interval; focus/visibility events were simulated, not a claim of live multi-device execution. Browser request counts confirmed no automatic item/sample POSTs; only the three explicit Send actions occurred within this regression segment.
- Staged verification: **128 inputs matched**, protected inputs unchanged, no output symlinks. No runtime source changed afterward. The run-bound forwarder and fixture stopped; the runner completed owned process cleanup.

Evidence directory: `apps/web/.openai/app-session-2c6abee3df8f71ebaf86eeda1bdb66e2/` (build/build-retry/browser logs; screenshots under `project/test-results/etsy-integration-evidence/*-order-items-cleared.png`). Desktop and360px screenshots were inspected: receipt input empty, old choices and JSON absent, safe notice visible and wrapping within the existing form. README/PROJECT_STATE remain unchanged.

**READY_FOR_TARGETED_REREVIEW / STOP SOURCE WRITES.** The original review remains one confirmed P2; this fix has passed source/local checks, not independent rereview. Return ownership to coordinator t1ph for that targeted pass only. No API/contract change, unrelated suite rerun, new reviewer, publication or hosted/live Etsy acceptance.

### Order items source/local evidence — READY_FOR_REVIEW

Implemented the additive fixed route, canonical BE/FE generated types, full explicit projection and strict downstream validators, plus the existing page's receipt selector/manual input and item-only JSON. Results/status are keyed to the selected receipt; changing the input hides unrelated previous results. Saved receipt choices clear on session or stable connection/shop identity changes, not a routine token-refresh revision. Access loss clears sensitive state while retaining a safe visible error until the session gate takes over.

Actual Node 24.22.1 checks:

- API workspace build and migration-manifest check: exit 0. Both canonical codegen drift checks: exit 0.
- Focused provider/sample tests: **3/3 passed**, no skips. Covers the 30-field shape, nested personalization/product data, raw signed/unsigned unsafe-number tokens, missing versus null, listing ID zero, false/zero, numeric minima/maxima, invalid fields, count mismatch, wrong receipt, duplicates, overflow, cancellation, stored scopes and 429.
- Actual owned PostgreSQL/Nest/TLS lifecycle group: **28/28 passed**, no skips, including the new two-item route, Member denial before provider work, exact input/revision/shop restrictions, wrong receipt/incomplete response refusal and Owner demotion during the provider call. Existing lifecycle/refresh/concurrency fencing passed within that affected group. Temporary Docker fixture `esty-etsy-d934640f8f1855bc`, loopback32771, tmpfs only; fixture and synthetic scratch removed.
- Etsy BFF/client functional files: **13/13 passed**, no skips, including strict nested response rejection, matching receipt, full multi-item result, overflow and Member error propagation.
- Web TypeScript and affected-file ESLint: exit 0.
- Isolated Next.js production build: passed on the same-command retry after the pinned **Next.js 16.4.3 security advisory** stopped the first invocation. No dependency upgrade occurred; the advisory remains a separate risk.
- Actual Playwright browser → BFF → Nest → owned GoTrue/PostgreSQL with synthetic Etsy: **6/6 passed** (Owner journey plus current-Member/revocation boundary at1440×1000,360×800,390×844). The extended journey loads Orders, preselects20, hides Limit, displays both23/24 with nested data, preserves exact IDs, excludes contact/address fields, never renders asset links, hides stale results after receipt changes, displays empty21 and safe incomplete22 failure, retains same-shop choices after that failure, and rejects out-of-range input. Mobile document overflow assertions passed.
- Final staged verification: **128 inputs matched**, protected inputs unchanged at verification, no output symlinks. Runtime source was unchanged after this receipt. README/PROJECT_STATE remain unchanged; evidence is scoped to feature010.

Evidence: `apps/web/.openai/app-session-b5d8ea13d7e19098ce023079c2de67a4/` retains build/build-retry/browser logs and production screenshots under `project/test-results/etsy-integration-evidence/*-order-items.png`. Desktop and360px screenshots were inspected: existing frame/form typography retained, controls wrap and all JSON remains text; no claim of new whole-frame visual fidelity or owner acceptance. The run-bound API, forwarder, browser server and owned fixture stopped successfully. The coordinator-supplied runner was reused; no new worker/reviewer or shared-resource adoption.

Failures retained, not silently upgraded: initial API compile rejected an unknown test revision until an explicit numeric assertion narrowed it; initial web compile/build rejected bigint literals under the existing target (fixed with `BigInt()` without config changes). Browser run `e36597a2ab2215b2465ed1bf1b633f3a` passed3 Member cases and failed3 Owner cases because `getByLabel` included select option text; its snapshot already showed selected20. Using the actual combobox role fixed only the test selector. The first native scratch run failed its strict directory-prefix guard before DB work; corrected scratch naming preserved the production/test ownership guard, and both runs cleaned their resources. The known13 unrelated baseline Etsy failures were not rerun.

Executed command selection (installed Node24 first on PATH):

```sh
npm run build --workspace=@esty-admin/api
node apps/api/scripts/codegen.mjs --check
node apps/web/scripts/codegen.mjs --check
node --test --test-name-pattern='order items preserve|order items reject|Etsy samples use' apps/api/build/tests/etsy.test.js
node --experimental-strip-types --test apps/web/tests/functional/etsy-connection.test.ts apps/web/tests/functional/etsy-client.test.ts
node node_modules/typescript/bin/tsc -p apps/web/tsconfig.json --noEmit
# With the freshly owned, nonce/port-checked native fixture only:
node --test --test-name-pattern='owned PostgreSQL and actual Nest HTTP' apps/api/build/tests/etsy.test.js
# Coordinator-provided owned011 lifecycle/stage/build/Playwright/cleanup procedure:
bash /tmp/esty-order-items-browser.fPgmtD
```

Affected ESLint ran from `apps/web` over the six changed Etsy source/route TypeScript files and both changed test files; exit0. The browser procedure runs Playwright `--grep 'actual Owner creates|current Member is denied'` against its isolated production build. These are recorded execution commands, not permission to adopt shared fixture services or access production.

Remaining gates: coordinator-owned independent Luna review; publication/compatible hosted FE+BE and live Etsy acceptance; existing Next security upgrade decision. No new scope, migration, supplier, credential access, Postman publication, commit/PR/deployment or real Etsy call occurred. **READY_FOR_REVIEW / STOP SOURCE WRITES; ownership returned to t1ph.**

## Grouped basic read checks

The existing Owner test page shows individual results for the following operations. It selects Listings initially and defaults to one record. A successful empty list is displayed separately from a failure.

| Scope group | Etsy operations |
| --- | --- |
| `shops_r` | Shop info (existing `getMe` and `getShop` sync), `getShopShippingProfiles`, `getShopReadinessStateDefinitions` |
| `listings_r` | `getListingsByShop` |
| `transactions_r` | `getShopReceipts`, `getShopReceiptTransactionsByShop` |

The backend uses fixed paths for the active shop and the current saved three-scope grant. Use Etsy's limit when supported and clip shipping profile results locally. Preserve strict output validation, bounded responses, and data exclusions. The group labels indicate the coverage of these checks, not a grant-wide result for the Etsy catalog.

Local verification: API build, both codegen checks, web TypeScript and affected ESLint passed. Etsy web functional 24/24 and focused provider 2/2 passed. The isolated production build passed on retry with the existing Next.js security advisory. Playwright passed 6/6 across 1440, 360 and 390 px with real local Auth/Nest/PostgreSQL and synthetic Etsy. The browser journey exercised the five list requests, shipping clipping, empty processing results, and exclusion of buyer/asset fields from transactions. Existing shop sync and Member denial also passed. Staged verification matched all 126 inputs. No live Etsy or production verification was performed.

## Owner endpoint test page

- Use the unlisted, noindex `/test-endpoint-etsy` route with the existing application session. Start with Listings and limit 1. The Owner can select Shop info, Listings or Orders and send manually. Resolve the workspace's active shop when sending, without a shop ID or credentials in the form.
- Use existing explicit shop sync for Shop info. Listings and Orders call the same-origin BFF, which forwards the current session to the fixed backend sample operation. The backend uses the existing active encrypted read grant, limits responses to 1–5 rows and checks Owner/session/grant authority before returning the projection. Buyer contact/shipping details are excluded.
- Exercise fixed provider paths and lossless IDs, BFF input/response restrictions, actual Nest/PostgreSQL authorization, and the existing browser connection journey with the new page and synthetic Etsy responses. Hosted verification needs compatible frontend and backend versions; the existing database schema and Etsy grant are reused.

Local verification on Node 24.22.1: both canonical codegen checks, API build, web TypeScript and affected ESLint passed. The four Etsy web functional files passed 24/24. The owned PostgreSQL/Nest suite passed the new provider and route cases, including rejected Member/invalid scope and bounded projections. The full Etsy API suite finished with 51 passes and 13 failures. An independent archive of the base commit reproduced the same 13 failures in release/cutover and Owner setup tests (49 passes at base).

The isolated production Next.js build completed on retry and emitted both routes. The initial build stopped at the pinned Next.js security-advisory reminder. The first browser fixture attempt could not reach the internal Compose database. The retry used the run-owned forwarder and real isolated GoTrue/Nest/PostgreSQL with synthetic Etsy. Six browser checks passed across 1440, 360 and 390 px: the connected Owner starts with Listings and limit 1, reads Listings and Orders on demand, sees projected JSON without buyer email, and the existing current-Member and revocation checks still pass. Staged verification matched all 126 inputs. The owned browser server, forwarder and fixtures stopped; production and live Etsy were not exercised.

## Current plan — read scope upgrade

### Setup, implementation and production acceptance

**Owner sequencing decision.** Prepare the system and implement and verify the backend smoke operation locally first. Release compatible FE/BE next. Only after hosted readiness may the owner create a fresh connection or reauthorize the existing shop for `shops_r listings_r transactions_r`. The previous owner-reported connection of one production shop is accepted for that original milestone. Keep that connection during preparation. The decision sets the order of work; production release and real Etsy consent remain separate actions.

1. **Confirm setup and build the verification path.** Verify the existing session/Owner boundary, server-only configuration, callback binding and database readiness with the owned local fixture. Reuse the registered production Etsy app, callback and connected shop at rollout. Add and test the scoped smoke operation below with synthetic tokens and provider responses, then complete focused review. The reauthorization change already has independent local evidence below.
2. **Release FE and BE in one coordinated window.** Isolate the scoped, reviewed source from unrelated working-tree changes. Record the serving revisions and compatible fallback deployments. Use the existing Vercel Git integration for FE and the [BE manual release guide](../../README.md#current-be-manual-release-guide) for the eligible exact `main` artifact and protected production approval. Verify both serving revisions independently, backend liveness/readiness, Owner login and the saved shop row. Hold Etsy invitation starts and consent until both versions are compatible. The planned verification operation needs no database migration.
3. **Verify existing access, then reauthorize once.** After release and with production test approval, run one explicit Owner **Sync shop info** to verify the existing grant and confirm the bound shop. Create a fresh **Reauthorize** link from that row. The owner opens the link and grants the three read permissions on Etsy using the same account. Confirm the new invitation completed, the same shop remains active, and one explicit post-consent sync succeeds. Keep only sanitized result, shop match, revision/deployment and time evidence. An old link must be discarded and replaced through invitation controls. Do not disconnect or revoke the existing shop to retry.
4. **Verify listing and order access using Lovora.** Call the smoke operation through Postman after consent. Record the result of each Etsy GET separately. A successful empty response proves the operation was allowed. Separate OAuth credentials issued to Postman provide separate evidence and do not establish that Lovora's stored credential works. Record the outcomes under T025 without closing its deferred refresh, disconnect or revoke checks.

**Stop and recovery.** If either release or baseline check fails, pause before consent and use the existing release runbook to restore a compatible FE/BE pair. After consent starts, reconcile the saved invitation and connection status before any retry. The old backend's token validator only accepts `shops_r`, so rolling back to it after the three-scope credential may have been promoted is not a safe automatic recovery. Preserve the shop binding and stored state, and use compatible deployments or an explicitly approved recovery. Record failures and unknown outcomes under T025; the previous owner-reported single-shop connection remains historical evidence.

### Planned Owner-only backend smoke operation

Proposed contract: `POST /v1/app/integrations/etsy/verify-read-access` accepts only the saved connection's `expectedRevision`. Apply the existing technical bearer, current app session and Owner checks. Resolve the workspace's active shop and credential on the server. Require the expanded scope set before any outbound call. Use the existing encrypted credential path, fenced refresh when required and revision/version rechecks before returning a result. Never accept an Etsy URL, shop ID or credential from the caller. Add the approved operation to the canonical OpenAPI contract and regenerate affected types. Postman uses the same Lovora authorization as **Sync shop info**. A UI button or data screen is outside this smoke operation.

- `getListingsByShop`: `GET /v3/application/shops/{shop_id}/listings?limit=1`, requiring `listings_r`.
- `getShopReceipts`: `GET /v3/application/shops/{shop_id}/receipts?limit=1`, requiring `transactions_r`.

Use the [official Etsy OpenAPI contract](https://www.etsy.com/openapi/generated/oas/3.0.0.json), fixed provider origin and bounded requests. Return the bound shop ID and sanitized per-operation outcomes, including a confirmed provider status when applicable. Distinguish insufficient stored permissions, missing/stale connection, rate limiting, provider denial and unconfirmed failures. Never return, persist or log response payloads, access/refresh tokens or buyer data. Local acceptance covers Owner success, Member denial before provider calls, legacy scope requiring reauthorization, both calls restricted to the bound shop, successful empty responses, one-call failure with truthful partial results, and stale/replaced/disconnected credentials. Hosted evidence remains pending until the owner grants access on Etsy and runs the smoke operation.

### T047 source/local verification — READY_FOR_REVIEW

**2026-12-01: source/local verification and independent review complete.** Implemented only T047 in the existing `feat/etsy-read-access` worktree on base `118f01f0a4bf1695da4ce228b5757db4167a0b27`. The supplied, previously reviewed T044–T046/011 T017 changes remain present. The coordinator ran one read-only `gpt-6-luna` review (session `01a2323a-38a0-7d30-a99b-09cdb72263ef`) on the frozen diff. It found no actionable issues in T047 or in the supplied scope and reauthorization behavior. T048/T049 and remaining T025 production scenarios are deferred.

**Contract and implementation.** The [T047 contract](contracts/proposed-api.md#t047-owner-only-read-verification) defines the additive protected POST, strict revision-only input, exact two fixed bound-shop GETs and independently classified outcomes. It reuses current Owner/session admission, encrypted active credentials and existing durable refresh. Rechecks before each GET and before returning discard stale revision, epoch, version, account/shop binding, expired or uncertain work and lost authority. Legacy or incomplete/excess stored scopes return409 `reconnect_required` without refresh or provider reads; existing metadata Sync remains usable for legacy grants. No new migration, configuration, auth policy, UI action, BFF endpoint, background work or scope policy was added.

HTTP200 reports each operation independently; it does not imply both reads succeeded. Confirmed200 with an empty count/results envelope is successful access.401/403 are safe `provider_denied`;429 is `rate_limited` with bounded retry and the existing app cooldown. A listing429 leaves receipts `not_attempted`; other failures allow the independent second read after rechecking the current grant. Transport, malformed/oversized/incomplete body and other status failures are `unconfirmed`, retaining only a received status or null. No payload/record/secret is returned or persisted, and a read denial does not delete the saved shop grant or overwrite the shop metadata observation.

**Shared contract integration.** One path and two response components were added to the existing001 canonical schema; BE and FE types were regenerated in this worktree. Existing FE runtime/React/BFF source and supplied011 tests/docs remain byte-identical. This additive backend capability has no automatic browser caller; existing routes remain compatible. Coordinate later release as already planned; a pre-T047 backend does not implement this new endpoint. No publication or production compatibility proof is claimed.

- Canonical `specs/001-connectivity-foundation/contracts/openapi.json`: SHA-256 `a3f7c44fac7d178f28b5d95ee58ed6cbd8b4af06d249830234ea530d81fe01fc`.
- BE `apps/api/src/generated/api.ts`: SHA-256 `576220dffce168fa4e47bbbf946ea5ebd0dd51c0965ffda373dc7b4c2f82bff8`.
- FE `apps/web/src/lib/api/generated.ts`: SHA-256 `2bcf7c6c55c9e14231a0750aa44fc3be9ffa6993a3731b0794180f77f70d5340`.

**Actual verification.**

- Node24.22.1; API TypeScript compilation exit0, both before and after test-fixture corrections.
- Final affected lifecycle run **26/26 passed**, zero failures/skips: actual Nest HTTP, PostgreSQL17.11 and verified loopback TLS. Covers preserved reauthorization/lifecycle behavior plus technical/session/Member/foreign denial, exact body/query refusal, stored-scope refusal before refresh, empty success, both partial-failure directions, throttling/cooldown, no secret/data retention, stale revision/account mismatch, DB-enforced shop mismatch, same-shop replacement, first-call disconnect preventing the second GET, demotion/session loss, competing refresh, exact lost-commit reconciliation and unknown-refresh no replay.
- Provider/protocol/schema cases **11 passed** in the initial13-case selections; the other2 cases failed scratch fixture setup, not runtime assertions. The lookup HTTP subtree later passed **9/9** within the35-case database selection below. Together with the corrected26-case lifecycle run these cover46 distinct passing test nodes across split runs, **not one clean46-case run**.
- Preserved FE Etsy functional suites **23/23 passed**, zero failures/skips. API canonical generation/check, pinned Etsy transport check and FE canonical generation/check all exit0. No React behavior changed; no new browser/Next build or real-GoTrue acceptance was run for T047.
- Separate throwaway emitted-code HTTP smoke exit0: fresh owned configuration, protected live200/ready200, current Owner session, exact callback binding and consent scopes, callback303, one persisted encrypted active credential, both fixed empty-data reads200, truthful listings200/receipts403 partial report and Member403. Every application/provider socket was loopback; Etsy and Auth responses were synthetic.

**Failures and corrections retained.** First locked npm invocation exited1 because user/global empty config both pointed at `/dev/null`; separate empty config files corrected it. Locked workspace installation then added530 packages with scripts/audit disabled; package/lock hashes remained unchanged. Two initial focused runs each returned11 pass/2 fail before DB tests: the scratch environment first disagreed on TMPDIR, then the process-attestation comparison used Homebrew's symlink rather than its resolved executable. Correcting the adapter/environment preserved owned PID/data/port/nonce checks and changed no tracked guard. The next DB selection returned32 pass/3 fail: two new assertions failed, plus their parent. A retained earlier test intentionally promoted the fixture Member to a second Owner; the new denial case now explicitly demotes/restores that fixture member. The DB already rejects a mismatched shop via its constraint, so the new test asserts that refusal instead of attempting to persist an impossible row. The corrected lifecycle26/26 and separate smoke passed. No failed result was counted as a clean full-suite pass.

**Environment and cleanup.** Fresh native Homebrew PostgreSQL17.11 on Darwin/arm64, a newly allocated loopback port, SCRAM password and private nonce-marked directories; no shared Docker service, volume, fixed port or other worktree resource was adopted. A scratch-only Node loader substituted native PID/data/path/port ownership attestation for the existing Docker fixture attestation; production code and tracked fixture ownership guards were not relaxed. Signed **synthetic Auth**, real current-session SQL, actual Nest/PG/TLS and **synthetic Etsy** are explicit evidence boundaries. Owner-confirmed real-GoTrue session acceptance remains separate; the optional pinned native Auth executable was not consumed.

After smoke, the owned cluster had zero disposable test databases and zero runtime/operator roles, stopped normally and its exact port was closed. The cluster, password, marker, fixture directories and executable scaffolds were removed. Local dependencies/build output remain in this worktree; the isolated public npm cache and safe evidence remain outside it. No owner files, credentials/auth stores, cloud, actual shop/account, deployment, Git/index/branch mutation or shared documentation was accessed or changed.

**Commands actually run** from this worktree (`NODE=/Users/khuonghuyhieu/.npm/_npx/ef8b185be06dfeb4/node_modules/node/bin/node`; its bin directory was prepended to PATH for npm). Scratch `RUN` was `.t047-2t1_dej5`; its executable scripts are now removed, with their source text retained in the evidence receipt. Native runner environment supplied only the owned marker/nonce/data path and matching TMPDIR, not shared fixture credentials.

```sh
SPECIFY_FEATURE_DIRECTORY=specs/010-etsy-connectivity SPECIFY_FEATURE_NO_PERSIST=1 bash .specify/scripts/bash/check-prerequisites.sh --json --require-tasks --include-tasks
npm ci --ignore-scripts --no-audit --no-fund
"$NODE" apps/api/scripts/codegen.mjs
"$NODE" apps/web/scripts/codegen.mjs
"$NODE" node_modules/typescript/bin/tsc -p apps/api/tsconfig.json
"$NODE" apps/api/scripts/codegen.mjs --check
"$NODE" apps/api/scripts/etsy-codegen.mjs --check
"$NODE" apps/web/scripts/codegen.mjs --check
"$NODE" --experimental-strip-types --test apps/web/tests/functional/etsy-recipient.test.ts apps/web/tests/functional/etsy-client.test.ts apps/web/tests/functional/etsy-connection.test.ts apps/web/tests/functional/etsy-discovery.test.ts
"$NODE" --import "$RUN/native-adapter.mjs" --test --test-name-pattern='callback envelope|credential envelopes|selected protocol|new consent|malformed tokens|rate limits|read verification|owned PostgreSQL and actual Nest HTTP|Etsy lookup' apps/api/build/tests/etsy.test.js
"$NODE" --import "$RUN/native-adapter.mjs" --test --test-name-pattern='owned PostgreSQL and actual Nest HTTP|Etsy lookup owned HTTP' apps/api/build/tests/etsy.test.js
# Final affected rerun after the two test-fixture corrections:
"$NODE" --import "$RUN/native-adapter.mjs" --test --test-name-pattern='owned PostgreSQL and actual Nest HTTP' apps/api/build/tests/etsy.test.js
"$NODE" --import "$RUN/native-adapter.mjs" "$RUN/http-smoke.mjs"
```

Safe logs, exact argv, preserved-input hashes, throwaway source text, cleanup receipt and final source hashes: `/private/var/folders/4h/l740s8vn7j543mbxnnjwnw200000gn/T/esty-t047-review-2tkap7rl`. Fourteen supplied protected paths (FE source/tests/docs,010 spec, root package/lock and shared README/PROJECT_STATE) remained byte-identical; the shared feature pointer was absent and was not created. OMP stops writes at this source freeze and hands the result to coordinator `t1j3`; only the coordinator starts Luna review.

### Implementation design

Use the existing invitation and OAuth callback. Validate the scope as an exact, unordered set for the new grant. Reject missing and extra scopes. Bind the requested set to the authorization attempt and keep the existing shop/account, Owner, PKCE, revision, and replay checks. Refresh must preserve the exact set of the stored credential version, including existing `shops_r` grants. An invitation created under the prior policy cannot initiate an upgraded grant and may be replaced through the existing invitation controls.

The pre-upgrade create path cleared the active credential before consent. For an active same-shop reauthorization, keep the active credential while the candidate is pending. Use the existing fenced candidate promotion transaction to replace it, check the cleanup paths for candidate-only deletion on cancellation, decline, expiry and failed verification, and preserve the full disconnect cleanup. Review concurrent refresh, cancellation, and callback behavior so stale work cannot promote a candidate, overwrite a replacement, or make a disconnected connection active again. Update the canonical contract only if a consumer-visible status or response changes and regenerate affected consumers.

Verify locally with the owned synthetic provider and database. Cover legacy metadata/refresh, successful replacement, incomplete or excessive scopes, wrong Etsy account/shop, decline/cancel/expiry, uncertain outcomes, and bounded concurrent operations. Hosted adoption and actual Etsy consent are separate gates under T025.

### Source/local implementation decisions

- New authorization uses the exact unordered `shops_r listings_r transactions_r` set. Token storage normalizes that set; refresh validates against the stored credential's set and never sends an elevation request. Existing encrypted `shops_r` credentials remain supported. The invitation configuration fingerprint includes the new policy, so an old-policy invitation cannot start a new-policy attempt.
- Reauthorization uses the existing create endpoint and immutable shop/account binding. Creating a new invitation advances its epoch/revision but retains the active credential, saved state and observation timestamps. Decline, pre-exchange cancellation and expired pending attempts do not disconnect it. Failed candidate verification deletes only the candidate. Unknown exchange/verification outcomes retain the old bytes but expose recovery/unknown state, not a claim of continuing upstream access.
- A live submitted refresh temporarily blocks invitation creation. An expired/unknown refresh permits explicit new consent while keeping the saved token unusable. Refresh and candidate persistence allocate credential versions under the existing workspace/connection transaction lock; refresh deletes only superseded active versions, not a pending candidate. Promotion and explicit disconnect fence older results. Cancelling a candidate does not fence an unrelated active refresh; cancelling an exchanging attempt records provider uncertainty.
- Status/history remain zero-provider saved reads. Expired attempt projection cannot activate a credential; expired candidates are removed on the next lifecycle retirement or returning callback cleanup, with no background prune added.
- No migration, new endpoint, response field, enum, generated type or four-field business projection change is required. The existing `active` connection can now coexist with a pending invitation; clients must display invitation progress separately. Backend and frontend scope validators must be released compatibly before new consent. Publication and real Etsy consent remain separately authorized.

### Local verification — independent review complete

T044/T045 source and focused local checks are complete. T046's browser checks and independent read-only `gpt-6-luna` review (session `01a22dd8-a805-7561-9f0a-abe23466df05`) are complete. The review found no actionable issues in the scoped source and tests. Publication, hosted consent and Etsy production verification remain pending under T025.

| Check | Observed result |
| --- | --- |
| API TypeScript | Final compiler exit 0 |
| Owned native PostgreSQL 17.11 + actual Nest HTTP + loopback TLS synthetic Etsy | Final focused **41/41 passed**, 0 failed/skipped; includes legacy credential metadata/refresh, old-policy invitation refusal, exact scope validation, active replacement preservation, denial/cancel/expiry/mismatch, stale callbacks, refresh ordering, old-grant rejection and unknown-outcome recovery |
| FE Etsy functional suites | **23/23 passed**, 0 failed/skipped |
| Isolated Next 16.4.3 production build and its TypeScript phase | Exit 0; final staged public inputs **116**, source/stage match and protected inputs unchanged |
| Affected FE ESLint | Exit 0, max warnings 0 |
| API and FE canonical generation checks | Both exit 0; no schema/type regeneration needed |
| Production-browser journey + Member/authority-loss boundary | Final **6/6 passed**, 2 scenarios at 1440×1000, 360×800 and 390×844; real browser/BFF/Nest/PostgreSQL, explicitly **synthetic Auth and Etsy** |

The browser journey creates a connection, syncs it, requests reauthorization from the connected row, observes the retained credential and authenticated observation, cancels without disconnecting, completes a second same-shop reauthorization, rejects replay without a second exchange, and explicitly disconnects. Independent provider/SQL counters prove one active credential, no additional public lookup for reauthorization and no credential plaintext in persisted envelopes. Member access and authority loss are refused by the actual backend. Screenshots show the pending and replacement states; document-overflow checks passed at all three viewports.

**Prerequisite and failure disclosure:** Docker's configured OrbStack Unix socket and the checked alternative local Docker sockets were absent. Per the coordinator's explicit fallback authorization, an entirely fresh Homebrew PostgreSQL 17 cluster was used through a scratch-only Node loader adapter. It checked the owned marker permissions/nonce and actual postmaster PID, data path, loopback port and host. Tracked fixture guards and runners were not changed. Each cluster used fresh data/socket directories, a private password file, SCRAM authentication and a newly reserved loopback port. No shared service or volume was adopted.

The first compiler run exposed five missing inferred `invitationId` properties in the test helper; explicit validated return typing corrected them. Native checkpoints passed39, then40, then final41 cases as recovery/old-grant concurrency coverage was completed; overlapping counts are not additive. The initial browser selection passed3 Member cases and failed3 main journeys because the scratch provider injection still used its earlier transport. The next3 main journeys timed out because the scratch callback Host had been changed after ingress construction. The scratch fixture was corrected to inject the synthetic transport and bind the native callback before application construction; no production ingress/Host rule was weakened. The final6-case run passed. Auth is a signed synthetic HTTP peer, **not GoTrue**; real GoTrue/browser and hosted provider acceptance remain unverified.

**Commands actually run** (`NODE` = `/Users/khuonghuyhieu/.npm/_npx/ef8b185be06dfeb4/node_modules/node/bin/node`, Node24.22.1; `EVIDENCE` = `/private/var/folders/4h/l740s8vn7j543mbxnnjwnw200000gn/T/esty-reauth-ffz4w0q9`; `RUN` = `475be1c4de4b938908e1b1855cb34ab3`):

```sh
"$NODE" node_modules/typescript/bin/tsc -p apps/api/tsconfig.json
"$NODE" "$EVIDENCE/native-run.mjs"
# Native runner: --import native-adapter.mjs --test
# --test-name-pattern='callback envelope|credential envelopes|selected protocol|new consent|malformed tokens|rate limits|owned PostgreSQL and actual Nest HTTP|Etsy lookup'
# apps/api/build/tests/etsy.test.js
"$NODE" --experimental-strip-types --test apps/web/tests/functional/etsy-recipient.test.ts apps/web/tests/functional/etsy-client.test.ts apps/web/tests/functional/etsy-connection.test.ts apps/web/tests/functional/etsy-discovery.test.ts
"$NODE" apps/api/scripts/codegen.mjs --check
"$NODE" apps/web/scripts/codegen.mjs --check
APP_SESSION_E2E_RUN_ID="$RUN" "$NODE" apps/web/scripts/app-session-run.mjs verify
```

The native adapter/runner source, exact command options, hashes and safe native logs are retained in the local evidence receipt; disposable executable scripts and all fresh credential/cluster directories are removed after verification. All three owned browser fixtures, their Nest/Auth/TLS/control listeners, the separate Next visual-smoke server and managed browser tabs were stopped. The staged public-source build, test reports and screenshots remain review evidence, not a published artifact. No owner secret/auth store, real Etsy, production service, install, Git mutation, new worker or reviewer was used. Shared README/PROJECT_STATE, migrations, dependencies, root lock and out-of-scope source remain untouched.

## Exact OAuth callback issuer compatibility repair

The owner authorized one backend source/local increment on existing `main` at coordinator-reported `c5793e9`, with the prior uncommitted CI-summary patch preserved byte-for-byte. The protected paths are `.github/workflows/be-delivery.yml`, `apps/api/scripts/checks-diagnostics.ts`, `apps/api/tests/ci.test.ts` and `specs/001-connectivity-foundation/plan.md`. No workflow, FE, dependency, configuration, schema or release change is included.

**Confirmed incident, coordinator-supplied sanitized evidence:** Lovora start returned303 at2026-11-26 12:45:26Z. Etsy returned the exact HTTPS callback with `code`, `state` and `iss=https://openapi.etsy.com`; callbacks at12:47:45Z,12:53:50Z and12:56:15Z returned400 before service/token exchange. The previous two-key success parser rejects this shape. The coordinator also reproduced success and denial rejection with synthetic inputs. No real callback code/state is retained or replayed here.

**Decision:** require exactly one decoded issuer equal to `https://openapi.etsy.com` on both success and denial. The coordinator fetched [Etsy authorization-server discovery](https://openapi.etsy.com/.well-known/oauth-authorization-server), reporting that issuer and `authorization_response_iss_parameter_supported=true`; this increment does not repeat a provider read. [RFC9207 section2.4](https://www.rfc-editor.org/rfc/rfc9207.html#section-2.4) defines exact issuer validation and permits an issuer-required policy. Success accepts only `code,state,iss`; denial accepts `state,error,iss` plus the existing optional description/URI. This is not a generic OAuth allowlist or an endpoint-discovery feature.

Keep duplicate/unknown/mixed-field refusal, byte/state/code bounds, host/method/path matching, private no-reflection responses, fixed endpoints, one-shot state/deadline/PKCE and intended-shop binding unchanged. Update the existing backend callback fixtures, including the recipient bridge's simulated provider return, rather than permitting missing issuer as a compatibility fallback. Extend the existing parser and owned Nest/PostgreSQL lifecycle tests for issuer rejection before exchange, exactly one intended-shop success, persisted denial without exchange, expiry and replay. Hosted consent, FE/browser acceptance, publication/deployment and the independent coordinator review remain separate gates.

### Issuer repair — local verification and handback

- Runtime: existing Node24.22.1 at `/Users/khuonghuyhieu/.npm/_npx/ef8b185be06dfeb4/node_modules/node/bin/node`; `node node_modules/typescript/bin/tsc -p apps/api/tsconfig.json` exited0. Preliminary `node --test --test-name-pattern='callback envelope' apps/api/build/tests/etsy.test.js` passed1/1; this parser case is included in the final27 below, not an additional distinct case.
- Final compiler exited0 after completing the PKCE/denial assertions. Ran the existing `node --import <evidence>/fixture-selection.mjs apps/api/scripts/etsy-local-check.mjs`, with an empty-ambient environment and explicit local Unix Docker endpoint. The temporary preload only narrowed the runner's child test arguments to `callback envelope|selected protocol|owned PostgreSQL and actual Nest HTTP|Etsy setup Owner client|Etsy lookup owned HTTP`; fixture creation/ownership/teardown and runtime transport were unchanged. **27 passed, 0 failed, 0 skipped**, test duration13.291s.
- Actual disposable fixture `esty-etsy-3e2500c49e1b4cc8`, IPv4 loopback32769, tmpfs only: real Nest HTTP, PostgreSQL persistence/locks, signed synthetic Auth and loopback TLS with synthetic Etsy responses. The revised real-parser HTTP journey refused12 malformed issuer/envelope shapes before exchange, preserved the pending attempt, then allowed exactly one exchange across concurrent success/replay callbacks. It checked the consent PKCE challenge against the exchanged verifier, fixed redirect, active connection and intended shop. Exact-issuer denial persisted `denied`/`declined`; denial replay, expiry and cancelled state caused zero additional exchange. The existing Owner client and selected-lossless-shop flows also passed.
- The runner confirmed removal of its nonce-owned container and synthetic credential scratch; no shared volume was used. The one-off test-selection preload is removed after its text/hash are retained in the verification receipt. The four protected CI-summary files remain byte-identical to their pre-increment hashes. Final handback records `git diff --check` and a scoped five-file patch, excluding those protected changes.
- Evidence: `/private/tmp/esty-issuer-review-avd_1gn2/` contains the actual owned-run output, commands, protected/source hashes and scoped patch. No live code/state, owner credentials, real Etsy call, remote database/provider mutation, dependency install, native build, FE/browser run, publication, workflow dispatch, deployment or reviewer launch occurred. The backend recipient fixture now emits the issuer; its separately owned full011 Auth/browser journey was not rerun. This is local compatibility/security proof, not successful hosted consent.

**READY_FOR_REVIEW / STOP WRITES.** Source ownership returns to t1gm; the coordinator owns the separate review and any later publication/real-consent decision.

**Current release routing — 2026-11-20, PLAN ONLY:** feature001 now owns the [manual delivery simplification design](../001-connectivity-foundation/plan.md#manual-be-release-simplification--layered-design) and [L0–L5 / T190–T212](../001-connectivity-foundation/tasks.md#manual-be-release-simplification--planned-tasks). Reuse implemented T027–T031 tooling and strict3→4 held-before-SQL semantics; the earlier owner-generated launcher route below is historical, not the selected next operational entry. The existing `be-delivery.yml` workflow is the proposed canonical manual entry; its adaptation is not implemented or enabled. ENV additions plus updated config digest are OWNER-REPORTED complete, not independently runtime-verified. No new Etsy production migration/deployment or real Etsy acceptance is confirmed. All historical evidence stays intact; source/local work, actual release and T025 provider acceptance require separate grants.

## Accepted recipient bridge review — documentation-only closeout

**FROZEN BE_RECIPIENT_BRIDGE_SOURCE_LOCAL_REVIEW_ACCEPTED; STOP WRITES.** t151 accepted existing t175's actual final: **no confirmed actionable findings in this frozen bridge scope**. No reviewer checks ran and no prior feature was reassessed. Earlier review results and the pre-review freeze below remain unchanged historical evidence.

The fresh grant permits only the five existing010 documents and an exact closeout receipt. All135 public source records, including canonical/type identities, matched the17-path bridge freeze before editing and remain unchanged. FE17/18 plus affected1/1 is split-run acceptance; actual0066/8 and its role-change503 remain disclosed with unconfirmed cause. Review does not replace those execution results.

t151 reports FE/root received the reviewed canonical handshake; consumer generation/review and release are not claimed here. Root owns serial integration and remaining release/hosted/provider gates. No source, tests, build, generation, resource, Git, private/provider, FE or new-reviewer action occurred. Ownership returns to t151 with STOP WRITES; final document/scope hashes are in the validation guide's closeout receipt.

## Recipient bridge and actual Auth fixture — authorized source/local increment

The new explicit grant supersedes only the earlier recipient-bridge source stop. Preserve accepted lookup source baseline `426d2567920f2df820e8b772c0e155172b4852523e3dabf23e76418230249a92` and all historical review/failure snapshots. Existing t15j is the sole BE writer; no new worker, reviewer, Git, native artifact, provider, deployment or FE write is authorized.

Reuse the existing technical bearer middleware before reading the exact start body or invoking its service. Both upstream start and callback require the configured API/callback Host; start additionally requires the exact invitation Origin and technical bearer, while callback remains bearer-free. Owner CLI uses the fixed API origin. No Host override, forwarded-host trust, CORS expansion, new production setting or new production route.

The separately owned FE BFF sends only the fixed API request with technical bearer, exact invitation Origin and bounded `{secret}`. It manually handles303, validates the fixed client/callback and exact seven-key Etsy consent URL, and returns200 `{consentUrl}` only after validation. Recipient confirmation is explicit; the fragment remains transient. FE derives the fixed callback from its configured API origin and uses server-only `ETSY_CLIENT_ID`. Canonical consumer copying waits for the reviewed frozen receipt; existing response shapes do not change.

Reuse006 `OwnedFixtureLifecycle`, pinned GoTrue compose and the existing BE Etsy fixture adapter in an explicit011-only profile. Fresh nonce/project and ephemeral loopback API/Auth/DB/mail ports cannot adopt reserved/shared resources; FE alone owns55644. The private0700/0600 descriptor carries the seven006 session fields plus synthetic server-only `ETSY_CLIENT_ID`, disposable identities and a nonce-bound Unix control socket. Controls reset Etsy while preserving Auth and restoring Owner authority, deny/reinstate current Owner membership, select bounded lookup outcomes, complete synthetic consent and read independent SQL/provider counters. No fixture control is a production HTTP route.

Only the test fixture injects loopback Etsy callback/invitation/return config values; production configuration validation remains unchanged. Actual GoTrue login/refresh/logout/current session and real Nest/PostgreSQL are distinct from synthetic Etsy transport. Browser navigation to the exact Etsy consent URL is intercepted locally, with parsed state/challenge passed to the private control; no real Etsy request or hosted pass follows. BE focused security/functional checks precede separately owned FE journey checks. Keep the fixture until FE acceptance, then clean up only nonce-owned resources.

**FROZEN READY_FOR_BE_RECIPIENT_BRIDGE_REVIEW; STOP WRITES.** T040–T043 are complete within source/local scope: generation/compiler/profile checks,25 affected Etsy checks, six actual Auth/native bridge smoke stages and separately owned FE17/18 plus affected1/1. The earlier actual006 role-change503 remains an honest unresolved-cause check limitation. Returned fixture state and independent FE counters were verified; owned identities, application, forwarder, containers/network and private scratch were removed. Exact17-path scope and135-file source inventory are in `recipient-bridge-review-freeze.json` under `esty-be-bridge-xe1cigh1`. Source ownership returns to t151; only the coordinator starts existing t175 review. FE waits for the reviewed canonical receipt; root alone owns serial integration/deployment.

## Accepted lookup review — documentation-only closeout

**FROZEN BE_LOOKUP_SOURCE_LOCAL_REVIEW_ACCEPTED; STOP WRITES.** Coordinator t151 accepted existing t175's actual FIX-ONLY final: **original lookup P3 resolved; no further confirmed findings in FIX-ONLY**. The original lookup review remains **one confirmed P3**, distinct from historical Auth/prune/packaging reviews. FIX-ONLY ran no checks or broader review; existing local execution evidence is retained, not replaced by review.

This fresh closeout changes only the five existing010 lookup documents. Canonical SHA-256 `be9a6e76e9a4020adcc3ea3052703bf38c548e055557fb184113f3d128645b96`, BE generated SHA-256 `75429df85b8e7b33e689faab3c80e0bb23929c6b4c066e5a3f8211e87c161afa` and135-file source digest `426d2567920f2df820e8b772c0e155172b4852523e3dabf23e76418230249a92` remain unchanged. The coordinator verified the preceding12-path freeze `dac3dd3ce39a1ac0b214740fc62ff5d8c2c15ae72ad606ff1b8222468a20b252`; final documentation identities are recorded in the closeout receipt.

Scope accepted: lookup source/local implementation and its independent review. **HOSTED_NOT_RUN**, not release completion or deployment authority. Root owns serial integration; recipient bridge remains **PROPOSAL ONLY**, with no source grant. FE compatibility, exact artifact/secure bindings and hosted/migration/provider/deployment gates stay separate. No source/test/build/Git/service/private/provider/FE/CI action or new review occurred during closeout. Ownership returns to t151; writer stops.

All prior lookup freezes, failures, review distinctions and history below remain verbatim snapshots. Their pending-review labels describe their earlier capture time, not the accepted state above.

## Latest lookup schema correction — one-P3 fix-only gate

**FROZEN READY_FOR_BE_LOOKUP_SCHEMA_FIX_REVIEW.** Coordinator t151 recovered actual t175's original lookup final: **one confirmed P3, no other confirmed actionable findings**. The canonical19-digit patterns admitted values above9223372036854775807 although descriptions/runtime enforced that ceiling. This is the original lookup review result, not a no-findings review and not historical Auth/prune/packaging evidence.

The narrow fix changes only the two canonical string patterns and one focused test in the existing Etsy test file. ECMA-compatible decimal-prefix alternatives enforce the ceiling without Number conversion or a custom format; a strict end assertion rejects trailing line terminators. Only providerCount permits zero. BE generation/check succeeded and generated bytes stayed unchanged. Runtime/controller/service/provider/fixture behavior, dependencies and configuration did not change. All133 other public source records match the pre-fix inventory.

The original12-path freeze `a5339e172ca3231849a63a658e86ddb15c1028341b9e140238f9889f6508f20e` and all135 source records matched exactly before editing. Corrected source digest is `426d2567920f2df820e8b772c0e155172b4852523e3dabf23e76418230249a92`; [quickstart](quickstart.md#current-lookup-schema-p3-correction) records exact canonical/type/test hashes, commands and retained evidence. Generation/check, compile and the single focused schema test passed; no DB/provider/full-suite/native/staging rerun occurred.

Source ownership returns to t151 with **STOP WRITES** for one coordinator-requested existing-reviewer FIX-ONLY pass. No new review result is claimed. The owner's conditional deploy direction does not widen this local fix grant: exact artifact/secure bindings/FE compatibility and hosted/migration/deployment authorization remain separate. Original lookup freeze, failures and all earlier review/history blocks below are retained verbatim and are not corrected-source acceptance.

## Latest lookup increment — source/local review freeze

**FROZEN READY_FOR_BE_LOOKUP_REVIEW.** Coordinator t151 relayed the explicit owner START for T037→T038→T039 in the existing t15j worktree at supplied HEAD `3c2f6f42aa08b7f64a7bb249c0ec529e7051d68c`. The writer captured the four intentional coordinator planning documents before source edits; their baseline is distinct from this implementation delta. No Git re-probe/mutation, private input, live provider, CI, deployment, native/wrapper build or FE work occurred. Only t151 may start the existing t175's scoped review; no lookup review is claimed here.

The [accepted lookup contract](contracts/proposed-api.md#owner-approved-shop-name-discovery--source-local-contract) is implemented in the existing controller/service/provider: current Owner/manage, one app-key-only findShops page, strict name/offset/raw-query/body/path validation, lossless bounded projection, current session/Owner recheck and no transaction across provider I/O. Provider1500ms/64KiB and existing whole-operation8s/shorter DB limits remain. Only the existing per-app cooldown is upserted after429; no connection/invitation/credential/activation mutation or OAuth call follows from lookup. HTTP401/403 app-key rejection maps to configuration_unavailable; generic provider400 remains upstream_unavailable, without parsing or exposing its body.

Proposal-time public OpenAPI inspection established findShops GET /v3/application/shops, required shop_name, optional limit1–100/default25 and nonnegative offset, api_key only and Shops count/results. Application policy fixes20-item pages and a100-record explicit-action window; it does not assert Etsy quotas/naming limits. Upstream schema/generated provider types were not changed. Canonical operation `lookupEtsyShops` and strict `EtsyShopLookupResponse`/`EtsyShopLookupItem`/`EtsyShopLookupPage` now exist in001; only BE consumer generation was performed.

Public135-file source digest moved from `4f76286597a498eccf69eab91157264dbc0e34af7c0f6c495f49484cd4bf8cc4` to `3d2c101bf5823a32c7e06a563c1ffc83bba23060bc1a5d690bfd3e811528ac22`: exactly seven source/contract/test records changed,128 stayed byte-identical. [Quickstart](quickstart.md#current-shop-name-lookup-source-local-freeze) records exact hashes, actual checks, failures, direct HTTP smoke and cleanup. This development overlay is not a native release or hosted acceptance; prior artifact/operator receipts cannot attest the new source.

T037–T039 are source/local complete and handed back for review, not overall feature completion. FE011 owns its generated consumer, local Etsy URL parser, table/selection flow, AppMe Etsy capability parser and existing Etsy error/retry parser compatibility. A complete exact match may auto-fill; partial/ambiguous candidates require explicit selection/refinement and always remain unverified. Selected ID still uses unchanged expectedShopId/revision/idempotency and callback/getMe/getShop enforcement. Owner app ping remains supplied app-access evidence, not a shop grant. Hosted setup and rollout retain all secure/artifact/migration/FE gates. Source ownership returns at this freeze: **STOP WRITES**.

All following sections are preserved historical review/setup snapshots. Their old source identities, publication stops and review statuses do not attest this new lookup increment.


## Current Auth credential trust fix — review accepted

**READY_FOR_BE_SETUP_PUBLICATION.** Coordinator t151 recovered existing t175's actual FIX-ONLY final and accepted the scoped correction: the setup Auth P2 is **RESOLVED**, with **no further confirmed findings in FIX-ONLY**. The original setup review remains **one confirmed P2**, not a no-findings review. This is distinct from the old resolved prune P2 and separate packaging review. Neither reviewer pass ran tests/build/runtime. Current closeout is four-file documentation only; all source remains frozen.

### Problem

The setup freeze accepted any syntactically valid Supabase project/public key in Owner settings. `login()` sent email/password to that project before the fixed Lovora `/v1/app/me` check. A syntactically valid attacker project could therefore receive credentials. Post-login Owner admission cannot protect the initial password destination. Existing example metadata is not authoritative current project evidence.

### Accepted correction and trust boundary

t151 accepted the design before source edits: reuse the existing independently approved packet/new configuration/immutable artifact boundary. `generateEtsyLaunchers()` verifies the externally approved packet digest, exact source/tree/artifact/operator and complete prepared configuration bundle/digest, then derives a nonsecret `owner-binding.json` containing that packet, its digest, the exact Auth URL and exact public-key SHA-256. A separate guarded `owner.sh` embeds the binding-file digest. The Owner client does not read the runtime bundle or any database credentials.

The trusted input is the approved, integrity-checked generated launcher, not settings JSON, an example project, a digest recomputed from an untrusted receipt, or decoded JWT claims. Its existing Node/full-operator verifier runs before module imports. The executable then validates the pinned receipt's exact schema/hash, packet expiry/target/source/artifact and executing operator before any hidden settings/email/password prompt. An opaque in-memory approval handle is required by settings validation and the constructor; forged plain handles fail. Exact URL and key hash must match before password acquisition or transport. Receipt/artifact integrity and expiry are rechecked before login.

Unbound direct interactive login is removed. Direct library callers must obtain approval through the same verified receipt loader with an independently trusted digest; passing a self-selected digest is not authorization. No new auth protocol, role, key store or live project discovery is introduced. Real execution still needs a newly approved native artifact/config/packet and its retained trusted launcher; no current real project/key or authority was invented or read.

### Bounded impact and proof

Only `etsy-owner.ts`, the strictly necessary Owner execution/binding additions in `etsy-release.ts`, and existing `etsy.test.ts` changed in source. Existing release/provider/SQL phase bodies, canonical config/runtime validation, stage list and other tests remain frozen. The remaining132 of135 public build-source records match setup freeze `a5e4270f195aeb88b3e5b9f11ae89530bcb9769594f546d1cfa71588ee9127ab`.

Credential-redirection/wrong-key/forged/stale/mutated-approval cases assert zero transport and zero password getter access. Independently pinned invalid schema/expired/source/artifact receipts also fail. The approved synthetic binding still completes the actual signed current-Auth/Nest/SQL Owner lifecycle. Actual guarded Linux PTY runs reject attacker-project and wrong-key settings before email/password prompts; unbound/tampered receipt runs reject before settings; approved settings reach email and were cancelled without entering credentials. Native/provider execution was not performed.

Final135-file source digest remains `4f76286597a498eccf69eab91157264dbc0e34af7c0f6c495f49484cd4bf8cc4`. All nine source/test paths retain their accepted auth-fix hashes. Exact scope, historical checks/cleanup and original review/failure history remain in setup-preparation.json. The five earlier failures plus the fixture readonly-array compile failure are retained; no check was rerun during docs-only closeout.

### Publication readiness boundary

- **Accepted:** setup source-local implementation and the narrowly corrected Auth trust boundary, after coordinator acceptance of existing t175 FIX-ONLY evidence. Closeout verified document integrity and all135 public source records/hashes/modes only.
- **Publication:** ready for coordinator-managed existing-branch publication after this freeze. The writer performed no Git action or main change. Publication/integration must establish the new committed identity; the development digest is not a published commit.
- **Native artifact:** optional24f5 baseline was deliberately skipped and remains NOT_RUN. A new exact-source clean Linux native build, current-main/source binding and separate immutable artifact approval remain open. Development operator and synthetic launcher smoke do not satisfy them.
- **Configuration/authority:** actual independently approved packet, new secure configuration/input handling, owner target/key/policy and maintenance/recovery/activation authority remain OWNER_INPUT_PENDING. Preserve accepted existing resources; do not reread originals or automatically redo setup.
- **Hosted:** real SQL transition, provider upload/deployment/promotion, final domain/ACK and actual Etsy acceptance remain HOSTED_NOT_RUN. FE acceptance and operational prune stay separately open.
- **Execution material:** no ready real Owner/provider/SQL shell command is claimed. Prior generated launchers were synthetic test fixtures and were removed.

**STOP WRITES; return ownership to t151.** Only the coordinator handles the next publication decision/action. This docs-only grant adds no source, build, runtime, resource, private/provider, CI, FE, Git or reviewer authority.

Everything below preserves the prior setup/design freeze. Its pre-review state is historical and superseded by the original one-P2 plus accepted FIX-ONLY resolution above; no earlier finding is rewritten as no-findings.

## Current BE setup completion design — coordinator accepted

**READY_FOR_BE_SETUP_REVIEW.** Coordinator t151 accepted the bounded source/local scope; OMP t15j implemented and exercised it, then froze the exact nine source/test paths plus four existing010 evidence files. Source-local checks passed; this new increment is not independently reviewed or published yet. Ownership returns to t151, who alone starts existing t175. CI stays deferred/disabled. Live input/maintenance/recovery/activation remains OWNER_INPUT_PENDING; hosted execution remains HOSTED_NOT_RUN.

### Current source and evidence

- **Observed:** assigned worktree remains `feat/etsy-connectivity`, HEAD `77e5a36ad8dceb343b5eebc71275091e7431eab0`, tree `0a39fa2a48a041a4d3fff36f9f20eeef696a2717`. Coordinator supplied clean-worktree status and actually merged PR6; neither was needlessly rerun.
- **Observed fresh public Git identity:** anonymous `ls-remote` returned main `24f5dc3fddfc25680ba11ff8214ce374e214f46a`. That object was absent locally; a disposable public HTTPS `--no-checkout --depth=1 --single-branch --branch=main` clone, with empty HOME/auth and disabled credential helpers, supplied its real tree `87a13cda426503232ae66b01fea9aacb77b7eaaf`. No source-worktree ref/index/branch mutation occurred.
- At the planning checkpoint, all132 reviewed BE build-source contents/modes matched actual main with digest `ba9c78358a6864e88b78018cf4816af4ed58fa7a49c682b47029408f7695dbba`. Existing PR6 publication/main alignment is satisfied. The new135-file development overlay has digest `310907b72b72062e8cef3a236a9229ffb41977e340a9f156b5bb1c9bf46557de`; it is not published24f5 or a clean release. The public clone remains identity-only/no-checkout. No FE files were inspected or changed.
- **Later coordinator/root FYI, not independently re-probed:** main/origin advanced through FE follow-up to `08e68fb91e0cfb74776494eb84709e8eb9b2244b` (FE53ac9ac; only `apps/web/src/lib/api/generated.ts` regenerated). Root reports API/010/canonical bytes preserved and no BE delivery/deploy/migration. Treat24f5 as historical; any future exact controller/artifact must rebind current main and independently verify public BE blobs. No rebase/reset/stash/pull, source change or native/build restart follows this FYI.
- Current AGENTS, PROJECT_STATE, architecture, constitution and010 spec/plan/tasks were read. Dated architecture/state/spec publication and setup descriptions are stale where contradicted by the coordinator's current facts. Original24/a925 review and the accepted packaging review stay separate. `release-preparation.json` is preserved as the earlier preparation snapshot, not rewritten into new-main evidence.
- Existing app access/resources, D1/D2 and Owner login are supplied accepted facts. Root supplied preserved production candidate `dpl_7M1zdXedTx62ch7t5wdEDWXcS1p7`, historical f162 artifact `82419e360517389f1e20c23d43f0e5948518ad659f0f8a87b9f41abcb8d302d2`, tree `181b2c014f9373e4d6cdf055cba01eac11ed5a5e`, journal675/32 events/head `1c95b6e8ea9872440fdffe52ac24e9ea91234bed2294e7857b816e18fddf536b`/next=fe. These are not new Etsy identities or independently inspected predecessor compatibility. No historical private scripts, input files, auth caches or old receipts were read/reused.

### Pre-increment problem and selected scope

| Source-confirmed capability | Remaining gap and selected scope |
|---|---|
| `ci-migrations.ts:35–59,72–147` already validates an exact additive packet, source/artifact binding, before-history, durable SQL outcome and continuation. | Its continuation calls `compatiblePredecessor()` after SQL; `ci-provider.ts:198–219` still demands old endpoint ready200. Strict old3 cannot remain ready against4. Do not pretend additive support is absent or weaken its existing CI path. Add a narrow owner-run cutover instead. |
| `schema-transition.ts:28–38` uses exact history for strict mode; `postgres.ts:63–76` returns migrations_pending on mismatch. | Preserve these runtime rules unchanged. A proposed held target can be live but explicitly not ready before SQL; only exact4 permits its final ready200. |
| `prebuiltCreateArguments()` supplies deploy/prebuilt/archive=tgz/prod/icn1/skip-domain/no-wait and source/artifact metadata. | `deliver()` combines CREATE and promotion; `officialCli.promote()` requires CREATE in the same process. Neither is a resumable owner promote-only launcher. Reuse safe primitives, not the consumed old scripts or a fake Actions context. |
| Existing config validation is strict; private-file and hidden-TTY primitives exist. | No reusable Etsy-specific owner preparation workflow exists. The old converter reads original runtime/operator files and is not the selected path. Prepare only new owner-selected input/output files and safe reports. |
| `runtimeConfigDigest()` hashes only foundation keys; protected health already reports its validated digest. | Extend the existing canonical runtime key set with all explicit Etsy fields; absent Etsy fields preserve the old foundation-only digest. Any present Etsy field binds the new digest, even when disabled. Do not create an ad hoc override or claim old D1 attests Etsy. |
| Existing Etsy controllers enforce technical bearer plus verified current Auth session and current Owner membership; reconnect is an explicit new same-shop invitation. | No owner-operated BE CLI/handoff exists. Add a fixed-operation client to these real HTTP boundaries, not direct service/SQL actor injection, FE cookie extraction, a new browser page or new membership flow. |

### Selected transition proposal: held strict4 target, explicit maintenance cutover

**Accepted source-only contract:** keep both runtime schemas strictly exact. Stage one immutable target candidate before SQL, then move readiness responsibility to that same target after an exactly confirmed3→4 commit. This deliberately changes staging from routine SQL→CREATE→promotion to **held CREATE→SQL→explicit promotion**; production domain cutover remains after SQL. Actual interruption and roll-forward recovery remain OWNER_INPUT_PENDING.

1. A source/artifact/config-bound approval packet names the exact three-entry previous manifest (`149cb530…`), four-entry target (`1abecedd…`), unchanged migration checksums, current main revision/tree/source digest, operator/CLI identities, intended project/owner/region/domain, predecessor identity/config, new runtime digest, one run ID, one canonical private ledger root, explicit maintenance window and recovery approval. Reject partial, expired, cross-source or changed bindings.
2. Acquire an exclusive durable setup lock in the actual operating-system user's home at `.local/state/lovora-etsy-setup` before any CREATE; every phase uses that same retained owner/host ledger, independent of HOME overrides, source/artifact/run and output directories. Exclusive per-phase intent/receipt files form a digest-bound chain; unknown outcomes retain the active lock. Alternate packet roots are rejected. The owner must retain this authoritative storage and exclusive change lease with automated delivery disabled; this is not distributed locking against unapproved users/hosts. Before SQL require old alias/identity/config/live/ready200 and exact approved history3.
3. **CREATE once, held with skip-domain.** Use pinned CLI65.4.0 and the existing prebuilt argument builder, adding only explicit setup packet/run/config metadata. Persist a returned deployment ID before any further provider call, including nonzero/aborted CREATE. Unknown or missing acknowledgement means STOP; never issue another CREATE to discover an ID or promote.
4. **Same-ID pre-SQL candidate checks:** exact source/artifact/config/file inventory, provider READY, protected live200 and exact `503 {status:degraded,reason:migrations_pending}` against history3. This is a phase-specific prerequisite, never candidate acceptance or a ready200 waiver. Database_unavailable/timeout, wrong config, unexpected alias/identity or any other response stops before SQL.
5. **SQL-only phase:** consume the exact prior receipt without provider/Auth credentials. Reuse `migrationInputs`, `runMigrations(expectedBefore)`, migration lock/reporting and confirmed outcome predicates. An anonymous public GitHub main/tree check binds source; it does not call Vercel, Auth or Etsy. Record intent before network/submission; require exactly the fourth migration and exact target4 readback. An uncertain commit/report retains its marker and stops; no automatic SQL replay or down migration.
6. **Same-ID post-SQL checks:** validate the committed migration receipt, unchanged old alias/source/config binding, and target's full protected ready200/current/config/file checks. Old strict3 may now return only the expected migrations_pending503, not pretend to be ready; its identity/live/config remain checked. Do not call the existing routine compatible-predecessor-ready200 gate and then suppress its failure. This owner-run sequence has its own explicit phase contract and approval.
7. **Explicit promote-only phase:** recheck current main, packet/artifact/config, same candidate ID, prior acceptance receipt and old domain binding, then persist promotion intent and invoke only `promote <that ID> --timeout 5m`. No CREATE in this launcher. A nonzero/unknown result stops for read-only same-ID inspection, not a retry or new candidate.
8. **Final domain/ACK phase:** same deployment ID bound to api.fizzyglobalco.com before and after full protected acceptance, exact runtime digest and uploaded artifact inventory, followed by durable final acknowledgement. No FE acceptance receipt is invented. A missing ACK remains incomplete; it is not permission to rerun a mutation.

**Tradeoff:** there is an explicit maintenance/readiness gap between committed4 and promoted strict4. Failure after SQL is roll-forward-only toward the held target or a separately approved repair; old strict3 is not a healthy rollback target. Actual execution therefore needs owner-approved interruption/recovery authority. This plan does not promise zero downtime or approve an outage. The alternative is an additional reviewed bridge/predecessor artifact and rollout, with a larger runtime compatibility surface; it is not selected. The old foundation activation bridge is immutable/retired for4 and is not reused.

This is one fixed Etsy setup sequence, not a generic recovery engine. Reuse `writeReleaseEvidence`/`readEvidence`, canonical hashing, artifact verification, migration reporting, bounded CLI transport, prebuilt staging/arguments, candidate/archive validation and final hosted checks. Existing CI workflows, delivery enable flags, routine guards, old pinned candidate-probe bindings and consumed675/f162 scripts stay unchanged. Missing ID, changed binding, unknown SQL/CREATE/promote or unexpected receipt always produces a durable STOP requiring explicit disposition.

### Owner-operated configuration and connection tooling

**Implemented offline configuration helper:** strict policy input plus fresh hidden-TTY/new0600 snapshot inputs; no automatic original-file discovery, original reads, overwrite or injection. Existing `parseConfig` validates the full enabled envelope even when the selected output remains disabled. Requested key generation requires explicit hidden-TTY confirmation and writes32-byte canonical base64url material directly to exclusive0600 output under0700, never stdout/argv/logs. No actual key generation ran: only fixed synthetic bytes exercised that writer. TTL, retention, shop, origins, key ID/backup and activation remain owner decisions.

Extend `activation-config.ts`'s canonical key set with the ten Etsy configuration names already parsed, retaining the existing `APP_ACTIVATION_CONFIG_DIGEST` mechanism and authenticated health header. The helper computes a new full foundation+Etsy digest and binds it to the new packet/artifact; it must not use old D1's value. Old foundation input helpers retain their existing phase allowlists; this is not D1 replay. A new owner-supplied current foundation snapshot may preserve accepted settings while preparing the new envelope; no agent reads an original or a live provider environment. Actual secure input and injection remain later owner-authorized actions.

**Implemented memory-only interactive Owner client:** fixed existing Supabase password sign-in followed by real `/v1/app/me` admission. Access credentials stay in this explicit session; no refresh-token store, browser-cookie extraction, decoded-JWT authority or automatic refresh/login retry. Operations retain Nest's technical credential, signed JWT/current Auth session and transaction-time Owner checks. Explicit local logout uses existing Auth semantics; unknown logout never claims revocation.

Allow only invitation list/create/cancel, explicit start, local status, explicit four-field read, reconnect via the existing same-shop create operation and local disconnect. Require current revision/idempotency intent before writes, preserve lost-response ambiguity and never retry silently. Explain that reconnect fences/removes old local credentials before new consent. No actor/workspace UUID impersonation, operator role, SQL access, managed-Auth mutation or new API endpoint is added.

The start client submits the secret only to the exact approved invitation origin/path with its required Origin and no redirect following; no Host override or cross-origin bypass. A BE-only handoff requires that approved origin actually route this POST to Nest; an FE-owned origin with no route is not silently made usable. Invitation and consent URLs go only to fresh owner-only files, never stdout, shell arguments, logs or a generated HTML/fragment page. The operator opens the consent URL through an approved private manual channel; technical bearer never enters the browser. General FE/share-link UX remains deferred. Live activation/privacy/callback/origin acceptance remains OWNER_INPUT_PENDING/HOSTED_NOT_RUN.

### Fresh owner launchers and credential separation

Implemented launcher generation requires exact driver/source/artifact/config/packet identities and approvals. Seven separate phases are `history`, `held-create`, `pre-sql-check`, `sql-apply`, `post-sql-check`, `promote-only`, `final-domain-ack`; configuration preparation is a separate offline interface. Each generated shell uses fixed absolute paths, pinned Node hash, sanitized environment and an embedded built-in-only complete operator inventory check before importing operator modules. Later phase approvals explicitly include the persisted same deployment ID. No real owner launcher was issued; only marked synthetic fixtures exercised generation.

Provider phases receive only separately approved provider/probe credentials; SQL phase only approved migration input; Owner client only its Auth/API credentials; configuration generation never receives deploy authority. Every subprocess gets an explicit allowlisted environment and separate owner-only temporary home/auth context. Metadata/config-binding inspection must not decrypt provider values. No source-local check uses real private data or calls any provider. No old one-shot launcher, pinned probe workflow, foundation receipt or D1 digest is retargeted.

### Real Linux native artifact strategy

Under later publication/build authority, freshly bind real public main containing this reviewed increment; never switch/reset/stash/merge this worktree or invent refs. If main moved, rebind exact source with the coordinator rather than label24f5 current. Materialize only public API/required contract/root inputs through genuine sparse checkout; verify clean state, main/origin-main/revision/tree and every blob/mode. Planning metadata contained no tracked `.openai` or non-example root/API env files.

Use the already exercised pinned Linux/amd64 Node24.22.1 image `node@sha256:d862bb5d082c5ae0210ac07e8c0344cb8cf7bef6d78e9b8c50c179da923108ea`, without pulling an alternative. Verify actual Node/platform/binary and required git/npm/tar tools. All mounts are new public task files; no original checkout, credential, Docker socket or private environment is mounted. Use empty HOME/auth/npm configuration and task-owned output/cache directories.

Proposed network containment is a disposable internal Docker network for the builder plus a fixed registry.npmjs.org:443 TCP relay on a separate task-owned container. The builder has no external route; registry hostname maps only to that relay, preserving end-to-end TLS. The relay has no arbitrary target/CONNECT interface. This permits public registry downloads while preventing provider/API traffic even if a tool attempts it. The lock's observed resolved transport host set is only registry.npmjs.org. No public port is published, and all owned build containers/network/relay are removed afterward; shared services/volumes remain untouched.

In that public environment only: locked `npm ci --workspace=@esty-admin/api --include-workspace-root=false`, compile the existing API tooling, then use existing `bootstrapTools` in a separate temporary tools prefix and existing `buildArtifact` release mode. The tools bootstrap uses a new temporary npm lock, not a repository dependency update; retain its resolved lock/inventory and verify every pinned own-package tarball/integrity. Direct pins are Vercel65.4.0, NestJS builder23.0.0, Node builder28.0.0 and build-utils15.1.0. Use unchanged upstream builders and explicit standalone metadata/empty production env; never CLI pull/link/auth or provider upload. No repository install, root lock update or upstream patch.

Only a successful native build followed by full raw/operator/sealed inventory, migration/config/source/tree/tool provenance and `verifyArtifact(...release:true)` permits a sealed-output claim. Follow with a network-none Linux import/no-input CLI and actual managed-entry smoke using synthetic configuration/loopback resources only. Verify final duration10/cancellation/routes/handler and exact source records, not only a successful compile. Preserve any build failure; no fallback to Darwin output.

**Artifact identity dependency:** baseline24f5 native proof is optional and will be skipped unless needed to validate the build harness; prioritize accepted source/local completion rather than duplicate an inevitably new-source build. A24f5 artifact proves only24f5. The new digest/runtime/tooling extension requires separately reviewed publication/main integration and a fresh exact-source Linux build before any releasable-artifact claim. This is not an assertion that PR6 is unmerged. No artifact approval/upload/deploy is implied.

### Implemented paths and observed proof

Accepted source changes are limited to `apps/api/src/config/activation-config.ts`; new `apps/api/scripts/etsy-setup.ts`, `etsy-release.ts`, `etsy-owner.ts`; explicit required entries in `apps/api/scripts/stage-operator.mjs`; and focused existing `config.test.ts`, `release.test.ts`, `artifact.test.ts`, `etsy.test.ts`. Existing010 plan/tasks/quickstart/setup-preparation may record implementation/evidence. No root/API dependencies, CI/workflows/routine guards/schema-readiness/FE/shared docs changes. Report any newly required path before expanding scope.

- Configuration: full Etsy-field digest drift, old absent-Etsy digest stability, enabled validation without activation, private output permissions/no-clobber/symlink rejection, no secret echo on success/error/cancellation, and no-input no-effect CLI.
- Transition: actual isolated3→4 SQL plus old/new strict readiness, exact source/config/packet rejection, exclusive competing launches, failed/unknown migration acknowledgement, one CREATE, same-ID-only checks/promotion, unknown-ID STOP, no old-ready200 requirement after committed4, final alias/config/ACK failures and no automatic retry. Provider transport is synthetic; SQL is real only in a fresh owned loopback fixture.
- Owner journey: existing Nest/Auth-session/SQL fixture through the new client, actual create/start/callback/status/read/reconnect/disconnect outcomes, Member/demoted/revoked/foreign denial, revision/idempotency loss and zero provider calls for status. Reuse synthetic Etsy HTTPS; do not rerun unrelated21 cases merely to repeat a prior pass.
- Packaging/native: stage the real public closure, isolate it from checkout fallback and verify new helper imports/no-input boundaries; run only affected package/Linux checks. Existing passes remain historical receipts unless impacted.

The focused owned runner used `esty-etsy-30801192c8d47e4d`, loopback32775, tmpfs, actual Nest/SQL/Auth-session boundaries and synthetic HTTPS only; guarded teardown removed the fixture/scratch. Shared54322/55432/55433, FE55440–55444 and shared volumes were untouched. Linux launcher checks used the pinned image with network none, no original/private mounts, and a deliberately synthetic sealed fixture with a throwing CLI; this is not a native Vercel build. Exact commands, failures, inventories and cleanup are in quickstart.md and setup-preparation.json.

### Decision and stopping point

**Coordinator acceptance received:** implement the bounded transition, full existing runtime digest coverage, fixed-operation memory-only Owner/config tooling and exact-bound phase launchers. Preserve original24/a925/53ba history, one-P2/resolved and packaging review evidence. Required faults include unexpected pre-SQL ready200, unknown/extra history, wrong503 reason/config/inventory, stale main/packet/digest, alias drift, concurrent launch, delayed/lost ACK, process-restart duplicate CREATE/promote and missing durable receipts. Persist CREATE intent before network and an ACK-derived ID before follow-up even after abort/nonzero. Unknown outcomes are terminal STOP, never automatic retry. Actual grants must be present before live launchers operate.

**Frozen stopping point: READY_FOR_BE_SETUP_REVIEW.** Focused configuration/release/package checks passed35/35 at the first successful checkpoint; final release/package checks passed32/32 after the final release guard changes. Actual owned HTTP/SQL journey and3→4 strict-readiness checks passed3/3. Real hidden-TTY offline preparation and seven generated Linux shell launchers passed; alternate-ledger/CLI/operator drift refused. Baseline native build was deliberately skipped; final native release requires separately authorized reviewed publication/main integration. No new reviewer, CI investigation/enablement, FE/shared-document edit, private/provider operation or Git mutation was performed. STOP WRITES; ownership returns to t151.

The remaining sections are preserved pre-merge/pre-increment preparation and review history; their old publication/dirty-overlay statements are not the current source status.

## Current release-preparation checkpoint

**Status: READY_FOR_SCOPED_PUBLICATION_MAIN_INTEGRATION_DECISION.** Coordinator t151 accepted t175's separate packaging-delta review: no confirmed actionable findings in the exact five-path preparation scope. The coordinator had verified actual gpt-6-luna medium; the reviewer ran no tests/build/runtime. This does not change the original Etsy review's one-P2/resolved history or authorize publication/main integration. No release, hosted migration, configuration injection or real Etsy call occurred.

The supplied published baseline is `00fc8c5505c20a801ac63fcc02ee9aa24324a080`, tree `0fb95fdd16f7b58d925ee586a0ce1df48503b4e4`, on `feat/etsy-connectivity`. Initial local HEAD and tracking ref matched; no remote fetch/probe was performed. Its exact132-file build-source digest is `03c6116155885e8ff13bddd2da721af10190cf730eca179a2b0c2f0c739ed0af`. The current two-file **uncommitted development overlay** has digest `ba9c78358a6864e88b78018cf4816af4ed58fa7a49c682b47029408f7695dbba`; it is not an exact00fc artifact.

The initially successful compile/stage concealed an actual operator packaging defect: isolated Linux imports of `ci-migrations.js` and `ci-delivery.js` failed because their transitive local modules were omitted. The coordinator authorized only `stage-operator.mjs`, a focused existing artifact-suite regression and this010 preparation packet. AST inspection found42 reachable public scripts, including19 missing allowlist entries and the explicitly referenced local recovery executable. The repair extends the explicit list, not a copy-all rule. It changes no Etsy business/runtime/SQL code, dependencies, root manifests, release guards or CI platform behavior.

Affected typecheck/build and the new isolated staged-package regression passed1/1. A separate pinned Node24.22.1 Linux/x64, network-none, read-only package smoke passed both imports and the build/delivery no-input CLI boundaries. It also demonstrated the strict old3/new4 readiness mismatch and retired-bridge refusal using public pure contracts, not a live database. The fixed package adds exactly19 files; all prior package files/modes and directories are unchanged. Full provenance, retained failure/success logs and output identities are in [release-preparation.json](release-preparation.json); the actionable guide and transition decision packet are in [quickstart.md](quickstart.md#current-be-release-preparation--packaging-fix-review).

The original24 reviewed Etsy files and immutable review-manifest.json remain unchanged. T023 still describes the original one-P2 review and accepted fix-only resolution, not a new review of this packaging repair. T019–T022/T024–T026 remain open; no checkbox is advanced by preparation.

### Remaining release decision

The public release builder and production workflow require clean, approved `main`/current-main identity and Linux/x64; this branch plus dirty overlay cannot pass those gates. No native Vercel build or release artifact was produced. Public pinned tooling is not claimed unavailable; a long native build/bootstrap was outside this bounded grant and would not resolve source admission.

The existing routine `versioned-migration` path supports an exact additive packet, but it checks predecessor compatibility/readiness both before SQL and after the schema commit. An old strict-three-migration application does not remain ready against the four-migration history. Whether the supplied accepted D2 candidate has a compatible contract was not probed. Obtain an approved, evidence-bound compatible predecessor/transition and recovery decision before SQL; do not weaken readiness, use `current-schema-only` to conceal pending SQL, or replay the retired foundation bridge/f162.

The owner must separately authorize publication/main alignment, clean exact-artifact production build/approval, secure new Etsy runtime injection, the additive transition/release and real consent/read acceptance. Existing registration/access, roles/bootstrap, D1/D2 and login are accepted supplied facts, not setup work to repeat. The D1 foundation-only configuration digest does not attest the new Etsy fields. General FE remains deferred; any bounded Owner API/private-browser consent handoff requires its own ingress/privacy/security approval.

Docs-only closeout updates only this plan, quickstart.md and release-preparation.json. Verification is limited to document integrity and current frozen source hashes; previous test/build/smoke results are retained, not rerun. Both packaging source files, the original24 reviewed Etsy files and historical a925 review manifest remain unchanged. Public preparation failures and before/after output evidence are preserved. Source/docs ownership is returned to t151; STOP WRITES. No new reviewer, source/runtime action, Git operation or external effect is authorized. Native release-artifact availability, migration compatibility/readiness and main integration remain unresolved gates.

## Previous accepted Etsy source closeout — historical

**Status:** READY_FOR_OWNER_NEXT_LAYER — coordinator accepted the confirmed P2 resolution after independent fix-only recheck; T023 complete for this BE increment. Operational prune, FE/browser, hosted and actual-provider gates remain open. Source/docs ownership returned to t151; STOP WRITES.
**Context:** `feat/etsy-connectivity` at base `a9b3d70ceff042b893fa06877eca197d3d31c06c`, dedicated Etsy worktree. Feature routing labels are not Git branch evidence.
**Inputs:** [spec](spec.md), [research](research.md), [data model](data-model.md), [contracts](contracts/proposed-api.md), [tasks](tasks.md), [validation](quickstart.md).

## Latest sequencing — BE acceptance before FE

Owner defers FE until BE work is finished. Continue with the [BE-first acceptance packet](quickstart.md#be-first-acceptance-packet--fe-deferred-by-owner): reviewed source publication, clean exact artifact, new010 environment/migration/release, then separately authorized real consent/read via approved private operator handoff. The Owner table/recipient confirmation/main FE browser journey remains deferred; BE-only acceptance does not close overall feature acceptance. Existing source remains reviewed/frozen; this is a documentation-only sequencing amendment and does not grant external actions. The final review manifest is retained as a historical closeout snapshot; later planning-document hashes differ, source hashes remain unchanged.

## Current implementation grant — 2026-11-17

Coordinator t151 forwarded explicit owner authorization for sequential BE implementation, synthetic/local verification and010 evidence. This supersedes planning-only wording and the configuration-only review stop retained below; Layer1 must pass its self-check before Layer2, without another permission request. The nine pre-existing dirty010 documents are intentional coordinator work and are preserved as the starting baseline. No Git mutation/publication, dependency install, additional worker/reviewer, shared-document/root changes, FE/session/browser changes or real private/provider/database setup is authorized.

The backend owns exact invitation-start transport and callback only, not the recipient confirmation page. Production remains disabled by default; the missing FE ingress/main-browser journey and hosted privacy/routing verification remain adoption gates. Do not create a JavaScript page or broaden cross-origin/bearer exceptions to compensate.

Runtime invitation TTL and operational retention are explicit bounded inputs, not implicit24-hour policies. Live values, approved origins and target shop remain OWNER_INPUT_PENDING; synthetic tests supply independent values. Expected shop is an Owner-authorized creation input. No automatic prune or key rewrap exists. After confirmed review P2, PUBLIC/app_operator/app_runtime cannot execute retained prune code: operational prune requires a future verifiable current-Owner/purpose-bound authority flow and real actor attribution, not supplied UUIDs. T019's prune portion and key/backup policy remain open.

Before writing, cwd/branch/HEAD matched the assigned worktree, `feat/etsy-connectivity` and base above. Requirements checklist:13 checked,0 unchecked. Command-local prerequisites passed; extension configuration was absent. No language server is configured. The frozen review-manifest.json retains all nine initial coordinator document hashes separately from final worker hashes.

## Current owner decisions and evidence boundary

The owner confirmed an existing registered developer app with Etsy access and sufficient resources. Do not reopen registration/access approval, request secret values, inspect accounts or automatically repeat setup. Exact app configuration is supplied later through an approved secure mechanism; its absence in these documents is not a source/local blocker.

Root reports D1 CURRENT_CONFIG_ATTESTED and D2 BE_ACCEPTED, existing Hieu/Lovora/Owner and successful app.lovora.us login after the Auth URL correction/password reset. Accepted BE candidate: `dpl_7M1zdXedTx62ch7t5wdEDWXcS1p7`; journal675 has32 events, next=fe. These are supplied facts, not new probes. PROJECT_STATE and older architecture/010 gate descriptions are stale on these points. No roles, migrations, bootstrap, D1 or D2 replay; retained f162 is historical, not current source identity. New010 schema/release and callback acceptance remain distinct future work.

The owner selected an Owner-created invitation link, privately shared with the shop operator, a managed table and manual Check status/Sync shop info. No automatic polling, SSE, WebSocket or background synchronization. This supersedes the original operator-only/no-Owner-UI initiation boundary. The recipient grants Etsy access, not Lovora membership or Owner privileges. One shop connection per workspace and the four-field dataset remain the initial limit; multiple historical invitation rows do not authorize multiple shops.

## Technical context and constitution check

Use existing Node24.22.1/TypeScript/NestJS12.2.0, Vercel API, Supabase, native fetch/crypto and the one canonical API/migration history. Keep the current listening bootstrap, verified TLS, bounded pools, cancellation and hosted duration controls. No new framework, Etsy SDK, queue, scheduler, auth system or infrastructure is selected. Frontend work later reuses006 session/BFF/current-membership/CSRF rules under a separate FE lease. Current FE navigation owns apps/web, session helpers and browser fixtures and is untouched.

One modular backend owns transport → application → adapters. Etsy OAuth grants shop access only; it does not admit a user to Lovora. Persistence is additive in app_private with existing role/lock/audit policy. Local evidence distinguishes synthetic protocol checks from actual provider results. No governance exception is selected; shared docs, FE, root manifests and shared pointer remain unchanged.

## Layer 1 — developer-app environment and configuration

**Implemented and self-checked before continuation.** Server-only configuration and secret-free examples use strict validation and nondisclosing errors. Default ETSY_ENABLED=false preserves existing behavior and ignores unused secrets; enabling refuses partial/invalid inputs before provider work.

| Configuration | Purpose / validation |
|---|---|
| ETSY_CLIENT_ID, ETSY_SHARED_SECRET | Existing app identity and server credential; no frontend/public environment exposure or value echoes |
| ETSY_CALLBACK_URL | Exact hosted HTTPS `https://api.fizzyglobalco.com/integrations/etsy/callback`, no caller override |
| ETSY_RETURN_ORIGIN | Approved fixed existing HTTPS website origin; no credentials/path/query/fragment; clean root return |
| ETSY_TOKEN_ACTIVE_KEY_ID, ETSY_TOKEN_KEYRING | Versioned AES-256-GCM keys; active ID present,1–4 named32-byte keys; fail closed on unknown keys |
| ETSY_INVITATION_ORIGIN, ETSY_INVITATION_TTL_SECONDS | Fixed approved Lovora ingress origin and bounded invitation lifetime; TTL is independent of the300-second OAuth attempt |
| ETSY_RETENTION_SECONDS | Explicit bounded operational retention; no automatic prune or implicit24-hour policy |

No secret settings screen, credential-in-chat handoff or new credential store is implied. Original owner files remain untouched. Live invitation TTL/origins and retention/key/backup policy remain pending; synthetic local values are not owner decisions. Hosted registration/log privacy requires later authority. Configuration errors name safe fields/categories, never values; application ping and real consent are excluded.

**Exit met locally:** enabled/disabled/missing/invalid configuration and nondisclosing failures passed; setup procedure is in quickstart.md. The explicit sequential grant allowed continuation after this self-check, not automatic external setup.

## Layer 2 — reusable Etsy protocol and schema foundation

The official [OpenAPI document](https://www.etsy.com/openapi/generated/oas/3.0.0.json) remains upstream transport, not Lovora's canonical API. The implemented reproducible generator pins full-source digest/bytes/tool version, validates selected operations and produces minimal selected types with offline drift checks. It never refreshes at runtime or exposes a universal proxy.

Use a fixed-origin server adapter with composite x-api-key, full scoped bearer, form-urlencoded token requests, no redirect following, lossless positive int64 IDs and explicit safe errors. Token schemas follow the authentication guide where the reference lacks a token operation. Retain8-second whole-operation budget,3-second token/1500ms metadata calls,64KiB bodies, shorter DB deadlines and cancellation. Reuse database cooldown/fencing; no hidden retries.

Only code exchange, refresh, getMe and bound getShop are activated for010. Broad schema availability is not permission to request broad OAuth scopes, persist full payloads or implement order/listing writes. Later datasets require selected scopes, validation, privacy and tests; new scopes require consent again. Selected metadata remains shops_r and exactly etsyUserId/shopId/shopName/currencyCode.

**Exit:** synthetic request/schema/error/precision/deadline and credential-envelope checks; no provider, DB or FE resource needed for pure foundation checks.

## Layer 3 — invitation persistence and Owner management API

Create a durable invitation row before returning its privately shareable URL. Bind creator/current Owner, workspace, existing app, expected shop, scope policy, expiry and connection revision. Store only a hash of the random invitation secret. Return the full URL only on explicit authorized creation; list/status responses omit it. Owner may cancel and issue a replacement if the original is lost; no recoverable plaintext link store by default.

Support list/create/cancel through existing authenticated Owner capabilities/BFF conventions. Multiple safe invitation-history rows are permitted, with one outstanding invitation/attempt and one shop connection for the workspace. Never grant a Member Lovora integration management because they received a link. Expected shop must be confirmed before activation; no arbitrary shop accepted from callback.

Invitation states are pending, in_progress, connected, declined, expired, cancelled, failed and outcome_unknown, separate from connection health. Opening a URL is read-only and does not consume it: chat previews/prefetch must not begin OAuth. An explicit recipient Continue action atomically claims a valid invitation and creates a fresh300-second state/PKCE transaction. Concurrent starts cannot create two provider exchanges. Cancel/expiry, creator demotion and connection-generation changes fence stale work. No recipient Lovora login is required; the scoped invitation authenticates only this transaction. No shop data or management authority is exposed to the recipient.

Additive schema/manifest uses the existing history and exact scoped privileges; no applied migration edits or startup DDL. New010 migration delivery later needs its own release authority, not replay of accepted foundation setup.

**Exit:** real isolated DB tests for ownership, uniqueness, expiry, cancel/replay, scoped access, creator demotion and apply/replay; fresh resource grant required.

## Layer 4 — consent, callback and verified connection

Implement only exact explicit POST invitation start and exact GET Etsy callback as backend transaction-authenticated bearer exceptions. Recipient confirmation/fragment UI and any inspection transport are deferred to FE ownership; no public GET invitation exception is implemented. All neighboring routes retain existing guards; no route-prefix exemption.

Recipient Continue → Etsy consent → registered callback → single code exchange → encrypted candidate → getMe plus matching getShop → current-Owner/generation-checked activation. Callback commits the result without the Owner pressing Check status. A short-lived invitation remains bound server-side; Etsy account consent does not log the recipient into Lovora. Return only to the fixed clean website root; no tokens or result authority in a redirect URL. Callback query, invitation secrets and authorization links must not reach retained app/platform logs.

Maintain encrypted versioned tokens/verifiers, at-most-once durable exchange/refresh submission, exact lost-ack receipts and CAS/fencing. Unknown outcomes are never success or automatic replay. Reconnect requires new intent and the same account/shop; disconnect removes locally usable credentials and fences all in-flight work. Local disconnect is not remote revoke.

**Exit:** actual owned Nest/DB with synthetic HTTPS provider proves grant/denial, wrong shop, replay, expiry, authority loss, concurrency, commit uncertainty and lifecycle; separate scoped review before hosted adoption.

## Layer 5 — Owner table and explicit actions

A later FE-owned increment provides Create connection link, private copy after creation, invitation/connection table, Check status, Sync shop info, cancel and applicable reconnect/disconnect controls. Owner submits actions through the existing authenticated BFF; never expose technical bearer, app secrets or OAuth credentials. Resolve fresh FE source/test ownership first; do not interrupt the navigation lane.

Table displays safe shop label/ID, invitation status, separate connection status, creation/expiry and last successful provider observation. Check status reads saved local state only: zero Etsy calls, refreshes or reconciliation writes. Initial page load and explicit button presses fetch state; no timers, focus-triggered polling, subscriptions or background jobs. If callback finishes while the table is open, it updates on the next explicit check/reload. Sync shop info explicitly calls getMe/getShop and may perform one fenced refresh; it shows observedAt and classified failures, never stale success. A disconnect/reconnect/demotion during sync discards the result. A closed Owner page does not prevent callback completion.

**Exit:** separate FE-owned functional/browser acceptance for create/share/recipient consent/manual check/sync/cancel and local teardown, with no periodic requests; visual and hosted owner acceptance remain separate.

## Layer 6 — hosted adoption and actual Etsy acceptance

Reuse the accepted BE/Auth foundation. Authorize only the new010 source/artifact, additive migration-before-deploy, explicit ingress/access/log configuration, secure environment injection and exact callback registration verification as required. No re-registration, roles/bootstrap/D1/D2 replay or private-file discovery. Owner-confirmed setup is reused, not automatically redone.

After affected local checks and a separate scoped review, separately authorize real intended-account consent, exact callback, encrypted persistence and four-field read. Refresh/reconnect/local disconnect and owner-performed Etsy revoke need their specific live grant. Record source/artifact/deployment identity and safe outcomes. Existing app access and D2 acceptance do not prove010 is hosted or Etsy consent succeeded.

## Execution gates and remaining owner decisions

- **G1:** The scoped BE review and confirmed P2 fix-only recheck are accepted; T023 is complete for this increment. Docs-only closeout returns source/docs ownership to t151. No further source work, runtime check or reviewer starts without a fresh grant.
- **G2:** App registration/access and resource availability are owner-confirmed. Later exact non-secret app/shop binding and secure configuration use the existing resources; no setup redo or secrets in chat.
- **G3:** Explicit validated synthetic TTL/retention/origin/shop values support local proof. Live invitation lifetime, fixed ingress/page ownership, target shop and key/backup/retention policy remain owner adoption inputs; no proposed24-hour value was silently accepted.
- **G4:** Fresh canonical/source/isolated DB/TLS/browser leases; FE owns apps/web/session/browser helpers. Root dependencies/shared pointer/shared docs remain untouched without separate authority.
- **G5:** New010 publication/migration/release/ingress/privacy and real consent/lifecycle require separate external grants. No live provider/cloud DB call, deploy or paid action occurred.
- **G6:** One shop/metadata baseline. More shops, orders/import/fulfillment, webhooks and general seller self-service are deferred. Broad upstream types do not implement those products.

## Planning validation and limitations

Original U1, pre-fix freeze, original full review's one P2 and all failures remain historical in the handoff. The fix-only pass found no further confirmed actionable finding in its scope; coordinator accepted resolution. T001–T018 retain local evidence, T011 remains BE-only and T023 is complete. T019 operational prune and T020–T022/T024–T026 remain open. Prior runtime results were not rerun during docs-only closeout; only document/diff and unchanged source/root identity checks occurred. No hosted/provider or full-product success is claimed.
