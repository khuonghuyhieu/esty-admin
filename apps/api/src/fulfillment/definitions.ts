export const sourceFields = Object.freeze([
  'receiptId', 'transactionId', 'quantity', 'sku', 'title', 'product', 'size', 'color',
  'recipient', 'address1', 'address2', 'city', 'region', 'postalCode', 'country', 'shipping',
  'designFront', 'mockupFront',
] as const);
export type VariationField = `variation:${string}`;
export type SourceField = typeof sourceFields[number] | VariationField;

export function isVariationField(field: unknown): field is VariationField {
  if (typeof field !== 'string' || !field.startsWith('variation:')) return false;
  const label = field.slice('variation:'.length);
  return label.length > 0 && label.length <= 200 && label.isWellFormed() && !/\p{Cc}/u.test(label)
    && label === label.trim().normalize('NFC') && [...label].length <= 100;
}

export function isSourceField(field: SourceField) {
  return isVariationField(field) || sourceFields.includes(field);
}
export type PurchasedField = 'transactionId' | 'receiptId' | 'quantity';
type Input = Exclude<SourceField, PurchasedField>;
export type Facts = Readonly<Record<PurchasedField, string> & Partial<Record<Input, string>>>;
export type Edit = Readonly<{ versionId: string; transactionId: string; position: number; value: string }>;

export type Predicate = Readonly<{ field: SourceField } & (
  | { op: 'present' }
  | { op: 'eq'; value: string }
  | { op: 'in'; values: readonly string[] }
)>;

type Leaf = Readonly<
  | { op: 'source'; field: Input }
  | { op: 'fixed'; value: string }
  | { op: 'default'; field: Input; value: string }
  | { op: 'lookup'; table: string; keys: readonly Input[]; return: string }
  | { op: 'split'; field: Input; separator: string; index: number }
  | { op: 'join'; fields: readonly Input[]; separator: string }
  | { op: 'manual' | 'empty' }
>;
export type Mapping = Leaf | Readonly<{ op: 'source'; field: PurchasedField }>
  | Readonly<{ op: 'designCatalog'; field: 'designUrl' | 'mockupUrl' | `extra:${string}` }>
  | Readonly<{ op: 'bpDefault' }>
  | Readonly<{ op: 'if'; when: Predicate; then: Leaf; else: Leaf }>;
export type Column = Readonly<{
  position: number;
  label: string;
  map: Mapping;
  editable?: boolean;
  required?: boolean;
  requiredWhen?: Predicate;
  choices?: readonly string[];
  maxLength?: number;
  type?: 'text' | 'url';
}>;
export type Definition = Readonly<{
  language: 1;
  format: 'csv' | 'xlsx';
  sheet?: string;
  headerRow: number;
  dataStart: number;
  dataEnd: number;
  excludeRows: readonly number[];
  omissions: readonly string[];
  columns: readonly Column[];
  lookups: Readonly<Record<string, readonly Readonly<Record<string, string>>[]>>;
}>;
