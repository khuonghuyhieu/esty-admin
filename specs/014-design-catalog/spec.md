# Feature Specification — Design Catalog

**014 · Design sheet import follow-up · Updated 2026-12-20**

The owner wants a dedicated place to manage designs alongside Orders and Suppliers. Within **Fulfillments**, the proposed navigation is **Orders · Suppliers · Design Catalog · Product Types**. Each entry opens its own page.

**Owner direction** — Design Code accepts free text with no prescribed format. A match requires exact string equality between the original Etsy SKU and the saved Design Code. Owners organize design rows into named catalogs. In each supplier template column, choose **Design Catalog** under **Mapping**, then **Design URL**, **Mockup URL** or a named extra URL under **Field**. The system searches across catalogs automatically. The SKU below is an example only.

| Original Etsy SKU | Product key | Design code | Supplier code |
| --- | --- | --- | --- |
| `Handbag-XMAS_01-BG` | `Handbag` | `Handbag-XMAS_01-BG` | `BG` |

[Product Types](../015-product-types/spec.md) filters Etsy API, CSV and XLSX items by the first segment when configured. Design Catalog treats the complete SKU as a single string, regardless of its structure. Existing supplier routing uses the last segment. Each decision uses the original SKU.

## User Scenarios & Testing

### User Story 1 — Maintain artwork once (P1)

An Owner needs to find and replace artwork without opening every supplier template. The catalog is useful before a shop is connected.

**Independent test** — Open Design Catalog in an empty workspace, create a Christmas catalog, enter a design row manually, then find and edit it after reopening the page. Preview a sheet containing a Christmas update and a new catalog. Cancel without changes, then preview again, save and verify both after reload.

1. When I open Christmas and enter the design code `Handbag-XMAS_01-BG`, a Design URL and a Mockup URL while leaving Design Name blank, the list shows one active design.
2. When I search by name or code and open that row, I see both links and the code. The catalog list shows Christmas with one active design. The code alone supplies the lookup key. Cancel discards changes. Save persists changes.
3. When I try to reuse the exact code of an active or archived design in another catalog, I see the conflict and can return to the existing record. Codes differing only in case or whitespace are distinct.

### User Story 2 — Fill BG artwork columns (P1)

An Owner needs each order item to use its own design. This avoids copying asset links into many lookup lists.

**Independent test** — Save the design once. In the BG template, choose Mapping → Design Catalog for each desired asset column and select the result field. The editor asks for no catalog name, lookup list, match key or expression. Review equivalent Etsy and file items independently.

| Input or selection | BG example output |
| --- | --- |
| Original Etsy SKU `Handbag-XMAS_01-BG` | F · Reference SKU retains the complete original SKU |
| Design Catalog → Design URL | O · Design front URL receives the saved artwork link |
| Design Catalog → Mockup URL | Q · Mockup front URL receives the saved mockup link |

1. Both sources suggest identical links. Given only this entry, neither `Mug-XMAS_01-BG` nor `Handbag-XMAS_01-BP` receives its assets. Each requires its own full code.
2. An unrelated SKU never receives these links. A missing optional mockup stays blank. A required missing mockup identifies the affected item and column and blocks Save files until corrected.
3. Changing one editable suggestion affects only that item in this export. A locked cell requires correction at its source.
4. After saving the template, create a Halloween catalog with a different SKU. Review one item from each catalog in the same export. Each row receives its own links without reopening the template or selecting a catalog in Orders.

### User Story 3 — Retire a design safely (P2)

**Independent test** — Archive a design after saving an export, then restore it. This protects existing work while keeping outdated assets out of new files.

1. Before confirming archive, I see the code and a warning that new matches will stop. The design leaves the active list and new matches stop. Restore re-enables matches for that code when its catalog is active.
2. A catalog change invalidates pending reviews using Design Catalog. Refresh the suggestions and review again before saving. A previously downloaded file remains available with its original contents.
3. Archiving a catalog suspends matches for all its designs. Restoring it preserves individual row statuses. Previously archived rows stay archived.

### Edge Cases

