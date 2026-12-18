import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../app-foundation/application/errors.js';
import { record, revision, uuid } from '../app-foundation/application/validation.js';
import { etsyId } from '../etsy/provider.js';
import { list, text } from './configuration.js';
import type { Definition, Edit, Facts } from './definitions.js';
import { compileProjection } from './projection.js';
import { snapshotNumber, usesCatalog } from './design-snapshot.js';
import { renderBpCsv, renderCsv, renderXlsx } from './render.js';
import { bpDefinition, bpRows } from './order-bp.js';
import { gridDigest, planRefresh, runDigest, type RefreshWindow, type RunGroup, type RunPreview } from './runs.js';

// Pure decisions over locked snapshots, not a store. The adapter must renew Owner/shop
// authorization, then lock workspace → operation → group → draft on every transition.
type Scope = Readonly<{ workspaceId: string; actorId: string; shopId: string }>;
type Key = Scope & { readonly operationId: string };
type Binding = Pick<RunGroup, 'supplierId' | 'supplierRevision' | 'assignmentRevision' | 'configurationRevision' | 'versionId'>;
type Version = Binding & { templateRevision: number; routingRevision: number; definition: Definition };
type Current = {
  catalogRevision?: number;
  connectionRevision: number;
  // Only active, assigned, current versions for this authorized shop.
  versions: ReadonlyMap<string, Version>;
  run?: { runId: string; preview: RunPreview; digest: string };
  retry: (operationId: string, groupId: string) => { operation: Operation; hasSuccessor: boolean } | undefined;
};
type Failure = 'closed' | 'stale_preview' | 'connection_changed' | 'already_exported' | 'invalid_export' | 'too_large';
type Outcome = { state: 'pending' } | { state: 'saved'; outputId: string } | { state: 'failed'; code: Failure };
type Attempt = Readonly<Binding & {
  catalogRevision?: number;
  groupId: string; attemptId: string; retryOf?: string; gridDigest: string; identityDigest: string;
  templateRevision: number; routingRevision: number;
} & Outcome>;
type Reserved = Key & Readonly<{
  state: 'reserved'; source: 'csv' | 'xlsx' | 'etsy'; requestDigest: string; connectionRevision: number;
  runId?: string; runRevision?: number; groups: readonly Attempt[];
}>;
export type Operation = (Key & { readonly state: 'issued' | 'closed' }) | Reserved;

const responseLimit = 2 * 1024 * 1024;
export class OperationSizeError extends AppError {
  constructor(readonly limit: 'request' | 'preview' | 'receipt' | 'output') { super('too_large'); }
}

function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function exactId(value: unknown) {
  if (typeof value !== 'string') throw new AppError('invalid_request');
  return etsyId(value);
}
function conflict(): never { throw new AppError('revision_conflict'); }
function stale(): never { throw new AppError('stale_preview'); }

export function issueOperation({ workspaceId, actorId, shopId }: Scope): Operation {
  return { workspaceId, actorId, shopId: exactId(shopId), operationId: randomUUID(), state: 'issued' };
}
function scoped(scope: Scope, operation: Operation | undefined): Operation {
  if (!operation || operation.workspaceId !== scope.workspaceId || operation.actorId !== scope.actorId
    || operation.shopId !== scope.shopId) throw new AppError('not_found');
  return operation;
}

export function operationReceipt(scope: Scope, snapshot: Operation) {
  const op = scoped(scope, snapshot);
  const { operationId } = op;
  if (op.state !== 'reserved') return { operationId, state: op.state };
  const groups = op.groups.map(group => {
    const { groupId, state } = group;
    if (group.state === 'saved') return { groupId, state, outputId: group.outputId };
    if (group.state === 'failed') return { groupId, state, code: group.code };
    return { groupId, state };
  });
  return { operationId, groups };
}

export function closeUnseen(scope: Scope, snapshot: Operation): Operation {
  const op = scoped(scope, snapshot);
  return op.state === 'issued' ? { ...op, state: 'closed' } : op;
}

