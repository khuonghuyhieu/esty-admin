import type { PreviewRow } from "./model.ts";

// A file contains no purchased image identity. Only the exact selected item's
// resolved automatic Q cell may promote its placeholder to a network image.
export function reviewedPhotoUrl(row: PreviewRow | undefined): string | null {
  const cell = row?.cells.Q;
  if (!cell || cell.source !== "Etsy" || cell.issue) return null;
  try {
    const url = new URL(cell.value);
    return url.protocol === "https:" && url.hostname === "i.etsystatic.com" && !url.port && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
