import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { VerifiedIdentity } from '../app-foundation/adapters/auth-verifier.js';
import { AppError } from '../app-foundation/application/errors.js';
import { record, revision, uuid } from '../app-foundation/application/validation.js';
import { etsyId } from '../etsy/provider.js';
import type { EtsyService } from '../etsy/service.js';
import { decodeLabel, list, text, type Selection } from './configuration.js';
import { isVariationField, type Edit, type Facts, type VariationField } from './definitions.js';
import { itemVariants, type SourceItem } from './etsy-source.js';
import { matchingAssets, usesCatalog } from './design-snapshot.js';
import { loadCurrent, required } from './operation-snapshots.js';
import { checkPreviewSize } from './operations.js';
import { compileProjection, type ProjectionIssue } from './projection.js';
import type { FulfillmentRepository } from './repository.js';
import { gridDigest, planRefresh, runDigest, runSelection, type RefreshWindow, type RunGroup, type RunPreview } from './runs.js';

type Choice = { groupId: string; supplierId: string; versionId: string; transactionIds: string[]; edits: Edit[] };
type Projected = Choice & Omit<RunGroup, 'lines'> & { headers: string[]; grid: string[][] };
type View = { runId: string; shopId: string; connectionRevision: number; revision: number; selection: Selection[];
  groups: (Choice | Projected)[]; issues: ProjectionIssue[] };
export type VerifiedRun = { view: View; operationId: string; window: RefreshWindow; stale: string[] };
type Document = { view: View; items?: SourceItem[]; preview?: RunPreview; digest?: string;
  verification?: { operationId: string; window: RefreshWindow; stale: string[] } };

export function shop(value: unknown) { return etsyId(text(value, 19)); }
export function label(value: unknown) {
  const id = text(value, 64);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new AppError('invalid_request');
  return id;
}
function choices(value: unknown, selection: Selection[]): Choice[] {
  const remaining = new Map(selection.map((item, i) => [item.transactionId, i]));
  const labels = new Set<string>();
  const groups = list(value, 20).map(raw => {
    const input = record(raw, ['groupId', 'supplierId', 'versionId', 'transactionIds', 'edits']);
    const groupId = label(input.groupId), versionId = uuid(input.versionId);
    if (labels.has(groupId)) throw new AppError('invalid_request');
    labels.add(groupId);
    let last = -1;
    const transactionIds = list(input.transactionIds, 20).map(value => {
      const id = shop(value), index = remaining.get(id);
      if (index === undefined || index <= last) throw new AppError('invalid_request');
      last = index; remaining.delete(id); return id;
    });
    if (!transactionIds.length) throw new AppError('invalid_request');
    const edits = list(input.edits, transactionIds.length * 100).map(raw => {
      const edit = record(raw, ['versionId', 'transactionId', 'position', 'value']);
      const transactionId = shop(edit.transactionId);
      if (uuid(edit.versionId) !== versionId || !transactionIds.includes(transactionId)) throw new AppError('invalid_request');
      return { versionId, transactionId, position: revision(edit.position), value: text(edit.value, 2048, true) };
    });
    return { groupId, supplierId: uuid(input.supplierId), versionId, transactionIds, edits };
  });
  if (remaining.size) throw new AppError('invalid_request');
  return groups;
}

function facts(source: SourceItem): Facts {
  const { receiptId, transactionId, item, shipping, mockup } = source;
  if (!item.quantity || !/^[1-9]\d{0,8}$/.test(item.quantity)) throw new AppError('stale_preview');
  const variants = itemVariants(item);
  // itemVariants already decodes entities, normalizes NFC and trims exactly once.
  const options: Record<VariationField, string | undefined> = {};
  for (const { name, value } of variants) {
    const field = `variation:${name}`;
    if (isVariationField(field)) options[field] = Object.hasOwn(options, field) ? undefined : value;
  }
  const variant = (name: string) => variants.find(v => v.name.trim().toLowerCase() === name)?.value;
  return { receiptId, transactionId, quantity: item.quantity, sku: item.sku || undefined,
    title: item.title ? decodeLabel(item.title) : undefined, product: variant('product'), size: variant('size'), color: variant('color'),
    recipient: shipping.name || undefined, address1: shipping.first_line || undefined, address2: shipping.second_line || undefined,
    city: shipping.city || undefined, region: shipping.state || undefined, postalCode: shipping.zip || undefined,
    country: shipping.country_iso || undefined, shipping: item.shipping_upgrade || item.shipping_method || undefined,
    mockupFront: mockup || undefined, ...options };
}
function line(item: SourceItem) {
  const { receiptId, transactionId } = item, quantity = item.item.quantity;
  if (!quantity || !/^[1-9]\d{0,8}$/.test(quantity)) throw new AppError('stale_preview');
  const fingerprint = createHash('sha256').update(JSON.stringify(item, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value)).digest('hex');
  return { receiptId, transactionId, quantity, fingerprint };
}

