import { AppError } from '../app-foundation/application/errors.js';
import { record } from '../app-foundation/application/validation.js';
import { etsyId } from '../etsy/provider.js';
import { list, text, variants, type Schema, type Selection, type Field } from './configuration.js';
import type { SourceItem } from './etsy-source.js';

export type ImportedFact = Schema['FulfillmentImportedFact'];
type Shipping = Schema['FulfillmentImportedShipping'];
export const shippingFields = [
  ['name','name','G'], ['firstLine','first_line','H'], ['secondLine','second_line','H'],
  ['city','city','J'], ['postalCode','zip','K'], ['state','state','L'], ['countryCode','country_iso','M'],
] as const;
const shippingKeys = shippingFields.map(([key]) => key);
const comparable = (value: string) => value.normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase();
export function importedFactsInput(value: unknown, selection: Selection[]): ImportedFact[] {
  const seen = new Set<string>(), receipts = new Map<string,Shipping>();
  return list(value,20).map(raw => {
    const input = record(raw,['receiptId','transactionId','shipping','variants'],['receiptId','transactionId']);
    if (typeof input.receiptId !== 'string' || typeof input.transactionId !== 'string') throw new AppError('invalid_request');
    const receiptId = etsyId(input.receiptId), transactionId = etsyId(input.transactionId);
    if (seen.has(transactionId) || !selection.some(row => row.receiptId === receiptId && row.transactionId === transactionId)) throw new AppError('invalid_request');
    seen.add(transactionId);
    const fact: ImportedFact = {receiptId,transactionId};
    if (input.shipping !== undefined) {
      const shipping = record(input.shipping,shippingKeys,[]), prior = receipts.get(receiptId) ?? {};
      fact.shipping = {};
      for (const key of shippingKeys) {
        if (shipping[key] === undefined) continue;
        const value = text(shipping[key],2048,true).normalize('NFC').trim();
        if (key === 'countryCode' && !/^[A-Z]{2}$/.test(value)) throw new AppError('invalid_request');
        if (!value) continue;
        if (prior[key] && comparable(prior[key]) !== comparable(value)) throw new AppError('invalid_request');
        fact.shipping[key] = value; prior[key] = value;
      }
      receipts.set(receiptId,prior);
    }
    if (input.variants !== undefined) {
      fact.variants = variants(input.variants);
      if (!fact.variants.length) throw new AppError('invalid_request');
    }
    return fact;
  });
}

// Shipping belongs to the selected receipt; item-specific variants never cross siblings.
export function importedForItem(facts: ImportedFact[] | undefined, item: Selection): ImportedFact | undefined {
  const siblings = facts?.filter(fact => fact.receiptId === item.receiptId);
  if (!siblings?.length) return undefined;
  const variants = siblings.find(fact => fact.transactionId === item.transactionId)?.variants;
  return {...item,shipping:Object.assign({},...siblings.map(fact => fact.shipping)),...(variants ? {variants} : {})};
}
export function importedShipping(source: SourceItem['shipping'], imported: Shipping | undefined) {
  const shipping = {...source}, conflicts = new Set<Field>();
  for (const [key,raw,field] of shippingFields) {
    const value = imported?.[key];
    if (!value) continue;
    if (!source[raw].trim()) shipping[raw] = value;
    else if (comparable(source[raw]) !== comparable(value)) conflicts.add(field);
  }
  return {shipping,conflicts};
}
