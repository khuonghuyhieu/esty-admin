import { createHash } from 'node:crypto';
import { AppError } from '../app-foundation/application/errors.js';
import { revision as positiveRevision, uuid } from '../app-foundation/application/validation.js';
import { snapshotNumber } from './design-snapshot.js';
import { etsyId } from '../etsy/provider.js';
import { text, type Selection } from './configuration.js';
import { selectionInput } from './etsy-source.js';

export interface RunLine extends Selection {
  quantity: string;
  fingerprint: string;
}

export interface RunGroup {
  groupId: string;
  supplierId: string;
  code: string;
  supplierRevision: number;
  assignmentRevision: number;
  configurationRevision: number;
  templateId: string;
  templateRevision: number;
  routingRevision?: number;
  catalogRevision?: number;
  versionId: string;
  gridDigest: string;
  lines: readonly (Selection & { quantity: string })[];
}

export interface RunPreview {
  shopId: string;
  revision: number;
  connectionRevision: number;
  selection: readonly RunLine[];
  groups: readonly RunGroup[];
}

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function gridDigest(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  if (!Array.isArray(headers) || !headers.length || !Array.isArray(rows) || !rows.length || rows.length > 20) {
    throw new AppError('invalid_request');
  }
  for (const header of headers) text(header, 2048, true);
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== headers.length) throw new AppError('invalid_request');
    for (const cell of row) text(cell, 2048, true);
  }
  return digest([headers, rows]);
}

function exactId(value: unknown): string {
  if (typeof value !== 'string') throw new AppError('invalid_request');
  return etsyId(value);
}

export function runSelection(value: unknown): Selection[] {
  if (!Array.isArray(value) || !value.length || value.length > 20) throw new AppError('invalid_request');
  for (const line of value) {
    if (!line || !Object.hasOwn(line, 'receiptId') || !Object.hasOwn(line, 'transactionId')) throw new AppError('invalid_request');
  }
  return selectionInput(value);
}

// Group order is explicit; each group's rows are a subsequence of the selection.
export function runDigest(run: RunPreview): string {
  if (!run.selection.length || run.selection.length > 20) throw new AppError('invalid_request');
  const remaining = new Map<string, number>();
  const facts = run.selection.map(({ receiptId, transactionId, quantity, fingerprint }, index) => {
    if (remaining.has(transactionId) || typeof quantity !== 'string' || !/^[1-9]\d{0,8}$/.test(quantity)
      || !fingerprint) throw new AppError('invalid_request');
    remaining.set(transactionId, index);
    return [exactId(receiptId), exactId(transactionId), quantity, fingerprint];
  });
  const ids = new Set<string>();
  const groups = run.groups.map(group => {
    if (!group.groupId || ids.has(group.groupId) || !group.lines.length || !/^[a-f0-9]{64}$/.test(group.gridDigest)) {
      throw new AppError('invalid_request');
    }
    ids.add(group.groupId);
    let last = -1;
    const members = group.lines.map(({ receiptId, transactionId, quantity }) => {
      const index = remaining.get(transactionId);
      if (index === undefined || index <= last) throw new AppError('invalid_request');
      const purchased = run.selection[index]!;
      if (receiptId !== purchased.receiptId || quantity !== purchased.quantity) throw new AppError('invalid_request');
      remaining.delete(transactionId);
      last = index;
      return transactionId;
    });
    if (!/^[A-Z0-9]{1,32}$/.test(group.code)) throw new AppError('invalid_request');
    return [group.groupId, uuid(group.supplierId), group.code, positiveRevision(group.supplierRevision),
      positiveRevision(group.assignmentRevision), positiveRevision(group.configurationRevision), uuid(group.templateId),
      positiveRevision(group.templateRevision), uuid(group.versionId), group.gridDigest, members,
      ...(group.routingRevision === undefined ? [] : [positiveRevision(group.routingRevision)]),
      ...(group.catalogRevision === undefined ? [] : [['catalog',snapshotNumber(group.catalogRevision)]])];
  });
  if (remaining.size) throw new AppError('invalid_request');
  return digest([exactId(run.shopId), positiveRevision(run.revision), positiveRevision(run.connectionRevision), facts, groups]);
}

export interface RefreshWindow {
  revision: number;
  digest: string;
  startedAt: number;
  checked: number;
}

// Only server-held progress may be resumed. Check again after I/O and at commit.
export function planRefresh(run: RunPreview, expectedRevision: number, now: number, prior?: RefreshWindow) {
  if (positiveRevision(expectedRevision) !== run.revision || (prior && prior.revision !== expectedRevision)) {
    throw new AppError('revision_conflict');
  }
  const digest = runDigest(run);
  const window = prior ?? { revision: expectedRevision, digest, startedAt: now, checked: 0 };
  const age = now - window.startedAt;
  if (window.digest !== digest || !(age >= 0 && age < 120_000) || !Number.isInteger(window.checked)
    || window.checked < 0 || window.checked > run.selection.length) throw new AppError('stale_preview');
  return { window, pending: run.selection.slice(window.checked, window.checked + 4), remaining: run.selection.length - window.checked };
}

interface ReceiptItem { transaction_id?: string; quantity?: string }

export function applyRefresh(run: RunPreview, window: RefreshWindow, now: number, fresh: readonly RunLine[],
  receipts: ReadonlyMap<string, { items: readonly ReceiptItem[] }>) {
  const { pending } = planRefresh(run, window.revision, now, window);
  if (!pending.length || fresh.length !== pending.length) throw new AppError('stale_preview');
  for (const expected of pending) {
    const item = fresh.find(line => line.transactionId === expected.transactionId);
    if (!item || item.receiptId !== expected.receiptId || item.quantity !== expected.quantity
      || item.fingerprint !== expected.fingerprint || !receipts.has(expected.receiptId)) throw new AppError('stale_preview');
  }
  // A later slice can observe removal or drift of an already checked sibling.
  const checked = window.checked + pending.length;
  for (let i = 0; i < checked; i++) {
    const line = run.selection[i]!;
    const receipt = receipts.get(line.receiptId);
    if (!receipt) continue;
    const matches = receipt.items.filter(item => item.transaction_id === line.transactionId);
    if (matches.length !== 1 || matches[0]!.quantity !== line.quantity) throw new AppError('stale_preview');
  }
  return { ...window, checked };
}
