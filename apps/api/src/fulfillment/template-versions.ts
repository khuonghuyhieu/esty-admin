import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

export function normalizeSupplierCode(input: string): string | null {
  const code = input.trim();
  return /^[a-zA-Z0-9]{1,32}$/.test(code) ? code.toUpperCase() : null;
}

// Only normalized JSON enters these helpers. Mapping validation belongs to the evaluator.
type Definition = {
  readonly columns: readonly {
    readonly position: number;
    readonly label: string;
    readonly map: unknown;
    readonly required?: boolean;
    readonly requiredWhen?: unknown;
    readonly choices?: readonly string[];
    readonly maxLength?: number;
    readonly type?: string;
    readonly editable?: boolean;
  }[];
};

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_, item) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
}

export function templateDigest<T extends Definition>(definition: T): string {
  return createHash('sha256').update(canonicalJson(definition)).digest('hex');
}

function changedKeys(before: object, after: object): string[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(key => !Object.hasOwn(before, key) || !Object.hasOwn(after, key)
      || !isDeepStrictEqual(Reflect.get(before, key), Reflect.get(after, key))).sort();
}

function indexColumns(columns: Definition['columns']) {
  const labels = new Map<string, number>();
  const locations = new Map<string, number | null>();
  const entries = columns.map(({ position, label, ...rules }, index) => {
    if (position !== index + 1) throw new RangeError('Expected contiguous template positions');
    const signature = canonicalJson({ label, ...rules });
    locations.set(signature, locations.has(signature) ? null : position);
    labels.set(label, (labels.get(label) ?? 0) + 1);
    return { position, label, rules, signature };
  });
  return { entries, labels, locations };
}

type ColumnChange =
  | { kind: 'added' | 'removed'; position: number; label: string }
  | { kind: 'renamed'; position: number; label: string; previousLabel: string }
  | { kind: 'moved'; position: number; label: string; from: number }
  | { kind: 'edited'; position: number; label: string; fields: string[] };

export function diffTemplateDraft<A extends Definition, B extends Definition>(published: A | null, draft: B) {
  const { columns: oldColumns, ...before } = published ?? { columns: [] };
  const { columns: newColumns, ...after } = draft;
  const old = indexColumns(oldColumns);
  const next = indexColumns(newColumns);
  const columns: ColumnChange[] = [];
  // A move is descriptive only. Never infer a mapping from a header or pair ambiguous copies.
  for (let i = 0; i < Math.max(oldColumns.length, newColumns.length); i++) {
    const a = old.entries[i];
    const b = next.entries[i];
    if (a && b && a.signature === b.signature) continue;
    const movedOut = a && old.locations.get(a.signature) && next.locations.get(a.signature);
    const movedIn = b && next.locations.get(b.signature) && old.locations.get(b.signature);
    if (a && b && !movedOut && !movedIn) {
      if (a.label === b.label) {
        columns.push({ kind: 'edited', position: b.position, label: b.label, fields: changedKeys(a.rules, b.rules) });
        continue;
      }
      if (a.label.trim() && b.label.trim() && old.labels.get(a.label) === 1 && next.labels.get(b.label) === 1
        && !old.labels.has(b.label) && !next.labels.has(a.label) && isDeepStrictEqual(a.rules, b.rules)) {
        columns.push({ kind: 'renamed', position: b.position, label: b.label, previousLabel: a.label });
        continue;
      }
    }
    if (a && !movedOut) columns.push({ kind: 'removed', position: a.position, label: a.label });
    if (b) columns.push(movedIn ? { kind: 'moved', position: b.position, label: b.label, from: movedIn }
      : { kind: 'added', position: b.position, label: b.label });
  }
  return { fields: changedKeys(before, after), columns };
}

type Binding = { workspaceId: string; draftId: string; revision: number; digest: string };

// Caller supplies the locked draft/current pointer and persisted successful sample receipt.
export function canPublishTemplate<T extends Definition>(
  draft: Binding & { definition: T; baseVersionId: string | null; mappingsConfirmed: boolean },
  currentVersionId: string | null,
  actorId: string,
  receipt: (Binding & { id: string; actorId: string }) | null,
  request: { expectedRevision: number; expectedCurrentVersionId: string | null; testReceipt: string;
    acknowledgeDownload: boolean; acceptDiff: boolean },
): boolean {
  return receipt !== null && draft.mappingsConfirmed === true && request.acknowledgeDownload === true
    && request.acceptDiff === true && draft.baseVersionId === currentVersionId
    && request.expectedCurrentVersionId === currentVersionId && request.expectedRevision === draft.revision
    && receipt.id === request.testReceipt && receipt.actorId === actorId && receipt.workspaceId === draft.workspaceId
    && receipt.draftId === draft.draftId && receipt.revision === draft.revision && receipt.digest === draft.digest
    && templateDigest(draft.definition) === draft.digest;
}
