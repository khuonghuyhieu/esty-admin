// Generated from feature 001 OpenAPI. Run api:codegen; do not edit.
export interface paths {
    "/v1/app/fulfillment/product-types": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Workspace Owner only. All saved product types, including disabled records. Cursors bind workspace, collection, filters and snapshot revision in UUID order. Reject changed snapshots. */
        get: operations["getFulfillmentProductTypePage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/product-types/policy": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Workspace Owner only. Enabled NFC lowercase comparison keys. Configured means any saved row exists, even if all are disabled. Apply only after the last page. Cursors bind workspace, collection, filters and snapshot revision in UUID order. Reject changed snapshots. */
        get: operations["getFulfillmentProductTypePolicyPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/product-types/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description Workspace Owner only. Save a trimmed product key and enablement. Use a client UUID and expectedRevision zero to create; otherwise require the current row revision. Duplicate or stale writes return 409 revision_conflict. */
        put: operations["putFulfillmentProductType"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/design-catalogs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Workspace Owner only. Catalogs with active design counts. Search by name. Cursors bind workspace, collection, filters and snapshot revision in UUID order. Reject changed snapshots. */
        get: operations["getFulfillmentDesignCatalogPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/design-catalogs/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Workspace Owner only. Preview or atomically apply a sheet against the workspace catalog revision. Merge named links; omitted fields preserve existing values. Issues prevent all writes. Stale apply returns 409 revision_conflict. */
        post: operations["importFulfillmentDesigns"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/design-catalogs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description Workspace Owner only. Save a catalog without changing child flags. Use a client UUID and expectedRevision zero to create; otherwise require the current row revision. Duplicate or stale writes return 409 revision_conflict. */
        put: operations["putFulfillmentDesignCatalog"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/design-catalogs/{id}/designs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Workspace Owner only. Designs in this catalog. Search by name or code. Cursors bind workspace, collection, filters and snapshot revision in UUID order. Reject changed snapshots. */
        get: operations["getFulfillmentDesignPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/design-catalogs/{id}/designs/{designId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description Workspace Owner only. Save a design against its parent row revision. Use a client UUID and expectedRevision zero to create; otherwise require the current row revision. Duplicate or stale writes return 409 revision_conflict. */
        put: operations["putFulfillmentDesign"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/design-assets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Workspace Owner only. Active designs in active catalogs only. Optional revision pins the workspace snapshot. Cursors bind workspace, collection, filters and snapshot revision in UUID order. Reject changed snapshots. */
        get: operations["getFulfillmentDesignAssetPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/runs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Owner only. Create an Etsy run for up to 20 distinct whole transaction lines. */
        post: operations["createFulfillmentRun"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/runs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner only. Read the current actor’s run in the connected shop. */
        get: operations["readFulfillmentRun"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** @description Owner only. Replace selection and ordered groups. Assign each selected transaction exactly once, preserving order within groups. Edits bind version, transaction and position. */
        patch: operations["updateFulfillmentRun"];
        trace?: never;
    };
    "/v1/app/fulfillment/runs/{id}/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Owner only. Refresh up to four lines per call. A complete preview advances the revision; resolve issues before confirming. */
        post: operations["previewFulfillmentRun"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/operation-keys": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Owner only. Issue a key scoped to the current actor and shop before confirmation. */
        post: operations["issueFulfillmentOperationKey"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/operations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner only. Newest first; pass nextCursor unchanged for this actor and shop. */
        get: operations["listFulfillmentOperationPage"];
        put?: never;
        /** @description Owner only. Reserve the exact manifest and process up to four pending groups per call. At most 20 distinct lines overall. A terminal receipt can include failed groups. Recover unknown outcomes by key, not a new confirmation. */
        post: operations["confirmFulfillmentOperationResult"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/operations/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner only. Recover the issued, closed or reserved receipt for this actor and connected shop. */
        get: operations["readFulfillmentOperationReceipt"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/operations/{id}/close-unseen": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Owner only. Close an issued key only; return the existing receipt if already reserved or closed. */
        post: operations["closeUnseenFulfillmentOperationReceipt"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/operations/{id}/groups/{groupId}/close": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Owner only. Close a pending group without changing terminal outcomes. */
        post: operations["closeGroupFulfillmentOperationResult"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/outputs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner only. List authorized legacy and dynamic originals newest first. Reuse nextCursor only in this shop. */
        get: operations["listFulfillmentOutputPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/outputs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner only. Read the immutable rows and verified purchased-line membership. */
        get: operations["readFulfillmentOutputDetail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/outputs/{id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner only. Download the original CSV or XLSX without regenerating it. */
        get: operations["downloadFulfillmentOutputFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/directory": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Workspace Owner only. Orders requires shopId and lists active suppliers with active published templates. view=management includes inactive entries, unpublished templates and draftRevision. Without shopId, management needs no connection and returns neutral assignments (enabled false, revision zero). Cursors bind workspace, shop or no shop, and view. */
        get: operations["getFulfillmentDirectory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/versions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner-only supplier setup. Maximum 512 KiB JSON request and 2 MiB response. */
        get: operations["getFulfillmentVersion"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/directory/{supplierId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description Owner-only supplier setup. Maximum 512 KiB JSON request and 2 MiB response. */
        put: operations["putFulfillmentSupplier"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/directory/{supplierId}/shops/{shopId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description Owner-only supplier setup. Maximum 512 KiB JSON request and 2 MiB response. */
        put: operations["putFulfillmentShopAssignment"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/directory/{supplierId}/templates/{templateId}/version": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description Owner-only atomic template save. Revision zero creates a template; updates require its current revision and base version. No test receipt required. */
        put: operations["putFulfillmentTemplateVersion"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/templates/example": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Owner-only, non-persistent example from the submitted layout. Unresolved values are blank. */
        post: operations["postFulfillmentTemplateExample"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/directory/{supplierId}/templates/{templateId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description Owner-only supplier setup. Maximum 512 KiB JSON request and 2 MiB response. */
        put: operations["putFulfillmentTemplate"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/templates/{templateId}/draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description Owner-only supplier setup. Maximum 512 KiB JSON request and 2 MiB response. */
        put: operations["putFulfillmentTemplateDraft"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/template-drafts/{id}/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Owner-only supplier setup. Maximum 512 KiB JSON request and 2 MiB response. */
        post: operations["postFulfillmentTemplateTest"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/template-drafts/{id}/publish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Owner-only supplier setup. Maximum 512 KiB JSON request and 2 MiB response. */
        post: operations["postFulfillmentPublishedVersion"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/suppliers/bp/layout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner-only immutable BP v1 CSV layout for the current workspace. No assignment or provider request required. */
        get: operations["getFulfillmentBpLayout"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/suppliers/bp/assignment": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. */
        get: operations["getFulfillmentAssignment"];
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. */
        put: operations["putFulfillmentAssignment"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/suppliers/bp/mappings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. */
        get: operations["getFulfillmentMappings"];
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. */
        put: operations["putFulfillmentMappings"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/suppliers/bp/artwork": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. */
        get: operations["getFulfillmentArtwork"];
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. */
        put: operations["putFulfillmentArtwork"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/suppliers/bp/mappings/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. */
        post: operations["previewFulfillmentMapping"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/suppliers/bp/catalog": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. */
        get: operations["getFulfillmentCatalog"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/suppliers/bp/catalog-imports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. */
        post: operations["createFulfillmentCatalogImport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/suppliers/bp/catalog-imports/{id}/apply": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. */
        post: operations["applyFulfillmentCatalogImport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/etsy/orders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. Without sort/include, the legacy response is unchanged. sort=newest requests Etsy created-desc before pagination and adds exact creation-second createdAt on every order; distinct receipts may share a timestamp in either ID order. Without sort, retain ascending receipt IDs and omit createdAt. No status or today-only filter. Keep maxCreated across next pages; omit it on a fresh first-page load for a new cutoff. The cutoff excludes later creation seconds, not an atomic snapshot: Etsy documents no secondary tie order, and same-second changes or deletions may still shift offsets. include=picker_details independently adds locality from the same receipt page and transaction shipping details, plus best-effort exact purchased-image thumbnails. Without include, no images are requested. At most one deduplicated listing batch (100 unique listings); above that bound, all thumbnails are unavailable without dropping items. Image failure does not discard the page; rate limits still establish shared cooldown. Deploy backend capability before frontend opt-in. */
        get: operations["getFulfillmentOrders"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/drafts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. */
        post: operations["createFulfillmentDraft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/drafts/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. */
        get: operations["getFulfillmentDraft"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** @description Receipt fields A,G,H,J,K,L,M,AO require transactionId:null; item fields C,D,E,F,O,Q,AS require selected exact transactionId. Edits are deltas; value:null clears an override. Selection replacement preserves edits for retained identities. Every mutation uses expectedRevision; refresh with preview after edits. */
        patch: operations["updateFulfillmentDraft"];
        trace?: never;
    };
    "/v1/app/fulfillment/drafts/{id}/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Resumable exact Etsy enrichment, at most4 items per request with bounded provider concurrency. Up to20 selected items across20 receipts; seven-receipt batches supported. Repeat with returned revision until previewComplete; calling after completion starts a fresh review. Preserve edits; configuration drift restarts enrichment. Only complete issue-free preview is ready. */
        post: operations["previewFulfillmentDraft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/drafts/{id}/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Resumable revalidation of at most4 selected items per call. Repeat identical expectedRevision/idempotencyKey while state=validating; no batch or membership exists yet. Source/configuration drift returns stale_preview409. Validation window120s, restart after expiry. Final transaction rechecks authority, grant and configuration and atomically saves immutable CSV/batch/unique membership. Exact replay returns exported original batch. This is a bounded multi-read Etsy snapshot, not an atomic upstream snapshot; no BP upload. */
        post: operations["exportFulfillmentDraft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/file-exports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Owner-only finalized browser-file export; no Etsy or supplier requests, no file upload or interim draft. Requires current session, workspace, enabled assigned shop and locally active configured connection, without token or provider validation. Accepts1–20 finalized rows; all15 values are required strings, A must equal receiptId and AS must equal transactionId. Applies existing CSV field/formula/asset and receipt-consistency validation. One workspace-locked transaction creates the final FK draft, immutable batch/CSV and unique item memberships shared with API exports. expectedConfigurationRevision must match for new exports; stale_preview409 otherwise. Exact payload-bound idempotent replay returns the original batch even after unrelated configuration revision changes if current shop authorization remains valid. Reusing a key with different payload or an API export returns revision_conflict409; prior item membership returns already_exported409. Request property order is immaterial; row order and exact string values are bound. Server sets actor and manual provenance for operator-confirmed values. History, draft API and importedFacts contracts are unchanged. */
        post: operations["exportFulfillmentFile"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/batches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. */
        get: operations["listFulfillmentBatches"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/batches/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. */
        get: operations["getFulfillmentBatch"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/fulfillment/batches/{id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner-only BP CSV pilot; current session/workspace and effective assignment are server checked. Private, no-store. No supplier requests. */
        get: operations["downloadFulfillmentBatch"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/health/live": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getLiveness"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/health/ready": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getReadiness"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/integrations/etsy": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Owner-only local persisted status. Zero provider requests or refresh. */
        get: operations["getEtsyConnection"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/integrations/etsy/shops/lookup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Current active Owner only; rechecks current session/membership before returning. Exactly one explicit app-key-only findShops page, no OAuth, redirects, retries, automatic pagination or lifecycle writes. Raw query is at most1024 bytes, decoded once; duplicate/unknown keys, query arrays, body and noncanonical path/method are rejected. Caller supplies a shop name, never a URL or shop ID. Provider deadline1500ms includes the at-most64KiB body; whole application operation8s includes Auth/DB with parent cancellation and existing shorter DB budgets. Private, no-store. A lookup never proves ownership or creates a connection. */
        get: operations["lookupEtsyShops"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/integrations/etsy/invitations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getEtsyInvitations"];
        put?: never;
        post: operations["createEtsyInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/integrations/etsy/invitations/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["cancelEtsyInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/integrations/etsy/disconnect": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["disconnectEtsyConnection"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/integrations/etsy/read": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Explicit Owner sync: getMe, bound getShop and at most one durable refresh. Never background polling. */
        post: operations["syncEtsyShop"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/integrations/etsy/read-sample": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Read one selected Etsy resource for the active shop as the current Owner. Credentials and buyer details stay server-side. */
        post: operations["readEtsySample"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/integrations/etsy/order-items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Current Owner only, complete receipt-bound item projection using the saved three-scope grant. All int64 values are exact decimal strings. Missing optional fields and documented nulls are preserved. No receipt contact/address data, arbitrary URL, clipping, asset fetch or persistence. */
        post: operations["readEtsyOrderItems"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/integrations/etsy/shipping-check": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Owner-only shipping presence diagnostic for one exact receipt in the saved bound shop. One getShopReceipt then at most one five-receipt getShopReceipts lookup in its creation second. No scan, raw values, address/contact disclosure, logging or result persistence. Existing grant, cooldown and final authority apply. */
        post: operations["checkEtsyReceiptShipping"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/integrations/etsy/orders-with-items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Owner-only bounded page of receipts with all supplied nested transactions. One receipts GET, ascending receipt_id, fixed max_created; not a consistent snapshot. Missing items, oversized bodies or inconsistent pages fail, never truncate. Existing grant and final authorization apply. */
        post: operations["readEtsyOrdersWithItems"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/integrations/etsy/verify-read-access": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Explicit current Owner verification using the active encrypted three-scope grant and fenced refresh. Fixed bound-shop listing and receipt GETs, limit=1. No provider payload is returned or retained. HTTP 200 carries independent outcomes, not aggregate success; a listing 429 leaves receipts not_attempted. No UI, polling or alternate shop input. */
        post: operations["verifyEtsyReadAccess"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/integrations/etsy/invite/start": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Exact configured API/callback Host and invitation Origin only. Technical bearer is checked before the bounded body or invitation proof; no app membership required. Maximum8KiB JSON. Recipient confirmation and same-origin BFF are separately FE-owned. */
        post: operations["startEtsyConsent"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/integrations/etsy/callback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Exact configured Host/raw path only; single-use transaction-authenticated callback. Success query is exactly state+code; denial is state+error with optional error_description/error_uri. Maximum4096 bytes; duplicate and unknown fields rejected. No public status or confirmation page. */
        get: operations["completeEtsyConsent"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getAppMe"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateAppProfile"];
        trace?: never;
    };
    "/v1/app/workspace": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getAppWorkspace"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateAppWorkspace"];
        trace?: never;
    };
    "/v1/app/team": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getAppTeam"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/team/accounts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Active Owner only. Reserves a durable attempt before a single Auth create. Replays cannot change credentials or overwrite a later profile edit. */
        post: operations["createAppAccount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/team/accounts/reconcile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Initiating active Owner only. Password-free completion of a durably confirmed Auth binding. Unknown effects remain fenced for separately authorized operator verification. */
        post: operations["reconcileAppAccount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/team/{memberId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateAppMember"];
        trace?: never;
    };
    "/v1/app/audit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getAppAudit"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/invitations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getAppInvitations"];
        put?: never;
        post: operations["createAppInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/invitations/{id}/reinvite": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["reinviteAppInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/invitations/{id}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["revokeAppInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/app/invitations/{id}/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["acceptAppInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        FulfillmentSupplierUpdate: {
            expectedRevision: number;
            name: string;
            code: string;
            active: boolean;
        };
        FulfillmentProductType: {
            /** Format: uuid */
            id: string;
            key: string;
            enabled: boolean;
            revision: number;
        };
        FulfillmentProductTypeUpdate: {
            expectedRevision: number;
            key: string;
            enabled: boolean;
        };
        FulfillmentProductTypePage: {
            items: components["schemas"]["FulfillmentProductType"][];
            revision: number;
            nextCursor: string | null;
        };
        FulfillmentProductTypePolicyPage: {
            items: string[];
            revision: number;
            nextCursor: string | null;
            configured: boolean;
        };
        FulfillmentDesignCatalog: {
            /** Format: uuid */
            id: string;
            name: string;
            archived: boolean;
            revision: number;
            activeDesignCount: number;
        };
        FulfillmentDesignCatalogUpdate: {
            expectedRevision: number;
            name: string;
            archived: boolean;
        };
        FulfillmentDesignCatalogPage: {
            items: components["schemas"]["FulfillmentDesignCatalog"][];
            revision: number;
            nextCursor: string | null;
        };
        /** @description Unique case-sensitive names after trimming and NFC normalization. Omitted on empty reads. On PUT, omit to preserve or send [] to clear. */
        FulfillmentDesignExtraUrls: {
            /** @description Trimmed NFC name, 1–60 Unicode code points, no control characters. */
            name: string;
            /**
             * Format: uri
             * @description Absolute HTTPS URL without embedded credentials. Never fetched during validation.
             */
            url: string;
        }[];
        FulfillmentDesignImportRow: {
            row: number;
            catalog: string;
            /** @description Literal full SKU. No trimming, folding or normalization. */
            code: string;
            name?: string;
            /**
             * Format: uri
             * @description Absolute HTTPS URL without embedded credentials. Never fetched during validation.
             */
            designUrl?: string;
            /**
             * Format: uri
             * @description Absolute HTTPS URL without embedded credentials. Never fetched during validation.
             */
            mockupUrl?: string;
            extraUrls?: components["schemas"]["FulfillmentDesignExtraUrls"];
        };
        FulfillmentDesignImport: {
            /** @enum {string} */
            mode: "preview" | "apply";
            expectedRevision?: number;
            rows: components["schemas"]["FulfillmentDesignImportRow"][];
        };
        FulfillmentDesignImportResult: {
            revision: number;
            applied: boolean;
            catalogsCreated: number;
            created: number;
            updated: number;
            unchanged: number;
            issues: {
                row: number;
                /** @enum {string} */
                code: "duplicate_code" | "ambiguous_catalog" | "archived" | "different_catalog" | "missing_design_url" | "too_many_urls";
            }[];
        };
        FulfillmentDesign: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            catalogId: string;
            /** @description Literal full SKU. No trimming, folding or normalization. */
            code: string;
            /**
             * Format: uri
             * @description Absolute HTTPS URL without embedded credentials. Never fetched during validation.
             */
            designUrl: string;
            mockupUrl: string | null;
            name: string | null;
            archived: boolean;
            revision: number;
            extraUrls?: components["schemas"]["FulfillmentDesignExtraUrls"];
        };
        FulfillmentDesignUpdate: {
            expectedRevision: number;
            expectedCatalogRevision: number;
            /** @description Literal full SKU. No trimming, folding or normalization. */
            code: string;
            /**
             * Format: uri
             * @description Absolute HTTPS URL without embedded credentials. Never fetched during validation.
             */
            designUrl: string;
            mockupUrl: string | null;
            name: string | null;
            archived: boolean;
            extraUrls?: components["schemas"]["FulfillmentDesignExtraUrls"];
        };
        FulfillmentDesignPage: {
            items: components["schemas"]["FulfillmentDesign"][];
            revision: number;
            nextCursor: string | null;
        };
        FulfillmentDesignAsset: {
            /** @description Literal full SKU. No trimming, folding or normalization. */
            code: string;
            /**
             * Format: uri
             * @description Absolute HTTPS URL without embedded credentials. Never fetched during validation.
             */
            designUrl: string;
            mockupUrl: string | null;
            extraUrls?: components["schemas"]["FulfillmentDesignExtraUrls"];
        };
        FulfillmentDesignAssetPage: {
            items: components["schemas"]["FulfillmentDesignAsset"][];
            revision: number;
            nextCursor: string | null;
        };
        FulfillmentSupplier: {
            /** Format: uuid */
            id: string;
            name: string;
            code: string;
            active: boolean;
            revision: number;
        };
        FulfillmentShopAssignmentUpdate: {
            expectedRevision: number;
            enabled: boolean;
        };
        FulfillmentShopAssignment: {
            /** Format: uuid */
            supplierId: string;
            shopId: components["schemas"]["EtsyPositiveInt64"];
            enabled: boolean;
            revision: number;
        };
        FulfillmentTemplateUpdate: {
            expectedRevision: number;
            name: string;
            active: boolean;
        };
        FulfillmentTemplate: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            supplierId: string;
            name: string;
            active: boolean;
            revision: number;
            currentVersionId: string | null;
        };
        FulfillmentDirectory: {
            suppliers: {
                /** Format: uuid */
                id: string;
                name: string;
                code: string;
                active: boolean;
                revision: number;
                builtinBp: boolean;
                assignment: {
                    enabled: boolean;
                    revision: number;
                };
                templates: {
                    /** Format: uuid */
                    id: string;
                    name: string;
                    active: boolean;
                    revision: number;
                    currentVersionId: string | null;
                    format: ("csv" | "xlsx") | null;
                    draftRevision?: number;
                }[];
            }[];
            nextCursor: string | null;
        };
        /** @description variation: followed by an exact, already decoded NFC option label. Trim outer whitespace, preserve case and reject control characters. Length counts Unicode code points. */
        FulfillmentVariationField: string;
        FulfillmentInputField: ("sku" | "title" | "product" | "size" | "color" | "recipient" | "address1" | "address2" | "city" | "region" | "postalCode" | "country" | "shipping" | "designFront" | "mockupFront") | components["schemas"]["FulfillmentVariationField"];
        FulfillmentPredicate: {
            /** @constant */
            op: "present";
            field: ("receiptId" | "transactionId" | "quantity") | components["schemas"]["FulfillmentInputField"];
        } | {
            /** @constant */
            op: "eq";
            field: ("receiptId" | "transactionId" | "quantity") | components["schemas"]["FulfillmentInputField"];
            value: string;
        } | {
            /** @constant */
            op: "in";
            field: ("receiptId" | "transactionId" | "quantity") | components["schemas"]["FulfillmentInputField"];
            values: string[];
        };
        FulfillmentLeaf: {
            /** @constant */
            op: "source";
            field: components["schemas"]["FulfillmentInputField"];
        } | {
            /** @constant */
            op: "fixed";
            value: string;
        } | {
            /** @constant */
            op: "default";
            field: components["schemas"]["FulfillmentInputField"];
            value: string;
        } | {
            /** @constant */
            op: "lookup";
            table: string;
            keys: components["schemas"]["FulfillmentInputField"][];
            return: string;
        } | {
            /** @constant */
            op: "split";
            field: components["schemas"]["FulfillmentInputField"];
            separator: string;
            index: number;
        } | {
            /** @constant */
            op: "join";
            fields: components["schemas"]["FulfillmentInputField"][];
            separator: string;
        } | {
            /** @constant */
            op: "manual";
        } | {
            /** @constant */
            op: "empty";
        };
        FulfillmentMapping: components["schemas"]["FulfillmentLeaf"] | {
            /** @constant */
            op: "source";
            /** @enum {string} */
            field: "receiptId" | "transactionId" | "quantity";
        } | {
            /** @constant */
            op: "if";
            when: components["schemas"]["FulfillmentPredicate"];
            then: components["schemas"]["FulfillmentLeaf"];
            else: components["schemas"]["FulfillmentLeaf"];
        } | {
            /** @constant */
            op: "bpDefault";
        } | {
            /** @constant */
            op: "designCatalog";
            field: string & (("designUrl" | "mockupUrl") | string);
        };
        FulfillmentColumn: {
            position: number;
            label: string;
            map: components["schemas"]["FulfillmentMapping"];
            editable?: boolean;
            required?: boolean;
            requiredWhen?: components["schemas"]["FulfillmentPredicate"];
            choices?: string[];
            maxLength?: number;
            /** @enum {string} */
            type?: "text" | "url";
        };
        FulfillmentDefinition: {
            /** @constant */
            language: 1;
            headerRow: number;
            dataStart: number;
            dataEnd: number;
            excludeRows: number[];
            omissions: string[];
            columns: components["schemas"]["FulfillmentColumn"][];
            lookups: {
                [key: string]: {
                    [key: string]: string;
                }[];
            };
            /** @enum {string} */
            format: "csv";
        } | {
            /** @constant */
            language: 1;
            headerRow: number;
            dataStart: number;
            dataEnd: number;
            excludeRows: number[];
            omissions: string[];
            columns: components["schemas"]["FulfillmentColumn"][];
            lookups: {
                [key: string]: {
                    [key: string]: string;
                }[];
            };
            /** @enum {string} */
            format: "xlsx";
            sheet: string;
        };
        FulfillmentVersion: {
            /** Format: uuid */
            versionId: string;
            /** Format: uuid */
            templateId: string;
            /** Format: uuid */
            supplierId: string;
            templateRevision: number;
            supplierRevision: number;
            digest: string;
            definition: components["schemas"]["FulfillmentDefinition"] | {
                /** @constant */
                language: 1;
                /** @enum {string} */
                format: "csv";
                /** @enum {string} */
                renderer: "bp-v1";
                positions: number[];
                headers: string[];
            };
            /** @description Zero only for BP without an assignment. Orders require a positive revision. */
            configurationRevision: number;
        };
        FulfillmentTemplateVersionUpdate: {
            expectedRevision: number;
            baseVersionId: string | null;
            definition: components["schemas"]["FulfillmentDefinition"];
            name?: string;
        };
        FulfillmentTemplateExample: {
            definition: components["schemas"]["FulfillmentDefinition"];
        };
        FulfillmentTemplateDraftUpdate: {
            expectedRevision: number;
            baseVersionId: string | null;
            definition: components["schemas"]["FulfillmentDefinition"];
            /** @constant */
            mappingsConfirmed: true;
        };
        FulfillmentTemplateDraft: {
            /** Format: uuid */
            draftId: string;
            revision: number;
            digest: string;
            issues: string[];
            diff: {
                fields: string[];
                columns: ({
                    /** @enum {string} */
                    kind: "added";
                    position: number;
                    label: string;
                } | {
                    /** @enum {string} */
                    kind: "removed";
                    position: number;
                    label: string;
                } | {
                    /** @enum {string} */
                    kind: "edited";
                    position: number;
                    label: string;
                    fields: string[];
                } | {
                    /** @enum {string} */
                    kind: "renamed";
                    position: number;
                    label: string;
                    previousLabel: string;
                } | {
                    /** @enum {string} */
                    kind: "moved";
                    position: number;
                    label: string;
                    from: number;
                })[];
            };
        };
        FulfillmentTemplateTest: {
            expectedRevision: number;
            /** @enum {string} */
            sample: "synthetic-order";
            sampleValues?: {
                fields?: {
                    sku?: string;
                    title?: string;
                    product?: string;
                    size?: string;
                    color?: string;
                    recipient?: string;
                    address1?: string;
                    address2?: string;
                    city?: string;
                    region?: string;
                    postalCode?: string;
                    country?: string;
                    shipping?: string;
                    designFront?: string;
                    mockupFront?: string;
                };
                manual?: {
                    [key: string]: string;
                };
            };
        };
        FulfillmentTemplatePublish: {
            expectedRevision: number;
            expectedCurrentVersionId: string | null;
            /** Format: uuid */
            testReceipt: string;
            /** @constant */
            acknowledgeDownload: true;
            /** @constant */
            acceptDiff: true;
        };
        FulfillmentPublishedVersion: {
            /** Format: uuid */
            versionId: string;
            digest: string;
            revision: number;
        };
        FulfillmentRunEdit: {
            /** Format: uuid */
            versionId: string;
            transactionId: components["schemas"]["EtsyPositiveInt64"];
            position: number;
            value: string;
        };
        FulfillmentRunChoice: {
            groupId: string;
            /** Format: uuid */
            supplierId: string;
            /** Format: uuid */
            versionId: string;
            transactionIds: components["schemas"]["EtsyPositiveInt64"][];
            edits: components["schemas"]["FulfillmentRunEdit"][];
        };
        FulfillmentRunProjectedGroup: {
            groupId: string;
            /** Format: uuid */
            supplierId: string;
            /** Format: uuid */
            versionId: string;
            transactionIds: components["schemas"]["EtsyPositiveInt64"][];
            edits: components["schemas"]["FulfillmentRunEdit"][];
            code: string;
            supplierRevision: number;
            assignmentRevision: number;
            configurationRevision: number;
            /** Format: uuid */
            templateId: string;
            templateRevision: number;
            gridDigest: string;
            headers: string[];
            grid: string[][];
            /** @description Workspace snapshot revision. Required only for groups mapped through Design Catalog; omit otherwise. */
            catalogRevision?: number;
        };
        FulfillmentRunIssue: {
            transactionId: components["schemas"]["EtsyPositiveInt64"];
            position: number;
            /** @enum {string} */
            code: "required" | "unresolved" | "invalid_choice" | "too_long" | "invalid_url" | "unsafe_text";
        };
        FulfillmentRunCreate: {
            shopId: components["schemas"]["EtsyPositiveInt64"];
            expectedConnectionRevision: number;
            selection: components["schemas"]["FulfillmentSelection"][];
        };
        FulfillmentRunUpdate: {
            expectedRevision: number;
            selection: components["schemas"]["FulfillmentSelection"][];
            groups: components["schemas"]["FulfillmentRunChoice"][];
        };
        FulfillmentRunPreviewRequest: {
            expectedRevision: number;
        };
        FulfillmentRunRemaining: {
            remaining: number;
        };
        FulfillmentRun: {
            /** Format: uuid */
            runId: string;
            shopId: components["schemas"]["EtsyPositiveInt64"];
            connectionRevision: number;
            revision: number;
            selection: components["schemas"]["FulfillmentSelection"][];
            groups: (components["schemas"]["FulfillmentRunChoice"] | components["schemas"]["FulfillmentRunProjectedGroup"])[];
            issues: components["schemas"]["FulfillmentRunIssue"][];
        };
        FulfillmentOperationKeyRequest: {
            shopId: components["schemas"]["EtsyPositiveInt64"];
        };
        FulfillmentOperationKey: {
            /** Format: uuid */
            operationId: string;
        };
        FulfillmentMembership: {
            receiptId: components["schemas"]["EtsyPositiveInt64"];
            transactionId: components["schemas"]["EtsyPositiveInt64"];
            quantity: number;
        };
        FulfillmentFinalRow: {
            receiptId: components["schemas"]["EtsyPositiveInt64"];
            transactionId: components["schemas"]["EtsyPositiveInt64"];
            quantity: number;
            cells: string[];
        };
        FulfillmentOperationFileGroup: {
            groupId: string;
            gridDigest: string;
            /** Format: uuid */
            supplierId: string;
            supplierRevision: number;
            assignmentRevision: number;
            configurationRevision: number;
            /** Format: uuid */
            versionId: string;
            rows: components["schemas"]["FulfillmentFinalRow"][];
            retryOf?: {
                /** Format: uuid */
                operationId: string;
                groupId: string;
            };
            /** @description Workspace snapshot revision. Required only for groups mapped through Design Catalog; omit otherwise. */
            catalogRevision?: number;
        };
        FulfillmentOperationEtsyGroup: {
            groupId: string;
            gridDigest: string;
            retryOf?: {
                /** Format: uuid */
                operationId: string;
                groupId: string;
            };
        };
        FulfillmentOperationConfirm: {
            /** Format: uuid */
            operationId: string;
            shopId: components["schemas"]["EtsyPositiveInt64"];
            connectionRevision: number;
            /** @enum {string} */
            source: "csv" | "xlsx";
            groups: components["schemas"]["FulfillmentOperationFileGroup"][];
        } | {
            /** Format: uuid */
            operationId: string;
            shopId: components["schemas"]["EtsyPositiveInt64"];
            connectionRevision: number;
            /** @enum {string} */
            source: "etsy";
            /** Format: uuid */
            runId: string;
            expectedRevision: number;
            groups: components["schemas"]["FulfillmentOperationEtsyGroup"][];
        };
        FulfillmentOperationGroup: {
            groupId: string;
            /** @enum {string} */
            state: "pending";
        } | {
            groupId: string;
            /** @enum {string} */
            state: "saved";
            /** Format: uuid */
            outputId: string;
        } | {
            groupId: string;
            /** @enum {string} */
            state: "failed";
            /** @enum {string} */
            code: "closed" | "stale_preview" | "connection_changed" | "already_exported" | "invalid_export" | "too_large";
        };
        FulfillmentOperationResult: {
            /** Format: uuid */
            operationId: string;
            groups: components["schemas"]["FulfillmentOperationGroup"][];
        };
        FulfillmentOperationReceipt: {
            /** Format: uuid */
            operationId: string;
            /** @enum {string} */
            state: "issued" | "closed";
        } | components["schemas"]["FulfillmentOperationResult"];
        FulfillmentOperationPage: {
            items: components["schemas"]["FulfillmentOperationReceipt"][];
            nextCursor: string | null;
        };
        FulfillmentCloseUnseen: {
            shopId: components["schemas"]["EtsyPositiveInt64"];
        };
        FulfillmentCloseGroup: {
            /** @enum {string} */
            expectedState: "pending";
        };
        FulfillmentOutputSummary: {
            /** Format: uuid */
            id: string;
            /** Format: date-time */
            exportedAt: string;
            supplier: string;
            lineCount: number;
            sha256: string;
            /** @enum {string} */
            kind: "legacy";
            versionId: null;
        } | {
            /** Format: uuid */
            id: string;
            /** Format: date-time */
            exportedAt: string;
            supplier: string;
            lineCount: number;
            sha256: string;
            /** @enum {string} */
            kind: "output";
            /** Format: uuid */
            versionId: string;
        };
        FulfillmentOutputPage: {
            items: components["schemas"]["FulfillmentOutputSummary"][];
            nextCursor: string | null;
        };
        FulfillmentOutputDetail: {
            output: components["schemas"]["FulfillmentOutputSummary"];
            rows: components["schemas"]["FulfillmentFinalRow"][];
            membership: components["schemas"]["FulfillmentMembership"][];
        };
        /** @enum {string} */
        FulfillmentField: "A" | "C" | "D" | "E" | "F" | "G" | "H" | "J" | "K" | "L" | "M" | "O" | "Q" | "AO" | "AS";
        FulfillmentBpLayout: {
            /** @constant */
            supplier: "bp";
            /** @constant */
            version: 1;
            /** @constant */
            format: "csv";
            headers: [
                "Name",
                "Email",
                "Lineitem quantity",
                "Lineitem name",
                "Lineitem sku",
                "Reference Sku",
                "Shipping Name",
                "Shipping Address1",
                "Shipping Address2",
                "Shipping City",
                "Shipping Zip",
                "Shipping Province",
                "Shipping Country",
                "Shipping Phone",
                "Design front url",
                "Design back url",
                "Mockup front url",
                "Mockup back url",
                "Design left sleeve",
                "Design right sleeve",
                "Design front oversize",
                "Design back oversize",
                "Design neck",
                "Design pouch pocket",
                "Design hood",
                "Design left hem",
                "Design right hem",
                "Design Yoke",
                "Mockup left sleeve",
                "Mockup right sleeve",
                "Mockup front oversize",
                "Mockup back oversize",
                "Mockup neck",
                "Mockup pouch pocket",
                "Mockup hood",
                "Mockup Left Hem",
                "Mockup Right Hem",
                "Mockup Yoke",
                "Unit Amount",
                "Currency",
                "Shipping method",
                "IOSS Number",
                "Store name",
                "Shipping label file",
                "Reference item id",
                "Production Service",
                "Additional Services",
                "Design Left Front Leg",
                "Design Left Back Leg",
                "Design Right Front Leg",
                "Design Right Back Leg",
                "Mockup Front Legs",
                "Mockup Back Legs",
                "Design Visor",
                "Design Left Side",
                "Design Right Side",
                "Mockup Visor",
                "Mockup Left Side",
                "Mockup Right Side",
                "Design Front Layer",
                "Design Background Layer",
                "Mockup Front Layer",
                "Mockup Background Layer"
            ];
            /** @description One-based BP v1 column positions. All other columns remain empty. */
            positions: {
                /** @constant */
                A: 1;
                /** @constant */
                C: 3;
                /** @constant */
                D: 4;
                /** @constant */
                E: 5;
                /** @constant */
                F: 6;
                /** @constant */
                G: 7;
                /** @constant */
                H: 8;
                /** @constant */
                J: 10;
                /** @constant */
                K: 11;
                /** @constant */
                L: 12;
                /** @constant */
                M: 13;
                /** @constant */
                O: 15;
                /** @constant */
                Q: 17;
                /** @constant */
                AO: 41;
                /** @constant */
                AS: 45;
            };
        };
        FulfillmentAssignment: {
            /** @constant */
            supplier: "bp";
            shopId: components["schemas"]["EtsyPositiveInt64"] | null;
            enabled: boolean;
            revision: number;
        };
        FulfillmentAssignmentUpdate: {
            shopId: components["schemas"]["EtsyPositiveInt64"];
            enabled: boolean;
            expectedRevision: number;
        };
        FulfillmentVariant: {
            name: string;
            value: string;
        };
        /** @description Omitted matchMode preserves subset matching. Exact requires all and only the configured pairs after removing explicitly ignored source labels. Labels and values are entity-decoded once, NFC-normalized, trimmed and case-sensitive. Ignored labels must be unique and disjoint from required labels. Multiple matching rules are ambiguous. */
        FulfillmentRule: {
            variants: components["schemas"]["FulfillmentVariant"][];
            sku: string;
            /** @enum {string} */
            matchMode?: "subset" | "exact";
            /** @description Exact mode only. */
            ignoredLabels?: string[];
        };
        FulfillmentMappings: {
            revision: number;
            rules: components["schemas"]["FulfillmentRule"][];
        };
        FulfillmentMappingsUpdate: {
            expectedRevision: number;
            rules: components["schemas"]["FulfillmentRule"][];
        };
        FulfillmentArtworkEntry: {
            code: string;
            /** Format: uri */
            url: string;
            /**
             * Format: uri
             * @description Optional HTTPS front mockup for file import only. Omit on replacement to clear. Etsy previews use the purchased image.
             */
            mockupFrontUrl?: string;
        };
        FulfillmentArtwork: {
            revision: number;
            entries: components["schemas"]["FulfillmentArtworkEntry"][];
        };
        FulfillmentArtworkUpdate: {
            expectedRevision: number;
            entries: components["schemas"]["FulfillmentArtworkEntry"][];
        };
        FulfillmentCatalogRow: {
            sku: string;
            product: string;
            facility: string;
            color: string;
            size: string;
        };
        FulfillmentCatalog: {
            revision: number;
            items: components["schemas"]["FulfillmentCatalogRow"][];
            nextOffset: number | null;
        };
        FulfillmentCatalogImportRequest: {
            expectedRevision: number;
            rows: components["schemas"]["FulfillmentCatalogRow"][];
        };
        FulfillmentCatalogImport: {
            /** Format: uuid */
            id: string;
            revision: number;
            rowCount: number;
            affectedSkus: string[];
            duplicateSkus: string[];
            canApply: boolean;
        };
        FulfillmentRevisionRequest: {
            expectedRevision: number;
        };
        FulfillmentIssue: {
            field: components["schemas"]["FulfillmentField"];
            /** @enum {string} */
            code: "missing_etsy_shipping" | "unknown_shipping_service" | "missing_etsy_value" | "missing_variant_rule" | "ambiguous_variant_rule" | "missing_artwork" | "unavailable_mockup" | "invalid_value" | "unsafe_formula" | "additional_address";
        };
        FulfillmentCell: {
            value: string;
            /** @enum {string} */
            source: "etsy" | "configuration" | "manual";
        };
        FulfillmentSelection: {
            receiptId: components["schemas"]["EtsyPositiveInt64"];
            transactionId: components["schemas"]["EtsyPositiveInt64"];
        };
        FulfillmentEdit: {
            receiptId: components["schemas"]["EtsyPositiveInt64"];
            transactionId: components["schemas"]["EtsyPositiveInt64"] | null;
            field: components["schemas"]["FulfillmentField"];
            value: string | null;
        };
        FulfillmentPreviewRow: {
            receiptId: components["schemas"]["EtsyPositiveInt64"];
            transactionId: components["schemas"]["EtsyPositiveInt64"];
            cells: {
                A: components["schemas"]["FulfillmentCell"];
                C: components["schemas"]["FulfillmentCell"];
                D: components["schemas"]["FulfillmentCell"];
                E: components["schemas"]["FulfillmentCell"];
                F: components["schemas"]["FulfillmentCell"];
                G: components["schemas"]["FulfillmentCell"];
                H: components["schemas"]["FulfillmentCell"];
                J: components["schemas"]["FulfillmentCell"];
                K: components["schemas"]["FulfillmentCell"];
                L: components["schemas"]["FulfillmentCell"];
                M: components["schemas"]["FulfillmentCell"];
                O: components["schemas"]["FulfillmentCell"];
                Q: components["schemas"]["FulfillmentCell"];
                AO: components["schemas"]["FulfillmentCell"];
                AS: components["schemas"]["FulfillmentCell"];
            };
            issues: components["schemas"]["FulfillmentIssue"][];
            additionalAddress: string;
        };
        FulfillmentDraft: {
            /** Format: uuid */
            id: string;
            shopId: components["schemas"]["EtsyPositiveInt64"];
            revision: number;
            connectionRevision: number;
            configurationRevision: number;
            /** @enum {string} */
            state: "editing" | "reviewed" | "ready" | "exported";
            selection: components["schemas"]["FulfillmentSelection"][];
            edits: components["schemas"]["FulfillmentEdit"][];
            rows: components["schemas"]["FulfillmentPreviewRow"][];
            batchId: string | null;
            previewComplete: boolean;
            remainingReceiptIds: components["schemas"]["EtsyPositiveInt64"][];
        };
        /** @description Selected receipt facts only. Nonempty Etsy API fields remain authoritative; explicit manual edits win. Empty fields supply no fallback or conflict. */
        FulfillmentImportedShipping: {
            name?: string;
            firstLine?: string;
            secondLine?: string;
            city?: string;
            postalCode?: string;
            state?: string;
            countryCode?: string;
        };
        /** @description One selected item, never a raw file or unselected customer record. Omit variants when parsing is ambiguous; canonical structured Etsy variants then apply. Non-routing personalization differences do not conflict when both mappings resolve to the same SKU. */
        FulfillmentImportedFact: {
            receiptId: components["schemas"]["EtsyPositiveInt64"];
            transactionId: components["schemas"]["EtsyPositiveInt64"];
            shipping?: components["schemas"]["FulfillmentImportedShipping"];
            variants?: components["schemas"]["FulfillmentVariant"][];
        };
        FulfillmentDraftCreate: {
            shopId: components["schemas"]["EtsyPositiveInt64"];
            expectedConnectionRevision: number;
            selection: components["schemas"]["FulfillmentSelection"][];
            /** @description Optional selected-only facts. Existing response shapes and source enums stay unchanged; a source of etsy does not distinguish API from file. Material API/file disagreement blocks the affected field with invalid_value until an explicit manual edit. Exact Etsy identity is revalidated at preview and export. */
            importedFacts?: components["schemas"]["FulfillmentImportedFact"][];
        };
        FulfillmentDraftUpdate: {
            expectedRevision: number;
            selection?: components["schemas"]["FulfillmentSelection"][];
            edits?: components["schemas"]["FulfillmentEdit"][];
            /** @description When present, replaces all stored imported facts; [] clears them. Omission retains facts for the remaining selection. Changes invalidate preview and export preflight. Duplicate/unselected items or inconsistent nonempty sibling shipping facts reject atomically. */
            importedFacts?: components["schemas"]["FulfillmentImportedFact"][];
        };
        FulfillmentFileExportValues: {
            A: components["schemas"]["EtsyPositiveInt64"];
            C: string;
            D: string;
            E: string;
            F: string;
            G: string;
            H: string;
            J: string;
            K: string;
            L: string;
            M: string;
            /** Format: uri */
            O: string;
            /** Format: uri */
            Q: string;
            /** @enum {string} */
            AO: "standard" | "express";
            AS: components["schemas"]["EtsyPositiveInt64"];
        };
        FulfillmentFileExportRow: {
            receiptId: components["schemas"]["EtsyPositiveInt64"];
            transactionId: components["schemas"]["EtsyPositiveInt64"];
            values: components["schemas"]["FulfillmentFileExportValues"];
        };
        FulfillmentFileExportRequest: {
            shopId: components["schemas"]["EtsyPositiveInt64"];
            expectedConfigurationRevision: number;
            /** Format: uuid */
            idempotencyKey: string;
            rows: components["schemas"]["FulfillmentFileExportRow"][];
        };
        FulfillmentExportRequest: {
            expectedRevision: number;
            /** Format: uuid */
            idempotencyKey: string;
        };
        FulfillmentExportResult: {
            /** @constant */
            state: "validating";
            remainingReceiptIds: components["schemas"]["EtsyPositiveInt64"][];
        } | {
            /** @constant */
            state: "exported";
            batch: components["schemas"]["FulfillmentBatch"];
        };
        FulfillmentBatch: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            draftId: string;
            shopId: components["schemas"]["EtsyPositiveInt64"];
            /** @constant */
            supplier: "bp";
            /** Format: date-time */
            exportedAt: string;
            orderCount: number;
            itemCount: number;
            csvSha256: string;
        };
        FulfillmentBatchDetail: {
            batch: components["schemas"]["FulfillmentBatch"];
            rows: components["schemas"]["FulfillmentPreviewRow"][];
        };
        FulfillmentBatchList: {
            items: components["schemas"]["FulfillmentBatch"][];
            nextCursor: string | null;
        };
        FulfillmentDeliveryLocality: {
            city: string | null;
            state: string | null;
            country: string | null;
        };
        FulfillmentPickerThumbnail: {
            listingId: components["schemas"]["EtsyPositiveInt64"];
            imageId: components["schemas"]["EtsyPositiveInt64"];
            /** Format: uri */
            url: string;
        };
        FulfillmentPickerDetails: {
            thumbnail: components["schemas"]["FulfillmentPickerThumbnail"] | null;
            shippingMethod: string | null;
            shippingUpgrade: string | null;
        };
        FulfillmentPickerItem: {
            receiptId: components["schemas"]["EtsyPositiveInt64"];
            transactionId: components["schemas"]["EtsyPositiveInt64"];
            title: string | null;
            sku: string | null;
            quantity: string | null;
            variants: components["schemas"]["FulfillmentVariant"][];
            previousBatchId: string | null;
            details?: components["schemas"]["FulfillmentPickerDetails"];
        };
        FulfillmentPickerOrder: {
            receiptId: components["schemas"]["EtsyPositiveInt64"];
            status: string | null;
            isPaid: boolean | null;
            isShipped: boolean | null;
            items: components["schemas"]["FulfillmentPickerItem"][];
            deliveryLocality?: components["schemas"]["FulfillmentDeliveryLocality"];
            /** @description Exact Unix creation second; present only for sort=newest, nonincreasing within the page and no later than maxCreated. Same-second distinct receipt IDs may appear in either order. */
            createdAt?: components["schemas"]["EtsyPositiveInt64"];
        };
        FulfillmentOrders: {
            shopId: components["schemas"]["EtsyPositiveInt64"];
            connectionRevision: number;
            count: components["schemas"]["EtsyNonnegativeInt64"];
            offset: components["schemas"]["EtsyNonnegativeInt64"];
            maxCreated: components["schemas"]["EtsyPositiveInt64"];
            nextOffset: components["schemas"]["EtsyNonnegativeInt64"] | null;
            orders: components["schemas"]["FulfillmentPickerOrder"][];
        };
        FulfillmentMappingPreviewRequest: {
            variants: components["schemas"]["FulfillmentVariant"][];
            etsySku: string;
        };
        FulfillmentMappingPreview: {
            revision: number;
            sku: string;
            artworkUrl: string;
            designCode: string | null;
            issues: components["schemas"]["FulfillmentIssue"][];
        };
        Unauthorized: {
            /** @constant */
            status: "unauthorized";
        };
        Liveness: {
            /** @constant */
            status: "ok";
        };
        Ready: {
            /** @constant */
            status: "ready";
            /** @constant */
            database: "up";
            /** @constant */
            migrations: "current";
        };
        Degraded: {
            /** @constant */
            status: "degraded";
            /** @enum {string} */
            reason: "database_unavailable" | "database_timeout" | "migrations_pending";
        };
        EtsyShopLookupResponse: {
            query: string;
            /** @enum {string} */
            outcome: "exact" | "choose" | "not_found" | "incomplete";
            items: components["schemas"]["EtsyShopLookupItem"][];
            page: components["schemas"]["EtsyShopLookupPage"];
            /** @constant */
            ownershipVerified: false;
            /** Format: date-time */
            observedAt: string;
        };
        EtsyShopLookupItem: {
            /** @description Lossless positive decimal int64, at most9223372036854775807; never a JavaScript number. */
            shopId: string;
            shopName: string;
            /**
             * Format: uri
             * @description Locally derived from validated shopName; never an upstream URL.
             */
            shopUrl: string;
            /** @enum {string} */
            match: "exact" | "candidate";
        };
        EtsyShopLookupPage: {
            /** @enum {integer} */
            offset: 0 | 20 | 40 | 60 | 80;
            /** @constant */
            limit: 20;
            /** @description Lossless nonnegative decimal int64, at most9223372036854775807. */
            providerCount: string;
            /** @description True only when offset0 covers the entire declared result set after strict validation; identical duplicates may collapse, conflicting same-ID names fail. */
            complete: boolean;
            /** @description Compare providerCount against offset plus original result-window length before deduplication. */
            hasMore: boolean;
            /**
             * @description offset+20 only when hasMore and below100, otherwise null.
             * @enum {integer|null}
             */
            nextOffset: 20 | 40 | 60 | 80 | null;
            /** @description More provider results exist but another fixed page would reach/exceed the100-candidate cap. */
            truncated: boolean;
        };
        EtsyConnection: {
            /** Format: uuid */
            connectionId: string | null;
            /** @enum {string} */
            state: "unconnected" | "verification_pending" | "active" | "reconnect_required" | "refresh_unknown" | "disconnected";
            revision: number;
            shopId: string | null;
            etsyUserId: string | null;
            /** Format: date-time */
            verifiedAt: string | null;
            /** Format: date-time */
            observedAt: string | null;
            /** @description Persisted consent/refresh phase; expired submitted work is reported unknown without reconciliation writes or provider requests */
            attemptPhase: string | null;
            outcome: string | null;
        };
        EtsyInvitation: {
            /** Format: uuid */
            id: string;
            shopId: string;
            /** @enum {string} */
            state: "pending" | "in_progress" | "connected" | "declined" | "expired" | "cancelled" | "failed" | "outcome_unknown";
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            expiresAt: string;
        };
        EtsyInvitationPage: {
            items: components["schemas"]["EtsyInvitation"][];
            /** Format: uuid */
            nextCursor: string | null;
            connection: components["schemas"]["EtsyConnection"];
        };
        EtsyCreateInvitation: {
            expectedShopId: string;
            expectedRevision: number;
            /** Format: uuid */
            idempotencyKey: string;
        };
        EtsyCreatedInvitation: {
            /** Format: uuid */
            invitationId: string;
            revision: number;
            /** Format: date-time */
            expiresAt: string;
            /**
             * Format: uri
             * @description Secret invitation fragment; never retained in tables, logs or idempotency replays
             */
            shareUrl?: string;
        };
        EtsyMutation: {
            expectedRevision: number;
            /** Format: uuid */
            idempotencyKey: string;
        };
        EtsyDisposition: {
            revision: number;
            localDisconnected: boolean;
            /** @enum {string} */
            providerRevocation: "not_confirmed";
        };
        EtsyShopObservation: {
            etsyUserId: string;
            shopId: string;
            shopName: string;
            currencyCode: string;
            /** Format: uuid */
            connectionId: string;
            revision: number;
            /** Format: date-time */
            observedAt: string;
        };
        /** @description Exact signed int64 decimal, bounded to -9223372036854775808 through 9223372036854775807. */
        EtsyInt64: string;
        /** @description Exact decimal integer from 0 through 9223372036854775807. */
        EtsyNonnegativeInt64: string;
        /** @description Exact decimal integer from 1 through 9223372036854775807. */
        EtsyPositiveInt64: string;
        EtsyOrderItemsRequest: {
            expectedRevision: number;
            receiptId: components["schemas"]["EtsyPositiveInt64"];
        };
        EtsyItemMoney: {
            amount?: components["schemas"]["EtsyInt64"];
            divisor?: components["schemas"]["EtsyNonnegativeInt64"];
            currency_code?: string;
        };
        EtsyItemVariation: {
            property_id?: components["schemas"]["EtsyInt64"];
            value_id?: string | null;
            formatted_name?: string;
            formatted_value?: string;
            question_id?: string | null;
            /** @enum {string|null} */
            mime_type?: "image/jpeg" | "image/png" | "image/gif" | "image/svg+xml" | "image/heif" | "image/heic" | "application/pdf" | null;
        };
        EtsyItemProductData: {
            property_id?: components["schemas"]["EtsyPositiveInt64"];
            property_name?: string | null;
            scale_id?: string | null;
            scale_name?: string | null;
            value_ids?: components["schemas"]["EtsyPositiveInt64"][];
            values?: string[];
        };
        EtsyOrderItem: {
            transaction_id: components["schemas"]["EtsyPositiveInt64"];
            title?: string | null;
            description?: string | null;
            seller_user_id?: components["schemas"]["EtsyPositiveInt64"];
            buyer_user_id?: components["schemas"]["EtsyPositiveInt64"];
            /** @description Exact int64 epoch seconds, minimum 946684800. */
            create_timestamp?: string;
            /** @description Exact int64 epoch seconds, minimum 946684800. */
            created_timestamp?: string;
            /** @description Exact int64 epoch seconds, minimum 946684800. */
            paid_timestamp?: string | null;
            /** @description Exact int64 epoch seconds, minimum 946684800. */
            shipped_timestamp?: string | null;
            quantity?: components["schemas"]["EtsyNonnegativeInt64"];
            listing_image_id?: string | null;
            receipt_id: components["schemas"]["EtsyPositiveInt64"];
            is_digital?: boolean;
            file_data?: string;
            listing_id?: string | null;
            transaction_type?: string;
            product_id?: string | null;
            sku?: string | null;
            price?: components["schemas"]["EtsyItemMoney"];
            shipping_cost?: components["schemas"]["EtsyItemMoney"];
            variations?: components["schemas"]["EtsyItemVariation"][];
            product_data?: components["schemas"]["EtsyItemProductData"][] | null;
            shipping_profile_id?: string | null;
            min_processing_days?: string | null;
            max_processing_days?: string | null;
            shipping_method?: string | null;
            shipping_upgrade?: string | null;
            /** @description Exact int64 epoch seconds, minimum 946684800. */
            expected_ship_date?: string | null;
            buyer_coupon?: number;
            shop_coupon?: number;
        };
        EtsyOrderItemsResponse: {
            shopId: components["schemas"]["EtsyPositiveInt64"];
            receiptId: components["schemas"]["EtsyPositiveInt64"];
            revision: number;
            count: components["schemas"]["EtsyNonnegativeInt64"];
            results: components["schemas"]["EtsyOrderItem"][];
        };
        /**
         * @description Presence and basic documented type validity only, never an address, contact, cost or date value.
         * @enum {string}
         */
        EtsyShippingPresence: "populated" | "null" | "blank" | "missing" | "invalid";
        EtsyShippingFields: {
            name: components["schemas"]["EtsyShippingPresence"];
            first_line: components["schemas"]["EtsyShippingPresence"];
            second_line: components["schemas"]["EtsyShippingPresence"];
            city: components["schemas"]["EtsyShippingPresence"];
            state: components["schemas"]["EtsyShippingPresence"];
            zip: components["schemas"]["EtsyShippingPresence"];
            country_iso: components["schemas"]["EtsyShippingPresence"];
            formatted_address: components["schemas"]["EtsyShippingPresence"];
            total_shipping_cost: components["schemas"]["EtsyShippingPresence"];
        };
        EtsyShippingItem: {
            transaction_id: components["schemas"]["EtsyPositiveInt64"];
            receipt_id: components["schemas"]["EtsyPositiveInt64"];
            shipping_method: components["schemas"]["EtsyShippingPresence"];
            shipping_upgrade: components["schemas"]["EtsyShippingPresence"];
            shipping_cost: components["schemas"]["EtsyShippingPresence"];
            expected_ship_date: components["schemas"]["EtsyShippingPresence"];
        };
        EtsyShippingReceipt: {
            receipt_id: components["schemas"]["EtsyPositiveInt64"];
            fields: components["schemas"]["EtsyShippingFields"];
            /** @enum {string} */
            transactions: "populated" | "empty" | "null" | "missing" | "invalid";
            items: components["schemas"]["EtsyShippingItem"][];
        };
        /** @description Only found includes receipt. Only not_attempted includes reason. not_found on the list means absent from the complete bounded creation-second window, not globally absent. window_incomplete means absent from a truncated five-receipt window; no next page is requested. */
        EtsyShippingSource: {
            /** @enum {string} */
            outcome: "found" | "not_found" | "window_incomplete" | "not_attempted";
            /** @enum {string} */
            reason?: "single_not_found" | "created_timestamp_unavailable";
            receipt?: components["schemas"]["EtsyShippingReceipt"];
        };
        EtsyShippingCheckResponse: {
            shopId: components["schemas"]["EtsyPositiveInt64"];
            receiptId: components["schemas"]["EtsyPositiveInt64"];
            revision: number;
            getShopReceipt: components["schemas"]["EtsyShippingSource"];
            getShopReceipts: components["schemas"]["EtsyShippingSource"];
        };
        EtsyOrdersRequest: {
            expectedRevision: number;
            limit: number;
            offset: components["schemas"]["EtsyNonnegativeInt64"];
            /** @description Null only at offset0 selects server time once; echo the returned decimal cutoff on continuation. Explicit cutoff must be at least 946684800 and no later than server time. */
            maxCreated: string | null;
        };
        EtsyOrderWithItems: {
            receipt_id: components["schemas"]["EtsyPositiveInt64"];
            /** @enum {string} */
            status?: "paid" | "completed" | "open" | "payment processing" | "canceled" | "fully refunded" | "partially refunded";
            is_paid?: boolean;
            is_shipped?: boolean;
            create_timestamp: components["schemas"]["EtsyPositiveInt64"];
            transactions: components["schemas"]["EtsyOrderItem"][];
        };
        EtsyOrdersResponse: {
            shopId: components["schemas"]["EtsyPositiveInt64"];
            revision: number;
            count: components["schemas"]["EtsyNonnegativeInt64"];
            limit: number;
            offset: components["schemas"]["EtsyNonnegativeInt64"];
            maxCreated: components["schemas"]["EtsyPositiveInt64"];
            nextOffset: string | null;
            results: components["schemas"]["EtsyOrderWithItems"][];
        };
        EtsySampleRequest: {
            /** @enum {string} */
            resource: "listings" | "orders" | "shipping_profiles" | "processing_profiles" | "transactions";
            expectedRevision: number;
            limit: number;
        };
        EtsySampleListing: {
            listing_id: string;
            title: string | null;
            state: string | null;
            quantity: number | null;
        };
        EtsySampleOrder: {
            receipt_id: string;
            status: string | null;
            is_paid: boolean | null;
            is_shipped: boolean | null;
        };
        EtsySampleListings: {
            /** @enum {string} */
            resource: "listings";
            shopId: string;
            revision: number;
            count: number;
            results: components["schemas"]["EtsySampleListing"][];
        };
        EtsySampleOrders: {
            /** @enum {string} */
            resource: "orders";
            shopId: string;
            revision: number;
            count: number;
            results: components["schemas"]["EtsySampleOrder"][];
        };
        EtsySampleShippingProfile: {
            shipping_profile_id: string;
            title: string | null;
            origin_country_iso: string | null;
        };
        EtsySampleShippingProfiles: {
            /** @enum {string} */
            resource: "shipping_profiles";
            shopId: string;
            revision: number;
            count: number;
            results: components["schemas"]["EtsySampleShippingProfile"][];
        };
        EtsySampleProcessingProfile: {
            readiness_state_id: string;
            readiness_state: string | null;
            min_processing_days: number | null;
            max_processing_days: number | null;
        };
        EtsySampleProcessingProfiles: {
            /** @enum {string} */
            resource: "processing_profiles";
            shopId: string;
            revision: number;
            count: number;
            results: components["schemas"]["EtsySampleProcessingProfile"][];
        };
        EtsySampleTransaction: {
            transaction_id: string;
            receipt_id: string;
            title: string | null;
            quantity: number | null;
        };
        EtsySampleTransactions: {
            /** @enum {string} */
            resource: "transactions";
            shopId: string;
            revision: number;
            count: number;
            results: components["schemas"]["EtsySampleTransaction"][];
        };
        EtsySampleResponse: components["schemas"]["EtsySampleListings"] | components["schemas"]["EtsySampleOrders"] | components["schemas"]["EtsySampleShippingProfiles"] | components["schemas"]["EtsySampleProcessingProfiles"] | components["schemas"]["EtsySampleTransactions"];
        EtsyReadVerification: {
            /** Format: uuid */
            connectionId: string;
            shopId: string;
            revision: number;
            /** Format: date-time */
            observedAt: string;
            listings: components["schemas"]["EtsyReadCheck"];
            receipts: components["schemas"]["EtsyReadCheck"];
        };
        EtsyReadCheck: {
            /** @enum {string} */
            outcome: "success" | "provider_denied" | "rate_limited" | "unconfirmed" | "not_attempted";
            /** @description Confirmed HTTP response status, including incomplete or malformed bodies; null means no response status was received or no call was attempted. */
            providerStatus: number | null;
            retryAfterSeconds?: number;
        };
        AppError: {
            /** @enum {string} */
            code: "invalid_request" | "unauthenticated" | "forbidden" | "not_found" | "revision_conflict" | "stale_preview" | "already_exported" | "invalid_export" | "too_large" | "duplicate_mapping" | "duplicate_artwork" | "catalog_conflict" | "last_owner" | "invitation_conflict" | "account_conflict" | "delivery_unavailable" | "dependency_unavailable" | "bootstrap_conflict" | "configuration_unavailable" | "upstream_unavailable" | "upstream_rate_limited" | "reconnect_required" | "outcome_unknown" | "connection_changed" | "connection_busy";
            retryAfterSeconds?: number;
            /** Format: uuid */
            requestId: string;
        };
        AppProfile: {
            /** Format: uuid */
            userId: string;
            /** @description Trimmed nonblank Unicode name; reject control characters and malformed Unicode. */
            displayName: string;
            revision: number;
        };
        AppWorkspace: {
            /** Format: uuid */
            id: string;
            /** @description Trimmed nonblank Unicode name; reject control characters and malformed Unicode. */
            displayName: string;
            revision: number;
        };
        AppMember: {
            /** Format: uuid */
            userId: string;
            /** @description Trimmed nonblank Unicode name; reject control characters and malformed Unicode. */
            displayName: string;
            /** @enum {string} */
            role: "owner" | "member";
            /** @enum {string} */
            status: "active" | "disabled";
            revision: number;
        };
        AppMe: {
            profile: components["schemas"]["AppProfile"];
            /** Format: email */
            readonly email: string;
            workspace: components["schemas"]["AppWorkspace"];
            membership: components["schemas"]["AppMember"];
            capabilities: ("profile.read.self" | "profile.update.self" | "team.read" | "team.invite" | "team.invite.manage" | "team.role.assign" | "team.membership.manage" | "team.account.create" | "workspace.read" | "workspace.update" | "audit.read" | "etsy.connection.read" | "etsy.connection.manage")[];
        };
        AppNamePatch: {
            /** @description Trimmed nonblank Unicode name; reject control characters and malformed Unicode. */
            displayName: string;
            revision: number;
        };
        AppMemberPatch: {
            /** @enum {string} */
            role?: "owner" | "member";
            /** @enum {string} */
            status?: "active" | "disabled";
            revision: number;
        } | unknown | unknown;
        AppProfileResult: {
            profile: components["schemas"]["AppProfile"];
        };
        AppWorkspaceResult: {
            workspace: components["schemas"]["AppWorkspace"];
        };
        AppMemberResult: {
            member: components["schemas"]["AppMember"];
        };
        AppAccountCreate: {
            /** Format: email */
            email: string;
            /** @description Transient initial password; never normalized, returned or persisted by the application. Auth enforces password policy. */
            password: string;
            /** @description Trim surrounding whitespace, require 1–100 Unicode code points, reject controls and malformed Unicode before Auth. Replays bind the validated initial value and never overwrite the current profile. */
            displayName: string;
            /** @enum {string} */
            role: "owner" | "member";
            /** Format: uuid */
            idempotencyKey: string;
        };
        AppAccountReconcile: {
            /** Format: uuid */
            idempotencyKey: string;
        };
        AppAccountResult: {
            /** Format: uuid */
            idempotencyKey: string;
            /** @constant */
            outcome: "complete";
            member: components["schemas"]["AppMember"];
        } | {
            /** Format: uuid */
            idempotencyKey: string;
            /** @enum {string} */
            outcome: "incomplete" | "unknown";
            member: null;
        };
        AppInvitation: {
            /** Format: uuid */
            id: string;
            /** Format: email */
            email: string;
            /** @constant */
            role: "member";
            /** @enum {string} */
            status: "pending" | "accepted" | "revoked" | "expired";
            /** @enum {string} */
            delivery: "pending" | "confirmed" | "failed" | "unknown";
            revision: number;
            /** Format: date-time */
            expiresAt: string;
        };
        AppInvitationResult: {
            invitation: components["schemas"]["AppInvitation"];
        };
        AppInvitationCreate: {
            /** Format: email */
            email: string;
            /** Format: uuid */
            idempotencyKey: string;
        };
        AppInvitationReinvite: {
            /** Format: uuid */
            idempotencyKey: string;
            revision: number;
        };
        AppInvitationRevoke: {
            revision: number;
        };
        AppInvitationAccept: {
            /** @description Trimmed nonblank Unicode name; reject control characters and malformed Unicode. */
            displayName: string;
        };
        AppAuditEvent: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            actorUserId: string;
            /** @enum {string} */
            action: "workspace.bootstrap" | "profile.update" | "workspace.update" | "membership.update" | "account.create" | "invitation.create" | "invitation.revoke" | "invitation.accept" | "invitation.delivery" | "invitation.reconcile" | "etsy.invitation.create" | "etsy.invitation.cancel" | "etsy.attempt.start" | "etsy.callback" | "etsy.sync" | "etsy.refresh" | "etsy.disconnect" | "etsy.prune";
            /** Format: uuid */
            targetId: string;
            /** @enum {string} */
            outcome: "accepted" | "confirmed" | "failed" | "unknown";
            /** Format: uuid */
            requestId: string;
            /** Format: date-time */
            occurredAt: string;
            beforeRevision: number | null;
            afterRevision: number | null;
            /** @enum {string|null} */
            beforeRole: "owner" | "member" | null;
            /** @enum {string|null} */
            afterRole: "owner" | "member" | null;
            /** @enum {string|null} */
            beforeStatus: "active" | "disabled" | null;
            /** @enum {string|null} */
            afterStatus: "active" | "disabled" | null;
        };
        AppMemberPage: {
            items: components["schemas"]["AppMember"][];
            /** Format: uuid */
            nextCursor: string | null;
        };
        AppInvitationPage: {
            items: components["schemas"]["AppInvitation"][];
            /** Format: uuid */
            nextCursor: string | null;
        };
        AppAuditEventPage: {
            items: components["schemas"]["AppAuditEvent"][];
            /** Format: uuid */
            nextCursor: string | null;
        };
    };
    responses: {
        /** @description Generic Vercel denial before database work. */
        Unauthorized: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Unauthorized"];
            };
        };
        /** @description Strict input validation failed. */
        AppBadRequest: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["AppError"];
            };
        };
        /** @description Invalid technical key or user authentication/session. */
        AppUnauthorized: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Unauthorized"] | components["schemas"]["AppError"];
            };
        };
        /** @description Current membership/capability denied. */
        AppForbidden: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["AppError"];
            };
        };
        /** @description Unknown or inaccessible scoped object. */
        AppNotFound: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["AppError"];
            };
        };
        /** @description Revision, invitation, ownership or idempotency conflict. */
        AppConflict: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["AppError"];
            };
        };
        /** @description Dependency unavailable or outcome uncertain; do not blindly retry delivery. */
        AppUnavailable: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["AppError"];
            };
        };
    };
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    getFulfillmentProductTypePage: {
        parameters: {
            query?: {
                cursor?: string;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description All saved product types, including disabled records. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentProductTypePage"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    getFulfillmentProductTypePolicyPage: {
        parameters: {
            query?: {
                cursor?: string;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Enabled NFC lowercase comparison keys. Configured means any saved row exists, even if all are disabled. Apply only after the last page. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentProductTypePolicyPage"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    putFulfillmentProductType: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentProductTypeUpdate"];
            };
        };
        responses: {
            /** @description Save a trimmed product key and enablement. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentProductType"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    getFulfillmentDesignCatalogPage: {
        parameters: {
            query?: {
                cursor?: string;
                limit?: number;
                status?: "all" | "active" | "archived";
                q?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Catalogs with active design counts. Search by name. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentDesignCatalogPage"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    importFulfillmentDesigns: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentDesignImport"];
            };
        };
        responses: {
            /** @description Import counts and at most one issue per invalid row. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentDesignImportResult"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    putFulfillmentDesignCatalog: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentDesignCatalogUpdate"];
            };
        };
        responses: {
            /** @description Save a catalog without changing child flags. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentDesignCatalog"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    getFulfillmentDesignPage: {
        parameters: {
            query?: {
                cursor?: string;
                limit?: number;
                status?: "all" | "active" | "archived";
                q?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Designs in this catalog. Search by name or code. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentDesignPage"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    putFulfillmentDesign: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                designId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentDesignUpdate"];
            };
        };
        responses: {
            /** @description Save a design against its parent row revision. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentDesign"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    getFulfillmentDesignAssetPage: {
        parameters: {
            query?: {
                cursor?: string;
                limit?: number;
                revision?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Active designs in active catalogs only. Optional revision pins the workspace snapshot. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentDesignAssetPage"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    createFulfillmentRun: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentRunCreate"];
            };
        };
        responses: {
            /** @description Create an Etsy run for up to 20 distinct whole transaction lines. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentRun"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    readFulfillmentRun: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Read the current actor’s run in the connected shop. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentRun"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    updateFulfillmentRun: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentRunUpdate"];
            };
        };
        responses: {
            /** @description Replace selection and ordered groups. Assign each selected transaction exactly once, preserving order within groups. Edits bind version, transaction and position. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentRun"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    previewFulfillmentRun: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentRunPreviewRequest"];
            };
        };
        responses: {
            /** @description Refresh up to four lines per call. A complete preview advances the revision; resolve issues before confirming. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentRun"];
                };
            };
            /** @description Continue the same preview revision until complete. */
            202: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentRunRemaining"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            /** @description upstream_rate_limited; retryAfterSeconds is optional. */
            429: {
                headers: {
                    "Cache-Control": "private, no-store";
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    issueFulfillmentOperationKey: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentOperationKeyRequest"];
            };
        };
        responses: {
            /** @description Issue a key scoped to the current actor and shop before confirmation. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentOperationKey"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    listFulfillmentOperationPage: {
        parameters: {
            query: {
                shopId: components["schemas"]["EtsyPositiveInt64"];
                cursor?: string;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Newest first; pass nextCursor unchanged for this actor and shop. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentOperationPage"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    confirmFulfillmentOperationResult: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentOperationConfirm"];
            };
        };
        responses: {
            /** @description Reserve the exact manifest and process up to four pending groups per call. At most 20 distinct lines overall. A terminal receipt can include failed groups. Recover unknown outcomes by key, not a new confirmation. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentOperationResult"];
                };
            };
            /** @description Pending groups remain. Continue with the identical operation manifest. */
            202: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentOperationResult"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            /** @description upstream_rate_limited; retryAfterSeconds is optional. */
            429: {
                headers: {
                    "Cache-Control": "private, no-store";
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    readFulfillmentOperationReceipt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Recover the issued, closed or reserved receipt for this actor and connected shop. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentOperationReceipt"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    closeUnseenFulfillmentOperationReceipt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentCloseUnseen"];
            };
        };
        responses: {
            /** @description Close an issued key only; return the existing receipt if already reserved or closed. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentOperationReceipt"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    closeGroupFulfillmentOperationResult: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentCloseGroup"];
            };
        };
        responses: {
            /** @description Close a pending group without changing terminal outcomes. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentOperationResult"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    listFulfillmentOutputPage: {
        parameters: {
            query: {
                shopId: components["schemas"]["EtsyPositiveInt64"];
                cursor?: string;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description List authorized legacy and dynamic originals newest first. Reuse nextCursor only in this shop. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentOutputPage"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    readFulfillmentOutputDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Read the immutable rows and verified purchased-line membership. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentOutputDetail"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    downloadFulfillmentOutputFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Original bytes, at most 2 MiB. Check size, SHA-256, media type and filename before saving. */
            200: {
                headers: {
                    "Cache-Control": "private, no-store";
                    "Content-Disposition": string;
                    "Content-Length": number;
                    "X-Content-SHA256": string;
                    "X-Content-Type-Options": "nosniff";
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": string;
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            /** @description too_large: reduce the request or response size. JSON requests are capped at 512 KiB; responses at 2 MiB. */
            413: {
                headers: {
                    "Cache-Control": "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    getFulfillmentDirectory: {
        parameters: {
            query?: {
                /** @description Required unless view=management. When supplied, must identify the active connected shop. */
                shopId?: components["schemas"]["EtsyPositiveInt64"];
                limit?: number;
                cursor?: string;
                view?: "management";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Directory */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentDirectory"];
                };
            };
            413: components["responses"]["AppBadRequest"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    getFulfillmentVersion: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Version */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentVersion"];
                };
            };
            413: components["responses"]["AppBadRequest"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    putFulfillmentSupplier: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                supplierId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentSupplierUpdate"];
            };
        };
        responses: {
            /** @description Supplier */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentSupplier"];
                };
            };
            413: components["responses"]["AppBadRequest"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    putFulfillmentShopAssignment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                supplierId: string;
                shopId: components["schemas"]["EtsyPositiveInt64"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentShopAssignmentUpdate"];
            };
        };
        responses: {
            /** @description ShopAssignment */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentShopAssignment"];
                };
            };
            413: components["responses"]["AppBadRequest"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    putFulfillmentTemplateVersion: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                supplierId: string;
                templateId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentTemplateVersionUpdate"];
            };
        };
        responses: {
            /** @description PublishedVersion */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentPublishedVersion"];
                };
            };
            413: components["responses"]["AppBadRequest"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    postFulfillmentTemplateExample: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentTemplateExample"];
            };
        };
        responses: {
            /** @description Example only; no receipt or publication */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    "X-Content-SHA256": string;
                    "Content-Length": number;
                    "Content-Disposition": "attachment; filename=\"sample.csv\"" | "attachment; filename=\"sample.xlsx\"";
                    "X-Content-Type-Options": "nosniff";
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": string;
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            413: components["responses"]["AppBadRequest"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    putFulfillmentTemplate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                supplierId: string;
                templateId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentTemplateUpdate"];
            };
        };
        responses: {
            /** @description Template */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentTemplate"];
                };
            };
            413: components["responses"]["AppBadRequest"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    putFulfillmentTemplateDraft: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                templateId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentTemplateDraftUpdate"];
            };
        };
        responses: {
            /** @description TemplateDraft */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentTemplateDraft"];
                };
            };
            413: components["responses"]["AppBadRequest"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    postFulfillmentTemplateTest: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentTemplateTest"];
            };
        };
        responses: {
            /** @description Synthetic sample only */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    "X-Test-Receipt": string;
                    "X-Content-SHA256": string;
                    "Content-Length": number;
                    "Content-Disposition": "attachment; filename=\"sample.csv\"" | "attachment; filename=\"sample.xlsx\"";
                    "X-Content-Type-Options": "nosniff";
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": string;
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            413: components["responses"]["AppBadRequest"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    postFulfillmentPublishedVersion: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentTemplatePublish"];
            };
        };
        responses: {
            /** @description PublishedVersion */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentPublishedVersion"];
                };
            };
            413: components["responses"]["AppBadRequest"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    getFulfillmentBpLayout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description BP v1 layout */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentBpLayout"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    getFulfillmentAssignment: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentAssignment"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    putFulfillmentAssignment: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentAssignmentUpdate"];
            };
        };
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentAssignment"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    getFulfillmentMappings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentMappings"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    putFulfillmentMappings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentMappingsUpdate"];
            };
        };
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentMappings"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    getFulfillmentArtwork: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentArtwork"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    putFulfillmentArtwork: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentArtworkUpdate"];
            };
        };
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentArtwork"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    previewFulfillmentMapping: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentMappingPreviewRequest"];
            };
        };
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentMappingPreview"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    getFulfillmentCatalog: {
        parameters: {
            query?: {
                offset?: number;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentCatalog"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    createFulfillmentCatalogImport: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentCatalogImportRequest"];
            };
        };
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentCatalogImport"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    applyFulfillmentCatalogImport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentRevisionRequest"];
            };
        };
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentCatalog"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    getFulfillmentOrders: {
        parameters: {
            query: {
                shopId: components["schemas"]["EtsyPositiveInt64"];
                expectedConnectionRevision: number;
                limit?: number;
                offset?: components["schemas"]["EtsyNonnegativeInt64"];
                maxCreated?: components["schemas"]["EtsyPositiveInt64"];
                include?: "picker_details";
                sort?: "newest";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentOrders"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    createFulfillmentDraft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentDraftCreate"];
            };
        };
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentDraft"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    getFulfillmentDraft: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentDraft"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    updateFulfillmentDraft: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentDraftUpdate"];
            };
        };
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentDraft"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    previewFulfillmentDraft: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentRevisionRequest"];
            };
        };
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentDraft"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    exportFulfillmentDraft: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentExportRequest"];
            };
        };
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentExportResult"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    exportFulfillmentFile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentFileExportRequest"];
            };
        };
        responses: {
            /** @description Original or newly created immutable batch */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentBatch"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    listFulfillmentBatches: {
        parameters: {
            query?: {
                cursor?: string;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentBatchList"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    getFulfillmentBatch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FulfillmentBatchDetail"];
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    downloadFulfillmentBatch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful operation */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": string;
                };
            };
            default: components["responses"]["AppBadRequest"];
        };
    };
    getLiveness: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Liveness */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Liveness"];
                };
            };
            401: components["responses"]["Unauthorized"];
        };
    };
    getReadiness: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Ready */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Ready"];
                };
            };
            401: components["responses"]["Unauthorized"];
            /** @description Degraded */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Degraded"];
                };
            };
        };
    };
    getEtsyConnection: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Local status */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EtsyConnection"];
                };
            };
            401: components["responses"]["AppUnauthorized"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    lookupEtsyShops: {
        parameters: {
            query: {
                /** @description Trim surrounding ASCII whitespace, then require1–64 ASCII alphanumeric characters and normalize lowercase. Raw Etsy URLs are invalid; FE owns any local URL-to-name parsing. */
                shopName: string;
                /** @description Canonical decimal only; one caller-selected page, never automatic pagination. */
                offset?: 0 | 20 | 40 | 60 | 80;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Bounded unverified candidate page; exact is safe only for a complete first page with one distinct exact-name candidate. Partial/later pages never establish absence or automatic selection. */
            200: {
                headers: {
                    "Cache-Control"?: "private, no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EtsyShopLookupResponse"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            /** @description upstream_rate_limited; existing per-app cooldown only. Bounded Retry-After and retryAfterSeconds1–86400, default60 for unusable upstream values; no retry. */
            429: {
                headers: {
                    "Retry-After"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            /** @description configuration_unavailable for missing/invalid app configuration or definitive app-key rejection; dependency_unavailable for internal Auth/DB; upstream_unavailable for provider transport/timeout/redirect/size/schema failures. No upstream bodies, headers or credentials are exposed. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
        };
    };
    getEtsyInvitations: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Safe paginated history without link secrets */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EtsyInvitationPage"];
                };
            };
            401: components["responses"]["AppUnauthorized"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    createEtsyInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EtsyCreateInvitation"];
            };
        };
        responses: {
            /** @description Durable receipt; shareUrl appears only on first acknowledged creation */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EtsyCreatedInvitation"];
                };
            };
            401: components["responses"]["AppUnauthorized"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    cancelEtsyInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EtsyMutation"];
            };
        };
        responses: {
            /** @description Local cancellation receipt */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EtsyDisposition"];
                };
            };
            401: components["responses"]["AppUnauthorized"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    disconnectEtsyConnection: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EtsyMutation"];
            };
        };
        responses: {
            /** @description Local disconnect, not provider revocation */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EtsyDisposition"];
                };
            };
            401: components["responses"]["AppUnauthorized"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    syncEtsyShop: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    expectedRevision: number;
                };
            };
        };
        responses: {
            /** @description Fresh verified four-field projection */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EtsyShopObservation"];
                };
            };
            401: components["responses"]["AppUnauthorized"];
            default: components["responses"]["AppBadRequest"];
        };
    };
    readEtsySample: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EtsySampleRequest"];
            };
        };
        responses: {
            /** @description Bounded shop profile, listing, receipt or transaction sample */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EtsySampleResponse"];
                };
            };
            /** @description Safe application error */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
        };
    };
    readEtsyOrderItems: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EtsyOrderItemsRequest"];
            };
        };
        responses: {
            /** @description All items for the requested receipt; count equals results length */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EtsyOrderItemsResponse"];
                };
            };
            /** @description Safe error, including oversized, incomplete or malformed upstream response */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
        };
    };
    checkEtsyReceiptShipping: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EtsyOrderItemsRequest"];
            };
        };
        responses: {
            /** @description Per-source presence only; not_found/window_incomplete/not_attempted are not missing field values */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EtsyShippingCheckResponse"];
                };
            };
            /** @description Safe application error; no automatic retry */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
        };
    };
    readEtsyOrdersWithItems: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EtsyOrdersRequest"];
            };
        };
        responses: {
            /** @description Validated complete page, not necessarily the complete scan */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EtsyOrdersResponse"];
                };
            };
            /** @description Safe application error; no automatic retry */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
        };
    };
    verifyEtsyReadAccess: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    expectedRevision: number;
                };
            };
        };
        responses: {
            /** @description Sanitized independent provider outcomes for the still-current credential; empty data is successful access */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EtsyReadVerification"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            409: components["responses"]["AppConflict"];
            /** @description Existing app cooldown; no read submitted */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppError"];
                };
            };
            503: components["responses"]["AppUnavailable"];
        };
    };
    startEtsyConsent: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    secret: string;
                };
            };
        };
        responses: {
            /** @description One bound Etsy consent navigation; private/no-store/no-referrer */
            303: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Generic invalid or consumed invitation */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Existing technical bearer refusal */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Unauthorized"];
                };
            };
            /** @description Generic dependency failure */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    completeEtsyConsent: {
        parameters: {
            query: {
                state: string;
                code?: string;
                error?: string;
                error_description?: string;
                error_uri?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fixed clean neutral return origin; not proof of connection success */
            303: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Generic invalid, expired or replayed transaction */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Generic dependency failure */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    getAppMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Confirmed application result. Invitation delivery is reported separately and never implies admission or receipt. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppMe"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            503: components["responses"]["AppUnavailable"];
        };
    };
    updateAppProfile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AppNamePatch"];
            };
        };
        responses: {
            /** @description Confirmed application result. Invitation delivery is reported separately and never implies admission or receipt. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppProfileResult"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            503: components["responses"]["AppUnavailable"];
        };
    };
    getAppWorkspace: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Confirmed application result. Invitation delivery is reported separately and never implies admission or receipt. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppWorkspaceResult"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            503: components["responses"]["AppUnavailable"];
        };
    };
    updateAppWorkspace: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AppNamePatch"];
            };
        };
        responses: {
            /** @description Confirmed application result. Invitation delivery is reported separately and never implies admission or receipt. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppWorkspaceResult"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            503: components["responses"]["AppUnavailable"];
        };
    };
    getAppTeam: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Confirmed application result. Invitation delivery is reported separately and never implies admission or receipt. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppMemberPage"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            503: components["responses"]["AppUnavailable"];
        };
    };
    createAppAccount: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AppAccountCreate"];
            };
        };
        responses: {
            /** @description Complete, incomplete or unknown provisioning; only complete confirms membership. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppAccountResult"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            409: components["responses"]["AppConflict"];
            503: components["responses"]["AppUnavailable"];
        };
    };
    reconcileAppAccount: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AppAccountReconcile"];
            };
        };
        responses: {
            /** @description Current provisioning receipt; completed attempts read the current member without changing it. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppAccountResult"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            503: components["responses"]["AppUnavailable"];
        };
    };
    updateAppMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                memberId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AppMemberPatch"];
            };
        };
        responses: {
            /** @description Confirmed application result. Invitation delivery is reported separately and never implies admission or receipt. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppMemberResult"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            503: components["responses"]["AppUnavailable"];
        };
    };
    getAppAudit: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Confirmed application result. Invitation delivery is reported separately and never implies admission or receipt. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppAuditEventPage"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            503: components["responses"]["AppUnavailable"];
        };
    };
    getAppInvitations: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Confirmed application result. Invitation delivery is reported separately and never implies admission or receipt. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppInvitationPage"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            503: components["responses"]["AppUnavailable"];
        };
    };
    createAppInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AppInvitationCreate"];
            };
        };
        responses: {
            /** @description Confirmed application result. Invitation delivery is reported separately and never implies admission or receipt. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppInvitationResult"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            503: components["responses"]["AppUnavailable"];
        };
    };
    reinviteAppInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AppInvitationReinvite"];
            };
        };
        responses: {
            /** @description Confirmed application result. Invitation delivery is reported separately and never implies admission or receipt. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppInvitationResult"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            503: components["responses"]["AppUnavailable"];
        };
    };
    revokeAppInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AppInvitationRevoke"];
            };
        };
        responses: {
            /** @description Confirmed application result. Invitation delivery is reported separately and never implies admission or receipt. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppInvitationResult"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            503: components["responses"]["AppUnavailable"];
        };
    };
    acceptAppInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AppInvitationAccept"];
            };
        };
        responses: {
            /** @description Confirmed application result. Invitation delivery is reported separately and never implies admission or receipt. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AppMemberResult"];
                };
            };
            400: components["responses"]["AppBadRequest"];
            401: components["responses"]["AppUnauthorized"];
            403: components["responses"]["AppForbidden"];
            404: components["responses"]["AppNotFound"];
            409: components["responses"]["AppConflict"];
            503: components["responses"]["AppUnavailable"];
        };
    };
}

export const bpHeaders = Object.freeze(["Name","Email","Lineitem quantity","Lineitem name","Lineitem sku","Reference Sku","Shipping Name","Shipping Address1","Shipping Address2","Shipping City","Shipping Zip","Shipping Province","Shipping Country","Shipping Phone","Design front url","Design back url","Mockup front url","Mockup back url","Design left sleeve","Design right sleeve","Design front oversize","Design back oversize","Design neck","Design pouch pocket","Design hood","Design left hem","Design right hem","Design Yoke","Mockup left sleeve","Mockup right sleeve","Mockup front oversize","Mockup back oversize","Mockup neck","Mockup pouch pocket","Mockup hood","Mockup Left Hem","Mockup Right Hem","Mockup Yoke","Unit Amount","Currency","Shipping method","IOSS Number","Store name","Shipping label file","Reference item id","Production Service","Additional Services","Design Left Front Leg","Design Left Back Leg","Design Right Front Leg","Design Right Back Leg","Mockup Front Legs","Mockup Back Legs","Design Visor","Design Left Side","Design Right Side","Mockup Visor","Mockup Left Side","Mockup Right Side","Design Front Layer","Design Background Layer","Mockup Front Layer","Mockup Background Layer"] as const);