type Row = { receiptId: string; transactionId: string; quantity: number; cells: string[] };
function parseRow(value: unknown): Row {
  const row = record(value, ['receiptId', 'transactionId', 'quantity', 'cells']);
  const { quantity } = row;
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > 999999999) {
    throw new AppError('invalid_request');
  }
  return { receiptId: exactId(row.receiptId), transactionId: exactId(row.transactionId), quantity,
    cells: list(row.cells, 100).map(cell => text(cell, 2048, true)) };
}
const base = ['operationId', 'shopId', 'source', 'connectionRevision', 'groups'];
const fileFields = ['supplierId', 'supplierRevision', 'assignmentRevision', 'configurationRevision', 'versionId', 'rows'];

function parseRequest(value: unknown, wireBytes: number) {
  if (!Number.isSafeInteger(wireBytes) || wireBytes < 0) throw new AppError('invalid_request');
  if (wireBytes > 512 * 1024 || Buffer.byteLength(JSON.stringify(value) ?? '') > 512 * 1024) {
    throw new OperationSizeError('request');
  }
  const body = record(value, [...base, 'runId', 'expectedRevision'], base);
  const { source } = body;
  if (source !== 'etsy' && source !== 'csv' && source !== 'xlsx') throw new AppError('invalid_request');
  if (source !== 'etsy') record(body, base);
  const labels = new Set<string>(), ids = new Set<string>();
  const fields = source === 'etsy' ? ['groupId', 'gridDigest'] : ['groupId', 'gridDigest', ...fileFields];
  const groups = list(body.groups, 20).map(input => {
    const group = record(input, source === 'etsy' ? [...fields,'retryOf'] : [...fields,'retryOf','catalogRevision'], fields);
    const groupId = text(group.groupId, 2048), digest = text(group.gridDigest, 64);
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(groupId) || labels.has(groupId) || !/^[a-f0-9]{64}$/.test(digest)) throw new AppError('invalid_request');
    labels.add(groupId);
    const prior = group.retryOf === undefined ? undefined : record(group.retryOf, ['operationId', 'groupId']);
    const retryOf = prior && { operationId: uuid(prior.operationId), groupId: text(prior.groupId, 2048) };
    const common = { groupId, gridDigest: digest, retryOf };
    if (source === 'etsy') return { ...common, file: undefined };
    const rows = list(group.rows, 20).map(parseRow);
    if (!rows.length) throw new AppError('invalid_request');
    for (const row of rows) {
      if (ids.has(row.transactionId) || ids.size === 20) throw new AppError('invalid_request');
      ids.add(row.transactionId);
    }
    return { ...common, file: { supplierId: uuid(group.supplierId), versionId: uuid(group.versionId),
      supplierRevision: revision(group.supplierRevision), assignmentRevision: revision(group.assignmentRevision),
      configurationRevision: revision(group.configurationRevision),
      ...(group.catalogRevision === undefined ? {} : { catalogRevision:snapshotNumber(group.catalogRevision) }), rows } };
  });
  if (!groups.length) throw new AppError('invalid_request');
  return { operationId: uuid(body.operationId), shopId: exactId(body.shopId), source: source as Reserved['source'],
    connectionRevision: revision(body.connectionRevision), runId: source === 'etsy' ? uuid(body.runId) : undefined,
    runRevision: source === 'etsy' ? revision(body.expectedRevision) : undefined, groups };
}

// File imports disclose final values, not private mapping inputs. Reuse the projection
// constraints while reconstructing only verifiable facts and protected positions.
// OperationStore checks locked catalog pairs against the active snapshot before persisting.
function validateFile(version: Version, rows: Row[], digest: string) {
  const { definition, versionId } = version;
  const headers = definition.columns.map(column => column.label);
  if (gridDigest(headers, rows.map(row => row.cells)) !== digest) stale();
  const edits: Edit[] = [];
  const facts: Facts[] = rows.map(({ receiptId, transactionId, quantity, cells }) => {
    const values: Record<string, string> = { receiptId, transactionId, quantity: String(quantity) };
    for (const { map, position, editable } of definition.columns) {
      const value = cells[position - 1]!;
      if (map.op === 'source' && (editable === false || ['receiptId', 'transactionId', 'quantity'].includes(map.field))) {
        if (Object.hasOwn(values, map.field) && values[map.field] !== value) throw new AppError('invalid_export');
        values[map.field] = value;
      } else if (map.op !== 'empty' && !(map.op === 'fixed' && editable === false)) {
        edits.push({ transactionId, versionId, position, value });
      }
    }
    return { ...values, receiptId, transactionId, quantity: String(quantity) };
  });
  const columns = definition.columns.map(column => {
    const { map, editable } = column;
    if (map.op === 'source' || map.op === 'empty' || (map.op === 'fixed' && editable === false)) return column;
    return { ...column, editable: true, map: { op: 'manual' as const } };
  });
  const result = compileProjection(versionId, { ...definition, columns, lookups: {} })(facts, edits);
  if (result.issues.length || gridDigest(headers, result.grid) !== digest) throw new AppError('invalid_export');
}

