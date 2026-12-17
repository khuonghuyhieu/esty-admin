# Local acceptance guide

Planned checks after implementation. Use a clean, integrated feature revision, Node 24, locked npm dependencies, Chromium and disposable PostgreSQL 17 via Docker. Use only synthetic Owner, member, shop, assets and Etsy fixtures. See the [root README](../../README.md) on the integrated branch for environment and fixture guards. Run from repository root, one fixture at a time.

```sh
npm ci
npm run api:codegen:check
npm run codegen:check --workspace=@esty-admin/web
npm run migrations:check --workspace=@esty-admin/api
npm run typecheck --workspace=@esty-admin/api
npm run build --workspace=@esty-admin/api
npm run lint --workspace=@esty-admin/web
npm run typecheck --workspace=@esty-admin/web
NEXT_TELEMETRY_DISABLED=1 SITE_MODE=draft npm run build --workspace=@esty-admin/web
node --test --test-concurrency=1 apps/api/build/tests/{supplier-http,fulfillment-management,fulfillment-projection}.test.js
node apps/api/scripts/fulfillment-local-check.mjs --supplier-release
SUPPLIER_BROWSER_E2E=1 node apps/api/scripts/etsy-local-check.mjs --supplier-bff
```

Extend the local lanes for the new schema before relying on the results. Confirm fixture cleanup and no shared changes. Run the following additional checks from apps/web after the web build. Confirm all intended cases execute with no unexpected skips.

```sh
node --experimental-strip-types --test tests/functional/{product-types,etsy-file,order-routing,supplier-routing}.test.ts
../../node_modules/.bin/playwright test -c tests/supplier-preview/playwright.config.ts
../../node_modules/.bin/playwright test -c tests/order-routing/playwright.config.ts
node --experimental-strip-types --test tests/order-routing/production.test.ts
```

1. Use the [six-item fixture](spec.md) for API, CSV and XLSX. Verify six rows before configuration. Time enabling Handbag in a disconnected workspace. Cancel one change, then save. Reject a differently cased duplicate. Reload and check saved state.
2. In the connected fixture, with Handbag enabled and Mug disabled expect two rows. Enable Mug, reload and expect three. Disable both and expect zero. Repeat with a mixed receipt. Check counts, quantities, identities, selection cap and downloaded membership. Excluded rows must never prompt for assignments.
3. Return an excluded-only Etsy page followed by matching items. Next stays available and retains selections. Change the key in another session. Continuation keeps the snapshot. Cancel fresh load to preserve edits, then accept and verify the new policy.
4. Trigger denied access, failed policy read, stale cursor and delayed responses after shop changes. No fallback to unfiltered rows on failure. Retry successfully. Check no file facts leave the browser during filtering.
5. Record SC-01 timing, SC-02 counts and SC-03 output checks. Check keyboard and overflow at all planned widths, including empty results.
