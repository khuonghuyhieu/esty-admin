export type Guard<T = unknown> = (value: unknown) => value is T;
export type Value<G> = G extends Guard<infer T> ? T : never;
type Fields = Record<string, Guard>;
type Shape<F extends Fields> = { [K in keyof F]: Value<F[K]> };
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function object<R extends Fields, O extends Fields = Record<never, never>>(required: R, optional?: O): Guard<Shape<R> & Partial<Shape<O>>> {
  const keys = Object.keys(required);
  return (v): v is Shape<R> & Partial<Shape<O>> => record(v) && keys.every(k => Object.hasOwn(v, k) && required[k](v[k]))
    && Object.keys(v).every(k => Object.hasOwn(required, k) || !!optional && Object.hasOwn(optional, k) && optional[k](v[k]));
}
export function list<T>(item: Guard<T>, max: number, min = 0): Guard<T[]> {
  return (v): v is T[] => Array.isArray(v) && v.length >= min && v.length <= max && v.every(item);
}
export function union<G extends Guard[]>(...choices: G): Guard<Value<G[number]>> {
  return (v): v is Value<G[number]> => choices.some(check => check(v));
}
export function literal<const T extends string | number | boolean | null>(...values: T[]): Guard<T> {
  return (v): v is T => values.some(value => v === value);
}
export function integer(min: number, max = 2147483647): Guard<number> {
  return (v): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
}
export function text(max: number, pattern?: RegExp): Guard<string> {
  return (v): v is string => typeof v === "string" && v.isWellFormed() && v.length <= max && (!pattern || pattern.test(v));
}
export const uuid = text(36, /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
export const decimal = (v: unknown): v is string => typeof v === "string" && /^[1-9]\d{0,18}$/.test(v) && (v.length < 19 || v <= "9223372036854775807");
export const digest = text(64, /^[a-f0-9]{64}$/);
export const revision = integer(1);
export const cell = text(2048);
export const format = literal("csv", "xlsx");
export const nullableId = union(uuid, literal(null));