function currentVersion(current: Current, binding: Binding) {
  const version = current.versions.get(binding.versionId);
  if (!version || version.versionId !== binding.versionId || version.supplierId !== binding.supplierId
    || version.supplierRevision !== binding.supplierRevision || version.assignmentRevision !== binding.assignmentRevision
    || version.configurationRevision !== binding.configurationRevision) stale();
  return version;
}
function checkedRun(current: Current, key: { shopId: string; runId?: string; runRevision?: number; connectionRevision: number }) {
  const run = current.run;
  if (!run || run.runId !== key.runId || run.preview.shopId !== key.shopId || run.preview.revision !== key.runRevision
    || run.preview.connectionRevision !== key.connectionRevision || runDigest(run.preview) !== run.digest) stale();
  return run.preview;
}
function identities(scope: Scope, lines: readonly { transactionId: string }[]) {
  return hash([scope.workspaceId, scope.shopId, lines.map(line => line.transactionId).sort()]);
}

// Persist the entire reservation (array order = ordinal), including unique retry links,
// or nothing. A replay never reconstructs a reservation from today's directory.
export function reserveOperation(scope: Scope, snapshot: Operation | undefined, value: unknown, wireBytes: number,
  load: () => Current): Reserved {
  const op = scoped(scope, snapshot);
  const request = parseRequest(value, wireBytes);
  if (request.operationId !== op.operationId || request.shopId !== op.shopId) throw new AppError('not_found');
  if (op.state === 'closed') conflict();
  const requestDigest = hash(request);
  if (op.state === 'reserved') return op.requestDigest === requestDigest ? op : conflict();
  const current = load();
  if (current.connectionRevision !== request.connectionRevision) throw new AppError('connection_changed');
  const run = request.source === 'etsy' ? checkedRun(current, request) : undefined;
  if (run && run.groups.length !== request.groups.length) stale();
  const groups = request.groups.map(({ groupId, gridDigest, retryOf, file }, index): Attempt => {
    const preview = run?.groups[index];
    const binding = file ?? preview ?? stale();
    const version = currentVersion(current, binding);
    const { catalogRevision } = binding;
    if (usesCatalog(version.definition) !== (catalogRevision !== undefined)) throw new AppError('invalid_request');
    if (catalogRevision !== undefined && current.catalogRevision !== catalogRevision) stale();
    if (version.definition.format !== 'csv' && !(version.definition.format === 'xlsx' && version.definition.sheet)) {
      throw new AppError('invalid_export');
    }
    if (preview && (preview.groupId !== groupId || preview.gridDigest !== gridDigest
      || preview.templateRevision !== version.templateRevision
      || (preview.routingRevision !== undefined && preview.routingRevision !== version.routingRevision))) stale();
    if (file) validateFile(version, file.rows, gridDigest);
    const identityDigest = identities(scope, file?.rows ?? preview!.lines);
    let predecessor: string | undefined;
    if (retryOf) {
      const prior = current.retry(retryOf.operationId, retryOf.groupId);
      const previous = scoped(scope, prior?.operation);
      if (previous.state !== 'reserved' || previous.operationId !== retryOf.operationId || prior?.hasSuccessor) conflict();
      const failed = previous.groups.find(group => group.groupId === retryOf.groupId);
      if (failed?.state !== 'failed' || failed.identityDigest !== identityDigest) conflict();
      predecessor = failed.attemptId;
    }
    const { supplierId, supplierRevision, assignmentRevision, configurationRevision, versionId,
      templateRevision, routingRevision } = version;
    return { groupId, attemptId: randomUUID(), retryOf: predecessor, state: 'pending', gridDigest, identityDigest,
      ...(catalogRevision === undefined ? {} : { catalogRevision }),
      supplierId, supplierRevision, assignmentRevision, configurationRevision, versionId, templateRevision, routingRevision };
  });
  const { source, connectionRevision, runId, runRevision } = request;
  const maximum = { operationId: op.operationId, groups: groups.map(({ groupId }) =>
    ({ groupId, state: 'saved', outputId: op.operationId })) };
  if (Buffer.byteLength(JSON.stringify(maximum)) > responseLimit) throw new OperationSizeError('receipt');
  return { ...op, state: 'reserved', requestDigest, source, connectionRevision, runId, runRevision, groups };
}