- An XLSX numeric cell cannot guarantee the original SKU spelling. Leave the catalog result unresolved and explain that the SKU cell must contain text. At the catalog lookup boundary, `001A` matches `001A` without a separator. It does not match `001a`, `1A` or `001A ` (trailing space). Verify these cases for both imported text and connected Etsy orders independently of product filtering.
- A missing SKU, unknown code or ambiguous match supplies no catalog value. Never infer artwork from a title, buyer name or partial code.
- A rejected link, lost permission or concurrent edit leaves the last saved design intact. Explain correction or reload without exposing another workspace's data.

## Requirements

### Functional Requirements

- **FR-01** Provide Owner-only navigation, direct access and editing within the current workspace. Deny access after role loss. Support keyboard access and readable lists at 360 and 1440 pixels.
- **FR-02** List catalogs by name, active design count and status. Open a catalog to manage its rows by Design Code, name, Design URL, Mockup URL and status. Support manual entry, search, active/archived filtering, create, edit, cancel, soft deletion (archive) with confirmation and restore for both catalogs and design rows. Catalog export remains excluded.
- **FR-02a** Owners can preview and save a CSV or the first XLSX sheet. Require `Catalog` and `Design Code` (alias `SKU`); accept `Design Name`, `Design URL`, `Mockup URL` and named columns such as `URL: Back` and `URL: Sleeve`. Keep codes as literal text. Create missing catalogs by trimmed exact name. Require Design URL for new codes. For existing codes in the same active catalog, preserve blank or omitted fields and merge links by exact name. Never move, delete or restore records through import. Show counts and row issues before saving; any issue or stale preview prevents the entire write.
- **FR-03** Accept Design code as one free-text string. Preserve the text as entered, reject empty strings and exact duplicates, and require a valid HTTPS Design URL. Design Name and Mockup URL are optional. Validate a supplied Mockup URL the same way. Accept image links only. Reserve each exact code across all catalogs and statuses in the workspace. Show errors beside the offending fields.
- **FR-04** Search all active catalogs in the current workspace automatically. Match an active design only when the SKU string from the Etsy file or API equals the stored Design Code character for character. Preserve the source text before any trimming for other purposes. Do not trim, fold case, normalize Unicode, convert numbers, split the string, match substrings or substitute a supplier SKU. Missing, archived or ambiguous results leave mapped values blank and obey template requirements. Catalog misses never filter items out of Orders.
- **FR-05** Under Mapping → Design Catalog, offer Design URL, Mockup URL and available extra URL names directly in **Field**. Choose **Other URL name** to enter an unlisted name manually. Both paths resolve the exact name on the same matching design, never a list position. Each design supports up to 50 extra HTTPS links in addition to the two built-ins, with the same URL checks. Names must be unique per design after trimming and NFC normalization, case-sensitive, 1–60 Unicode code points without control characters (Cc). Reordering preserves mappings; a renamed or missing name leaves the old mapping unresolved. The template stores no catalog choice. Preserve existing mappings, validation, edit locks, intentional blanks and supplier routing. Never substitute another asset for a missing link.
- **FR-06** Resolve per item in the existing Orders review step. Preserve local file privacy and the original Etsy identity. Recheck affected matches before save, prevent silent overwrites, and preserve historical files and previous export eligibility decisions.

### Key Entities

- **Catalog** — a named workspace group with a status and zero or more design rows.
- **Design** — a row belonging to exactly one catalog with a stable identity, workspace-wide unique code, optional display name, artwork, optional mockup and status.
- **Catalog mapping** — one template column selects one result from the matched design. Multiple templates can reuse the same design.

## Success Criteria

### Measurable Outcomes

- **SC-01** In four of five trials an Owner with ready links can create and retrieve a design within two minutes without assistance.
- **SC-02** In a 20-item test spanning two active catalogs with repeated and distinct designs, every eligible O/Q pair matches the expected links across equivalent Etsy, CSV and XLSX inputs. Zero unmatched items receive another design's assets.
- **SC-03** Archive, restore, access loss and concurrent changes yield zero altered historical files, unauthorized disclosures or silent stale saves.

## Assumptions

The owner confirmed workspace-wide code uniqueness, optional Design Name, manual entry, sheet import, URL-only assets and reversible soft deletion. Timing targets are proposals. The SKU example comes from the owner. Existing Feature 013 template and Orders behavior on main supplies the integration boundary. Design Catalog works independently of Product Types. Image hosting, raw file uploads, generated artwork and automatic conversion of lookup lists are outside scope.
