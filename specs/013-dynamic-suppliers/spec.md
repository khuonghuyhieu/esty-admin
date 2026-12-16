# Feature Specification: Dynamic Supplier & Fulfillment

**Feature Branch**: `specs/013-dynamic-suppliers`

**Created**: 2026-12-14

**Status**: Business decisions recorded; technical proposal for review

**Owner-approved boundaries**: Only the Owner manages suppliers and uses Orders. Keep multiple saved templates per supplier, including BP, but at most one active. Save or activate a template in Suppliers to switch. Preserve inactive layouts, prior versions and saved files.
**Input**: Extend BurgerPrints (BP) first. Let the owner configure supported supplier files without developer help and prepare mixed orders in the existing three Orders steps.

[Review the mixed-order example first](user-flow.md). Baseline: `origin/main` at `870a3d5` (#60), not the uncommitted 012 pilot. Saving means preparing files, never submitting orders, starting production, updating Etsy or tracking shipments or costs.

## User Scenarios & Testing

### User Story 1 - Keep BP working (Priority: P1)

As an operator, I can resume existing work without rebuilding supplier settings.

**Why this priority**: Losing prior work risks duplicate production files.

**Independent Test**: Start with a configured BP shop, an edited draft and a saved file. Resume the draft and retrieve the original.

**Acceptance Scenarios**:

1. **Given** existing assignments and rules, **when** I resume, **then** settings, item selections and corrections remain available; stale values are flagged rather than silently replaced.
2. **Given** only a legacy BP layout, **when** I start a new export, **then** BP needs setup. After publishing an ordinary template, its CSV or XLSX download matches every preview cell for Etsy and file inputs.
3. **Given** shop North saved Etsy transaction `9007199254740993` through Load items, **when** I import it by CSV or XLSX and change supplier, **then** only the original file is available for that item. The same exclusion applies from file to Load items.
4. **Given** the same receipt and SKU, **when** North loads transaction `9007199254740992`, **then** it remains distinct and eligible. The same ID in another authorized shop does not inherit North's exclusion.
5. **Given** a missing, rounded or ambiguous transaction ID, **when** I select the row, **then** it is blocked until the exact ID is available, not matched by receipt or SKU.

### User Story 2 - Prepare several files in one pass (Priority: P1)

As an operator, I review exceptions instead of configuring suppliers on every order.

**Why this priority**: One order can contain items for different suppliers.

**Independent Test**: Use two configured suppliers and three items from one receipt. Save two now and the third later.

**Acceptance Scenarios**:

1. **Given** matched and unmatched items, **when** I select a subset, **then** only selected exceptions need decisions and I can override a match without changing future runs.
2. **Given** two historically active templates, **when** I open Orders, **then** the affected supplier cannot export until I activate one template in Suppliers. Orders then uses that one automatically.
3. **Given** two ready groups, **when** I confirm once, **then** I can download each file or both together; only the omitted item remains eligible.
4. **Given** a purchased line of quantity five, **when** I change its group, **then** all five move together. I cannot edit the purchased quantity or allocate two and three separately.

### User Story 3 - Save a reusable template (Priority: P1)

As the owner, I can set up another supplier once and update its files safely.

**Why this priority**: New supported layouts must not require developer intervention.

**Independent Test**: Save CSV and XLSX templates for one supplier. Reopen each row in the Templates table, change one mapping and save. Verify immediate availability in Orders without changing the other template or old downloads.

**Acceptance Scenarios**:

1. **Given** unsaved mappings, **when** I download an example, **then** column positions are retained, unresolved values are blank and no template, receipt, order or history record is created.
2. **Given** a changed layout, **when** I save, **then** the new version becomes current immediately. Cancel leaves Orders unchanged.
3. **Given** a stale revision or invalid structure, **when** I save, **then** no partial template or version is created.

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
- **FR-02**: Set up BP from scratch like any other supplier. Save the first CSV or XLSX layout on the existing template ID, then allow additional templates. Keep the BP code, assignment and version history. Neither the original seed nor a version containing `bpDefault` enables new exports. Do not apply legacy variation, artwork, shipping or positional rules. Preserve purchased identities and quantities independently of output cells, legacy draft recovery and original downloads.

**Setup outside Orders** — The Templates table opens a mapping editor per row. Save is one step; Download example is optional.

- **FR-03**: Require a supplier name and unique workspace Supplier Code (for example `BP`). Reject duplicates even for inactive suppliers. Allow activation, deactivation and multiple supplier assignments per Etsy shop without erasing history.
  - Owners can remove and restore BurgerPrints like other suppliers. Removal hides it from new Orders without deleting its templates, assignments or history. Its built-in identity, name and reserved `BP` code cannot be changed or reused.
- **FR-04**: Allow multiple independently versioned CSV and XLSX templates per supplier. Reopen by template ID and preserve prior versions. Names are optional; do not infer names from uploaded filenames. Select worksheet where applicable, header row and data rows. Exclude instructions and preserve all ordered positions including unnamed, repeated and trailing blank columns.
- **FR-05**: Suggest mappings for owner confirmation, never publish guesses. For each position allow a source value, fixed value, fallback for missing input, product or variant lookup including supplier IDs, artwork or mockup, split or ordered join with a chosen separator, conditional choice, manual entry or intentional blank. Show sample results. A deliberate blank cannot satisfy a required value.
  - Support exact Etsy variation labels independently of built-in fields. A lookup may combine Pack and Style while another column copies Enter Your Name. Do not save sample values automatically. A duplicate label must not select an arbitrary match or invalidate unrelated options.
- **FR-06**: Validate the definition at save. Valid manual and lookup mappings need not resolve for example data. Enforce requirements, choices, lookup matches and safety on real rows; recheck after edits.
- **FR-07**: Identify formulas, errors, dropdowns, validation and unsupported workbook features before activation. Never execute formulas or external content. Explain exclusions and block unsafe layouts or lost required behavior.
- **FR-08**: Save atomically activates a new immutable version without drafts, approval checkboxes, test receipts or a separate publish action. Optional examples use the current unsaved definition, require no sample inputs and never claim real items. Preserve old files and reject stale edits.

**Daily Orders** — The three steps, per-item routing and file controls are owner decisions. The exception policies below are proposed safeguards.

- **FR-09**: Step 1 selects one shop and Etsy or an Etsy order file (CSV/XLSX). Allow any eligible subset, including part of one order. Infer each item's supplier independently from the final hyphen-delimited SKU token. Permit manual resolution and override for this run only, never changing source data, saved rules or assignments.
- **FR-10**: Group up to 20 selected lines by supplier. Automatically use the sole active saved layout. Block missing or ambiguous layouts until resolved in Suppliers. Review cells are editable by default except direct receipt ID, transaction ID and quantity, intentional blanks and explicit locks. Revalidate moved items; keep corrections local to the run.
- **FR-11**: Preview each group's supplier, version, format, count and read-only cells in download order. Return to Review to edit; invalidate changed previews. **Save files** is the only confirmation, without a checkbox. Save all selected groups, one file each, without silently omitting items.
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

- **SC-01**: Recover prior BP assignments, draft corrections and original files unchanged, including all 63 positions for v1. For new work compare every position of the published template, including blank and trailing columns, against the download.
- **SC-02**: In at least four of five timed trials, an operator prepares ten ready items across two suppliers within two minutes from loaded selection to confirmation, with no setup visits and one save action.
- **SC-03**: An owner independently publishes one supported CSV and one supported XLSX layout, explains the changed columns before replacement and identifies why an unsafe workbook is blocked, without developer help.
- **SC-04**: Across the mixed-order, stale, unauthorized, concurrent and retry scenarios, zero duplicate memberships, unauthorized disclosures or changed historical files; every deferred item remains independently selectable.

## Assumptions

**Proposed defaults for review, not owner decisions**:

- Require a nonempty Supplier Code consisting of one token without whitespace or hyphens after trimming. Compare codes and suffixes without case distinctions; `bp` conflicts with `BP`. A SKU without a hyphen or ending in one has no usable suffix.
- The active supplier must be assigned to the shop and have exactly one active template with an ordinary current version. Input format never selects a different template.
- Affected drafts retain edits but require renewed review after replacement. Timing and trial targets are proposed acceptance thresholds, not measured results.

**Dependencies and limits**: Existing authorized shop access, recognizable Etsy item identities and owner-supplied supplier rules, identifiers and assets are required. No automatic catalog discovery, arbitrary spreadsheet compatibility or supplier acceptance guarantee.

**Design probes only**: These examples test the limits of general rules, not mandatory integrations or supplier-specific exceptions.

- Printify: 23 columns, separate names and provider, blueprint and variant IDs.
- NEME: 31 columns with printing flags.
- PGPrints: 19 columns, ordered semicolon-separated URL lists, conditional tax fields and instruction rows.
- Lingdong XLSX: blank A, headers B–AE, formulas including errors and dropdowns. Tracking and cost operations remain outside scope.
