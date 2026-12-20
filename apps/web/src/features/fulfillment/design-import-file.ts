import type { components } from "../../lib/api/generated.ts";

export type DesignImportRow = components["schemas"]["FulfillmentDesignImportRow"];
export type DesignImportReply = { rows: DesignImportRow[] } | { error: string };

export const DESIGN_IMPORT_TEMPLATE = "Catalog,Design Code,Design Name,Design URL,Mockup URL,URL: Back,URL: Sleeve\r\n";

export async function parseDesignImportFile(file: File, signal: AbortSignal): Promise<DesignImportRow[]> {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./design-import.worker.ts", import.meta.url), { type: "module" });
  const timeout = AbortSignal.timeout(15000);
  const lifetime = AbortSignal.any([signal, timeout]);
  const { promise, resolve, reject } = Promise.withResolvers<DesignImportRow[]>();
  const abort = () => reject(signal.aborted ? signal.reason : new Error("Parsing timed out. Choose a smaller file."));
  try {
    lifetime.addEventListener("abort", abort, { once: true });
    worker.onerror = worker.onmessageerror = () => reject(new Error("Could not read the file. Choose it again."));
    worker.onmessage = ({ data }: MessageEvent<DesignImportReply>) => {
      if ("error" in data) reject(new Error(data.error));
      else resolve(data.rows);
    };
    worker.postMessage(file);
    return await promise;
  } finally {
    lifetime.removeEventListener("abort", abort);
    worker.terminate();
  }
}
