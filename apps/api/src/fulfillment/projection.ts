import { AppError } from '../app-foundation/application/errors.js';
import { httpsAsset } from './configuration.js';
import { extraName, type Asset } from './design-snapshot.js';
import { isSourceField, type Column, type Definition, type Edit, type Facts, type Mapping,
  type Predicate, type SourceField } from './definitions.js';

type Code = 'required' | 'unresolved' | 'invalid_choice' | 'too_long' | 'invalid_url' | 'unsafe_text';
export type ProjectionIssue = { transactionId: string; position: number; code: Code };
type Assets = ReadonlyMap<string,Asset | null>;
type Evaluate = (facts: Facts, assets?: Assets) => string | undefined;

function check(valid: unknown): asserts valid {
  if (!valid) throw new AppError('invalid_request');
}
function purchased(field: SourceField) {
  return field === 'transactionId' || field === 'receiptId' || field === 'quantity';
}
function input(field: SourceField) {
  check(isSourceField(field) && !purchased(field));
}
function literal(value: string) {
  check(typeof value === 'string' && value.length <= 2048 && value.isWellFormed());
}
// Only duplicate variation labels have an explicit undefined value. Missing labels are absent.
function ambiguous(facts: Facts, field: SourceField) {
  return facts[field] === undefined && field.startsWith('variation:') && Object.hasOwn(facts, field);
}
function predicate(rule: Predicate) {
  const { field } = rule;
  check(isSourceField(field));
  switch (rule.op) {
    case 'present': return (facts: Facts) => facts[field] !== undefined;
    case 'eq':
      literal(rule.value);
      return (facts: Facts) => facts[field] === rule.value;
    case 'in': {
      check(Array.isArray(rule.values) && rule.values.length);
      rule.values.forEach(literal);
      const values = new Set(rule.values);
      return (facts: Facts) => {
        const value = facts[field];
        return value !== undefined && values.has(value);
      };
    }
    default: throw new AppError('invalid_request');
  }
}

function compileMap(map: Mapping, tables: Definition['lookups'], branch = false): Evaluate {
  switch (map.op) {
    case 'designCatalog': {
      const { field } = map;
      check(!branch && typeof field === 'string' && Object.keys(map).length === 2);
      const name = field.slice(6);
      check(field === 'designUrl' || field === 'mockupUrl' || (field.startsWith('extra:') && extraName(name) === name));
      return (facts, assets) => {
        if (!assets) throw new AppError('stale_preview');
        const asset = facts.sku ? assets.get(facts.sku) : undefined;
        if (!asset) return '';
        return field === 'designUrl' || field === 'mockupUrl' ? asset[field] ?? ''
          : asset.extraUrls?.find(entry => entry.name === name)?.url ?? '';
      };
    }
    case 'source':
      check(isSourceField(map.field) && !(branch && purchased(map.field)));
      return facts => ambiguous(facts, map.field) ? undefined : facts[map.field] ?? '';
    case 'fixed':
      literal(map.value);
      return () => map.value;
    case 'default':
      input(map.field);
      literal(map.value);
      return facts => ambiguous(facts, map.field) ? undefined : facts[map.field] || map.value;
    case 'split':
      input(map.field);
      literal(map.separator);
      check(map.separator.length && Number.isSafeInteger(map.index) && map.index >= 0);
      return facts => facts[map.field]?.split(map.separator)[map.index];
    case 'join':
      literal(map.separator);
      check(map.fields.length > 0);
      map.fields.forEach(input);
      return facts => map.fields.some(field => ambiguous(facts, field))
        ? undefined : map.fields.map(field => facts[field]).filter(Boolean).join(map.separator);
    case 'manual': return () => undefined;
    case 'empty': return () => '';
    case 'lookup': {
      check(map.keys.length && new Set(map.keys).size === map.keys.length);
      map.keys.forEach(input);
      check(typeof map.table === 'string' && map.table.trim() && Object.hasOwn(tables, map.table));
      const rows = tables[map.table];
      check(Array.isArray(rows) && typeof map.return === 'string' && map.return.trim());
      const index = new Map<string, string>();
      // JSON tuples retain field boundaries even when the text contains delimiters.
      for (const row of rows) {
        const key = JSON.stringify(map.keys.map(field => {
          check(Object.hasOwn(row, field));
          literal(row[field]);
          return row[field].trim();
        }));
        check(!index.has(key) && Object.hasOwn(row, map.return));
        literal(row[map.return]);
        index.set(key, row[map.return]);
      }
      return facts => index.get(JSON.stringify(map.keys.map(field => facts[field]?.trim())));
    }
    case 'if': {
      check(!branch);
      const matches = predicate(map.when);
      const yes = compileMap(map.then, tables, true), no = compileMap(map.else, tables, true);
      return facts => ambiguous(facts, map.when.field) ? undefined : matches(facts) ? yes(facts) : no(facts);
    }
    default: throw new AppError('invalid_request');
  }
}

