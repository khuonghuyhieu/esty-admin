# Feature Specification — Product Types

**015 · Draft for owner review · Updated 2026-12-18**

**Owner direction** — Product Types controls which products operations handles in this tool. With no saved product types, Orders shows all otherwise eligible items. Once configured, only enabled keys match. Apply the same case-insensitive filter to Etsy API orders and imported CSV and XLSX files. Operations maintains SKU naming. Under Fulfillments, Orders, Suppliers, Design Catalog and Product Types are peer pages.

## User Scenarios & Testing

### User Story 1 — Enable a product line (P1)

An Owner starts with Handbag and can expand coverage without touching supplier templates.

**Independent test** — Open Product Types without a shop connection. Enter `Handbag`, enable it, save and reopen.

1. The list shows the key and its enabled status. No product name, design, variation, supplier SKU or supplier selection is required.
2. A duplicate or empty key is rejected with a reason. Cancel leaves the previous state intact.
3. Disable Handbag and save. Its key remains available to enable again.

### User Story 2 — See only supported items (P1)

An operator loads mixed Etsy orders from either source without manually hiding unsupported products.

**Independent test** — Enable Handbag, disable Mug and leave Ornament unregistered. Load these otherwise valid items through the Etsy API, then repeat with CSV and XLSX.

| Original Etsy SKU | Product key | Orders picker |
| --- | --- | --- |
| `Handbag-XMAS_01-BG` | Handbag | Include |
| `handbag-STAR_02-BP` | Handbag | Include |
| `Mug-XMAS_01-BG` | Mug | Exclude because disabled |
| `Ornament-XMAS_01-BG` | Ornament | Exclude because unregistered |
| `HandbagXL-XMAS_01-BG` | HandbagXL | Exclude because the full key differs |
| `-XMAS_01-BG` | Missing | Exclude |

1. Only the first two items appear. Matching applies per item, even when Handbag and Mug share a receipt. Excluded items consume no selection slots and create no assignment prompts or files.
2. The first item retains its full SKU. [Design Catalog](../014-design-catalog/spec.md) uses `Handbag-XMAS_01-BG` as the design code and Orders routes by `BG`. Missing artwork or supplier settings follow the existing review rules independently.
3. Enable Mug, save and reload each source. Three items appear. Existing saved files remain unchanged.

### User Story 3 — Distinguish an unconfigured workspace from disabled products (P2)

**Independent test** — Load the same six items in a new workspace, then save Handbag and disable it.

1. With zero saved keys all six items pass the product filter, even when the SKU has no usable prefix. Existing Orders checks still apply.
2. With saved keys all disabled, the picker stays empty with guidance to enable a type. This is the proposed default for deliberate disablement.
3. With Handbag enabled and only Mug items loaded, explain that no products matched. No empty result creates an export.
4. If a connected Etsy page contains only excluded rows, keep subsequent pages reachable. A supported item on the next page remains selectable. Continuing a list uses the same product settings until a fresh load.

### Edge Cases

- When filtering is configured, a blank SKU, absent hyphen or empty first segment yields no product key. Whitespace surrounding the key is ignored. A valid first segment alone decides this filter. Product key processing must preserve the original SKU string for exact Design Code comparison, including case and whitespace. Supplier routing checks the suffix independently.
- If settings cannot be loaded, allow retry and withhold results from either source. Never treat a failure as permission to include every row.
- Replacing the file clears previous selections under existing discard safeguards. Loss of access prevents further use of private data.

## Requirements

### Functional Requirements

- **FR-01** Allow only workspace Owners to access and manage Product Types, including direct visits. Provide a keyboard-accessible list of keys and enabled states, with Save and Cancel.
- **FR-02** Accept one nonempty text key per type. Trim surrounding whitespace, reject hyphens and prevent case-insensitive duplicates across enabled and disabled keys. Save changes explicitly.
- **FR-03** For each Etsy API load, CSV import and XLSX import, bypass this filter only when the workspace has zero saved keys. Otherwise use the enabled keys. Read the trimmed text before the first hyphen in each original SKU. Compare the whole key case-insensitively. Never infer a key from the title, suffix, variation or template.
- **FR-04** Filter before the Orders item picker, selection counts and supplier routing. Preserve file validation, import privacy, exact item identity, previously exported checks and selection limits. Keep excluded rows out of downstream review, save and download.
- **FR-05** Keep both source flows free of additional product selectors. Distinguish unavailable settings, no enabled keys and no matches. A successful settings retry or fresh load from either source reads the latest saved keys. A fresh load that would discard selections requires confirmation. Cancel preserves the entire current review.
- **FR-06** Supplier templates retain control of Lineitem name, Lineitem SKU and variation lookups. Changing a key's status affects subsequent fresh Etsy loads and file imports and leaves existing reviews and historical files intact.

### Key Entities

- **Product type** — a workspace key and its enabled state.
- **Order item** — an Etsy order line whose original SKU supplies the product key. Many items may share a key without registering individual SKUs.

## Success Criteria

### Measurable Outcomes

- **SC-01** An Owner can enable Handbag and verify its saved state in under one minute without opening Suppliers.
- **SC-02** Across all three inputs the example admits six items before setup, two under the example configuration and three after enabling Mug. Zero excluded rows appear in review or saved files.
- **SC-03** A mixed receipt preserves all supported item identities and quantities. Zero extra product decisions are required per item. Unavailable settings never bypass filtering.

## Assumptions

Proposed defaults are workspace-wide Owner management, zero matches when all saved keys are disabled and changes taking effect on the next fresh load. Product Types manages no variant tables, asset links, prices or inventory.
