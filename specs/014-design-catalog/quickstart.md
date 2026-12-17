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
node apps/api/scripts/fulfillment-local-check.mjs --fulfillment-operation-store
SUPPLIER_BROWSER_E2E=1 node apps/api/scripts/etsy-local-check.mjs --supplier-bff
```

Extend the local lanes for the new schema before relying on the results. Confirm fixture cleanup and no shared changes. Run the following additional checks from apps/web after the web build. Confirm all intended cases execute with no unexpected skips.

```sh
node --experimental-strip-types --test tests/functional/{design-catalog,order-operations,template-json,supplier-setup}.test.ts
../../node_modules/.bin/playwright test -c tests/supplier-preview/playwright.config.ts
node --experimental-strip-types --test tests/order-routing/production.test.ts
```

1. Without Etsy connected, create Christmas and Halloween. Manually enter a code and HTTPS design link, leave name and mockup empty. Save and reopen. Reject an exact duplicate across catalogs, including after archive. Accept case and trailing-space variants independently. Verify no spreadsheet controls for catalog management.
2. With eligible product keys, assign the BG template to a synthetic shop. Set columns O and Q to the two catalog results. Save, reopen, edit JSON and download an example. Verify only fictional sample assets appear in examples.
3. Use equivalent API, CSV and text-cell XLSX fixtures with distinct test identities per successful export. Include leading zeros, trailing spaces, unmatched codes, two active catalogs and 20 items. Check exact cells in review and downloaded originals. Verify missing required links block save, optional links stay blank, explicit edits respect locks. Verify numeric XLSX cells cannot guess a code. Check network requests for unselected file data.
4. Change an asset between preview and reservation, then between reserve and commit. Expect stale handling without duplicate claims. Archive and restore the parent with one archived child. Check status preservation and original download hashes. Repeat denial, stale cursor, interrupted lookup and competing writes.
5. Record SC-01 timing over five trials, SC-02 cell comparisons and SC-03 access and replay outcomes. Check focus and overflow at all planned widths. Record failures and skipped cases separately.
