import { readVariationSample } from "./variation-sample-file.ts";

self.onmessage = async ({ data }: MessageEvent<File>) => {
  self.postMessage(await readVariationSample(data));
};
