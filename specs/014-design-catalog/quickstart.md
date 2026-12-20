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

1. Without Etsy connected, create Christmas and Halloween. Manually enter a code and HTTPS design link, leave name and mockup empty. Save and reopen. Reject an exact duplicate across catalogs, including after archive. Accept case and trailing-space variants independently.
   - Import CSV and first-sheet XLSX with `Catalog,Design Code,Design URL,URL: Back`. Preview two new catalogs, cancel and confirm no writes. Repeat and save. Reload, then update Back with a blank Design URL. Verify the original URL and new Back link.
   - Mix a valid create with a missing required URL, duplicate code, ambiguous name, archived match, different catalog or 51st merged link. Verify row issues and zero writes. Change a design between preview and save; expect a conflict without partial changes. Verify no catalog export.
2. With eligible product keys, assign the BG template to a synthetic shop. Set columns O and Q to the built-in catalog results. Save 50 extra links with Back last. Select Back directly in Design Catalog → Field and lock that column. Verify `extra:Back` survives save, reopen and JSON editing. Use Other URL name to enter an unlisted name and verify the same exact-name format. Download an example and check only fictional assets appear. Reorder links and check Back still resolves. Rename it and verify the missing-field rule. Check legacy PUT preservation and explicit clearing, rejection of a 51st link, trimmed NFC duplicates, case-distinct names, control characters and 60 versus 61 Unicode code points.
3. Use equivalent API, CSV and text-cell XLSX fixtures with distinct test identities per successful export. Include leading zeros, trailing spaces, unmatched codes, two active catalogs and 20 items. Check exact cells in review and downloaded originals. Verify missing required links block save, optional links stay blank, explicit edits respect locks. Verify numeric XLSX cells cannot guess a code. Check network requests for unselected file data.
4. Change an asset between preview and reservation, then between reserve and commit. Expect stale handling without duplicate claims. Archive and restore the parent with one archived child. Check status preservation and original download hashes. Repeat denial, stale cursor, interrupted lookup and competing writes.
5. Record SC-01 timing over five trials, SC-02 cell comparisons and SC-03 access and replay outcomes. Check focus and overflow at all planned widths. Record failures and skipped cases separately.