export function checkPreviewSize(preview: unknown) {
  if (Buffer.byteLength(JSON.stringify(preview)) > responseLimit) throw new OperationSizeError('preview');
}

export function operationStatus(scope: Scope, snapshot: Reserved) {
  const body = operationReceipt(scope, snapshot);
  return { status: snapshot.groups.some(group => group.state === 'pending') ? 202 : 200, body };
}

function transition(scope: Scope, op: Reserved, groupId: string, decide: (group: Attempt) => Outcome): Reserved {
  scoped(scope, op);
  const index = op.groups.findIndex(group => group.groupId === groupId);
  const group = op.groups[index];
  if (!group) throw new AppError('not_found');
  if (group.state !== 'pending') return op;
  return { ...op, groups: op.groups.with(index, { ...group, ...decide(group) }) };
}

// Close or record a definite failure only after ruling out an existing success under
// lock. Unknown transport outcomes never enter this transition.
export function failGroup(scope: Scope, op: Reserved, groupId: string, code: Failure) {
  return transition(scope, op, groupId, () => ({ state: 'failed', code }));
}

type Commit = {
  attemptId: string; outputId: string; current: Current; refresh?: RefreshWindow; now: number;
  request: unknown; wireBytes: number;
  etsyRows?: readonly { transactionId: string; cells: readonly string[] }[];
  memberships: ReadonlySet<string>;
};

// Re-read the locked attempt after I/O. Insert the returned original, memberships
// and saved receipt in ONE transaction only when bytes are returned. On a unique
// race roll back, re-read the winner and only then record a definite conflict.
export function commitGroup(scope: Scope, op: Reserved, groupId: string, input: Commit) {
  let bytes: Buffer | undefined;
  const operation = transition(scope, op, groupId, group => {
    const { current, refresh, now } = input;
    const request = parseRequest(input.request, input.wireBytes);
    if (input.attemptId !== group.attemptId || hash(request) !== op.requestDigest) conflict();
    const rows = request.groups.find(item => item.groupId === groupId)?.file?.rows ?? input.etsyRows ?? stale();
    if (current.connectionRevision !== op.connectionRevision) throw new AppError('connection_changed');
    const version = currentVersion(current, group);
    if (usesCatalog(version.definition) !== (group.catalogRevision !== undefined)
      || (group.catalogRevision !== undefined && group.catalogRevision !== current.catalogRevision)) stale();
    if (version.templateRevision !== group.templateRevision || version.routingRevision !== group.routingRevision) stale();
    if (op.source === 'etsy') {
      const run = checkedRun(current, op);
      if (!refresh || planRefresh(run, run.revision, now, refresh).remaining) stale();
      const original = run.groups.find(item => item.groupId === groupId);
      if (!original || original.catalogRevision !== group.catalogRevision || original.gridDigest !== group.gridDigest || original.lines.some((line, i) =>
        line.transactionId !== rows[i]?.transactionId)) stale();
    }
    const { definition } = version;
    const headers = definition.columns.map(column => column.label), grid = rows.map(row => row.cells);
    if (gridDigest(headers, grid) !== group.gridDigest || identities(scope, rows) !== group.identityDigest) stale();
    if (rows.some(row => input.memberships.has(row.transactionId))) return { state: 'failed', code: 'already_exported' };
    bytes = definition === bpDefinition ? renderBpCsv(bpRows(grid))
      : definition.format === 'csv' ? renderCsv(headers, grid) : renderXlsx(headers, grid, definition.sheet!);
    return { state: 'saved', outputId: uuid(input.outputId) };
  });
  return { operation, bytes };
}
