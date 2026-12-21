import { AppError } from '../app-foundation/application/errors.js';
import { record } from '../app-foundation/application/validation.js';
import { list, text } from './configuration.js';
import { sourceFields, type Definition, type Edit, type Facts } from './definitions.js';
import type { Asset } from './design-snapshot.js';
import { compileProjection, type ProjectionIssue } from './projection.js';
import { renderCsv } from './render.js';

function check(ok: unknown): asserts ok {
  if (!ok) throw new AppError('invalid_request');
}

function dictionary(value: unknown) {
  check(value && typeof value === 'object' && !Array.isArray(value));
  return Object.entries(value);
}

// The evaluator validates operands and semantics. Check exact JSON shapes before compiling.
function predicate(value: unknown) {
  const { op } = record(value,['op','field','value','values'],['op','field']);
  record(value,op === 'present' ? ['op','field'] : ['op','field',op === 'eq' ? 'value' : 'values']);
}

const operands = {
  source:['field'], designCatalog:['field'], fixed:['value'], default:['field','value'], lookup:['table','keys','return'],
  split:['field','separator','index'], join:['fields','separator'], manual:[], empty:[], if:['when','then','else'],
};
function mapping(value: unknown, branch = false) {
  check(value && typeof value === 'object' && 'op' in value && typeof value.op === 'string' && Object.hasOwn(operands,value.op));
  const op = value.op as keyof typeof operands;
  const map = record(value,['op',...operands[op]]);
  if (op === 'designCatalog') check(!branch);
  if (op === 'if') {
    check(!branch);
    predicate(map.when);
    mapping(map.then,true);
    mapping(map.else,true);
  }
  if (op === 'join') check(Array.isArray(map.fields));
  if (op === 'lookup') check(Array.isArray(map.keys));
}

function rowNumber(value: unknown): number {
  check(typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5000);
  return value;
}

export function normalizedDefinition(value: unknown, draftId: string) {
  const keys = ['language','format','headerRow','dataStart','dataEnd','excludeRows','omissions','columns','lookups'];
  const input = record(value,[...keys,'sheet'],keys);
  if (input.format === 'xlsx') {
    const sheet = text(input.sheet,31);
    check(!/[\[\]:*?/\\\x00-\x1f\ufffe\uffff]|^'|'$/.test(sheet));
  } else check(input.format === 'csv' && !Object.hasOwn(input,'sheet'));
  const header = rowNumber(input.headerRow), start = rowNumber(input.dataStart), end = rowNumber(input.dataEnd);
  check(header < start && start <= end);
  const excluded = new Set(list(input.excludeRows,5000).map(rowNumber));
  check(!excluded.has(header) && excluded.size === (input.excludeRows as unknown[]).length);
  check([...excluded].filter(row => row >= start && row <= end).length < end-start+1);
  for (const omission of list(input.omissions,5000)) text(omission);
  for (const [name,rows] of dictionary(input.lookups)) {
    text(name);
    for (const row of list(rows,5000)) for (const [key,cell] of dictionary(row)) {
      text(key);
      text(cell,2048,true);
    }
  }
  for (const raw of list(input.columns,100)) {
    const column = record(raw,['position','label','map','editable','required','requiredWhen','choices','maxLength','type'],
      ['position','label','map']);
    mapping(column.map);
    if (column.requiredWhen !== undefined) predicate(column.requiredWhen);
  }
  const definition = input as Definition;
  return { definition,project:compileProjection(draftId,definition) };
}

const synthetic: Facts = {
  receiptId:'10001',transactionId:'20001',quantity:'2',sku:'POSTER-A3-BP',title:'Sample Poster',product:'Poster',
  size:'A3',color:'Blue',recipient:'Example Buyer',address1:'1 Example Street',address2:'Unit A',city:'Sample City',
  region:'CA',postalCode:'00001',country:'US',shipping:'Standard',designFront:'https://example.invalid/design',
  mockupFront:'https://example.invalid/mockup',
};
const sampleFields = sourceFields.filter(key => key !== 'receiptId' && key !== 'transactionId' && key !== 'quantity');
export type XlsxRenderer = (headers: readonly string[], rows: readonly (readonly string[])[], sheet: string) => Buffer;

interface CompiledDefinition {
  definition: Definition;
  project(rows: readonly Facts[], edits: readonly Edit[], assets: ReadonlyMap<string,Asset>): { grid: string[][]; issues: ProjectionIssue[] };
}

function sampleAssets(definition: Definition) {
  const names = new Set<string>();
  for (const {map} of definition.columns) {
    if (map.op === 'designCatalog' && map.field.startsWith('extra:')) names.add(map.field.slice(6));
  }
  const extraUrls = Array.from(names,name => ({name,url:`https://example.invalid/extra/${encodeURIComponent(name)}.png`}));
  return new Map([[synthetic.sku!, { code:synthetic.sku!,designUrl:'https://example.invalid/design.png',
    mockupUrl:'https://example.invalid/mockup.png',extraUrls }]]);
}

export function renderSample(draftId: string, compiled: CompiledDefinition, values: unknown, xlsx?: XlsxRenderer) {
  const input = values === undefined ? {} : record(values,['fields','manual'],[]);
  const fields = input.fields === undefined ? {} : record(input.fields,sampleFields,[]);
  for (const value of Object.values(fields)) text(value,2048,true);
  const edits = dictionary(input.manual === undefined ? {} : input.manual).map(([key,value]) => {
    check(/^[1-9]\d{0,2}$/.test(key) && Number(key) <= compiled.definition.columns.length);
    return { versionId:draftId,transactionId:synthetic.transactionId,position:Number(key),value:text(value,2048,true) };
  });
  const facts = { ...synthetic,...fields };
  const { grid,issues } = compiled.project([facts],edits,sampleAssets(compiled.definition));
  if (issues.length) throw new AppError('invalid_export');
  return renderAttachment(compiled.definition,grid,xlsx);
}

export function renderExample(value: unknown, xlsx?: XlsxRenderer) {
  const { definition,project } = normalizedDefinition(value,'example');
  const { grid,issues } = project([synthetic],[],sampleAssets(definition));
  // An example is not evidence of a successful order. Never emit invalid cells.
  for (const { position } of issues) grid[0]![position-1] = '';
  return renderAttachment(definition,grid,xlsx);
}

function renderAttachment({ columns,format,sheet }: Definition, grid: string[][], xlsx?: XlsxRenderer) {
  const headers = columns.map(column => column.label);
  const bytes = format === 'csv' ? renderCsv(headers,grid) : xlsx?.(headers,grid,sheet!);
  if (!bytes) throw new AppError('dependency_unavailable');
  if (!bytes.length) throw new AppError('invalid_export');
  if (bytes.length > 2 * 1024 * 1024) throw new AppError('too_large');
  return { bytes,filename:`sample.${format}`,contentType:format === 'csv' ? 'text/csv; charset=utf-8'
    : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
}
