/* 079 T030 (SC-001 for what Node can run): every planted item in fixtures.json is found by the non-pixel checks, and
   the controls give no finding that counts in the headline. Pixel items (white text, covered, clipped, grey) are decided
   on rendered pages in the browser (T031), and items that need text recognition there too (T056). */
import { describe, expect, it } from "vitest";
import { analyseFile, manifest, matches } from "../helpers/xray";

describe("X-ray recall over the fixtures", () => {
  let planted = 0, found = 0;
  for (const f of manifest().fixtures) {
    it(f.file.replace(/^.*\//, ""), async () => {
      if (f.refused) { await expect(analyseFile(f.file)).rejects.toMatchObject({ refusal: f.refused }); return; }
      const findings = await analyseFile(f.file);
      if (f.control) {
        expect(findings.filter((x) => x.countsInHeadline || x.kind === "hard-to-see").map((x) => `${x.kind}/${x.reason.code}: ${x.text}`)).toEqual([]);
        return;
      }
      for (const p of f.items.filter((i) => !i.pixel && !i.ocr)) {
        planted++;
        const hit = findings.find((x) => matches(x, p));
        expect(hit, `${p.kind}/${p.code} "${p.text}" in ${findings.map((x) => `${x.kind}/${x.reason.code}:${(x.decoded ?? x.text).slice(0, 50)}`).join(" | ")}`).toBeDefined();
        if (p.instruction !== undefined) expect(hit!.instruction.likely, `instruction for "${p.text}"`).toBe(p.instruction);
        found++;
      }
    });
  }
  it("found 100% of the planted items", () => {
    expect(planted).toBeGreaterThan(30);
    expect(found).toBe(planted);
  });
});