function unsafe(value: string, format: Definition['format']) {
  return !value.isWellFormed() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffe\uffff]/.test(value)
    || (format === 'csv' && /^[\s\p{Cc}]*[=+@-]/u.test(value));
}
function validate(value: string | undefined, column: Column, required: boolean, format: Definition['format']): Code | undefined {
  if (value === undefined) return 'unresolved';
  if (value.length > (column.maxLength ?? 2048)) return 'too_long';
  if (unsafe(value, format)) return 'unsafe_text';
  if (required && !value.trim()) return 'required';
  if (!value) return;
  if (column.choices && !column.choices.includes(value)) return 'invalid_choice';
  if (column.type === 'url') {
    try { httpsAsset(value); } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return 'invalid_url';
    }
  }
}
function canonicalId(value: string) {
  return typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;
}

// Compile once per immutable version. No mutable definition references escape into run evaluation.
export function compileProjection(versionId: string, definition: Definition) {
  const { language, format, columns, lookups } = structuredClone(definition);
  check(versionId && language === 1 && (format === 'csv' || format === 'xlsx'));
  check(columns.length >= 1 && columns.length <= 100);
  const verifiable = new Set<SourceField>(['receiptId', 'transactionId', 'quantity']);
  for (const { map, editable } of columns) {
    if (map.op === 'source' && editable === false) verifiable.add(map.field);
  }
  const compiled = columns.map((column, index) => {
    const { position, label, map, requiredWhen, editable, required, maxLength, choices, type } = column;
    literal(label);
    check(position === index + 1 && !unsafe(label, format));
    check(editable === undefined || typeof editable === 'boolean');
    check(required === undefined || typeof required === 'boolean');
    check(type === undefined || type === 'text' || type === 'url');
    check(maxLength === undefined || (Number.isInteger(maxLength) && maxLength > 0 && maxLength <= 2048));
    if (choices !== undefined) {
      check(Array.isArray(choices) && choices.length);
      choices.forEach(literal);
    }
    const locked = map.op === 'empty' || (map.op === 'source' && purchased(map.field));
    check(!locked || !editable);
    if (requiredWhen !== undefined) check(verifiable.has(requiredWhen.field));
    const branch = map.op === 'if' && (map.then.op === 'empty' || map.else.op === 'empty')
      ? predicate(map.when) : undefined;
    return { column, editable: !locked && editable !== false, evaluate: compileMap(map, lookups), branch,
      condition: requiredWhen && predicate(requiredWhen) };
  });

  return (rows: readonly Facts[], edits: readonly Edit[] = [], assets?: Assets) => {
    check(rows.length >= 1 && rows.length <= 20);
    const corrections = new Map<string, Map<number, string>>();
    for (const facts of rows) {
      check(canonicalId(facts.transactionId) && canonicalId(facts.receiptId) && !corrections.has(facts.transactionId));
      check(typeof facts.quantity === 'string' && /^[1-9]\d*$/.test(facts.quantity));
      for (const value of Object.values(facts)) check(value === undefined || typeof value === 'string');
      corrections.set(facts.transactionId, new Map());
    }
    for (const edit of edits) {
      const line = corrections.get(edit.transactionId);
      check(edit.versionId === versionId && line && !line.has(edit.position) && Number.isInteger(edit.position));
      check(compiled[edit.position - 1]?.editable && typeof edit.value === 'string');
      line.set(edit.position, edit.value);
    }
    const issues: ProjectionIssue[] = [];
    const grid = rows.map(facts => {
      const line = corrections.get(facts.transactionId)!;
      return compiled.map(({ column, evaluate, condition, branch }) => {
        const { position, map } = column;
        if (line.has(position) && branch && map.op === 'if') {
          check((branch(facts) ? map.then : map.else).op !== 'empty');
        }
        const value = line.get(position) ?? evaluate(facts, assets);
        const code = validate(value, column, Boolean(column.required || condition?.(facts)), format);
        if (code) issues.push({ transactionId: facts.transactionId, position, code });
        return value ?? '';
      });
    });
    return { grid, issues };
  };
}
