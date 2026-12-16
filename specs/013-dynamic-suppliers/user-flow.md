# Review first: one order, two files, one item later

**What to check:** Can I see where each item goes, fix only exceptions and save once without losing the rest of the order?

**Fast path.** Select up to 20 lines. Match the last hyphen-separated SKU token to a supplier code, ignoring case. Orders uses that supplier's sole active template. Resolve unknown suffixes in Review and missing or conflicting active templates in Suppliers. A single saved file downloads automatically.

**Owner only.** Add `ART` alongside BurgerPrints (`BP`). In Templates, add a layout or open a row to edit its mappings. **Download example** is optional and uses unsaved changes. **Save** makes that version available to Orders immediately. Additional templates have separate rows. No real item is claimed.

**Set up BP.** Open BurgerPrints in Suppliers. Upload a CSV or XLSX on the existing row. For this example use `Order,SKU,Qty,Note` mapped to receipt ID, SKU, quantity and an empty column. Save without a separate test or approval. Neither legacy settings nor the old layout supplies values. Existing assignments and historical downloads remain intact.

**Map variations.** Match Pack `No Box - Pack 1` and Style `Heart shape & Blue` together to return `ORN-HEART-BLUE`. Map Enter Your Name directly to another column. An order with the name `Owen` exports that name without making it a template default. A repeated Pack label requires review of the match, not the name.

**Start an export.** Both **Create export** and **New** in Orders open the same flow directly, without an export-type prompt. Recover an active legacy BP draft only through the explicit recovery action; starting a new export does not resume it.

1. **Select.** In shop North, use Load items for Etsy order 8042. Select Etsy transaction IDs `101` (`TEE-BLUE-BP`) and `102` (`POSTER-A3-BP`). Leave `103` (`MUG-UNKNOWN`) for later.
2. **Review.** Keep `101` on BP CSV. Override `102` from BP to ART for this run only. Enter variant ID `A3-07`. All five posters move together. Direct purchased IDs and quantity, intentional blanks and explicitly locked cells cannot be edited.
3. **Preview and save.** Inspect both sheets. BP retains its trailing blank Note; ART shows `A3-07`. Return to Review for corrections. Click **Save files** once, without a confirmation checkbox, to save one CSV and one XLSX. Download either or both. Nothing is sent to a supplier.

**Later.** Import North's Etsy CSV locally. Before consent, only history already known in the browser can flag `101` and `102`; no imported IDs are sent to check. For `103`, “Unknown supplier: UNKNOWN” prompts a manual choice. Pick BP and confirm only `103`. The server checks duplicates at save.

**If BP saved but the ART file confirmation was lost:** keep BP's original. Check history for ART. Download its original if saved, retry only ART if definitely failed, or wait if still unknown.

[Business requirements and proposed defaults](spec.md)
