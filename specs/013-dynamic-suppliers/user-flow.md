# Review first: one order, two files, one item later

**What to check:** Can I see where each item goes, fix only exceptions and save once without losing the rest of the order?

**Fast path.** When every suffix matches and only one template applies, select items, review and save from preview. A single file downloads automatically.

**Owner only.** Existing access stays unchanged. Add `ART` alongside BurgerPrints (`BP`), confirm workbook mappings, test a sample and activate Posters v2. No real item is claimed.

1. **Select.** In shop North, use Load items for Etsy order 8042. Select Etsy transaction IDs `101` (`TEE-BLUE-BP`) and `102` (`POSTER-A3-BP`). Leave `103` (`MUG-UNKNOWN`) for later.
2. **Review.** Keep `101` on BP CSV. Override `102` from BP to ART for this run only. Choose Posters v2 over Cards and enter variant ID `A3-07`. All five posters on `102` move together. Separate whole items, never quantities, when choosing different templates.
3. **Preview and save.** Inspect both read-only sheets. BP shows A–BK including blanks; ART shows `A3-07` in its variant column. Go back to Review for corrections. Confirm once to save one CSV and one XLSX. Download either or both. Nothing is sent to a supplier.

**Later.** Import North's Etsy CSV locally. Before consent, only history already known in the browser can flag `101` and `102`; no imported IDs are sent to check. For `103`, “Unknown supplier: UNKNOWN” prompts a manual choice. Pick BP and confirm only `103`. The server checks duplicates at save.

**If BP saved but the ART file confirmation was lost:** keep BP's original. Check history for ART. Download its original if saved, retry only ART if definitely failed, or wait if still unknown.

[Business requirements and proposed defaults](spec.md)
