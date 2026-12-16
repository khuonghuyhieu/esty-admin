import { digest, uuid } from "./dynamic-shape.ts";
export const requestLimit = 512 * 1024;
export const responseLimit = 2 * 1024 * 1024;
export const csv = "text/csv; charset=utf-8";
export const xlsx = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export class DynamicFailure extends Error {
  readonly code: string;
  constructor(code = "upstream_unavailable") {
    super(code);
    this.code = code;
  }
}

export function serialize(value: unknown) {
  const text = JSON.stringify(value);
  if (new TextEncoder().encode(text).length > requestLimit) throw new DynamicFailure("too_large");
  return text;
}

// Fetch can decompress responses. An encoded length is not a decoded byte budget.
async function bytes(source: Request | Response, signal: AbortSignal, limit: number, length = source.headers.get("content-length")) {
  const reader = source.body?.getReader();
  if (!reader) throw new DynamicFailure();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    if (length !== null && !/^(0|[1-9]\d*)$/.test(length)) throw new DynamicFailure();
    if (Number(length) > limit) throw new DynamicFailure("too_large");
    const chunks: Uint8Array[] = [];
    let size = 0;
    signal.throwIfAborted();
    for (;;) {
      const next = await reader.read();
      signal.throwIfAborted();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > limit) throw new DynamicFailure("too_large");
      chunks.push(next.value);
    }
    if (!size || (length !== null && !source.headers.has("content-encoding") && size !== Number(length))) throw new DynamicFailure();
    const result = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
    return result;
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
}

export async function readJson(source: Request | Response, signal: AbortSignal, limit = responseLimit): Promise<unknown> {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(source.headers.get("content-type") ?? "")) {
    void source.body?.cancel().catch(() => {});
    throw new DynamicFailure();
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await bytes(source, signal, limit)));
}

export async function sha256(data: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function attachment(response: Response, signal: AbortSignal, kind: "original" | "sample" | "example", id: string | undefined, body: unknown, hop: "upstream" | "browser" = "upstream") {
  const h = response.headers;
  // Next can strip Content-Length when streaming the verified BFF response.
  const declared = h.get("content-length"), verified = h.get("x-fulfillment-length");
  const length = declared ?? (hop === "browser" ? verified : null);
  const hash = h.get("x-content-sha256"), receipt = h.get("x-test-receipt");
  const type = h.get("content-type");
  const ext = type === csv || (kind === "original" && type === "text/csv") ? "csv" : type === xlsx ? "xlsx" : null;
  const filename = /^attachment; filename="([^"]+)"$/.exec(h.get("content-disposition") ?? "")?.[1];
  if (!ext || !filename || !digest(hash) || length === null || (verified !== null && verified !== length) || h.has("content-encoding")
    || (kind === "sample" ? !uuid(receipt) : receipt !== null)
    || (kind === "example" && !(body && typeof body === "object" && "definition" in body && body.definition
      && typeof body.definition === "object" && "format" in body.definition && body.definition.format === ext))
    || (kind === "original" ? !uuid(id) || !(filename === `burgerprints-${id}.csv`
      || (/^[A-Z0-9]{1,32}-/.test(filename) && filename.slice(filename.indexOf("-") + 1) === `${id}.${ext}`))
      : filename !== `sample.${ext}`)) {
    void response.body?.cancel().catch(() => {});
    throw new DynamicFailure();
  }
  const data = await bytes(response, signal, responseLimit, length);
  if (ext === "xlsx") {
    if (data.length < 4 || new DataView(data.buffer).getUint32(0) !== 0x504b0304) throw new DynamicFailure();
  } else {
    if (data.includes(0)) throw new DynamicFailure();
    new TextDecoder("utf-8", { fatal: true }).decode(data);
  }
  if (await sha256(data) !== hash) throw new DynamicFailure();
  signal.throwIfAborted();
  return { data, filename, sha256: hash, receipt, type: type! };
}
