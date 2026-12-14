import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Schema } from '../src/fulfillment/configuration.js';
import test from 'node:test';
import { selectedReceipt } from '../src/fulfillment/etsy-source.js';
import { projectItem } from '../src/fulfillment/preview.js';
import { serializeCsv } from '../src/fulfillment/export.js';
import { bpArtwork, bpGoldenCsv, bpReceipt, bpRules } from './fulfillment-fixture.js';

test('BP Etsy export preserves the corrected receipt and both exact transaction IDs byte for byte', () => {
  const receipt = bpReceipt();
  const { items, shipping } = selectedReceipt(receipt, receipt.receipt_id, '71');
  const config = {
    assignment: { supplier: 'bp' as const, shopId: '71', enabled: true, revision: 1 },
    rules: bpRules, artwork: bpArtwork, catalog: [],
  };
  const rows = items.map(item => projectItem({
    receiptId: receipt.receipt_id, transactionId: item.transaction_id, item, shipping,
    mockup: 'https://assets.example.invalid/purchased.png',
  }, config, [{ receiptId: receipt.receipt_id, transactionId: null, field: 'K', value: '02108' }]).row);
  assert.deepEqual(serializeCsv(rows), bpGoldenCsv);
});

interface Definition { $ref?:string; type?:string; nullable?:boolean; required?:string[]; properties?:Record<string,Definition>;
  additionalProperties?:boolean; items?:Definition; prefixItems?:Definition[]; anyOf?:Definition[]; oneOf?:Definition[]; enum?:unknown[]; const?:unknown;
  minItems?:number; maxItems?:number; minimum?:number; maximum?:number; minLength?:number; maxLength?:number; pattern?:string }
const contract = JSON.parse(readFileSync(new URL('../../../../specs/001-connectivity-foundation/contracts/openapi.json',import.meta.url),'utf8')) as {components:{schemas:Record<string,Definition>}};
function matches(value:unknown,schema:Definition):boolean {
  if(schema.$ref)return matches(value,contract.components.schemas[schema.$ref.split('/').at(-1)!]!);
  if(value===null)return schema.nullable===true || schema.type==='null' || (schema.anyOf?.some(item=>matches(value,item)) ?? false);
  if(schema.anyOf)return schema.anyOf.some(item=>matches(value,item));
  if(schema.oneOf)return schema.oneOf.filter(item=>matches(value,item)).length===1;
  if(schema.enum && !schema.enum.includes(value))return false;
  if(Object.hasOwn(schema,'const') && value!==schema.const)return false;
  if(schema.type==='object') {
    if(!value || typeof value!=='object' || Array.isArray(value))return false;
    const record=value as Record<string,unknown>;
    return (schema.required??[]).every(key=>Object.hasOwn(record,key)) && Object.entries(record).every(([key,item])=>schema.properties?.[key] ? matches(item,schema.properties[key]) : schema.additionalProperties!==false);
  }
  if(schema.type==='array')return Array.isArray(value) && value.length>=(schema.minItems??0) && value.length<=(schema.maxItems??Infinity) && value.every((item,index)=>matches(item,schema.prefixItems?.[index] ?? schema.items!));
  if(schema.type==='string')return typeof value==='string' && value.length>=(schema.minLength??0) && value.length<=(schema.maxLength??Infinity) && (!schema.pattern || new RegExp(schema.pattern).test(value));
  if(schema.type==='integer')return Number.isInteger(value) && Number(value)>=(schema.minimum??-Infinity) && Number(value)<=(schema.maximum??Infinity);
  if(schema.type==='boolean')return typeof value==='boolean';
  return false;
}
export function parseContract<K extends keyof Schema>(value:unknown,name:K):Schema[K] {
  assert.ok(matches(value,contract.components.schemas[name]!),`Response violates ${name}`);
  return value as Schema[K];
}
export type RouteSchema<P extends string> = P extends '/suppliers/bp/assignment' ? 'FulfillmentAssignment'
  : P extends '/suppliers/bp/layout' ? 'FulfillmentBpLayout'
  : P extends '/suppliers/bp/mappings/preview' ? 'FulfillmentMappingPreview'
  : P extends '/suppliers/bp/mappings' ? 'FulfillmentMappings' : P extends '/suppliers/bp/artwork' ? 'FulfillmentArtwork'
  : P extends '/suppliers/bp/catalog-imports' ? 'FulfillmentCatalogImport'
  : P extends `/suppliers/bp/catalog${string}` ? 'FulfillmentCatalog'
  : P extends `/etsy/orders${string}` ? 'FulfillmentOrders' : P extends `/drafts/${string}/export` ? 'FulfillmentExportResult'
  : P extends '/file-exports' ? 'FulfillmentBatch'
  : P extends `/drafts${string}` ? 'FulfillmentDraft' : P extends '/batches' ? 'FulfillmentBatchList' : 'FulfillmentBatchDetail';
export function responseSchema<P extends string>(path:P):RouteSchema<P> {
  const name = path==='/suppliers/bp/assignment' ? 'FulfillmentAssignment'
    : path==='/suppliers/bp/layout' ? 'FulfillmentBpLayout'
    : path==='/suppliers/bp/mappings/preview' ? 'FulfillmentMappingPreview'
    : path==='/suppliers/bp/mappings' ? 'FulfillmentMappings' : path==='/suppliers/bp/artwork' ? 'FulfillmentArtwork'
    : path==='/suppliers/bp/catalog-imports' ? 'FulfillmentCatalogImport' : path.startsWith('/suppliers/bp/catalog') ? 'FulfillmentCatalog'
    : path.startsWith('/etsy/orders') ? 'FulfillmentOrders' : path.startsWith('/drafts/') && path.endsWith('/export') ? 'FulfillmentExportResult'
    : path==='/file-exports' ? 'FulfillmentBatch'
    : path.startsWith('/drafts') ? 'FulfillmentDraft' : path==='/batches' ? 'FulfillmentBatchList' : 'FulfillmentBatchDetail';
  // Mirrors the conditional path mapping; the returned schema validates the HTTP body.
  return name as RouteSchema<P>;
}