export class OrderRuns {
  constructor(private readonly repo: FulfillmentRepository, private readonly etsy: EtsyService,
    private readonly identity: VerifiedIdentity, private readonly signal: AbortSignal) {}

  private locked<T>(id: string, expected: number | undefined, work: (client: PoolClient, doc: Document) => Promise<T>) {
    const key = uuid(id);
    return this.repo.transaction(this.identity, this.signal, async client => {
      const connection = await this.repo.connectedShop(client);
      const { document, revision: current } = required((await client.query<{ document: Document; revision: number }>(
        `SELECT document,revision FROM app_private.supplier_runs WHERE workspace_id=$1 AND actor_id=$2 AND shop_id=$3 AND id=$4 FOR UPDATE`,
        [this.repo.workspaceId, this.identity.userId, connection.shop_id, key])).rows[0]);
      if (expected !== undefined && current !== expected) throw new AppError('revision_conflict');
      if (document.view.connectionRevision !== connection.revision) throw new AppError('connection_changed');
      return work(client, document);
    });
  }
  private async save(client: PoolClient, doc: Document) {
    checkPreviewSize(doc.view);
    await client.query(`UPDATE app_private.supplier_runs SET revision=$3,document=$4 WHERE workspace_id=$1 AND id=$2`,
      [this.repo.workspaceId, doc.view.runId, doc.view.revision, doc]);
  }
  create(body: unknown) {
    const input = record(body, ['shopId', 'expectedConnectionRevision', 'selection']);
    const view: View = { runId: randomUUID(), shopId: shop(input.shopId), connectionRevision: revision(input.expectedConnectionRevision),
      revision: 1, selection: runSelection(input.selection), groups: [], issues: [] };
    return this.repo.transaction(this.identity, this.signal, async client => {
      const connection = await this.repo.connectedShop(client);
      if (connection.shop_id !== view.shopId || connection.revision !== view.connectionRevision) throw new AppError('connection_changed');
      await client.query(`INSERT INTO app_private.supplier_runs(workspace_id,id,actor_id,shop_id,revision,connection_revision,document)
        VALUES($1,$2,$3,$4,1,$5,$6)`, [this.repo.workspaceId, view.runId, this.identity.userId, view.shopId, view.connectionRevision, { view }]);
      return view;
    });
  }
  read(id: string) { return this.locked(id, undefined, async (_, doc) => doc.view); }
  update(id: string, body: unknown) {
    const input = record(body, ['expectedRevision', 'selection', 'groups']);
    const selection = runSelection(input.selection), groups = choices(input.groups, selection);
    return this.locked(id, revision(input.expectedRevision), async (client, { view }) => {
      const next = { ...view, revision: view.revision + 1, selection, groups, issues: [] };
      await this.save(client, { view: next }); return next;
    });
  }
  async preview(id: string, body: unknown) {
    const expected = revision(record(body, ['expectedRevision']).expectedRevision);
    const { view, items: prior = [] } = await this.locked(id, expected, async (_, doc) => doc);
    if (!view.groups.length || view.groups.some(group => 'grid' in group)) throw new AppError('revision_conflict');
    const pending = view.selection.slice(prior.length, prior.length + 4);
    const source = await this.etsy.fulfillmentRead(this.identity, view.connectionRevision, view.shopId, pending, this.signal);
    return this.locked(id, expected, async (client, doc) => {
      await source.currentGrant(client);
      if ((doc.items?.length ?? 0) !== prior.length) throw new AppError('revision_conflict');
      const rows = prior.concat(source.items);
      const remaining = view.selection.length - rows.length;
      if (remaining) {
        await this.save(client, { view, items: rows }); return { remaining };
      }
      const scope = { workspaceId: this.repo.workspaceId, actorId: this.identity.userId, shopId: view.shopId };
      const { versions, catalogRevision } = await loadCurrent(client, scope, view.connectionRevision, view.groups.map(g => g.versionId));
      const assets = catalogRevision === undefined ? undefined
        : await matchingAssets(client,scope.workspaceId,rows.map(row => row.item.sku));
      const byId = new Map(rows.map(row => [row.transactionId, row]));
      const groups: RunGroup[] = [];
      view.groups = view.groups.map(choice => {
        const version = versions.get(choice.versionId);
        if (!version || version.supplierId !== choice.supplierId) throw new AppError('stale_preview');
        const { code, supplierRevision, assignmentRevision, configurationRevision, templateId, templateRevision, definition } = version;
        const members = choice.transactionIds.map(id => required(byId.get(id)));
        const { grid, issues } = compileProjection(choice.versionId, definition)(members.map(facts), choice.edits, assets);
        view.issues.push(...issues);
        const headers = definition.columns.map(column => column.label);
        const binding = { code, supplierRevision, assignmentRevision, configurationRevision, templateId, templateRevision,
          ...(usesCatalog(definition) ? { catalogRevision } : {}), gridDigest: gridDigest(headers, grid) };
        groups.push({ ...binding, routingRevision: version.routingRevision,
          groupId: choice.groupId, supplierId: choice.supplierId, versionId: choice.versionId,
          lines: members.map(({ receiptId, transactionId, item }) => ({ receiptId, transactionId, quantity: item.quantity! })) });
        return { ...choice, ...binding, headers, grid };
      });
      view.revision++;
      if (view.issues.length) {
        await this.save(client, { view });
        return view;
      }
      const preview = { shopId: view.shopId, revision: view.revision, connectionRevision: view.connectionRevision, selection: rows.map(line), groups };
      await this.save(client, { view, preview, digest: runDigest(preview) });
      return view;
    });
  }

