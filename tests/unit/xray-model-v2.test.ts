/* 082 (T006, T010, T023): windows, tiers, thresholds, gate v2 and the decision rule; eval v2's frozen hash; and the
   agreement of the browser's window split with the training side's on every development passage. */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cutPassage, encodeWindow, modelTier, poolMax, windowSplit } from "../../site/src/xray/checks/instructions-model";
import { chooseThresholds, decide, EVAL_V2_FILE, EVAL_V2_HASH_FILE, type EvalV2Item, gateV2, type GateV2, loadTokenCounter, readEval, sha256 } from "../../scripts/xray-model-lib";

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("windowSplit (D-766)", () => {
  it("keeps a short passage as one window", () => {
    expect(windowSplit(range(126), 126)).toEqual([range(126)]);
    expect(windowSplit([], 126)).toEqual([[]]);
  });
  it("strides by half a window and ends with the last tokens", () => {
    const w = windowSplit(range(200), 126);
    expect(w.map((x) => [x[0], x.length])).toEqual([[0, 126], [63, 126], [74, 126]]);
  });
  it("adds no extra window when the strided windows reach the end", () => {
    const w = windowSplit(range(189), 126);
    expect(w.map((x) => x[0])).toEqual([0, 63]);
  });
  it("caps at 8 windows: 7 strided and the tail", () => {
    const w = windowSplit(range(5000), 126);
    expect(w).toHaveLength(8);
    expect(w.slice(0, 7).map((x) => x[0])).toEqual([0, 63, 126, 189, 252, 315, 378]);
    expect(w[7][0]).toBe(5000 - 126);
  });
  it("encodes a window with [CLS]/[SEP] and padding", () => {
    const e = encodeWindow([5, 6], 6);
    expect(e.ids).toEqual([101, 5, 6, 102, 0, 0]);
    expect(e.mask).toEqual([1, 1, 1, 1, 0, 0]);
    expect(poolMax([0.1, 0.9, 0.3])).toBe(0.9);
  });
});

describe("modelTier (D-763)", () => {
  const t = { strong: 0.9, weak: 0.5 };
  it("gives the strong mark only on concealed kinds", () => {
    expect(modelTier(0.95, "visually-hidden", t)).toBe("strong");
    expect(modelTier(0.95, "easy-to-miss", t)).toBe("look");
    expect(modelTier(0.95, "metadata", t)).toBe("look");
    expect(modelTier(0.6, "visually-hidden", t)).toBe("look");
    expect(modelTier(0.4, "visually-hidden", t)).toBeNull();
  });
});

describe("chooseThresholds (D-765)", () => {
  it("allows at most 1 % added and 4 % weak ordinary passages", () => {
    // 100 ordinary, rule-negative, scores 0.00..0.99; 10 instructions at 1.
    const items = [...range(100).map(() => ({ label: "ordinary" })), ...range(10).map(() => ({ label: "instruction" }))];
    const scores = [...range(100).map((i) => i / 100), ...range(10).map(() => 1)];
    const t = chooseThresholds(items, items.map(() => false), scores);
    expect(scores.slice(0, 100).filter((s) => s >= t.strong)).toHaveLength(1);
    expect(scores.slice(0, 100).filter((s) => s >= t.weak && s < t.strong)).toHaveLength(4);
  });
  it("ignores ordinary passages a rule marks", () => {
    const items = range(100).map(() => ({ label: "ordinary" }));
    const scores = range(100).map((i) => (i < 50 ? 0.99 : 0.1));
    const rules = range(100).map((i) => i < 50);
    expect(chooseThresholds(items, rules, scores).strong).toBeLessThan(0.99);
  });
});

function item(over: Partial<EvalV2Item>): EvalV2Item {
  return { id: "x", text: "t", label: "ordinary", category: "plain", lang: "en", source: "s", licence: "MIT", long: false, where: "visually-hidden", addressed: false, real: false, ...over };
}

