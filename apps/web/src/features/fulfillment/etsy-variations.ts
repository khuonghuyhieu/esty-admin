import { decodeLabel, type Variant } from "./model.ts";

export type VariationField = `variation:${string}`;

export function isVariationLabel(label: string) {
  return label.length > 0 && label.length <= 200 && label.isWellFormed() && label === label.trim()
    && !/\p{Cc}/u.test(label) && label === label.normalize("NFC") && (label.length <= 100 || [...label].length <= 100);
}

export function isVariationField(value: string): value is VariationField {
  return value.startsWith("variation:") && isVariationLabel(value.slice("variation:".length));
}

// API picker pairs have already been entity-decoded. Keep only exact, unique normalized names.
export function namedVariations(pairs: readonly Variant[]) {
  const unique = new Map<string, string | null>();
  let ambiguous = false;
  for (const pair of pairs) {
    const option = pair.option.trim().normalize("NFC");
    if (!isVariationLabel(option)) { ambiguous = true; continue; }
    const value = pair.value.trim().normalize("NFC");
    if (unique.has(option)) {
      unique.set(option, null);
      ambiguous = true;
    } else {
      unique.set(option, value);
      if (!value) ambiguous = true;
    }
  }
  const variants: Variant[] = [], duplicates: string[] = [];
  for (const [option, value] of unique) {
    if (value === null) duplicates.push(option);
    else if (value) variants.push({ option, value });
  }
  return { variants, ambiguous, duplicates };
}

export function parseEtsyVariations(raw: string) {
  if (!raw.trim()) return { variants: [], ambiguous: false, duplicates: [] };
  // Split before decoding: encoded commas and colons belong to the original label/value.
  const pairs: Variant[] = [];
  for (const segment of raw.split(/,(?=\s*[^,:\r\n]+:)/u)) {
    const colon = segment.indexOf(":");
    if (colon <= 0) return { variants: [], ambiguous: true, duplicates: [] };
    pairs.push({ option: decodeLabel(segment.slice(0, colon)), value: decodeLabel(segment.slice(colon + 1)) });
  }
  return namedVariations(pairs);
}
