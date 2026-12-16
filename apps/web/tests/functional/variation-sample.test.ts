import assert from "node:assert/strict";
import { test } from "node:test";
import { fileLimits } from "../../src/features/fulfillment/etsy-file.ts";
import { readVariationSample } from "../../src/features/fulfillment/variation-sample-file.ts";
import { syntheticCsv, syntheticFileRows, syntheticWorkbook } from "../e2e/etsy-file-fixture.ts";

const options = "Pack:No Box - Pack 1,Style:Heart shape &amp; Blue,Enter Your Name:Owen";
const sample = (text: string) => readVariationSample(new File([text], "buyer-private.csv"));

for (const extension of ["csv", "xlsx"]) test(`${extension} sample returns names only and discards customer data`, async () => {
  const rows = [syntheticFileRows[0].with(6, options), syntheticFileRows[1].with(6, "Pack:Other,style:Private, A &amp;amp; B :Value")];
  const data = extension === "csv" ? syntheticCsv(rows) : Buffer.from(syntheticWorkbook(rows));
  const result = await readVariationSample(new File([data], `buyer-private.${extension}`));
  assert.deepEqual(result, { labels: ["Pack", "Style", "Enter Your Name", "style", "A &amp; B"], ambiguous: false });
});

test("a Variations-only sample omits normalized duplicates without dropping independent labels", async () => {
  assert.deepEqual(await sample('\uFEFF Variations \r\n"Cafe\u0301:one,Café:two,Style:Heart"\r\n'), { labels: ["Style"], ambiguous: true });
  assert.deepEqual(await sample('Variations\n"Cafe\u0301:one,Name:Owen"\nCafé:two'), { labels: ["Café", "Name"], ambiguous: false });
});

test("invalid, ambiguous and oversized samples never expose raw values or partial labels", async () => {
  for (const text of ["", "Variations", "Item\nPrivate", "Variations,VARIATIONS\nPack:Private,Style:Private",
    'Variations\n"Pack:Private,Pack:Other"', 'Variations\n"Pack:Private', "Variations\nPack:Private,Style:Private",
    "Variations\nPack:Private\n" + "A".repeat(fileLimits.cell + 1), "Variations\n" + "Pack:Private\n".repeat(fileLimits.rows + 1),
    "Variations," + "Unused,".repeat(fileLimits.columns) + "\nPack:Private"]) {
    const result = await sample(text);
    assert.ok("error" in result);
    assert.deepEqual(Object.keys(result), ["error"]);
    assert.doesNotMatch(result.error, /Private/);
  }
  for (const file of [new File(["Variations\nPack:Private"], "Private.xls"), new File(["Private"], "Private.xlsx"),
    new File([new Uint8Array([255])], "Private.csv"), new File([new Uint8Array(fileLimits.bytes + 1)], "Private.xlsx")]) {
    const result = await readVariationSample(file);
    assert.ok("error" in result);
    assert.doesNotMatch(result.error, /Private/);
  }
});
