import { EtsyFileError } from "./etsy-file.ts";
import { importTemplate, type TemplateAliases, type TemplateSelection } from "./template-import.ts";

self.onmessage = async ({ data }: MessageEvent<{ file: File; selection?: TemplateSelection; aliases?: TemplateAliases }>) => {
  try {
    self.postMessage({ result: await importTemplate(data.file, data.selection, data.aliases) });
  } catch (error) {
    self.postMessage({ error: error instanceof EtsyFileError ? error.message : "The template could not be read." });
  }
};
