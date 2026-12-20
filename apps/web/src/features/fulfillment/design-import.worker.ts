import { readDesignImport } from "./design-import-parser.ts";

self.onmessage = async ({ data }: MessageEvent<File>) => {
  self.postMessage(await readDesignImport(data));
};
