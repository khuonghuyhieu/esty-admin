import { createHash } from 'node:crypto';
import { fields, isPurchasedField, receiptFields, resolveMapping, httpsAsset, decodeLabel } from './configuration.js';
import type { Edit, Row, Field, Schema } from './configuration.js';
import type { Configuration } from './repository.js';
import { itemVariants } from './etsy-source.js';
import type { SourceItem } from './etsy-source.js';
import { importedShipping, type ImportedFact } from './imported-facts.js';

export function fieldIssue(field: Field, value: string): Schema['FulfillmentIssue']['code'] | null {
  if (!value.trim() || value.length > 2048 || !value.isWellFormed() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) return 'invalid_value';
  // Refuse spreadsheet formulas rather than inserting an apostrophe that changes BP meaning.
  if (/^[\s]*[=+@-]/.test(value) || /^[\t\r\n]/.test(value)) return 'unsafe_formula';
  if (field === 'C' && !/^[1-9]\d{0,8}$/.test(value)) return 'invalid_value';
  if (field === 'AS' && (!/^[1-9]\d{0,18}$/.test(value) || BigInt(value) > 9223372036854775807n)) return 'invalid_value';
  if (field === 'M' && !/^[A-Z]{2}$/.test(value)) return 'invalid_value';
  if (field === 'AO' && !['standard','express'].includes(value)) return 'invalid_value';
  if (field === 'O' || field === 'Q') { try { httpsAsset(value); } catch { return 'invalid_value'; } }
  return null;
}
export function projectItem(source: SourceItem, config: Configuration, edits: Edit[], imported?: ImportedFact): { row: Row; fingerprint: string } {
  const { item } = source;
  const { shipping, conflicts } = importedShipping(source.shipping,imported?.shipping);
  const apiVariants = itemVariants(item);
  const mapping = resolveMapping(apiVariants,item.sku ?? '',config.rules,config.artwork,item.variations?.length);
  if (imported?.variants) {
    const fileMapping = resolveMapping(imported.variants,item.sku ?? '',config.rules,config.artwork);
    if (!apiVariants.length) {
      mapping.sku = fileMapping.sku;
      mapping.issues = [...mapping.issues.filter(issue => issue.field !== 'E'),...fileMapping.issues.filter(issue => issue.field === 'E')];
    } else if (!mapping.sku || !fileMapping.sku || mapping.sku !== fileMapping.sku) {
      conflicts.add('E');
    }
  }
  let additionalAddressIncluded = false;
  if (imported && shipping.first_line.trim() && shipping.second_line.trim() && !conflicts.has('H')) {
    const first = shipping.first_line.trim(), second = shipping.second_line.trim();
    const normalizedFirst = first.normalize('NFC').toLowerCase(), normalizedSecond = second.normalize('NFC').toLowerCase();
    // A file may already contain the complete address in line one.
    if (normalizedFirst !== normalizedSecond && !normalizedFirst.endsWith(`, ${normalizedSecond}`)
      && !normalizedFirst.endsWith(`\n${normalizedSecond}`)) shipping.first_line = `${first}, ${second}`;
    additionalAddressIncluded = true;
  }
  const service = (item.shipping_upgrade || item.shipping_method || '').trim().toLowerCase();
  const values: Record<Field,string> = {
    A:source.receiptId,C:item.quantity ?? '',D:decodeLabel(item.title ?? ''),E:mapping.sku,F:item.sku ?? '',
    G:shipping.name,H:shipping.first_line,J:shipping.city,K:shipping.zip,L:shipping.state,M:shipping.country_iso.toUpperCase(),
    O:mapping.artworkUrl,Q:source.mockup,AO:['standard','express'].includes(service) ? service : '',AS:source.transactionId,
  };
  const fingerprintFacts: unknown[] = [values,shipping.second_line,mapping.issues];
  // Bind raw API facts too: a newly populated API value must not hide behind an identical file fallback.
  if (imported) fingerprintFacts.push(source.shipping,apiVariants,imported,[...conflicts]);
  const fingerprint = createHash('sha256').update(JSON.stringify(fingerprintFacts)).digest('hex');
  const row: Row = { receiptId:source.receiptId,transactionId:source.transactionId,cells:{} as Row['cells'],issues:[],additionalAddress:shipping.second_line };
  for (const field of fields) {
    const edit = edits.find(edit => edit.receiptId === source.receiptId && edit.field === field
      && edit.transactionId === (receiptFields.includes(field) ? null : source.transactionId));
    const protectedField = isPurchasedField(field);
    const manual = !protectedField && edit !== undefined && edit.value !== null;
    const value = manual ? edit.value! : values[field];
    row.cells[field] = {value,source:manual ? 'manual' : ['E','O'].includes(field) ? 'configuration' : 'etsy'};
    let issue = fieldIssue(field,value);
    if (!manual && !value) {
      issue = mapping.issues.find(issue => issue.field === field)?.code
        ?? (field === 'Q' ? 'unavailable_mockup' : field === 'AO' ? 'unknown_shipping_service'
          : ['G','H','J','K','L','M'].includes(field) ? 'missing_etsy_shipping' : 'missing_etsy_value');
    }
    if (!manual && conflicts.has(field)) issue = 'invalid_value';
    if (protectedField && edit?.value != null && edit.value !== value) issue = 'invalid_value';
    if (issue) row.issues.push({field,code:issue});
    if (field === 'H' && shipping.second_line && !manual && !additionalAddressIncluded) row.issues.push({field,code:'additional_address'});
  }
  if (imported && (additionalAddressIncluded || row.cells.H.source === 'manual')
    && !row.issues.some(issue => issue.field === 'H')) row.additionalAddress = '';
  return {row,fingerprint};
}
export function consistentReceipts(rows: Row[]): boolean {
  const first = new Map<string,Row>();
  for (const row of rows) {
    const prior = first.get(row.receiptId);
    if (prior && [...receiptFields].some(field => prior.cells[field].value !== row.cells[field].value)) return false;
    first.set(row.receiptId,row);
  }
  return true;
}
