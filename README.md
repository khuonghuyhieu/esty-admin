# Etsy Admin

[GitHub Actions deployment guide](#current-be-manual-release-guide) · [T302 and T308 acceptance](#t302-and-t308-acceptance)

## Supplier seven-to-nine bridge (one maintenance release)

Do not rerun maintenance run `49363454044` or change journal `8545387839`. Its failed `lock/order` report recorded no SQL attempts and unchanged seven. Reconfirm exact seven and ACLs, then independently approve a fresh controller, checked artifact and packet against bridge record `8544642516`. Obtain new compatibility and recovery approvals for this window; neither prior digest may be reused. Reservation requires the original GitHub receipt and unchanged evidence. Stop on expiry, drift or another unresolved intent. Only the accepted successor carries this disposition; subsequent strict-nine releases verify that carrier without relying on expired Actions artifacts.

Verify exact strict seven and its accepted deployment lineage first. This source packages strict nine. Install the bridge only from its independently approved historical seven-entry artifact, never from this build. For a separately approved **BE Deploy** (protected main, current schema only, no SQL), use the existing selectors below in their respective configuration stores, not as a migration command:

```sh
# Controller
BE_SCHEMA_COMPATIBILITY=supplier-7-to-9
BE_DELIVERY_SCHEMA_SHA256=0af05c601f7ce3a6eaaed3915f8318d1c616034342fe58e87f383ff157d5ae14
BE_ACCOUNT_PROVISIONING_MODE=hosted-v1
# Runtime
APP_SCHEMA_MODE=supplier-schema-7-to-9-bridge
APP_ACCOUNT_PROVISIONING_MODE=hosted-v1
```

Recompute and independently approve the actual runtime commitment and exact CI artifact. Verify private protected live/ready mode, provisioning and digest headers, alias and accepted ID. Freeze routine delivery and writes. Only seven and nine are ready; eight is an internal transaction checkpoint, never a starting point or rollback target.

Use this separately reviewed nine-entry successor and fresh artifact approval for **one BE maintenance** `versioned-migration` under release exclusion. Clear `BE_SCHEMA_COMPATIBILITY`, restore `APP_SCHEMA_MODE=strict`, renew the runtime commitment and set `BE_DELIVERY_SCHEMA_SHA256=17d5dbc2e6b3e593cdece47f463e97f46e525847ab255ce87fed034b364a4f7d`. Bind the packet to the accepted combined bridge ID, revision, artifact and configuration, controller, producer, inputs, compatibility, recovery and window. Apply `1796860800002-bp-bootstrap-reader.mjs` then `1796860800003-supplier-writers.mjs` in one transaction. Recheck the same bridge before and after SQL. Require both capability approvals before starting: writer privileges take effect together at commit, not at API activation. Keep dynamic routes disabled. Require a committed report with both ordered hashes and an independent connection verifying exact durable history and effective ACLs before promotion.

On unknown commit, partial evidence or mismatch, hold the journal and stop. Never auto-retry or promote. Independently reconcile history and effective ACLs before considering any newly approved retry. Eight is not recoverable by running nine alone. If nine committed, do not replay SQL.

Verify protected strict readiness, hosted-v1, runtime digest, alias and the same accepted deployment ID. Only then resume **BE Deploy** (current schema only) with strict nine, unchanged privileges, no compatibility selector or migration packet, and fresh artifact approval.

Local source checks (Node 24, no database):

```sh
cd apps/api
npm run codegen:check && npm run typecheck && npm run build
node --test build/tests/{config,http,startup,ci,release,artifact}.test.js tests/hosted-config.test.mjs
```

## Supplier six-to-seven bridge (separate approvals required)

1. Keep routine six-entry releases strict. Before merging the seven-entry source, obtain fresh protected-main CI and artifact approval for the six-entry bridge. With a verified strict-six predecessor, use **BE Deploy** (current schema only, no SQL), `BE_SCHEMA_COMPATIBILITY=supplier-6-to-7`, `APP_SCHEMA_MODE=supplier-schema-bridge`, both provisioning modes `hosted-v1`, and `BE_DELIVERY_SCHEMA_SHA256=c17bf1adeea6a77cfd8f9d91d098824e5877a441d6967fffc98ee3a67dd57c7c`. Recompute and independently approve the actual-value runtime digest. Verify protected live/ready, private provisioning and mode headers, accepted deployment ID and alias. Bridge readiness alone does not identify which history is live.
2. Stop routine deployments during the transition. PR2 must separately enable and test hosted-v1 **strict seven** and reject bridge mode. Require new CI and exact artifact approval. Clear the compatibility selector, restore `APP_SCHEMA_MODE=strict`, recompute the commitment and select manifest `0af05c601f7ce3a6eaaed3915f8318d1c616034342fe58e87f383ff157d5ae14`. Only `1796860800001-dynamic-suppliers.mjs` (`148f9565099eedf5513026e01fddb1bc353a5bee419e324ef50e0a918a4bc467`) may follow six. Any drift requires renewed review.
3. Separately authorize **BE maintenance** versioned migration under release exclusion with the exact accepted bridge ID/revision/artifact/configuration, approved controller, producer, packet, inputs, compatibility, recovery and window. Prove the same predecessor before and after SQL, then verify strict-seven promotion and same-ID acceptance before resuming routine releases. Never migrate from this six-entry artifact.
4. On failure freeze writes and reconcile journal, alias and DB history before recovery. Do not replay an uncertain operation or downgrade schema. After seven, never revert to strict six. Keep mixed writes off until PR5 compatibility and rollback proof; after mixed writes only a seven-compatible history reader is a rollback target.

## PR33 integrated six-migration target

The `feat/bp-fulfillment-be` integration combines published c5137bde with exact accepted main d3498bb7 in a deliberately uncommitted merge. It packages the unchanged registered sixth migration and must use final `APP_SCHEMA_MODE=strict` with independently approved hosted-v1. The owner-confirmed five-packaged bridge deployment is the predecessor, not the target runtime. [Parents, conflict decisions, checks and failure disclosures](specs/001-connectivity-foundation/plan.md#pr33-accepted-main-integration).

Use Node24.22.1, owned public dependencies, empty HOME/private0700 TMPDIR and repository-root cwd. Existing runtime/controller/artifact commands below still apply. Additional integration checks actually exercised:

```sh
npm run build --workspace=@esty-admin/api
npm run codegen:check --workspace=@esty-admin/api
node apps/web/scripts/codegen.mjs --check
node apps/api/scripts/fulfillment-local-check.mjs
```

The fulfillment runner requires an available local Unix Docker socket (set `DOCKER_HOST` when using an isolated empty HOME), existing `postgres:17-alpine`, and free loopback55442/4312. It creates/removes only its ownership-labelled tmpfs fixture; never substitute a host/shared/production database. The existing development `artifact:build` procedure remains required for native packaging proof. Review/CI publication, PR merge and production migration are separate coordinator/owner gates; no release command is authorized by these local checks.

### Local supplier tests

Use the same Node 24 and local Docker prerequisites above. From the repository root, build the API once and run each desired lane separately. Maintenance runs the migration, reader-access and writer suites serially on 55442/4312. Release and operation-store each require exclusive use of 55446/4316 and start a fresh fixture. No web build is needed for these lanes.

```sh
npm run build --workspace=@esty-admin/api
node apps/api/scripts/fulfillment-local-check.mjs --supplier-maintenance
node apps/api/scripts/fulfillment-local-check.mjs --supplier-release
node apps/api/scripts/fulfillment-local-check.mjs --fulfillment-operation-store
```

For the optional Next.js BFF journey only, use the integrated supplier API and `apps/api/tests/supplier-bff.test.mjs` after the API build. Leave PostgreSQL 55449 and Nest 4319 free. This lane uses synthetic sessions and a local production web build, not hosted services.

```sh
NEXT_TELEMETRY_DISABLED=1 SITE_MODE=draft npm run build --workspace=@esty-admin/web
node apps/api/scripts/etsy-local-check.mjs --supplier-bff
```

## Fulfillment five-to-six local verification and release order

The independent `feat/bp-fulfillment-schema-bridge` increment starts at `7fe89160ea1c6b02154f449b89ffe0485449841a`. It still packages **five** migrations. Its explicit `fulfillment-schema-bridge` admits only exact ordered five or the approved `1796860800000-burgerprints-fulfillment` sixth entry; ordinary readiness remains strict. [Bounded design, exact identities, actual results and limits](specs/001-connectivity-foundation/plan.md#fulfillment-exact-five-to-six-release-predecessor). Source/local freeze is READY_FOR_REVIEW, not independent review or production approval.

Run from this worktree's repository root with Node24 and the approved existing dependencies. The observed checks used an empty HOME and owned0700 TMPDIR; do not install or reuse private configuration to run these tests. These are reproducible local commands, not a claim that a single final full-suite invocation passed:

```sh
node apps/api/scripts/migration-manifest.mjs --check
node node_modules/typescript/bin/tsc -p apps/api/tsconfig.json
node --test apps/api/build/tests/config.test.js apps/api/build/tests/http.test.js \
  apps/api/build/tests/startup.test.js apps/api/build/tests/artifact.test.js \
  apps/api/tests/hosted-config.test.mjs
node --test apps/api/build/tests/ci.test.js
node --test apps/api/build/tests/release.test.js apps/api/build/tests/etsy.test.js
node apps/api/scripts/stage-operator.mjs
```

Do not run the root-relative CI fixtures from `apps/api`; their staging checks require repository-root cwd. Initial failures, the fixture-only historical Etsy repair and the five earlier consumed-chain refusals remain disclosed in the plan. Final affected release/Etsy checks:460 passed,0 failed,7 conditional integration skips. Real-loopback readiness and disposable synthetic release proof are not cloud SQL, account CRUD, native production artifact or hosted acceptance.

### Separately authorized serial rollout

1. Coordinator reviews this predecessor/controller increment, then separately authorizes publication and a clean checked Linux artifact. Confirm the latest accepted journal and actual runtime are strict5 with hosted-v1. If that accepted baseline is missing, stop for a separately approved strict5 baseline release; runtime headers alone do not replace journal authority.
2. Separately approve bridge runtime configuration: `APP_SCHEMA_MODE=fulfillment-schema-bridge`, existing `APP_ACCOUNT_PROVISIONING_MODE=hosted-v1`, unchanged separate provisioning authority and recomputed actual-value configuration digest. For this installation only, select `BE_SCHEMA_COMPATIBILITY=fulfillment-5-to-6`, `BE_ACCOUNT_PROVISIONING_MODE=hosted-v1` and exact five digest `0ed318b24125f9355a013da3303bd0c3cc95b78b82d072c59d732dc5b63b0dd1`. Use protected-main **BE Deploy**, current-schema-only; verify the same final deployment ID, explicit bridge/provisioning markers, protected health and configuration commitment before SQL. No historical Team bridge policy/witness is reused.
3. Integrate this controller/runtime contract into draft #33's six-entry source before release, resolving its schema/config changes deliberately. Preserve the registered migration checksum `ab4dc2813f80dc35b95a8dd804d3d496460ceae551f5eec3580fcfbee1a88fd7`; keep the final runtime **strict**. Obtain review/new CI and exact artifact approval on the combined published source. The old `c5137bde` artifact is not automatically compatible with this new controller contract.
4. Clear the bridge-install selector **before** the versioned dispatch; keep hosted-v1 intent. Set the independently approved exact-six schema digest `c17bf1adeea6a77cfd8f9d91d098824e5877a441d6967fffc98ee3a67dd57c7c`, strict runtime commitment and fresh current controller/producer/artifact/packet/predecessor/compatibility/recovery approvals. Run the existing serialized **BE maintenance** versioned migration path. The same compatible predecessor must prove bridge+provisioning before and after confirmed SQL; candidate and final must prove strict6+provisioning without any transitional marker.
5. Only after same-ID strict6 acceptance, use normal protected-main **BE Deploy** with exact-six schema and explicit hosted-v1; keep the bridge selector absent. Unknown SQL/create/promotion or changed alias/configuration remains fenced for reconciliation. Do not reset/retry, down-migrate or roll back to strict5 after schema6.

This checklist does not authorize reading/replacing owner files, redoing reported setup, secrets in chat, deployment, SQL, DNS, billing or publication. Production configuration and acceptance remain owner/coordinator gates.


## BE end-to-end diagnostics — review accepted

**READY_FOR_BE_END_TO_END_LOGGING_ACCEPTED; source/local review accepted, not production approval.** Root accepted ONE verified Company Codex `gpt-6-luna` medium read-only review by `t1dw`, with no confirmed actionable findings; the same pass completed its source/base comparison after tooling-only failures. No fixes or checks were rerun. [Review and docs-only closeout](specs/001-connectivity-foundation/plan.md#t230-accepted-diagnostic-review-and-docs-only-closeout). The owner reports `BE_DELIVERY_ENABLED=true`; older `false` statements remain earlier status, not instructions to toggle the gate or repeat setup. The existing manual release route is unchanged. A prior packet may be expired and cannot bind changed source after future publication: new publication/artifact/approval and actual-run gates require separate authorization. No dispatch/retry, SQL, deployment or configuration action is granted here.

Actual run44753413337/attempt1 stopped at `Authenticate consumer and successful producer before retrieval`, before download. CREATE/SQL/promotion were not-started and completion correctly failed. The inner cause is still **UNKNOWN**; the synthetic file-permission refusal below is not a diagnosis of that runner.

### Read the diagnostic result

- Checks retain bounded public stdout/stderr and stage records, including install/codegen/compile failures before the main checks entry. Inspect `failed-stage.json` first, then its named stdout/stderr files; IDs may be nested, so do not assume001.
- Retrieval/production retain `<correlation>-events.jsonl`, `-failure.json` and, when bounded output is omitted, `-limits.json`. Records carry run ID, correlation, sequence, named condition, outcome/reason, safe expected/actual metadata and timing. The first failure is immutable; dependent operations are explicitly not-run. Workflow summaries also disclose skipped/cancelled/failed steps.
- Provider/SQL command output, response bodies, arbitrary error messages, environment values, headers and private paths are **omitted**, not trusted to generic redaction. Private errors retain allowlisted source filenames/line numbers, safe codes and cause topology. Public checks retain useful bounded redacted errors/output. Known deployment IDs and committed/unknown SQL remain in authoritative release receipts even when diagnostic storage fails.
- Four narrowly scoped diagnostic uploads run `always()` and best-effort for setup/checks/retrieval/production; upload loss is visible and cannot turn a failure into acceptance. Missing logs never prove no effect. Receipt retention and existing completion acceptance remain authoritative.
- Limits: public child4MiB combined output, file4MiB, context64MiB, line16384 characters and128 stages; release trace8192 events or8MiB plus a first-failure record and omitted-event count. Safe errors cap cause depth8 and32 approved stack locations per cause. Existing provider response/archive bounds remain independent.

### Local diagnostic verification

From this repository root with Node24.22.1 and the existing dependencies; these commands do not authorize native builds or provider access:

```sh
node node_modules/typescript/bin/tsc -p apps/api/tsconfig.json
DIAGNOSTIC_TESTS='^end-to-end|^required-checks|^L[1-4] |^completion Bash|^routine migration|^routine committed|^routine remote|^current-only|^exact current-schema|^stale source|^nonzero, interrupted|^failed promotion|^Etsy setup release|^project and verified|^provider identity|^deployment diagnostics|^HTTP rejection|^active cancellation|^unsafe or oversized|^normalized pending|^same-deployment|^staged operator'
node --test --test-reporter=tap --test-name-pattern="$DIAGNOSTIC_TESTS" \
  apps/api/build/tests/ci.test.js apps/api/build/tests/release.test.js apps/api/build/tests/artifact.test.js
# Affected-only verification after the package-closure/completion-test corrections:
node --test --test-reporter=tap --test-name-pattern='^completion Bash|^staged operator' \
  apps/api/build/tests/ci.test.js apps/api/build/tests/artifact.test.js
# Final affected preflight contract and emitted controller verification:
node --test --test-reporter=tap \
  --test-name-pattern='^end-to-end preflight|^L4 emitted routine|^L3 emitted strict|^L2 actual ordinary|^project and verified' \
  apps/api/build/tests/ci.test.js apps/api/build/tests/release.test.js
```

Actual final compiler0; broad selection215/246 passed with31 failures, then corrected package/completion34/34 and final preflight/controller63/63 passed. Do not describe this as a single final full-suite run. The preflight regression preserves the original65536-character limit for Unicode instead of introducing a stricter byte limit. Emitted current-only/strict journeys, three compatible-migration scenarios and actual source entrypoint failures used synthetic inputs/transport and no real network/SQL. YAML and52 Bash blocks passed; `actionlint` and actual Actions upload enforcement were not exercised. Exact commands, first failures, corrections and frozen hashes are retained in the linked evidence.

## Current BE manual release guide

The split backend workflows are live. **BE CI** passed on `main`, and the input-free **BE Deploy** completed a production release after PR #11. The deployment journal confirms the same artifact and deployment through final verification at `api.lovora.us`. [Verified BE Deploy](https://github.com/khuonghuyhieu/esty-admin/actions/runs/46224880014)

**Production domain cutover:** Set FE `APP_ORIGIN=https://app.fizzyglobalco.com` and `APP_API_ORIGIN=https://api.fizzyglobalco.com`; set BE `BROWSER_ORIGIN` to the FE origin. Register and configure `ETSY_CALLBACK_URL=https://api.fizzyglobalco.com/integrations/etsy/callback` exactly. Review `SITE_URL`, Auth redirect allowlists and Etsy return/invitation origins before enabling traffic. The Etsy recipient page is `/integrations/etsy/invite`; `/auth/invitation` has no FE handler. Keep account invitation delivery disabled.

Require fresh alias, TLS, deployment identity, CORS and authenticated smoke evidence for these hosts. Earlier receipts prove only the previous domains. For rollback, restore the matching approved artifact, environment, aliases and provider registration together; never treat a previous-domain receipt as current acceptance.

### Choose the workflow by ticket type

| Ticket | Actions and checks |
| --- | --- |
| Backend code with unchanged schema | Open a PR, wait for **BE required checks**, merge, then wait for [BE CI](https://github.com/khuonghuyhieu/esty-admin/actions/workflows/be-ci.yml) on the new `main` commit. Open [BE Deploy](https://github.com/khuonghuyhieu/esty-admin/actions/workflows/be-deploy.yml), select `main`, and click **Run workflow**. There are no custom inputs. |
| Frontend only | Check the Vercel preview on the PR, merge, and verify the Vercel production deployment and `app.fizzyglobalco.com`. Vercel Git integration currently triggers frontend deployment. **FE delivery evidence** observes the resulting status and can run smoke checks. A manual FE Deploy workflow is not available. |
| Backend and frontend with a new API dependency | Deploy and verify a backward-compatible backend change first. Merge the frontend change that depends on the new API after the backend is serving it, because merging can trigger an automatic Vercel frontend deployment. |
| Database migration | Use [BE maintenance](https://github.com/khuonghuyhieu/esty-admin/actions/workflows/be-delivery.yml) with the approved migration packet, selected artifact and release window. Follow the maintenance input table below. |
| Activation or incident recovery | Use **BE maintenance** with the approved activation or recovery instructions. **BE candidate read-only probe** is an incident-specific diagnostic entrypoint. |

### Routine release prerequisites

BE CI emits **BE required checks**, which protected `main` requires from GitHub Actions app `15368`. The PR run checks the proposed merge. The successful push run on `main` supplies the release artifact for the exact dispatch commit. Routine deployments reuse the existing approved configuration and require no per-release setting changes.

The owner reports BE runtime ENV additions and `APP_ACTIVATION_CONFIG_DIGEST` complete. Values and actual runtime equality were not independently verified. Reuse the existing validated configuration; no secret entry in chat, credential reread/rekey, all-map overwrite or repeated setup questionnaire. Change only inputs genuinely required by a later approved release.

Old artifacts and retained995 remain immutable historical evidence, not a fallback for the new routine workflow. New CI must build/check the exact published revision; the protected job consumes those unchanged bytes. Do not repeat setup or change existing enable flags merely to roll out this source change.

### Select the checked release

1. Wait for successful **BE CI** on the exact current `main` SHA, with its immutable `be-tested-<run_id>-1` artifact. PR CI validates source but cannot be a release producer. A failed, missing, expired, ambiguous or wrong-source artifact is a refusal, not permission to copy another ID.
2. Run **BE Deploy** on `main`, first attempt only. The resolver has no production environment or provider/SQL secrets. Its summary pins commit, producer/check, artifact, archive digest, target and request before approval.
3. Approve that exact candidate through the existing protected `be-production` environment. The direct `production` job rechecks current main, both registered workflows/runs, the frozen selection, source/tree/operator and artifact bytes. Branch drift requires a new separately authorized dispatch; it never silently replaces the candidate.
4. Require exact full runtime configuration, uploaded bytes and protected readiness before promoting the same deployment ID. Only final `api.fizzyglobalco.com` alias/TLS/HTTP acceptance is deployment success. Routine delivery has no migration/history-runner step or SQL credentials.
5. For an explicitly approved migration, recovery or historical activation, use **BE maintenance**, retaining path `be-delivery.yml` / historical workflow ID **404086547**:

| Maintenance input | Selection |
| --- | --- |
| `mode` | `versioned-migration`, `etsy-strict-cutover`, or isolated historical `activation`; never routine unchanged-schema delivery |
| `release_run_id`, `release_artifact_id` | Independently approved successful producer and exact immutable artifact for migration/recovery |
| `held_incident` | Empty for ordinary maintenance; only the existing specifically approved incident selector for recovery |
| `activation_artifact_id` | Existing exact retained activation artifact, only in activation mode |

Maintenance keeps its original direct production/activation job identities, isolated SQL/provider steps and common noncanceling `esty-admin-be-production` concurrency group. Initial strict3→4 and its recovery contracts are unchanged: approve the exact packet/window, preserve durable history and uncertainty fences, and never infer a healthy old-schema rollback. No routine input is moved into a hidden per-release variable.

### Approved settings and identity sources

These are names and provenance, not a request to read or re-enter values. Reuse existing approved repository/production policy; no flag or settings changes are authorized by this guide.

| Existing setting | Independently approved source |
| --- | --- |
| `BE_RELEASE_CONTROLLER_SHA` | Maintenance only: exact independently approved published controller commit matching the consuming run |
| `BE_RELEASE_APPROVAL_SHA256` | Maintenance only: independent canonical checked-producer approval digest. Routine uses the trusted push artifact for provenance and protected candidate review for release authority, not a self-approved sidecar. |
| `BE_DELIVERY_SCHEMA_SHA256` | Approved target migration-manifest digest from the same checked bundle/release decision, matching the approval and expected history. |
| `BE_DELIVERY_CONFIG_SHA256` | Independently approved expected full runtime digest from the existing validated configuration/release approval. It must match runtime attestation, including Etsy inputs; metadata presence or copying an observed response is not approval. Owner-reported `APP_ACTIVATION_CONFIG_DIGEST` completion is not independent runtime verification. |
| `BE_RELEASE_TARGET` | Existing approved Supabase target identity, bound to the release request. |
| `BE_MIGRATION_PACKET_JSON`, `BE_MIGRATION_PACKET_SHA256` | Separately approved transition packet and its digest for migration modes: exact before/target/new suffix, artifact/config/predecessor and required maintenance/roll-forward approval. Not a new migration or bootstrap setup route. |
| `BE_DELIVERY_ENABLED`, `BE_ROUTINE_MAIN_ENABLED`, environment `be-production` | Existing gates and reviewer restrictions. Routine requires both flags true; this split neither changes nor re-verifies hosted settings. |

Routine mode is fixed in code; only maintenance derives `BE_DELIVERY_MODE` from its form. Existing provider secret names are `VERCEL_TOKEN`, `BE_PREVIEW_ACCESS_KEY`, `VERCEL_AUTOMATION_BYPASS_SECRET`; only maintenance SQL/history workers receive `BE_MIGRATION_INPUTS`. `GITHUB_TOKEN` is workflow-provided. SQL workers receive no provider authority, and routine receives no SQL authority.

### Read the result; never infer permission to retry

The sanitized terminal JSON and Actions summary report `status`, `stage`, `category`, `effects.create`, `effects.migration`, `effects.promotion`, `evidence`, `nextAction`, known `deploymentId`, migration outcome and `receiptDigest`. Effects are `not-started`, `ACKed` or `unknown`; evidence is `confirmed` or `unconfirmed`. Status is `accepted`, `refused`, `failed` or `unknown`. Intermediate `phase-confirmed` is not release acceptance; skipped production or successful checks alone cannot claim acceptance.

Stages distinguish request/artifact/configuration/reservation/history/create/pre-SQL/SQL/candidate/promotion/domain/receipt failures. Categories distinguish prerequisite/identity/config/history errors, unresolved prior work, transport/timeout/validation, unknown outcome and evidence-persistence failure; the emitted finite values are authoritative, not raw exception text.

- `inspect-prerequisite`, `select-approved-artifact`, `approve-release-window`: resolve that named approval/input boundary before considering a separately authorized release.
- `inspect-known-deployment`, `reconcile-migration`, `reconcile-promotion`, `inspect-retained-evidence`: stop and preserve the known ID, exact receipts and exclusion. Provider reconciliation is **GET-only under a separate grant**; migration reconciliation may require separately authorized read-only history/report inspection. Neither grants mutation replay.
- `run-acceptance` or `none`: only an accepted final result permits the corresponding next step; real Etsy acceptance still needs its own authorization.

Retain `be-delivery-receipts-<run_id>-<run_attempt>` with its archive/inventory hashes when produced. Missing receipts are missing evidence, not proof nothing happened. A lost CREATE/SQL/promote acknowledgement or failed receipt write can remain unknown despite a nonzero exit; committed SQL stays committed. Never blindly rerun, recreate, promote, unlock/delete a ledger or roll back merely because a job failed.

### T302 and T308 acceptance

One hosted negative check remains for [T302 and T308](specs/001-connectivity-foundation/tasks.md#be-actions-ux-split--sourcelocal-tasks). It exercises the existing workflow and requires no new feature. Coordinate the test before the next planned merge. After the new SHA reaches `main`, dispatch **BE Deploy** while **BE CI** for that SHA is still running. The decisive moment is when **Resolve checked main candidate** looks up the artifact.

The check passes when the resolver reports zero eligible candidates, GitHub skips **BE production delivery**, and the run has no production approval request or release journal. **BE deploy result** is expected to be red. If CI publishes the artifact before lookup and the run reaches **Review deployments**, cancel that test run without approving it. Keep the run link as evidence and try at another planned merge. The existing fixture-based checks and the successful hosted deployment are recorded separately in the [feature plan](specs/001-connectivity-foundation/plan.md#pinned-historical-run-display-title-compatibility).

### Local workflow regression commands

Use the existing Node **24.22.1** binary and installed dependencies; no install or provider credentials. Keep test HOME/TMPDIR private and separate from real operator/auth files:

```sh
node node_modules/typescript/bin/tsc -p apps/api/tsconfig.json
CHECK_ROOT="$(mktemp -d)"
mkdir -m 700 "$CHECK_ROOT/home" "$CHECK_ROOT/tmp"
env -i PATH="$PATH" HOME="$CHECK_ROOT/home" TMPDIR="$CHECK_ROOT/tmp" COPYFILE_DISABLE=1 \
  node --test apps/api/build/tests/ci.test.js apps/api/build/tests/release.test.js apps/api/build/tests/artifact.test.js
```

The three suites cover cross-workflow ingress, immutable transfers, maintenance history and existing provider/delivery contracts. Conditional genuine-evidence tests require separately authorized public fixtures and may skip locally; a skip is not hosted proof. The feature plan records the actual YAML/Bash validation, emitted synthetic journey, exact binary/commands and unavailable `actionlint`.

Historical activation675/f162, role provisioning, bootstrap and older launchers remain intact but are never routine entry points. Existing keys, ledgers, tools, artifacts and historical failures are preserved. No new Linux/Actions/provider/cloud/FE acceptance is claimed by source/local tests or review.

Open this `esty-admin/` folder directly. It is the standalone repository for `khuonghuyhieu/esty-admin`; Git metadata lives in its own `.git/`.

Current direction: **Next.js → Vercel HTTPS website → Etsy developer registration**. The owner reports deployment at https://esty-admin.vercel.app/; release acceptance remains incomplete. Domain setup for `app.lovora.us` is deferred. Feature 002's original T001–T008 and correction T013–T020 are complete, including external review and owner visual acceptance. The coordinator confirms the owner-approved FE-only push of 20 files to `main@6c64eaa`; a deployment result for that correction is not verified. The local BE foundation is verified and separately reviewed; the owner has now authorized its source-only commit/push. Hosted acceptance remains pending. Application screens and full UI → API → DB acceptance remain outside the completed increments.

Current Feature003 visual acceptance: the owner explicitly accepted the existing Application shell visuals. T013 is ACCEPTED; T001-T013 for feature003 are complete within the sample-data Application shell scope. Retain earlier pending-acceptance statements only as dated history, not current status. This acceptance does not establish feature001 connectivity, operational business functionality, hosted caller authentication, API integration, or publication/deployment authorization. The existing frame remains unchanged.

## Current BE delivery automation — scoped review accepted

The owner authorized plan-first PR CI plus serialized main production delivery in the new BE-specific `.github/workflows/be-delivery.yml`. This source/local increment is not an actual GitHub run or deployment PASS. It preserves the hosted result below, existing dependency lock, FE source/previews and old artifacts/locks. [Feature001's current plan](specs/001-connectivity-foundation/plan.md#current-be-delivery-automation-addon--plan-before-source) specifies mandatory generation/build/functional/native HTTP→test DB checks, exact tested Linux artifact transfer, official CLI archive/icn1, no production migration runner, candidate schema/HTTP acceptance before alias promotion and durable unknown-outcome fencing.

With existing Node24.22.1/dependencies, the affected local BE commands are:

```sh
npm run codegen:check --workspace=@esty-admin/api
npm run build --workspace=@esty-admin/api
node --test apps/api/build/tests/ci.test.js
TEST_DATABASE_URL=postgresql://foundation_local:local_fixture_only@127.0.0.1:55432/foundation_local npm run test:integration --workspace=@esty-admin/api
```

For native integration, also set `NATIVE_ARTIFACT` and its independently verified `NATIVE_ARTIFACT_SHA256` to the sealed public artifact. Without both, the ordinary local integration command exercises the compiled fallback and is not native-artifact proof; the workflow never accepts that fallback.

Source/local checks are retained: CI23/23; initial release/artifact/CI174/174 and shared neighbors36/36; corrected affected integration2/2; final exact-native HTTP→test DB1/1; actionlint and six shell blocks pass. Distinct failures, corrections and no-final-full-rerun limits remain in [the verification receipt](specs/001-connectivity-foundation/plan.md#be-sourcelocal-verification--ready_for_review). ONE `/root/automation_review`, explicitly requested as gpt-6-luna through orchestration, completed read-only with no confirmed actionable findings; independent model identity/session UUID are unavailable. At review15/19 old hashes matched, including unchanged BE code/tests/workflow; four FE-amended documents were considered current for context, not claimed exact19 matches. No fixes/check reruns are needed. Native0619 is Darwin/arm64 development, not an actual Linux/Actions/provider acceptance. [Future versioned production migration integration](specs/001-connectivity-foundation/plan.md#future-versioned-production-migration-integration--plan-only) is planned only; the current pipeline remains current-schema-only with no production DDL.

## Current FE local connectivity — source/local READY_FOR_REVIEW

Assigned FE p0 reports T014/T015 implemented and T016 local checks complete, with coordinator review and owner acceptance of the **new connectivity screen** still pending. Source/hashes/results: `apps/web/test-results/connectivity-evidence/final-handoff.json`,17-path manifest SHA256 `721474b470e010d3bec62ccffd5aa985fde088863bf8d35ddda6b4248cca6357`. These are FE-attributed checks, not independently rerun or reviewed by BE.

Node24.22.1: functional40/40; generation clean0/isolated drift1; lint0/typecheck0; production build/default E2E46PASS/12mode skips. Enabled mode has10 distinct passing cases **across affected runs**, not a final full rerun: initial7pass/3fail/5skip, corrected3pass/1remaining selector failure/2skip, final real journey1pass. The retained JSON/logs disclose typing/public-snapshot/zoom/selector corrections. Actual browser→canonical Nest→owned Supabase55433 observed ready → missing-DB live200/ready503 → owned API stopped/unreachable → restart/ready. FE's independent visual smoke observed1440/360/390 ready, no mobile overflow/browser errors and nonlocal Host404; screenshots and old gallery remain. Owned resources were cleaned, shared54322/55432/volumes untouched.

Canonical FE commands, supplied by the assigned FE owner:

```sh
npm run codegen --workspace=@esty-admin/web
npm run codegen:check --workspace=@esty-admin/web
npm test --workspace=@esty-admin/web
npm run typecheck --workspace=@esty-admin/web
npm run lint --workspace=@esty-admin/web
npm run test:e2e --workspace=@esty-admin/web
LOCAL_CONNECTIVITY_E2E=1 npm run test:e2e --workspace=@esty-admin/web -- connectivity.spec.ts
LOCAL_CONNECTIVITY_ENABLED=true LOCAL_CONNECTIVITY_API_ORIGIN=http://127.0.0.1:3001 npm run dev --workspace=@esty-admin/web
```

Default E2E builds and verifies disabled connectivity/public/Application routes; enabled E2E uses the existing production build and only its authorized owned Docker fixture. Local API `BROWSER_ORIGIN` must exactly match the FE origin. `/connectivity` stays server-gated/default-disabled, strict loopback and unlinked; no credentials/cache/redirect and no hosted enablement. This **local** browser journey is not hosted UI→API→DB, caller authentication, operational business functionality or publication/deployment authorization. Existing Feature003 frame/T013 acceptance remains separate.

## Current hosted BE acceptance — PASS

Retained actual evidence from2026-11-01: published source `0d9d305e85df2d4853beb4f30d401e9c8e00affe`, durable Linux artifact `699a3b19125fc85ac942fb57945c3f0275d44fd0914f5f532c7d9e57e072dba4`, final deployment `dpl_E7FELzuA6Ymt9mW8B3NE7mA4oQH3`, region **icn1**. All1014 uploaded file paths/bytes/sizes/modes match the artifact. **https://api.lovora.us** had the same deployment alias before and after verified-TLS acceptance.

**Eight cases passed:** protected live200; protected ready200 with `{status:"ready",database:"up",migrations:"current"}`; missing/malformed/wrong bearer401; authorized unknown404; allowed OPTIONS204 and denied OPTIONS401. The actual in-function DB probe completed both fixed reads in126ms; HTTPS readiness took654ms. These are retained observations, not new checks in this docs-only closeout.

The preceding iad1 deployment of the same artifact reached verified TLS/authentication at563ms, then hit acquisition timeout at1006ms before schema/history queries. The correction was only the supported single-region deployment option **`--regions icn1`**, matching Supabase ap-northeast-2. With identical source/artifact, verified authentication began at40ms and readiness completed in126ms. No source, timer, TLS/hostname verification, bearer, credential, schema or SQL-migration change accompanied the placement correction. This region is **not pinned in source `vercel.json` or the project default**.

Accepted source evidence remains compilation0, HTTP13/13, startup6/6 and the emitted-main loopback TLS smoke. ONE `/root/readiness_review` was explicitly selected as gpt-6-luna through orchestration, with no confirmed actionable findings or additional coordinator finding; independent runtime model identity/session UUID were unavailable. The serial Git/docs HOLD was returned before the long Linux build. No new tests, build, reviewer, Git, deployment, install or private/provider access occurred during final documentation closeout.

The bounded FE home/privacy HTTPS checks both returned200; FE003/T013, independent audit, previews and fixture-only behavior are unchanged. **Hosted BE acceptance does not prove UI→API→DB.** [Actual phase comparison, exact identities and historical failures](specs/001-connectivity-foundation/plan.md#actual-same-artifact-locality-repair-and-hosted-success--2026-11-01) and `.openai/reports/readiness-diagnosis-tky0k78a/actual-hosted-success.json` retain the evidence. Earlier BE pending/setup/permission statements elsewhere in this document are historical, not current status or authority; FE evidence remains unchanged.

### Remaining actions — single current list

1. After reviewed source publication, the owner configures GitHub repository **Settings → Environments → be-production**, restricting deployment branches to `main` and applying available required-reviewer rules. Verify environment support for this repository/plan; do not purchase a plan or silently weaken missing protection.
2. In that environment's **Environment secrets**, the owner manually enters only the following three values. Never send values in chat; agents do not read/copy local or Vercel secret stores. Existing Vercel Production runtime variables remain unchanged; no GitHub DB URL/CA or migration secret is needed.
   - `VERCEL_TOKEN`: owner-managed Vercel access token authorized for the existing team/project; manage it in Vercel account **Settings → Tokens** without adding resources or upgrading a plan.
   - `BE_PREVIEW_ACCESS_KEY`: the exact existing Production `PREVIEW_ACCESS_KEY`, entered manually by the owner; do not regenerate the runtime key as part of automation setup.
   - `VERCEL_AUTOMATION_BYPASS_SECRET`: the existing BE project's **Settings → Deployment Protection → Protection Bypass for Automation** value. It is used only for the private candidate URL, never to mask final-domain application protection.
3. Configure the stable required branch check **BE required checks** and protect reviewed workflow/source changes. Only after environment/secret/check settings are complete, set repository **Settings → Secrets and variables → Actions → Variables → BE_DELIVERY_ENABLED** to `true`, then select **Actions → BE delivery → Run workflow → main**. Exact setting/run evidence remains unverified until actual activation.
4. Retain explicit **`--regions icn1`**, official prebuilt archive and exact-artifact/same-ID acceptance on future authorized releases. Never rerun a failed/unknown create/promotion blindly; preserve the durable run/journal and resolve that specific outcome before another release.
5. Keep Hobby intended-use eligibility, real worker-duration/cancellation enforcement/capacity and the new local connectivity screen's coordinator review/owner acceptance distinct. Feature003 visual T013 is already accepted; no hosted FE integration or browser bearer exposure is authorized.

The existing hosted BE runtime needs no repeat login/credential/migration setup. New GitHub automation activation above is separate and unverified. The fresh exact19 BE-hunk serial grant and NEW FE p0 Git/docs PAUSE receipt authorize only scoped publication and BE documentation closeout, not FE amendments or Actions/settings/provider operations. Return the serial HOLD directly to FE p0 and the coordinator, copying pT, immediately after publication and before CI/long operations. Disjoint FE source is not held by this lease; no historical HOLD is reused.

The following readiness-review entry is the preserved pre-hosted-acceptance snapshot; its status and permissions are historical.

## Current BE readiness diagnosis — review accepted, 2026-11-01

Actual production c75d000/666ab1cf on `dpl_4U98EbGBC4QzrknVLq7Kdh2ojXiw` serves protected live200, denial401, authorized unknown404 and allowed/denied OPTIONS204/401 with verified TLS and startup through listening. Readiness still returned503/database_timeout twice; no ready200/Supabase-completion claim. The older BE deployment/setup/current-authority statements below are dated history, superseded by this section and [feature001's latest plan](specs/001-connectivity-foundation/plan.md#targeted-actual-function-readiness-diagnosis--2026-11-01). FE evidence/gates are unchanged.

The new source increment only adds bounded private runtime phase measurements to existing Vercel readiness. It observes the unchanged pg transport, verified TLS/authentication and two fixed reads; one final allowlisted diagnostic excludes messages/stacks/SQL/parameters/targets/credentials. `tls_verified_this_attempt=false` on pooled reuse means no handshake was observed during that attempt, not that TLS was disabled. Bearer-before-DB, lazy pool, live independence, all existing deadlines/cancellation and public responses remain unchanged. No production cause or speculative fix is asserted.

With existing Node24.22.1/dependencies, affected canonical commands are:

```sh
npm run build --workspace=@esty-admin/api
node --test apps/api/build/tests/http.test.js apps/api/build/tests/startup.test.js
```

Actual execution instead emitted compilation to an external repository-shaped public directory, preserving the shared build. Compilation passed; HTTP13/13 plus startup6/6 passed under loopback-only outbound sandboxing. Separate emitted-main HTTP smoke observed live200/denial401/unknown404/OPTIONS204-401 and a synthetic verified-TLS auth rejection503 classified as authentication/28P01 with no secret output; normal Nest shutdown was SIGTERM. This is local diagnostic proof, not a new hosted measurement. Initial helper typing, shutdown-harness expectation and historical-mode verifier corrections are retained in [actual evidence](specs/001-connectivity-foundation/plan.md#actual-diagnostic-increment-evidence--ready_for_review).

### Historical remaining actions — pre-hosted-acceptance snapshot

1. Publish only the accepted11 paths under the now-effective fresh exact11 serial grant and FE p0 Git/docs PAUSE, capture clean published source and explicitly return HOLD before building/storing/after-copy-verifying the matching NEW clean Linux artifact.
2. OMP continues the already-authorized controlled official archive deployment once; measure the actual function's failing phase before any minimal repair. Preserve all records, current666 artifact, verified TLS and bounds; no migration runner/DDL, credential reset, speculative timer/region change or abstract permission loop.
3. Verify exact uploaded bytes and same-ID alias/TLS/private live200 plus ready200/database-up/migrations-current, denial401/unknown404/OPTIONS204-401 and one bounded unchanged FE public-host check. Record actual success or one measured specific blocker and justified action; close out current docs under a fresh lease. No genuine missing login/token has been observed.

Review accepted: ONE `/root/readiness_review`, explicitly selected gpt-6-luna through orchestration, matched all11 manifest hashes with no confirmed actionable correctness/security/regression/test-gap findings; coordinator read-only inspection found no additional issue. Independent runtime model identity/session UUID are unavailable. No reviewer edits/tests/build/provider/Git/private calls, source changes or check reruns. The fresh exact11 grant and NEW FE p0 Git/docs PAUSE are effective; return the short HOLD before long build. Provider-policy eligibility, actual worker-duration/cancellation enforcement, capacity and independent FE/UI→API→DB acceptance remain separate unverified gates.

## Managed startup repair — review accepted

The BE bootstrap's top-level await blocked the pinned managed bridge's import-before-bind sequence. The narrow repair preserves canonical NestFactory/listen, guards dependency imports and emits secret-safe startup stages with an8s initialization bound, cleared on actual server binding. Node24 compilation,19 affected tests and the unchanged official Linux/x64 managed bridge passed. This is local compatibility proof, not hosted success: existing e7 deployment `dpl_5odnTH7bHuVVRPU9VJCJYH3gwaHA` remains last-observed500 `INTERNAL_FUNCTION_INVOCATION_FAILED`.

With **existing Node24.22.1 and installed dependencies**, the affected checks are:

```sh
npm run build --workspace=@esty-admin/api
node --test apps/api/build/tests/startup.test.js apps/api/build/tests/http.test.js apps/api/build/tests/config.test.js
```

This increment compiled to a repository-shaped external public directory rather than overwriting the shared build, then executed those three compiled test files:19/19. The unchanged pinned official bridge smoke separately used network-none, the old function copied as an explicit development overlay and only corrected emitted main.js/map. Exact harness, hashes, failures and result: `.openai/reports/runtime-startup-cvh4ccl3/`; [full evidence and limits](specs/001-connectivity-foundation/plan.md#actual-repair-and-affected-evidence--ready_for_review).

Review accepted: ONE `/root/startup_review`, explicitly requested as gpt-6-luna through coordinator orchestration, completed the exact10-path read-only scope with no confirmed actionable findings; coordinator inspection found no additional issue. Independent runtime model identity/session UUID are unavailable. No fixes or tests/build reruns were needed. The fresh owner-coordinator exact10 grant and FE OMP p0 Git/docs PAUSE receipt authorize only this publication and tiny review closeout; return HOLD before building the matching clean Linux artifact durably and performing the already-authorized controlled archive deployment. No new abstract START, migration replay or blind duplicate create. Same-ID TLS/private-bearer live200/ready200 and access/unknown/CORS acceptance remain mandatory.


## Current hosting direction — Vercel

The Vercel adaptation authorized on2026-10-29 is locally checked and independently reviewed with no confirmed actionable findings, reusing existing esty-admin-api (prj_uITHKLUGGE98VxrEcs5FoktBbcls, scope khuonghuyhieu0705s-projects, apps/api/Node24). No Render onboarding. Current work is docs-only closeout; source publication needs a separate request. The Vercel-only checklist below retains genuine native/settings/private-input/hosted gates and unresolved Hobby intended-use eligibility; no paid upgrade/trial or provider switch is assumed. Existing local migrations/stacks and dated evidence remain intact.

## Read the current work

| File | Purpose |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Agent rules and reading order |
| [PROJECT_STATE.md](PROJECT_STATE.md) | Actual progress, verification and next action |
| [ARCH-001](specs/architecture.md) | Shared decisions, sources and current delivery order |
| [Website spec](specs/002-developer-website/spec.md) | What the website must do and how it is accepted |
| [Website plan](specs/002-developer-website/plan.md) | Technical design, configuration policy, verification and publication inputs |
| [Website tasks](specs/002-developer-website/tasks.md) | Original implementation and T013–T020 complete; release acceptance gates remain open |
| [Connectivity spec](specs/001-connectivity-foundation/spec.md) | Resumed local BE foundation; full UI → API → DB acceptance remains pending |
| [Constitution](.specify/memory/constitution.md) | Project governance and feature-specific acceptance |

Agents read AGENTS → PROJECT_STATE → architecture, then the constitution and active feature artifacts. Read only relevant skills/source after that. Notion owns milestone/status tracking; Drive retains original evidence. Feature tasks belong here, not in a duplicate project tracker.

## Current files and commands

The npm workspace contains the Next.js application at `apps/web/` and the independent local backend at `apps/api/`. The root lockfile pins dependencies; `dist/` is preserved as the legacy static reference, not the deployment root. The public website requires no backend or database.

The independently authorized local backend is `apps/api/` (NestJS 12, Node 24, PostgreSQL 17.11). The website still does not depend on it. Backend-only HTTP/database checks do not implement a connectivity screen or establish hosted Supabase/Cloud Run access.

To view the old static reference:

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory dist
```

Open http://127.0.0.1:8765. This is not a Next.js preview or a verified deployed website. Legacy `.openai/hosting.json` stays local/ignored and is not Vercel configuration.

### Setup and local development

Use Node **24.22.1** (`.nvmrc`; workspace engines require 24.x). With an existing nvm installation, run `nvm install && nvm use`. If the shell is on another Node version, the verified isolated alternative is:

```sh
npm exec --yes --package=node@24.22.1 -- node --version
npm exec --yes --package=node@24.22.1 -- npm ci
```

Prefix the npm commands below with `npm exec --yes --package=node@24.22.1 --` when using that alternative. Do not run package installation and browser installation concurrently.

```sh
npm ci
export NEXT_TELEMETRY_DISABLED=1
npm run dev
```

Open http://127.0.0.1:3000 and `/privacy`. Stop the server with Ctrl+C. No environment file or owner facts are required for a local draft. `apps/web/.env.example` documents public build-time inputs; optional real values belong in ignored `apps/web/.env.local`, never in Git.

### Verification

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run start
```

`npm test` runs Node's functional site-configuration and application-table tests. `typecheck` generates Next route types before checking TypeScript. `build` makes a production build, not a publication-ready release; `start` serves it on loopback port 3000. Rebuild after changing public configuration.

Browser setup and automated acceptance:

```sh
npm exec --workspace=@esty-admin/web -- playwright install chromium
npm run test:e2e
```

On a Linux CI machine, install Playwright's required system dependencies using its documented `install --with-deps chromium` command with appropriate permission. Do not bypass package or system approval prompts. Chromium downloads can take several minutes.

`test:e2e` builds and starts **production**, not the dev server, on `127.0.0.1:3100`; it refuses to reuse an existing server and stops its own server afterward. Stop any other production server before running it because both use `.next/`. Chromium projects exercise public routes and `/application` at 360px/1440px, plus application acceptance at 390px. Coverage includes navigation, redirects, 404, table search/filter/sort/reset, disabled actions, drawer/menu focus, chart data, noindex, text reflow and reduced motion. Local ignored reports: `apps/web/playwright-report/` and `apps/web/test-results/`. To inspect the HTML report:

For a correction acceptance run, use `lint`, `typecheck`, `test` and `test:e2e`; E2E already builds production, so do not run a redundant separate build. These root commands target `@esty-admin/web` only; do not run concurrent dependency installation or another server/build using `.next/`.

```sh
npm exec --workspace=@esty-admin/web -- playwright show-report playwright-report
```

### Local correction preview and comparison gallery

After the passing E2E build, start the production preview without rebuilding:

```sh
npm exec --yes --package=node@24.22.1 -- npm run start
```

Open http://127.0.0.1:3000 and http://127.0.0.1:3000/privacy. Home navigation targets `/#workflow`, `/#scope` and `/privacy`; the contact-status link targets `/privacy#contact`. All actions are informational navigation, not application controls.

In a separate terminal, serve only the ignored visual-evidence directory:

```sh
python3 -m http.server 8766 --bind 127.0.0.1 --directory apps/web/test-results/visual
```

Open http://127.0.0.1:8766/comparison.html. This local gallery pairs reference/implementation hero, feature and footer captures at 1440×1000 and 390×844; it also links privacy/360px/reflow evidence. It is not a new app route or a public artifact. Screenshots are retained after the last E2E run because another run can clear `test-results/`; recapture affected evidence after source fixes. Stop each server with Ctrl+C before another production E2E run or handoff.

Both fonts are self-hosted through `next/font/local`; source/license/hash details are in the [feature plan](specs/002-developer-website/plan.md#verified-font-provenance-and-implementation-choices). T019 review and T020 explicit owner acceptance remain separate from passing checks. Do not commit/push the redesign to production-linked `main` merely to share a preview.


### Draft, preview and release gate

Default draft and host-detected preview are `noindex, nofollow`, omit canonical links and show no invented contact. An explicit release requires `SITE_MODE=release`, valid `SITE_URL`, `APP_NAME`, `OPERATOR_NAME`, `SUPPORT_EMAIL` and owner-confirmed `PUBLICATION_CONFIRMED=true`. `VERCEL_ENV=preview` rejects release mode. See the [configuration policy](specs/002-developer-website/plan.md#environment-and-deployment).

```sh
npm run check:release
```

This command reads **exported environment variables**, forces release validation and is expected to fail while facts are missing. It does not load `.env.local` itself, deploy, verify ownership or confirm public HTTPS. Next builds load Next environment files and apply the same validation. Do not set the confirmation flag merely to pass the gate. SC-004 confirmation remains T009; a custom domain is optional. Hosting metadata and real environment values remain local/ignored.

### Vercel deployment preparation

Planned project settings: Next.js preset, repository root directory `apps/web`, Node 24.x, root npm workspace lockfile, app build script and framework-managed output. Verify workspace installation/build resolution on Vercel before calling these settings successful. The initial registration URL may use the project's actual stable `vercel.app` production domain; no domain is assumed or reserved yet.

Prefer the Vercel plugin/MCP after the owner installs/connects it. Select the intended account/project explicitly and reuse a matching project. Preview builds keep draft/preview facts and indexing policy; set release facts only for production after owner confirmation. Verify public production-domain access without authentication rather than sharing a protected generated deployment URL. See the [deployment sequence](specs/002-developer-website/plan.md#deployment-sequence) for the current plan. No remote project or deployment exists based on these instructions alone.

## Spec Kit

Feature 002 owns the public website; feature 001 owns the locally verified backend foundation, with its FE connectivity work still pending. Preserve the ignored shared feature pointer; select the relevant directory per command. Read-only website path resolution:

```sh
SPECIFY_FEATURE_DIRECTORY=specs/002-developer-website bash .specify/scripts/bash/check-prerequisites.sh --json --paths-only
```

For backend workflows, use `SPECIFY_FEATURE_DIRECTORY=specs/001-connectivity-foundation` with the same helper. Do not switch the shared pointer between parallel lanes.

Local `$speckit-specify`, `$speckit-clarify`, `$speckit-plan`, `$speckit-tasks`, `$speckit-analyze`, `$speckit-implement`, `$speckit-constitution` and `$speckit-checklist` files use pinned [Spec Kit v1.2.3](https://github.com/github/spec-kit/releases/tag/v1.2.3) sources. `.specify/upstream.json` records provenance. Skill discovery depends on the agent session; read the local `SKILL.md` directly if it is not listed.

The local implementation workflow uses the pinned prerequisite helper with a command-local `SPECIFY_FEATURE_DIRECTORY`. Update the relevant existing feature documents rather than recreating them. The full Specify CLI, extension dispatcher/events and automatic Git/issue workflows are not installed by this bootstrap. The owner separately authorized BE source-only commit/push after local verification and review; remote database operations, deployment and integrations remain deferred.

The frontend-design, Doodle and web-design-guidelines skills guide website implementation/review. Templates are scaffolds, not approved business scope. Do not recreate this feature, another checkout or a separate landing-page repository.

### React and Next.js guidance

The project-local `vercel-react-best-practices` skill supplements the UI skills for React/Next.js implementation and performance review. Invoke `$vercel-react-best-practices` in agent chat, or request a React/Next.js review. Read only rules relevant to the change. The upstream commit and per-file SHA-256 hashes are recorded in `.agents/skills/sources.json`; upstream files are preserved unchanged.

| Work | Guidance to use |
| --- | --- |
| Page layout, typography and visual hierarchy | `frontend-design` |
| Palette, spacing and sketch accents | `doodle` |
| React components, Next.js pages/layouts, Server/Client boundaries, data fetching, hydration and bundle loading | `vercel-react-best-practices` |
| Accessibility, keyboard interaction and interface review | `web-design-guidelines` |

AGENTS requires relevant React/Next.js work to use the skill without an explicit reminder. If it is absent from the session catalog, read [its local entrypoint](.agents/skills/vercel-react-best-practices/SKILL.md) directly. These guidelines supplement version-matched framework documentation. Apply only relevant rules; a static website does not need fetching or caching dependencies just because the skill includes examples.

Framework API guidance is matched to installed Next.js 16.4.3 through its tagged source and bundled `node_modules/next/dist/docs/` metadata, redirects and Playwright guides. Existing project instructions and pinned skills are preserved.

### Implement through OMP in Herdr

The owner-selected implementation harness is `omp`. When implementation is requested from a Herdr-managed Codex pane, the agent follows the installed Herdr skill to open a sibling pane in this repository, start OMP and send the approved task scope with explicit local instruction/skill paths. Codex remains the coordinator; OMP performs source edits and verification. See [AGENTS.md](AGENTS.md) for handoff and coordination rules.

After the correction plan is accepted, an example chat request is: "Open OMP in a sibling Herdr pane and implement feature 002 tasks T013–T019. Follow the linked marketing reference, preserve the application planning boundary, run functional/E2E checks and collect matching-viewport visual comparisons. Present the local preview for T020 owner acceptance and stop before deployment, commit or push."

This is an agent workflow convention, not a shell alias or installed Spec Kit hook. Calling a skill alone does not create a pane. The handoff requires an active Herdr environment and an available `omp` command; no new checkout is needed.

After implementation and test execution, use a read-only Codex reviewer with `gpt-6-luna` for one concise review of changed code and test gaps. Verify live account availability at reviewer startup. OMP fixes confirmed findings and reruns affected checks. Feature 002's completed external review evidence is recorded in [PROJECT_STATE](PROJECT_STATE.md).

### Feature testing

Application features that change user behavior include functional acceptance tests and an automated E2E journey. Reuse existing suites, test observable behavior and avoid redundant snapshots or tests of trivial scaffolding. Feature 002 uses the production Playwright journeys and focused configuration tests described above. See [PROJECT_STATE](PROJECT_STATE.md) for actual results, completed external review and remaining limitations; T008 is complete, while publication confirmation and public HTTPS remain pending T009 onward. No dedicated testing skill is installed.

## Local backend foundation

Use Node **24.22.1** and Docker with Compose. Existing root FE commands remain unchanged. Dependency operations must be serialized with the other lane; the approved additive install was `npm install --workspace=@esty-admin/api --ignore-scripts`. Do not run another install, `ci` or prune while an agent holds the dependency lease.

The isolated Compose project is `esty-admin-be`; PostgreSQL binds only `127.0.0.1:55432`. Credentials below are synthetic local fixtures. Exported values take precedence over optional `apps/api/.env`; its secret-free example is `apps/api/.env.example`. Default `API_RUNTIME=local` rejects remote database hosts and URL options. Explicit hosted mode requires the approved target/TLS settings below and never loads a local env file.

From the repository root:

```sh
export DATABASE_URL=postgresql://foundation_local:local_fixture_only@127.0.0.1:55432/foundation_local
npm run db:up
npm run api:codegen:check
npm run db:migrate
npm run db:migrate
npm run api:dev
```

Open `http://127.0.0.1:3001/health/live` and `/health/ready`. `api:dev` compiles first and watches emitted JavaScript; rerun `api:build` after TypeScript edits. For a built application use `api:start`. API defaults: loopback host, port 3001, exact browser origin `http://127.0.0.1:3000`; CORS is not authentication. No `.env` file is required when values are exported.

Liveness is 200 independently of the database. Readiness is 200 only after a fresh DB query, the foundation schema and the complete ordered migration history match the current application release. Missing/failed/pending migration, unavailable DB or timeout returns a safe 503; startup never auto-migrates. Saturation fails immediately rather than queuing probes. Admitted connection timeout is 1 second, SQL statement timeout 1 second, client query timeout 1.5 seconds and overall readiness deadline 3 seconds; failed or abandoned clients are destroyed. The next request rechecks current state.

```sh
npm run api:build
npm run api:typecheck
npm run api:test
npm run api:check
TEST_DATABASE_URL=postgresql://foundation_local:local_fixture_only@127.0.0.1:55432/foundation_local npm run api:test:integration
```

`api:check` runs OpenAPI/migration-manifest drift detection, typecheck, build and config/real-HTTP/offline-helper/release-boundary tests. The integration command requires the healthy exact fixture, stages the operator artifact and creates/drops only randomized `foundation_test_*` databases. It covers actual PostgreSQL migration/status/report failures, TLS, request lifecycle, copied artifacts and synthetic release transitions. OpenSSL and Python3 (for the real PTY input check) must be available. The Render artifact test redirects only its synthetic transport to the fixture and rejects non-loopback sockets; on macOS its child also runs under an outbound sandbox.

The authoritative contract is `specs/001-connectivity-foundation/contracts/openapi.json`. After an intentional contract edit, run `npm run api:codegen`, then `npm run api:codegen:check`. Migrations are ordered 13-digit timestamp `.mjs` files in `apps/api/migrations/`. The web API imports a generated ordered name/hash manifest rather than scanning runtime files; the separate operator validates the actual assets against that manifest before DDL. After an approved new migration, run `npm run migrations:generate --workspace=@esty-admin/api` and rebuild/restart. Do not rewrite applied migrations or add a second Supabase migration engine. Publication is separately authorized.

Stop only the local database with `npm run db:stop`; its volume is preserved. `npm run db:up` restarts it. Do not use `down -v`, reset a database or target host PostgreSQL. Stop the local API with Ctrl+C. The original foundation review is historical; the code-first prototype T026 review is now complete with no confirmed actionable findings. Source remains uncommitted; local checks are not production approval.

## Isolated cloud CLI access

The owner initially uses one existing Supabase project; environment separation is deferred. Machine-local launchers were prepared under ignored `.openai/cloud-tools/` with private state under `.openai/cloud-auth/`. They are not checked-in tooling and are not available automatically in a fresh checkout. The Supabase binary is pinned to official [CLI 2.122.0](https://github.com/supabase/cli/releases/tag/v2.122.0); no npm or global install was used.

Use these launchers from this repository root rather than bare CLI commands, which may select company configuration. The Google launcher uses a separate `CLOUDSDK_CONFIG`; the Supabase launcher uses a separate state directory, unique credential profile and fixed project ref. Inherited provider credential overrides are cleared. No shell profile or global active configuration was changed.

Read-only identity/target checks:

```sh
.openai/cloud-tools/gcloud config get-value account
.openai/cloud-tools/gcloud config get-value project
.openai/cloud-tools/gcloud billing projects describe esty-admin --format='value(billingEnabled)'
.openai/cloud-tools/gcloud services list --enabled --project=esty-admin --format='value(config.name)'
.openai/cloud-tools/supabase whoami --output-format json
.openai/cloud-tools/supabase projects list --output-format json
```

If a login expires, use the same isolated launchers and select the personal E-commerce account in the official browser flow:

```sh
.openai/cloud-tools/gcloud auth login --brief
.openai/cloud-tools/supabase login --name esty-admin-cli --output-format text --agent no
```

macOS Keychain/browser/network access may require explicit sandbox permission; token values must not be copied into documentation or Git. Observed targets are Google Cloud `esty-admin` and Supabase **Esty Fulfillments** (`eotmpaliqcxxcotrcols`, Seoul). Google billing/APIs remain disabled, but Cloud Run/container work is now deferred rather than a prototype prerequisite. CLI authentication/project metadata do not prove SQL connectivity or deployment. Do not use Supabase migration commands as a second history: the foundation uses node-pg-migrate.

## Backend prototype — existing code and historical Vercel guide

This section preserves earlier local/vercel evidence and operator packaging. Current Vercel adaptation and the single remaining owner checklist below supersede old setup assumptions; do not create another BE project or infer api.fizzyglobalco.com protection from historical platform settings. Existing local commands retain their meaning.

Only `/health/live` and `/health/ready` are implemented. Keep one Supabase project and a separate BE Vercel project rooted at `apps/api`; no new auth/business modules, operational DB roles or Cloud Run/AWS/Azure infrastructure. [Feature001 plan/evidence](specs/001-connectivity-foundation/plan.md) records the actual checks; [operator acceptance guide](specs/001-connectivity-foundation/quickstart.md) details the future gates.

Node24 local checks passed: `api:check` **11/11**, `api:test:integration` **11/11 reported checks**, plus separate staged-process HTTP/migration/failure/recovery smoke. Native Vercel compatibility is **not yet verified**: isolated CLI65.4.0 with empty auth/config and denied networking returned `project_settings_required`. No project linkage, pull, remote SQL or deployment ran. Do not substitute tsc success for native artifact proof.

### Build and move the operator artifact

```sh
npm run migrations:check --workspace=@esty-admin/api
npm run stage:operator --workspace=@esty-admin/api
```

The complete `apps/api/build/operator/` contains compiled API/operator files, public target metadata, approved migrations and runtime dependencies, but no env file or credentials. Keep its layout intact when copying it. Its `apps/api/build/scripts/migrate.js`, `migration-status.js` and `apps/api/build/src/main.js` run with Node24 from any cwd. Builds only compile/package; they never execute DDL. Release orchestration runs from the approved repository, not a detached operator copy.

### Owner-supplied settings — later, not needed for local checks

From the existing Supabase project's **Connect → Session pooler**, copy the exact host, username, database, project ref and port5432. Do not guess a hostname/index from the region. Review a password-redacted string only; deliver the actual password privately and percent-encode it in URLs. Use the placeholders/comments in `apps/api/.env.example`, not its local fixture URL, for hosted setup.

| Setting | Scope |
| --- | --- |
| `API_RUNTIME=vercel` | Required hosted mode; Vercel supplies `VERCEL` and `PORT`. Omit local `API_HOST`/`API_PORT` |
| `SUPABASE_PROJECT_REF` | Required approved 20-letter project ref |
| `SUPABASE_SESSION_HOST` | Required exact Connect AWS shared-pooler hostname; no arbitrary host or wildcard |
| `SUPABASE_DATABASE_NAME`, `SUPABASE_DATABASE_USER` | Required exact database/user; user includes the matching `.project-ref` suffix |
| `DATABASE_URL` | API secret; must match the whole approved tuple on5432, with no query options/fragments |
| `DATABASE_CA_PEM` | Optional verified CA as actual multiline PEM, not a path/literal `\\n`; otherwise system roots. Certificate/hostname verification always stays enabled |
| `BROWSER_ORIGIN` | Required exact HTTPS browser origin; CORS is not access control |
| `PREVIEW_ACCESS_KEY` | Required private64hex application bearer key for Vercel, including custom domains; never browser-public |
| `MIGRATION_DATABASE_URL`, `MIGRATION_CONFIRM_PROJECT_REF` | Operator-only URL and explicit matching project confirmation; never set in the API function |

No Supabase anon/service-role/management API key is needed for this pg API. Vercel project/org IDs and login/token belong only to future deployment tooling, not runtime. A CLI token is not required for owner-interactive login; optional CI tokens need separate approval. No real secret is requested now. An approved existing DB credential may be used; record its privilege exposure rather than silently creating roles/grants.

### Historical external guide — replaced by the current owner checklist

Use only the Vercel-only remaining-manual-actions list below for future execution. The existing BE project is reused, native artifact remains pending and application bearer access is required even on production domains. No historical project-create/deploy permission or platform-protection setting is inherited.

Use the existing isolated CLI launcher only during that authorized external phase; its local tools/auth state is not a fresh-checkout dependency and was not used for code-first checks. Hosted pool max2 is per warm instance (local max4); multiple instances multiply sessions. Validate the real connection budget/TLS/timeouts later. The 3000ms readiness deadline starts inside the handler, not at the network/cold-start boundary. T026 is complete: separate gpt-6-luna read-only review session `01a17c65-9fda-7fd1-8e74-344facca83c2` found no confirmed actionable findings. The reviewer did not edit files or rerun checks; no source fix or redundant suite rerun was needed. T020, native T025 and T027–T030 external acceptance remain open.

## Application UI preview

[Feature 003](specs/003-application-shell/spec.md) implements the complete reference Application frame locally at **http://127.0.0.1:3000/application**. Use the existing Node 24.22.1 startup and verification commands above. It contains explicitly labeled sample data, synchronized header/table search, AND status filters, numeric/date sorting, reset, a keyboard-accessible drawer/menu and chart data disclosure. Unsupported actions remain disabled with explanations; no API, authentication or persistence is connected. Public home/privacy navigation is unchanged and does not advertise this preview.

After the production E2E run, `npm run start` serves the verified build. The retained comparison gallery is `apps/web/test-results/visual/application/comparison.html`; serve only that ignored directory in another terminal:

```sh
python3 -m http.server 8767 --bind 127.0.0.1 --directory apps/web/test-results/visual/application
```

Open **http://127.0.0.1:8767/comparison.html** for matching 1440×1000, 390×844 and 360×800 reference/implementation captures, full pages, row menus and mobile drawers. E2E clears `test-results`, so recapture evidence after a later run. Stop either server with Ctrl+C.

See the [component inventory and design](specs/003-application-shell/plan.md), [interaction contract](specs/003-application-shell/contracts/ui.md), [tasks](specs/003-application-shell/tasks.md) and [actual evidence](PROJECT_STATE.md#application-shell-local-implementation--feature-003). T001–T012 are complete, including the coordinator's separate read-only `gpt-6-luna` review with no actionable findings; T013 still awaits explicit owner visual acceptance. No commit/push/deploy/DNS is implied. Use command-local `SPECIFY_FEATURE_DIRECTORY=specs/003-application-shell SPECIFY_FEATURE_NO_PERSIST=1`; keep feature 001 connectivity and feature 002 publication separate.

## Current BE source/local commands — hosted acceptance pending

<details>
<summary>Historical A+C source/local review — 2026-10-28; not Vercel-adaptation acceptance</summary>


The owner authorized increments A and C on `main@d286335`; source/local checks and the completed independent combined review are recorded in [feature001 evidence](specs/001-connectivity-foundation/plan.md#source-local-execution--2026-10-28). The gpt-6-luna review found no confirmed actionable findings; no source fix or test/build rerun was needed. Status is READY_FOR_OWNER_MANUAL_ACTIONS. FE T014–T016 remains a separate handoff; public/sample routes and FE003 acceptance are unchanged. No source publication, real cloud credential, Render operation or DNS change is part of this increment.

</details>

### Supabase-local development

Use Node24.22.1, Docker and the already installed `.openai/cloud-tools/supabase-2.122.0/supabase`. The local wrapper clears provider/profile overrides and invokes only start/status/stop in `apps/api`. It never uses the authenticated cloud launcher. Initial start may download the pinned Docker image.

```sh
npm run supabase:start --workspace=@esty-admin/api
npm run supabase:status --workspace=@esty-admin/api
export API_RUNTIME=local
export DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
npm run db:status --workspace=@esty-admin/api
npm run db:migrate --workspace=@esty-admin/api
npm run db:migrate --workspace=@esty-admin/api
npm run api:dev
```

These are synthetic local values; no actual `.env` is overwritten. The minimum supported stack is PostgreSQL-only (`esty-admin-local`, image17.11.0.006), published at127.0.0.1:54322 through its dedicated loopback Docker network. Gateway54321 and optional Studio54323 are disabled, not verified running services. CLI system bootstrap is not application DDL; seed/replay are disabled and no Supabase application migration directory is used.

```sh
SUPABASE_LOCAL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm run test:supabase-local --workspace=@esty-admin/api
npm run supabase:stop --workspace=@esty-admin/api
npm run supabase:start --workspace=@esty-admin/api
```

Stop/start targets only this local project and preserves its data volumes/history. Do not use reset, `--no-backup`, `--all` or `down -v`. Existing `db:up`/`db:stop` and the strict destructive `TEST_DATABASE_URL` keep their original standalone fixture55432 meaning. Never run that suite against Supabase main/cloud.

### Migration status and reports

`db:status` reads applied/pending/unexpected ordered versions without initializing history. `db:migrate` keeps node-pg-migrate9 advisory locking and one batch transaction. Sanitized JSON reports live at `.openai/reports/migrations/<run_id>.json`; an explicit operator-copy destination uses `node <artifact>/apps/api/build/scripts/migrate.js --report-dir <private-absolute-directory>`. Paths must have no symlink ancestors; owner-only output directories/files use0700/0600 and existing reports are never overwritten.

Reports include source/target/manifest, stage, attributable failed version, attempted outcomes and committed before/after history. A lost commit/rollback acknowledgement remains `unknown`; do not infer rollback. A report-write failure exits nonzero while preserving a known committed DB outcome. Manifest hashes validate reviewed assets, not historic DB-stored checksums. Never rewrite an applied migration; create a new version and regenerate/review the manifest. Older API readiness may degrade after a newer full history is applied; no automatic database rollback is provided.

### Application-owned native artifact — source/local work only

Use Node24.22.1 and the unchanged public CLI65.4.0 package. The build driver copies only enumerated public API build inputs into a new directory outside this repository. It uses empty HOME/auth and separate empty npm user/global configurations, a zero-byte production env, disabled telemetry and a locked API-workspace `npm ci` in that public copy. No repository install, private input, provider upload or deployment occurs. The copied project metadata is a relevant subset, not a full settings pull.

```sh
npm run build --workspace=@esty-admin/api
npm run artifact:build --workspace=@esty-admin/api -- \
  --repository "$REPOSITORY_ROOT" --work "$NEW_PUBLIC_WORK_DIRECTORY" \
  --destination "$NEW_ARTIFACT_DIRECTORY" --cli "$PUBLIC_CLI_DIST_VC_JS" \
  --mode development
```

The output records an independently approvable SHA-256 of `provenance.json`, source/tree/overlay and public tool integrity, raw runtime inventory, normalized final file modes/content, migration assets and exact project/target. Raw output stays under the work directory; only the validated sealed output has duration10/cancellation. Development artifacts are explicitly non-releasable. Future `--mode release` requires clean published main on Linux/x64; neither a manifest nor a local build authorizes publication or deployment.

For the separately authorized standalone fixture only, exercise the sealed emitted handler using the existing integration journey:

```sh
npm run stage:operator --workspace=@esty-admin/api
TEST_DATABASE_URL=postgresql://foundation_local:local_fixture_only@127.0.0.1:55432/foundation_local \
  NATIVE_ARTIFACT="$SEALED_ARTIFACT" NATIVE_ARTIFACT_SHA256="$APPROVED_ARTIFACT_SHA256" \
  node --test apps/api/build/tests/integration.test.js
```

The harness reports the exact artifact digest and remaps only synthetic Session/TLS transport to test-owned databases on loopback55432. Never substitute Supabase-local main or cloud. Local disconnect/shutdown and emitted controls do not prove Vercel worker cancellation or duration enforcement.

READY_FOR_OWNER_MANUAL_ACTIONS; STOP WRITES. T059 is resolved: original Luna review session01a18a7c-b31c-7121-ae83-7b4e5ea90b9b reported one P2; OMP fixed it and ran affected checks, then the coordinator accepted THIS FIX ONLY through read-only inspection. No unresolved confirmed findings remain in that scoped review; no new independent reviewer or coordinator test/build run. T060 docs-only checks/closeout are complete, with historical fragment-link limits recorded in plan.md. Current development artifact `/private/tmp/esty-artifact-sealed-p2-fix-01` has SHA-256 `daa5921286a680a878b7101589e206075ef2e60d6744f89cc8c3ab89d84234af`, source digest `25d4b12be69144f0cb8f369e170135f55be845cbb49b93e058a8baa6ca025702`, Darwin/arm64; it is not a clean published Linux release candidate. Previous sealed07/SHA `9ff6b2ad0ec34b3404c8a3d6c4db1f02a725c38801f77992c5d8006e1d5fc4af` retains historical native HTTP proof but is stale for corrected source. [P2 finding, resolution, checks and limits](specs/001-connectivity-foundation/plan.md#t059-p2-fix-verification--2026-10-30) retain9 source-map work-path-only differences and all earlier failures. Earlier npm reported6 high-severity advisories; no dependency upgrade occurred.

For the affected package/artifact checks only, using Node24.22.1:

```sh
node node_modules/typescript/bin/tsc -p apps/api/tsconfig.json
node --test apps/api/build/tests/artifact.test.js
```

### Vercel owner conversion and exact-artifact release

```sh
npm run config:prepare --workspace=@esty-admin/api
npm run test:offline --workspace=@esty-admin/api
npm run stage:operator --workspace=@esty-admin/api
npm run release:approved --workspace=@esty-admin/api
```

Historical verified defaults: preparation prints `OWNER_INPUT_PENDING` before any private read/write; release prints `RELEASE_APPROVAL_REQUIRED` without Git/provider/SQL. The owner reports conversion and BE Production variables already completed; conversion is not an outstanding step and must not be automatically rerun. For reference only, explicit owner TTY `--convert-to-vercel`/CONVERT writes separate runtime.vercel.json/operator.vercel.json under `.openai/private/backend/` with0700/0600, no-overwrite/no-symlink and partial-new-output cleanup. Originals remain untouched; no secret is sent to chat or an agent, and agents do not inspect real files/values. Synthetic fixtures/PTY evidence remains historical. Outputs never autoload/upload/start services and omit migration confirmations; later authorized verification concerns the intended configuration/target, not repeating conversion.

Future release requires separate new-source publication approval, independently approved clean published source and a sealed Linux/x64 release artifact, plus provider compatibility/attestation/settings/enforcement/eligibility gates and concrete target/write/production-target deployment authorization. T059 covers the current corrected source; later source changes require their own applicable review. This reference invocation is not authorized by docs closeout:

```sh
npm run release:approved --workspace=@esty-admin/api -- --approve-release \
  --commit <approved-full-40hex-commit> --manifest <approved-64hex-manifest-digest> \
  --artifact <absolute-sealed-artifact-directory> --artifact-sha256 <approved-64hex-artifact-digest> \
  --operator-file <absolute-ephemeral-approved-operator.json> --deploy-file <absolute-private-deploy.vercel.json>
```

Do not invoke an approved release during source/local preparation. Under one `.openai/reports/releases/operator.lock`, the driver verifies exact clean published main/tree/public source/manifest/artifact and freezes a verified private snapshot, then runs read-only status, migration/report and exact prebuilt upload/create. No Git rebuild, npm check/build/install or deployment fallback runs during release. Provider-returned deployment/project/owner/target plus full file-tree evidence must match this invocation's uploaded content; arbitrary meta is not proof. Same-deployment api.fizzyglobalco.com binding and safe TLS/HTTP must hold before and after smoke. POST200/READY/provider URL alone is insufficient. Unknown identity/file evidence/state/domain/cancellation retains the lock for manual reconciliation; committed DB plus failed deploy never triggers automatic rollback. Provider attestation compatibility remains an external fail-closed gate, not locally proven behavior.

### Current-schema-only supersession repair — READY_FOR_REVIEW

The operator repair's scoped review is accepted: ONE `/root/current_schema_review`, explicitly requested as gpt-6-luna through orchestration, completed all14 manifest paths/relevant contracts with no confirmed actionable findings. Independent runtime model identity is unavailable; no readiness/session identity is claimed. The reviewer made no edits or tests/build/Git/provider calls; existing compile0/release121/121/integration39/39 and driver smoke are reused without fixes/reruns. The fresh exact14-path serial grant covers publication and narrow review closeout, not external execution. The ordinary migration command above is **not** the owner-authorized no-DDL operation. Decision B has consumed **0 creates**. The following references remain gated on the NEW clean published Linux/x64 artifact and concrete owner binding; old ea73982/0ed must not be relabeled.

From the approved repository with the matching compiled operator, the offline fingerprint command reads only the retained report/lock under `.openai/reports/releases/`:

```sh
node apps/api/build/scripts/release.js --describe-retained-run <retained-run-uuid>
```

The owner-bound supersession JSON has exactly `version: 1`, `decision: "accept-late-create-alias-risk-and-unresolved-https"`, `previous` equal to that complete fingerprint object, and `next`. The latter contains exactly `run_id` (a newly preallocated UUIDv4), `revision`, `artifact_digest`, `manifest_digest`, `target` (the exact retained target) and `schema_mode: "current-schema-only"`. Use the NEW reviewed source/artifact pins and a private0700 directory/0600 regular no-symlink approval file. The fingerprint's report SHA-256 hashes raw file bytes; it is not the older canonical-JSON audit hash.

```sh
npm run release:approved --workspace=@esty-admin/api -- \
  --approve-release --current-schema-only --supersede <absolute-owner-bound-approval.json> \
  --commit <new-approved-full-40hex-commit> --manifest <approved-64hex-manifest-digest> \
  --artifact <absolute-new-sealed-linux-artifact> --artifact-sha256 <new-approved-64hex-artifact-digest> \
  --operator-file <absolute-ephemeral-approved-operator.json> --deploy-file <absolute-private-deploy.vercel.json>
```

This path never calls the migration runner and refuses uninitialized, unordered, pending, unexpected or checksum/source/artifact-mismatched schema evidence. It preserves the original lock inode/value and report bytes. An exclusive `supersessions/<previous-run>.json` receipt plus `runs/<new-run>/` journal/lock binds one successor before create; file and parent-directory fsync precede progression. A valid provider ID is durably acknowledged before first inspect. Supersession locks remain retained even after success; there is no force, unlock or resume-create flag.

For **read-only reconciliation**, keep the same exact source/artifact/private-file arguments and original mode, replace `--approve-release` with `--reconcile-run <new-run-uuid>`, and omit `--supersede`. It checks current schema and inspects only an already-durable ID; it never migrates, uploads, creates, releases locks or rewrites original reports. No acknowledgement remains unknown; this command does not discover an unknown ID or replace the separately required fresh bounded provider/alias reconciliation. Process loss between remote acceptance and local persistence is not an exactly-once guarantee.

Affected local checks, from the prepared public temporary source copy with Node24.22.1, existing dependencies, empty HOME and outbound access restricted to loopback55432:

```sh
node node_modules/typescript/bin/tsc -p apps/api/tsconfig.json
node --test --test-reporter=tap apps/api/build/tests/release.test.js
TEST_DATABASE_URL=postgresql://foundation_local:local_fixture_only@127.0.0.1:55432/foundation_local \
  node --test --test-reporter=tap \
  --test-name-pattern='release serialization|release failure retains acknowledged|current-schema-only' \
  apps/api/build/tests/integration.test.js
```

Actual final results: compilation0, release121/121 and affected integration39/39. A separate actual-driver smoke used16 read-only SQL statements, one synthetic create and six inspections with durable acknowledgement already present; reconciliation/repeated execution added no create and preserved original evidence. The offline fingerprint CLI and no-argument safe default passed. No real provider/API HTTP success is claimed. [Exact failures, fixes, hashes and review gate](specs/001-connectivity-foundation/plan.md#actual-source-local-verification--ready_for_review).

### T054 native-build investigation — BLOCKED, 2026-10-29

The new repair is not READY_FOR_REVIEW. CLI65.4.0 targets apps/api/NestJS correctly but rejects function settings before installation; a catch-all glob fails too. Removing functions in an isolated diagnostic copy builds successfully but loses duration10/cancellation and emits the non-bootstrapping `src/app.js` factory. Its emitted-handler smoke fails with zero listeners. Do not deploy that output or remove security/runtime controls to obtain a green build. Public65.7.0 validator inspection shows the same missing dedicated-NestJS exemption; that version was not executed.

The only API-file correction is the active Vercel block in `apps/api/.env.example`. Synthetic env-parser smoke passed; isolated sandboxed config9/9 + HTTP4/4 passed with loopback-only silent peers and no real SQL. Exact commands, first sandbox-profile failure, metadata fidelity and retained public logs are in [T054 evidence](specs/001-connectivity-foundation/plan.md#t054-investigation-results--blocked-not-native-acceptance).

For a separately authorized isolated reproduction only (never the working tree/private runtime), use cached Node24 and CLI with a freshly empty HOME/auth/npm configuration and zero-byte production env file:

```sh
"$NODE24" "$PUBLIC_CLI" build --prod --non-interactive \
  --cwd "$PUBLIC_SOURCE_COPY" --global-config "$EMPTY_AUTH_DIRECTORY"
```

The recorded invocation used `/private/tmp/esty-api-native-fix-7nyjm23o/source` and its sibling `empty-auth`. Relevant verified settings were manually copied, not obtained by a full genuine pull. No --yes, pull/env pull, authenticated launcher, deployment or actual hosted acceptance. T057/T058 remain partial/blocked; coordinator must resolve a controls-preserving supported builder path before the source repair, new T059 review and later T060 docs-only closeout.

### Remaining manual actions — one owner checklist

**Historical snapshot — 2026-10-30, not an active checklist.** Preserved verbatim below for failure/authorization history. The only current remaining-actions list is [above](#remaining-actions--single-current-list); do not rerun its old setup, credential, migration or deployment actions.

Actual2026-10-30 result: accepted strict src/out correction was published as `9f1ecd5a2ce592ab2ed022eb77a299e989c9267f`; fresh verified Linux artifact SHA-256 `c0d1232aa5c505520790395521635bfdc80e72e744a40a6a6a079a374cfd2288` is **not proven deployed**. The five-file Git/docs HOLD was returned. After documented read-only reconciliation and durable new-artifact supersession, release `81d4a855-46e2-4b1f-91a3-3dac6deeb5db` failed at deploy with no deployment ID, deployment unknown and lock retained. Its committed migration transaction applied0 new migrations; foundation remains committed once. A complete read-only window05:19:32.032Z–05:24:22.934Z found0 new deployments, not proof that no in-flight creation could finish later. Original `dpl_ARde5FN2Wu4XtLeXx27hoVP4GDGy` remains READY, same alias and exact1012-file attestation for originalf46/9da, not current9f1/c0. Eight safe HTTPS probes obtained no HTTP status; separate clean-env curl20s/0bytes and reader probes timed out. No hosted success. Accepted `/root/envelope_review` was requested as gpt-6-luna through orchestration; independent runtime model-identity attestation remains unavailable. Detailed identities/results are in the [current feature evidence](specs/001-connectivity-foundation/plan.md#published-envelope-correction-and-reconciled-hosted-blocker--2026-10-30).

Subsequent bounded diagnosis reached api.vercel.com over valid TLS with HTTP308; api.lovora.us completed DNS/TCP/valid TLS but returned no HTTP headers within10s. No sandbox-permission or credential blocker was observed. The diagnostic repair passed compilation0, release77/77, local release14/14 and actual failing-before/passing-after driver smoke. ONE `/root/diagnostic_review`, requested as gpt-6-luna through orchestration, completed read-only with no confirmed findings; independent runtime identity is unavailable. Exactly seven accepted paths/hunks were published without force as `ea739820b3d2293a87c5474e5853fefbbb8e8e81`, with clean index/worktree at explicit serial HOLD return. New exact Linux artifact `0ed18e7293db38adebd33cba64e0381c57d7cd20bc54ffc311249570e31e8336` built and passed full network-none verification; existing tests were not rerun.

Fresh read-only reconciliation: complete `2026-10-30T05:19:32.032Z`–`07:01:21.585Z` deployment window returned0 candidates; live DB history is initialized/current/ordered with foundation only, no pending/unexpected versions. Originalf46/9da deployment remains READY with the same approved alias before/after and full1012-file attestation. Historical81d4 unknown/null ID, report and lock remain unchanged. The window does not exclude later in-flight creation, so no replacement, lock clearance, upload or DDL retry occurred. New diagnostic source/artifact is **not proven deployed**; cloud HTTP timeout remains unresolved. [Exact publication/artifact/reconciliation evidence](specs/001-connectivity-foundation/plan.md#actual-diagnostic-publication-and-retained-unknown-run-boundary--2026-10-30).

Owner conversion, Production variables, target/TLS/rights preflights and api-domain setup are not repeat-setup tasks. Reusable operator inputs intentionally omit execution markers: the approved attempt used reviewed release tools to derive a0600 explicitly armed context in0700 container tmpfs, kept original operator/deploy files separate/read-only, and removed the execution context afterward. No credential values belong in commands, logs or the browser. The existing release command above requires that explicitly armed operator context; it must not silently modify the reusable original.

1. **Publish the reviewed repair, then bind safe supersession before replacement:** scoped review is accepted; the effective exact14-path serial grant permits the reviewed publication, followed by lease return and a NEW clean published Linux artifact. Old ea73982/0ed publication/build remain historical, not the new repair. Require concrete NEW source/artifact owner binding before external work. Preserve81d4's unknown-ID report/lock, committed-once foundation, original deployment/artifacts and all receipts. Before any external create, obtain fresh bounded full provider/alias/current-DB reconciliation, reconcile a correlated late create first, and use the supported exact fsynced supersession path above. A zero-result window is not terminal disposition. Do not redo credentials/review/tests, invoke the ordinary migration runner, reset/rollback/reapply foundation, clear the lock blindly, retry automatically, duplicate a deployment or relabel older artifacts.
2. **Establish exact-artifact HTTPS acceptance:** DNS resolves the expected Vercel CNAME, so no DNS change is justified by timeout. `curl -q --head --max-time 20 --proto =https https://api.lovora.us/health/live` timed out with exit28/0bytes. After reachability and exact deployed identity are established, prove alias→same deployment around TLS/live200/ready200, missing/malformed/wrong401, authorized unknown404 and allowed/denied CORS. Current READY/alias/file evidence does not prove these checks. No load/destructive cloud suite, certificate bypass or protection bypass.
3. **Resolve remaining provider-policy/platform/capacity evidence:** intended-use/Hobby eligibility, real worker10s/cancellation enforcement and the Supabase connection budget remain unproven. Owner-observed maxconnections60/current9 is not capacity proof. Configured controls/local tests are not enforcement evidence; the fresh native install also reported6 high-severity advisories. No paid upgrade, payment method, trial, provider switch or dependency upgrade is authorized.
4. **Keep FE connectivity separately gated:** FE remains fixtures-only without an API client; T014–T016, caller-authentication design and actual UI→API→DB E2E need their own authorized FE work. Preserve the independent FE audit and T013 visual gate; never expose the upstream bearer in browser code or add an unsolicited proxy.

## Required BE endpoint — api.fizzyglobalco.com

Required final BE is **https://api.fizzyglobalco.com** on existing Vercel esty-admin-api backed by Supabase cloud. [Domain acceptance](specs/001-connectivity-foundation/plan.md#hosted-custom-domain-setup-and-acceptance--t048) requires exact provider DNS, verified same-deployment alias/TLS and actual safe HTTP. Local/copied/provider-only proof is incomplete. The 2026-10-28 NXDOMAIN lookup was for the previous hostname, not a current DNS check. No actual provider/domain/SQL operation is authorized by these docs.

## Current feature006 — local session journey accepted

Feature006 T001–T016 is **LOCAL_COMPLETE**: real browser login → local Supabase Auth → fixed-origin server-only BFF → Nest/current DB membership → protected Application/Settings/Team → actual300s expiry/coordinated refresh → local logout and denial of the same browser JWT. This updates earlier fixtures-only FE statements only for006's local scope; it does not rewrite BE001/005/010, hosted/automation history or other features' acceptance.

ONE coordinator-run Luna review found one P2: definitive invalid refresh was retried after reload. The approved client-only, same-epoch/generation Web Lock correction is accepted through coordinator inspection of only the fix/assertions/evidence. Failed/stale refresh responses remain cookieless;503 does not clear a newer session. No unresolved confirmed finding remains in the scoped review; there was no second whole review.

Retained evidence: original93 browser scenarios passed **across corrected runs**, not a final93/93 run; the affected P2 production-browser selection passed5/5. Functional21/21 plus final five controller regressions5/5, build/full TypeScript and lint passed. The natural five-minute expiry/full suite was not repeated for P2 or documentation closeout. [Actual checks, failures, hashes, screenshots and cleanup](specs/006-login-session/quickstart.md#t015-p2-focused-correction--current-increment); [current state](PROJECT_STATE.md#current-feature006--local-journey-complete).

The existing [session/caller contract](specs/006-login-session/contracts/session-bff.md) is frozen for007/008/009: reuse its encrypted HttpOnly cookies, exact Origin/CSRF/generation rules, origin-wide Web Lock and server-only fixed-operation caller. Team/Settings bodies remain explicitly sample content; invitation/settings/recovery extensions are not implemented by006.

### Feature006 canonical local commands

These are runnable command references, **not a new execution grant**. Use an already-installed Node24 executable as `node` and existing repository/browser dependencies; do not install/download anything implicitly. Run from the repository root. Current closeout is docs-only and ran none of these commands.

Focused functional checks and lint, when separately authorized:

```sh
node --experimental-strip-types --test apps/web/tests/functional/app-session.test.ts
(cd apps/web && node ../../node_modules/.bin/eslint . --max-warnings=0)
```

Before any browser run, coordinate a **fresh** original guarded fixture with its BE owner: DB55440/Auth55441/Mail55442/API55443, FE-only55444, actual conflict refusal, new nonce and0700/0600 synthetic handoff. Supply the following variables through the approved local channel; they name the owned run, synthetic file and existing browser cache, not credential values. Never read/source owner originals, reuse a deleted fixture, print synthetic values, or copy private configuration into the staged project.

```sh
: "${APP_SESSION_E2E_RUN_ID:?Fresh approved 32-hex fixture nonce required}"
: "${APP_SESSION_FIXTURE_PATH:?Fresh approved synthetic JSON handoff path required}"
: "${PLAYWRIGHT_BROWSERS_PATH:?Existing installed browser cache required}"
export APP_SESSION_E2E_RUN_ID APP_SESSION_FIXTURE_PATH PLAYWRIGHT_BROWSERS_PATH

node apps/web/scripts/app-session-run.mjs stage
node apps/web/scripts/app-session-run.mjs build
```

Choose only the test scope authorized for that run. The accepted P2's focused selection was:

```sh
node apps/web/scripts/app-session-run.mjs test --project desktop-chromium --grep 'revoked refresh and|late definitive refresh401|transient refresh503|current profile menu|synthetic late real refresh'
node apps/web/scripts/app-session-run.mjs verify
```

A separately authorized full application/public selection, including genuine300s expiry, uses:

```sh
node apps/web/scripts/app-session-run.mjs test tests/e2e/application.spec.ts tests/e2e/website.spec.ts
node apps/web/scripts/app-session-run.mjs verify
```

All generated output stays in `apps/web/.openai/app-session-<nonce>/project` and its owned run directories. Do not run the default3100/default `.next` mode or live Next build/typegen for006; preserve owner3000 and dirty owner `next-env.d.ts`. If source changes during an authorized run, explicit `restage` replaces `stage` only after all owned commands/55444 are stopped, preserving the prior attempt and original protected-file baseline; rebuild before testing. It is not permission to reuse a deleted fixture. After browser/server closure, explicitly release the lease before BE performs original guarded API→forwarder→fixture cleanup.

Final runtime source manifest: `3bb9f709c8a1afb377e6851d525509093e50a52567f456801b5c1996fd0fe324` (82 inputs). The two fixture runs were cleaned; no server is left running for an owner login. Runtime protected-hash receipts predate this separately authorized additive README/PROJECT_STATE closeout; retain those baselines rather than rewriting them or rerunning old verification to claim unchanged documents.

**Separate gates:** production SMTP/sender/setup and dependent email flows; hosted006 Auth/BFF/Nest/DB over verified HTTPS with actual Secure-cookie enforcement; other browser engines; owner visual acceptance of006 behavior; [001-owned hosted migration delivery](specs/001-connectivity-foundation/plan.md#future-versioned-production-migration-integration--plan-only); and explicit publication/deployment approval. Existing BE hosted PASS and completed owner setup remain intact and are not automatic repeat-setup tasks. This local closeout authorizes no Git, cloud, deployment, resource restart or007–009 implementation.