  async verify(id: string, expected: number, operationId: string) {
    const initial = await this.locked(id, expected, async (_, doc) => doc);
    const run = required(initial.preview);
    const prior = initial.verification?.operationId === operationId ? initial.verification : undefined;
    const { window, pending } = planRefresh(run, expected, Date.now(), prior?.window);
    if (!pending.length) return { view: initial.view, ...prior! };
    const source = await this.etsy.fulfillmentRead(this.identity, run.connectionRevision, run.shopId,
      pending.map(({ receiptId, transactionId }) => ({ receiptId, transactionId })), this.signal);
    return this.locked(id, expected, async (client, doc) => {
      await source.currentGrant(client);
      planRefresh(required(doc.preview), expected, Date.now(), window);
      // A late source response cannot replace another continuation's progress or drift findings.
      if (doc.verification?.operationId !== initial.verification?.operationId
        || doc.verification?.window.startedAt !== initial.verification?.window.startedAt
        || doc.verification?.window.checked !== initial.verification?.window.checked) return undefined;
      const stale = new Set(prior?.stale);
      const receipts = new Map(source.receipts);
      const checked = window.checked + pending.length;
      for (const item of run.selection.slice(0, checked)) {
        const receipt = receipts.get(item.receiptId);
        if (!receipt) continue;
        const matches = receipt.items.filter(row => row.transaction_id === item.transactionId);
        if (matches.length !== 1 || matches[0]!.quantity !== item.quantity) stale.add(item.transactionId);
      }
      for (const item of pending) {
        const fresh = source.items.find(row => row.transactionId === item.transactionId);
        if (!fresh || line(fresh).fingerprint !== item.fingerprint) stale.add(item.transactionId);
      }
      const verification = { operationId, window: { ...window, checked }, stale: [...stale] };
      doc.verification = verification;
      await this.save(client, doc);
      return checked === run.selection.length ? { view: doc.view, ...verification } : undefined;
    });
  }
}
