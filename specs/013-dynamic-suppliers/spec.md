# Feature Specification: Dynamic Supplier & Fulfillment

**Feature Branch**: `specs/013-dynamic-suppliers`

**Created**: 2026-12-14

**Status**: Business decisions recorded; technical proposal for review

**Owner-approved boundaries**: Retain existing access; initially only the Owner manages suppliers and uses Orders. Assign each purchased line in full to one supplier and one template. When several templates apply, explicitly choose one or separate whole items into subsets and choose one per subset.
**Input**: Extend BurgerPrints (BP) first. Let the owner configure supported supplier files without developer help and prepare mixed orders in the existing three Orders steps.

[Review the mixed-order example first](user-flow.md). Baseline: `origin/main` at `870a3d5` (#60), not the uncommitted 012 pilot. Saving means preparing files, never submitting orders, starting production, updating Etsy or tracking shipments or costs.

## User Scenarios & Testing

### User Story 1 - Keep BP working (Priority: P1)

As an operator, I can resume existing work without rebuilding supplier settings.

**Why this priority**: Losing prior work risks duplicate production files.

**Independent Test**: Start with a configured BP shop, an edited draft and a saved file. Resume the draft and retrieve the original.

**Acceptance Scenarios**:

1. **Given** existing assignments and rules, **when** I resume, **then** settings, item selections and corrections remain available; stale values are flagged rather than silently replaced.
2. **Given** the same eligible item from Etsy or either file format, **when** I preview BP, **then** the downloaded CSV matches every preview cell under FR-02.
3. **Given** shop North saved Etsy transaction `9007199254740993` through Load items, **when** I import it by CSV or XLSX and change supplier, **then** only the original file is available for that item. The same exclusion applies from file to Load items.
4. **Given** the same receipt and SKU, **when** North loads transaction `9007199254740992`, **then** it remains distinct and eligible. The same ID in another authorized shop does not inherit North's exclusion.
5. **Given** a missing, rounded or ambiguous transaction ID, **when** I select the row, **then** it is blocked until the exact ID is available, not matched by receipt or SKU.

### User Story 2 - Prepare several files in one pass (Priority: P1)

As an operator, I review exceptions instead of configuring suppliers on every order.

**Why this priority**: One order can contain items for different suppliers.

**Independent Test**: Use two configured suppliers and three items from one receipt. Save two now and the third later.

**Acceptance Scenarios**:

1. **Given** matched and unmatched items, **when** I select a subset, **then** only selected exceptions need decisions and I can override a match without changing future runs.
2. **Given** two applicable templates, **when** I choose one and correct a required value, **then** the group shows the chosen version and the preview reflects the correction.
3. **Given** two ready groups, **when** I confirm once, **then** I can download each file or both together; only the omitted item remains eligible.
4. **Given** a purchased line of quantity five, **when** I change its group, **then** all five move together. I cannot edit the purchased quantity or allocate two and three separately.

### User Story 3 - Publish a reusable template (Priority: P1)

As the owner, I can set up another supplier once and update its files safely.

**Why this priority**: New supported layouts must not require developer intervention.

**Independent Test**: Configure a supplier with CSV and XLSX templates, test both with sample data, then replace one version.

**Acceptance Scenarios**:

1. **Given** a workbook with instructions and a blank first column, **when** I select the sheet and rows and confirm mappings, **then** the test download retains column positions without sample orders or real export history.
2. **Given** a changed layout, **when** I compare versions, **then** I can cancel without affecting Orders or publish the tested revision without changing old files.
3. **Given** an unsupported required formula or validation, **when** I test, **then** I see the affected location and reason and cannot activate an unsafe version.

### Edge Cases

- **Given** missing, unknown, inactive or unassigned codes, **when** I review, **then** each reason is visible; only active suppliers assigned to this shop can be picked. With none available, defer the item or request setup.
- **Given** a changed draft, source value, rule, assignment or template after preview, **when** I save, **then** affected groups stop for fresh review; another person's edits are not overwritten.
- **Given** two operators saving the same item or a lost confirmation, **when** either retries, **then** history resolves the outcome before any new save. An uncertain outcome is not treated as failure.
- **Given** BP saved and ART definitely failed, **when** I retry, **then** only ART is reviewed and saved. The BP original stays available. A failed download only repeats retrieval.
- **Given** BP saved and the ART response was lost, **when** I check history, **then** a confirmed ART save returns its original file, a confirmed failure allows only ART to retry, and an unknown result keeps ART blocked. None of these outcomes resaves BP.
- **Given** revoked access, **when** I reopen a draft, publish, save or download, **then** the protected action is denied without exposing restricted data.

## Requirements

### Functional Requirements

**Continuity and access — existing behavior**

- **FR-01**: Preserve BP configuration, saved rules, shop assignments, drafts, historical files and item exclusions. Initially all actions, including test files and bulk downloads, remain Owner-only within authorized workspace and shop boundaries. “Operator” means the Owner doing daily work, not a new role.
- **FR-02**: Keep BP CSV output at 63 ordered columns A–BK, 15 populated and 48 empty per completed row, without the Review-only Etsy item column. For file imports, AO starts as `standard` for CSV and blank for XLSX; require `standard` or `express` before saving. O is the design URL. Only file imports use the configured front mockup for Q with design fallback. Etsy uses the purchased mockup for Q, never that fallback. Require both final URLs to start with `https://` without leading spaces. Preserve Etsy shipping rules and valid review corrections.

**Setup outside Orders** — The owner requested configurable layouts, confirmed mappings, validation, test downloads and comparison before publication. The precise validation and publication gates in FR-06–08 are proposed safeguards.

- **FR-03**: Require a supplier name and unique workspace Supplier Code (for example `BP`). Reject duplicates even for inactive suppliers. Allow activation, deactivation and multiple supplier assignments per Etsy shop without erasing history.
- **FR-04**: Support multiple named, versioned CSV and XLSX templates per supplier. Select worksheet where applicable, header row and data rows. Exclude examples and instructions from order output. Preserve ordered positions including unnamed, repeated and trailing blank columns; distinguish them by position.
- **FR-05**: Suggest mappings for owner confirmation, never publish guesses. For each position allow a source value, fixed value, fallback for missing input, product or variant lookup including supplier IDs, artwork or mockup, split or ordered join with a chosen separator, conditional choice, manual entry or intentional blank. Show sample results. A deliberate blank cannot satisfy a required value.
- **FR-06**: Check required and conditionally required values, allowed choices and lookup matches against sample and real rows. Identify item, column, reason and correction for missing, ambiguous or invalid results. Recheck after edits; do not require fields whose condition is false.
- **FR-07**: Identify formulas, errors, dropdowns, validation and unsupported workbook features before activation. Never execute uploaded formulas or external content, or turn order text into formulas. Explain what will be retained or excluded. Require explicit approval for safe omissions; block unresolved errors, lost required behavior or output that cannot be previewed faithfully. Offer correction or a simplified template, not silent conversion.
- **FR-08**: Require confirmed mappings and a successful sample-only test download before activation. Tests never claim real items or enter fulfillment history. Compare layout, mappings, validation and exclusions with the published version before replacement. Changes require retesting. Keep drafts separate; publication makes the tested version available for new work only.

**Daily Orders** — The three steps, per-item routing and file controls are owner decisions. The exception policies below are proposed safeguards.

- **FR-09**: Step 1 selects one shop and Etsy or an Etsy order file (CSV/XLSX). Allow any eligible subset, including part of one order. Infer each item's supplier independently from the final hyphen-delimited SKU token. Permit manual resolution and override for this run only, never changing source data, saved rules or assignments.
- **FR-10**: Step 2 groups selected items by supplier. Use the sole applicable active template automatically. If several apply, choose one by name, format and version for the group or split the items into subsets and choose one per subset. Block items with no applicable template. Show counts and exceptions first. Allow correction, regrouping and deferral without losing unrelated edits. Revalidate moved items against their destination; never carry incompatible values silently. Manual field corrections and supplier choices belong only to this draft/run; they never update reusable mappings or rules.
- **FR-11**: Step 3 shows each group's supplier, version, format, item count and read-only output in exact download order, including every header, blank and final value. Return to Step 2 to edit; invalidate changed previews. Require explicit confirmation of the selected ready groups in one save action, one file per group. Never silently omit a selected item.
- **FR-12**: Recheck access, freshness and item eligibility at save. Identify an item by shop and exact Etsy transaction ID, preserving every digit across Load items, CSV and XLSX. Never substitute SKU, receipt, row position or supplier. Reject missing, ambiguous or repeated identities. Allow only one successful export per identity across sources, suppliers, versions, retries and concurrent runs. Deferred and definitively failed items remain available for later review.
- **FR-13**: Report each group's outcome and recovery action. Keep successful files, item membership and original supplier/version context immutable. For a single output, preserve Save followed by automatic download. For multiple outputs, provide individual downloads and Download all for successful files, clearly identifying omissions. Recover uncertain saves from history before retry; never regenerate saved files from current settings. “Saved” records file preparation, not actual fulfillment.

**Proposed stale-work policy**: Compare added, removed, renamed, duplicated and reordered columns (including blanks), requirements and mappings before publication. On version change, invalidate the affected preview. Old corrections are references only: never transfer by label or index. Review new defaults, explicitly reconfirm corrections at their new destinations and preserve unrelated edits. On Supplier Code change, rerun matching and flag open selections. The old suffix no longer matches that supplier; resolve unmatched items manually. Preserve saved codes and layouts.

### Key Entities

- **Supplier and shop assignment**: who may receive a shop's items, identified by workspace code and active status.
- **Template version**: one tested output layout with its own mapping and validation rules.
- **Run and group**: one shop's selection and corrections, divided into files by supplier and version.
- **Order item and saved file**: a purchased line and its permanent association with the original successful download, independent of sibling lines.

## Success Criteria

### Measurable Outcomes

- **SC-01**: In the BP continuity exercise, recover every prior assignment, rule, draft correction and original file unchanged. Compare all 63 positions for every row from all three sources; zero mismatches.
- **SC-02**: In at least four of five timed trials, an operator prepares ten ready items across two suppliers within two minutes from loaded selection to confirmation, with no setup visits and one save action.
- **SC-03**: An owner independently publishes one supported CSV and one supported XLSX layout, explains the changed columns before replacement and identifies why an unsafe workbook is blocked, without developer help.
- **SC-04**: Across the mixed-order, stale, unauthorized, concurrent and retry scenarios, zero duplicate memberships, unauthorized disclosures or changed historical files; every deferred item remains independently selectable.

## Assumptions

**Proposed defaults for review, not owner decisions**:

- Require a nonempty Supplier Code consisting of one token without whitespace or hyphens after trimming. Compare codes and suffixes without case distinctions; `bp` conflicts with `BP`. A SKU without a hyphen or ending in one has no usable suffix.
- Every current published active template of the resolved active supplier assigned to the shop is applicable. One version per named template is current. Neither the input format nor inferred product rules narrow this list. Use one match automatically and block affected items if none match. The approved whole-item choice rule applies to multiple matches.
- Affected drafts retain edits but require renewed review after replacement. Timing and trial targets are proposed acceptance thresholds, not measured results.

**Dependencies and limits**: Existing authorized shop access, recognizable Etsy item identities and owner-supplied supplier rules, identifiers and assets are required. No automatic catalog discovery, arbitrary spreadsheet compatibility or supplier acceptance guarantee.

**Design probes only**: These examples test the limits of general rules, not mandatory integrations or supplier-specific exceptions.

- Printify: 23 columns, separate names and provider, blueprint and variant IDs.
- NEME: 31 columns with printing flags.
- PGPrints: 19 columns, ordered semicolon-separated URL lists, conditional tax fields and instruction rows.
- Lingdong XLSX: blank A, headers B–AE, formulas including errors and dropdowns. Tracking and cost operations remain outside scope.
