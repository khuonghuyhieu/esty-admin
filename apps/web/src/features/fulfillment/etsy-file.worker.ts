import { EtsyFileError, fileLimits, normalizeEtsyRows, parseEtsyCsv } from "./etsy-file.ts";
import { parseEtsyWorkbook } from "./etsy-workbook.ts";

self.onmessage = async (event: MessageEvent<{ file: File; labels: Set<string> }>) => {
  try {
    const { file, labels } = event.data;
    if (!file.size || file.size > fileLimits.bytes) throw new EtsyFileError("Choose a nonempty file no larger than 5 MB.");
    let result;
    if (/\.xlsx$/i.test(file.name)) {
      result = await parseEtsyWorkbook(await file.arrayBuffer(), labels);
    } else if (/\.csv$/i.test(file.name)) {
      result = normalizeEtsyRows("csv", parseEtsyCsv(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer())), labels);
    } else throw new EtsyFileError("Choose an Etsy CSV or XLSX file.");
    self.postMessage({ result });
  } catch (error) {
    // Parser exceptions can include customer cell contents; never forward or log them.
    self.postMessage({ error: error instanceof EtsyFileError ? error.message : "The file could not be read. Use a valid UTF-8 CSV or unencrypted XLSX export." });
  }
};
