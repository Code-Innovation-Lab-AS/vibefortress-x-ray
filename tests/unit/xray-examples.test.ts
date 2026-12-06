/* 079 T047: the examples bundled into the tool are byte for byte the published downloads. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXAMPLES, exampleBytes, type ExampleId } from "../../site/src/xray/ui/examples-data";
import { FIXTURES } from "../helpers/xray";

const PUBLISHED = join(FIXTURES, "../../../site/public/tools/x-ray/examples");

describe("X-ray examples", () => {
  for (const id of Object.keys(EXAMPLES) as ExampleId[]) {
    it(id, () => {
      expect(EXAMPLES[id].dataUrl).toMatch(/^data:[^;]+;base64,/);
      expect(Buffer.from(exampleBytes(id)).equals(readFileSync(join(PUBLISHED, EXAMPLES[id].file)))).toBe(true);
    });
  }
});