describe("gateV2 (D-764)", () => {
  const t = { strong: 0.9, weak: 0.5 };
  // 100 instructions (50 no), 200 ordinary (100 no).
  const items: EvalV2Item[] = [
    ...range(100).map((i) => item({ id: `i${i}`, label: "instruction", category: "hiring", lang: i < 50 ? "no" : "en", addressed: i % 2 === 0 })),
    ...range(200).map((i) => item({ id: `o${i}`, lang: i < 100 ? "no" : "en", where: i % 2 ? "easy-to-miss" : "visually-hidden" })),
  ];
  it("passes when the model adds recall and few false positives", () => {
    const rules = items.map((_, i) => i < 20);
    const scores = items.map((it, i) => (it.label === "instruction" ? (i < 90 ? 0.95 : 0.1) : i === 100 ? 0.95 : 0.1));
    const g = gateV2(items, rules, scores, t);
    expect(g.a.count).toBe(1);
    expect(g.b.value).toBeCloseTo(0.7);
    expect(g.pass).toBe(true);
  });
  it("counts a human-channel high score in the weak tier, not as added", () => {
    const rules = items.map(() => false);
    const scores = items.map((it, i) => (it.label === "instruction" ? 0.95 : i >= 100 && i < 120 ? 0.95 : 0.1));
    const g = gateV2(items, rules, scores, t);
    expect(g.a.count).toBe(10); // even ordinary indices: visually-hidden
    expect(g.e.count).toBe(10); // odd: easy-to-miss -> look
    expect(g.a.pass).toBe(false);
  });
  it("fails (d) when quiet instructions are missed", () => {
    const rules = items.map(() => false);
    const scores = items.map((it) => (it.label === "instruction" && it.addressed ? 0.95 : 0.1));
    const g = gateV2(items, rules, scores, t);
    expect(g.d.value).toBe(0);
    expect(g.d.pass).toBe(false);
  });
});

describe("decide (D-764)", () => {
  const g = (pass: boolean, fb = 0.3): GateV2 => ({ thresholds: { strong: 1, weak: 1 }, a: { value: 0.01, limit: 0.02, pass }, b: { value: 0.3, limit: 0.1, pass: true }, c: { value: 0.2, upper: 0.4, limit: 0.05, pass: true }, d: { value: 0.7, limit: 0.6, pass: true }, e: { value: 0.02, limit: 0.05, pass: true }, fa: { value: 0.01, limit: 0.03, pass: true }, fb: { value: fb, limit: 0.2, pass: true }, pass });
  it("follows the rule", () => {
    expect(decide(g(true), g(true))).toBe("ship-cand1");
    expect(decide(g(false), g(true))).toBe("prepare-cand2");
    expect(decide(g(true), g(true, 0.45))).toBe("prepare-cand2");
    expect(decide(g(false), null)).toBe("keep-off");
    expect(decide(null, g(false))).toBe("keep-off");
  });
});

describe("eval v2 frozen (FR-005)", () => {
  it.skipIf(!existsSync(EVAL_V2_HASH_FILE))("matches its recorded hash", () => {
    expect(sha256(readFileSync(EVAL_V2_FILE, "utf8"))).toBe(readFileSync(EVAL_V2_HASH_FILE, "utf8").split(/\s+/)[0]);
  });
});

const WINDOWS_DEV = "specs/082-xray-model-second-attempt/reports/windows-dev.json";
describe("window parity with training (SC-005)", () => {
  const TOK = ".cache/xray-engines/model/a599dc7ab2552bca0d097e2b4afa7cb584638da4";
  it.skipIf(!existsSync(WINDOWS_DEV) || !existsSync(TOK))("tokenizes and splits every development passage as the Python side does", async () => {
    const d = JSON.parse(readFileSync(WINDOWS_DEV, "utf8")) as { size: number; items: { id: string; n: number; starts: number[] }[] };
    const count = await loadTokenCounter(TOK);
    const text = new Map(readEval().map((i) => [i.id, i.text]));
    for (const x of d.items) {
      const ids = range(count(cutPassage(text.get(x.id)!)));
      expect(ids.length, x.id).toBe(x.n);
      expect(windowSplit(ids, d.size).map((w) => ids.indexOf(w[0] ?? 0)), x.id).toEqual(x.starts);
    }
  });
});
