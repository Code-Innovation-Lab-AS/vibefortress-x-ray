/* 079 T016: the X-ray fixtures and examples are deterministic: regenerating them gives the committed bytes (D-717). */
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { generate } from "../../scripts/xray-fixtures";
import { FIXTURES } from "../helpers/xray";

const EXAMPLES = resolve(FIXTURES, "../../../site/public/tools/x-ray/examples");
const tmp = mkdtempSync(join(tmpdir(), "xray-fixtures-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("X-ray fixtures", () => {
  it("regenerate byte for byte", async () => {
    await generate(join(tmp, "fixtures"), join(tmp, "examples"));
    for (const [made, committed] of [[join(tmp, "fixtures"), FIXTURES], [join(tmp, "examples"), EXAMPLES]]) {
      const names = readdirSync(made).sort();
      expect(readdirSync(committed).sort()).toEqual(names);
      for (const n of names) expect(Buffer.compare(readFileSync(join(made, n)), readFileSync(join(committed, n))), n).toBe(0);
    }
  });
});
