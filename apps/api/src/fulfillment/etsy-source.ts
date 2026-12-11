import type { components } from '../generated/api.js';
import { AppError } from '../app-foundation/application/errors.js';
import { etsyId } from '../etsy/provider.js';
import { projectOrderItems } from '../etsy/order-items.js';
import { decodeLabel } from './configuration.js';
import type { Schema, Selection } from './configuration.js';
import { ordersDiagnostic } from '../etsy/orders-diagnostics.js';

export interface SourceItem {
  receiptId: string; transactionId: string;
  item: components['schemas']['EtsyOrderItem'];
  shipping: { name: string; first_line: string; second_line: string; city: string; state: string; zip: string; country_iso: string };
  mockup: string;
}
export function selectedReceipt(raw: Record<string, unknown>, receiptId: string, shopId: string) {
  const diagnostic = ordersDiagnostic.getStore();
  try {
    diagnostic?.enter('receipt_identity','invalid_value','receipt_id');
    if (etsyId(raw.receipt_id) !== receiptId) throw new Error();
    diagnostic?.enter('receipt_identity','invalid_value','shop_id');
    if (raw.shop_id !== undefined && etsyId(raw.shop_id) !== shopId) throw new Error();
  } catch { throw new AppError('upstream_unavailable'); }
  diagnostic?.enter('receipt_shape','array_required','transactions');
  if (!Array.isArray(raw.transactions)) throw new AppError('upstream_unavailable');
  const items = projectOrderItems({ count: raw.transactions.length,results:raw.transactions },receiptId).results;
  const read = (key: string) => {
    diagnostic?.enter('receipt_address','invalid_value',key);
    const value = raw[key];
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string' || value.length > 2048 || !value.isWellFormed()) throw new AppError('upstream_unavailable');
    return decodeLabel(value);
  };
  return { items, shipping: { name:read('name'),first_line:read('first_line'),second_line:read('second_line'),
    city:read('city'),state:read('state'),zip:read('zip'),country_iso:read('country_iso') } };
}
export function itemVariants(item: components['schemas']['EtsyOrderItem']): Schema['FulfillmentVariant'][] {
  return (item.variations ?? []).flatMap(pair => typeof pair.formatted_name === 'string' && typeof pair.formatted_value === 'string'
    ? [{name:decodeLabel(pair.formatted_name),value:decodeLabel(pair.formatted_value)}] : []);
}
export function selectionInput(value: unknown): Selection[] {
  if (!Array.isArray(value) || !value.length || value.length > 20) throw new AppError('invalid_request');
  const seen = new Set<string>();
  return value.map(raw => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).sort().join(',') !== 'receiptId,transactionId'
      || typeof raw.receiptId !== 'string' || typeof raw.transactionId !== 'string') throw new AppError('invalid_request');
    const receiptId = etsyId(raw.receiptId), transactionId = etsyId(raw.transactionId);
    if (seen.has(transactionId)) throw new AppError('invalid_request');
    seen.add(transactionId); return {receiptId,transactionId};
  });
}
