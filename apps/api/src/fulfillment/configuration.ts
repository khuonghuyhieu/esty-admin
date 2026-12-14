import { createHash } from 'node:crypto';
import type { components } from '../generated/api.js';
import { AppError } from '../app-foundation/application/errors.js';
import { record } from '../app-foundation/application/validation.js';

export type Schema = components['schemas'];
export type Rule = Schema['FulfillmentRule'];
export type Artwork = Schema['FulfillmentArtworkEntry'];
export type CatalogRow = Schema['FulfillmentCatalogRow'];
export type Selection = Schema['FulfillmentSelection'];
export type Edit = Schema['FulfillmentEdit'];
export type Row = Schema['FulfillmentPreviewRow'];
export type Field = Schema['FulfillmentField'];
export const fields: readonly Field[] = ['A','C','D','E','F','G','H','J','K','L','M','O','Q','AO','AS'];
export const receiptFields: readonly Field[] = ['A','G','H','J','K','L','M','AO'];
export const purchasedFields = ['A','C','AS'] as const;
export function isPurchasedField(field: Field): boolean {
  return purchasedFields.some(key => key === field);
}
export function revision(value: unknown): number {
  if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 2147483646) throw new AppError('invalid_request');
  return Number(value);
}
export function text(value: unknown, maximum = 2048, empty = false): string {
  if (typeof value !== 'string' || value.length > maximum || (!empty && !value.trim())
    || !value.isWellFormed() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) throw new AppError('invalid_request');
  return value;
}
export function list(value: unknown, maximum: number): unknown[] {
  if (!Array.isArray(value) || value.length > maximum) throw new AppError('invalid_request');
  return value;
}
export function httpsAsset(value: unknown): string {
  const raw = text(value);
  let url: URL;
  try { url = new URL(raw); } catch { throw new AppError('invalid_request'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.port
    || url.hostname === 'localhost' || !url.hostname.includes('.') || /^[\d.]+$/.test(url.hostname)
    || url.hostname.startsWith('[')) throw new AppError('invalid_request');
  // URLs are never fetched by this application; the operator supplies BP-accessible assets.
  return raw;
}
export function decodeLabel(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (all, entity: string) => {
    const named: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
    if (entity[0] !== '#') return named[entity.toLowerCase()] ?? all;
    const code = Number.parseInt(entity.slice(entity[1]?.toLowerCase() === 'x' ? 2 : 1), entity[1]?.toLowerCase() === 'x' ? 16 : 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : all;
  }).normalize('NFC').trim();
}
export function variants(value: unknown): Schema['FulfillmentVariant'][] {
  const seen = new Set<string>();
  return list(value, 10).map(item => {
    const input = record(item, ['name','value']);
    const pair = { name: decodeLabel(text(input.name, 128)), value: decodeLabel(text(input.value, 256)) };
    if (!pair.name || !pair.value || seen.has(pair.name)) throw new AppError('invalid_request');
    seen.add(pair.name); return pair;
  });
}
export function ruleKey(rule: Rule): string {
  const pairs = rule.variants.map(({name,value}) => [name,value]).sort((a,b) => a[0]! < b[0]! ? -1 : a[0]! > b[0]! ? 1 : 0);
  // Keep the PostgreSQL index entry bounded even for ten multibyte pairs.
  return createHash('sha256').update(JSON.stringify([rule.matchMode ?? 'subset',pairs,rule.ignoredLabels?.toSorted() ?? []])).digest('hex');
}
export function rulesInput(value: unknown): Rule[] {
  const seen = new Set<string>();
  return list(value, 1000).map(raw => {
    const input = record(raw, ['variants','sku','matchMode','ignoredLabels'], ['variants','sku']);
    const rule: Rule = { variants: variants(input.variants), sku: text(input.sku,256) };
    if (!rule.variants.length) throw new AppError('invalid_request');
    if (input.matchMode !== undefined) {
      if (input.matchMode !== 'exact' && input.matchMode !== 'subset') throw new AppError('invalid_request');
      rule.matchMode = input.matchMode;
    }
    if (input.ignoredLabels !== undefined) {
      if (rule.matchMode !== 'exact') throw new AppError('invalid_request');
      const labels = new Set(rule.variants.map(pair => pair.name));
      rule.ignoredLabels = list(input.ignoredLabels,10).map(rawLabel => {
        const label = text(decodeLabel(text(rawLabel,128)),128);
        if (labels.has(label)) throw new AppError('invalid_request');
        labels.add(label);
        return label;
      });
    }
    const key = ruleKey(rule);
    if (seen.has(key)) throw new AppError('duplicate_mapping');
    seen.add(key); return rule;
  });
}
export function artworkInput(value: unknown): Artwork[] {
  const seen = new Set<string>();
  return list(value, 1000).map(raw => {
    const input = record(raw, ['code','url','mockupFrontUrl'], ['code','url']);
    if (typeof input.code !== 'string' || !/^[A-Za-z0-9_]{1,64}$/.test(input.code)) throw new AppError('invalid_request');
    if (seen.has(input.code)) throw new AppError('duplicate_artwork');
    seen.add(input.code);
    const entry: Artwork = { code: input.code, url: httpsAsset(input.url) };
    if (input.mockupFrontUrl !== undefined) entry.mockupFrontUrl = httpsAsset(input.mockupFrontUrl);
    return entry;
  });
}
export function catalogInput(value: unknown): CatalogRow[] {
  return list(value, 2000).map(raw => {
    const input = record(raw, ['sku','product','facility','color','size']);
    return { sku: text(input.sku,256), product: text(input.product,256,true), facility: text(input.facility,256,true),
      color: text(input.color,256,true), size: text(input.size,256,true) };
  });
}
export function resolveMapping(pairs: Schema['FulfillmentVariant'][], etsySku: string, rules: Rule[], artwork: Artwork[], sourceCount = pairs.length) {
  const matches = rules.filter(rule => {
    if (rule.matchMode === 'exact') {
      // Etsy may omit a formatted field. A partial projection cannot prove equality.
      if (pairs.length !== sourceCount) return false;
      let count = 0;
      for (const pair of pairs) if (!rule.ignoredLabels?.includes(pair.name)) count++;
      if (count !== rule.variants.length) return false;
    }
    return rule.variants.every(pair => pairs.some(value => value.name === pair.name && value.value === pair.value));
  });
  const code = /^[^-]+-[^-]+_([A-Za-z0-9_]+)-BP$/.exec(etsySku)?.[1] ?? null;
  const asset = artwork.find(row => row.code === code);
  const issues: Schema['FulfillmentIssue'][] = [];
  if (matches.length !== 1) issues.push({ field: 'E', code: matches.length ? 'ambiguous_variant_rule' : 'missing_variant_rule' });
  if (!asset) issues.push({ field:'O', code:'missing_artwork' });
  return { sku: matches.length === 1 ? matches[0]!.sku : '', artworkUrl: asset?.url ?? '', designCode: code, issues };
}
