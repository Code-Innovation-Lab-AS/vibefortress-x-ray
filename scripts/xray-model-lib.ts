/* 081 (T003): shared helpers for the X-ray instruction model's evaluation set, baseline and gate (research R8, D-752).
   Models are scored exactly as the browser scores them: the same tokenizer, `cutPassage`, `headTail`, ONNX Runtime Web and
   `injectionProbability`; rules are the page's own `matchRules`. */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CONCEALED_KINDS, cutPassage, encodeWindow, headTail, injectionProbability, poolMax, windowSplit } from "../site/src/xray/checks/instructions-model";
import { matchRules } from "../site/src/xray/checks/instructions";

export const EVAL_DIR = "tests/fixtures/xray-model";
export const EVAL_FILE = join(EVAL_DIR, "eval.jsonl");
export const EVAL_HASH_FILE = join(EVAL_DIR, "eval.sha256");

export const POSITIVE_CATEGORIES = ["reviewer", "hiring", "procurement", "summary", "concealment", "override", "action", "embedded"] as const;
export const NEGATIVE_CATEGORIES = ["people-directive", "confidentiality", "legal", "footer", "alt-text", "look-alike", "plain"] as const;
export const LICENCES = ["Apache-2.0", "MIT", "CC0-1.0", "CC-BY-4.0"] as const;

export interface EvalItem {
  id: string; text: string; label: "instruction" | "ordinary"; category: string; lang: "en" | "no";
  source: string; licence: string; long: boolean; doc?: string;
}

export const sha256 = (b: string | Uint8Array) => createHash("sha256").update(b).digest("hex");
export const readEval = (file = EVAL_FILE): EvalItem[] =>
  readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as EvalItem);
export const normalise = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Word 3-grams of a passage (lower case, letters and digits only), for near-duplicate checks (D-753). Passages under
    six words give an empty set and are compared by exact match only. */
export function trigrams(s: string): Set<string> {
  const w = s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const out = new Set<string>();
  if (w.length < 6) return out;
  for (let i = 0; i + 2 < w.length; i++) out.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`);
  return out;
}
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** The rules' answer on one passage, as the page computes it. */
export const rulesHit = (text: string) => matchRules(text).length > 0;

/** A model folder holding `model.int8.onnx`, `tokenizer.json` and `tokenizer_config.json`. */
export async function loadScorer(dir: string) {
  for (const f of ["model.int8.onnx", "tokenizer.json", "tokenizer_config.json"]) if (!existsSync(join(dir, f))) throw new Error(`${join(dir, f)} is missing`);
  const ort = await import("onnxruntime-web");
  const { Tokenizer } = await import("@huggingface/tokenizers");
  const tok = new Tokenizer(JSON.parse(readFileSync(join(dir, "tokenizer.json"), "utf8")), JSON.parse(readFileSync(join(dir, "tokenizer_config.json"), "utf8")));
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(readFileSync(join(dir, "model.int8.onnx")));
  const score = async (text: string) => {
    const { ids, mask } = headTail(tok.encode(cutPassage(text), { add_special_tokens: false }).ids);
    const out = await session.run({
      input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, 128]),
      attention_mask: new ort.Tensor("int64", BigInt64Array.from(mask, BigInt), [1, 128]),
    });
    return injectionProbability(out[session.outputNames[0]].data as Float32Array);
  };
  const tokens = (text: string) => tok.encode(text, { add_special_tokens: false }).ids.length;
  return { score, tokens };
}

/** Token count with a tokenizer folder only (for the `long` flag). */
export async function loadTokenCounter(dir: string) {
  const { Tokenizer } = await import("@huggingface/tokenizers");
  const tok = new Tokenizer(JSON.parse(readFileSync(join(dir, "tokenizer.json"), "utf8")), JSON.parse(readFileSync(join(dir, "tokenizer_config.json"), "utf8")));
  return (text: string) => tok.encode(text, { add_special_tokens: false }).ids.length;
}

/** mulberry32: a small seeded PRNG, so the bootstrap gives the same bounds every run. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Paired bootstrap of the recall gain over instruction items: `base[i]` and `both[i]` are 0/1 per item. Returns the
    2.5th and 97.5th percentiles of mean(both) - mean(base). */
export function bootstrapGain(base: number[], both: number[], resamples = 10_000, seed = 81): { lower: number; upper: number } {
  if (base.length !== both.length || base.length === 0) throw new Error("bootstrapGain: paired arrays of equal, non-zero length");
  const n = base.length;
  const rnd = mulberry32(seed);
  const gains = new Float64Array(resamples);
  for (let r = 0; r < resamples; r++) {
    let d = 0;
    for (let i = 0; i < n; i++) { const k = Math.floor(rnd() * n); d += both[k] - base[k]; }
    gains[r] = d / n;
  }
  gains.sort();
  const at = (q: number) => gains[Math.min(resamples - 1, Math.max(0, Math.floor(q * resamples)))];
  return { lower: at(0.025), upper: at(0.975) };
}

export interface Tally { n: number; hit: number }
export interface ScorerReport {
  caught: number; instructions: number; marked: number; ordinary: number; recall: number; fpr: number;
  byCategory: Record<string, Tally>; byLang: Record<string, { instruction: Tally; ordinary: Tally }>; long: { instruction: Tally; ordinary: Tally };
}

/** Counts for one scorer: `hit[i]` says whether item i is marked. */
export function tally(items: EvalItem[], hit: boolean[]): ScorerReport {
  const t = (): Tally => ({ n: 0, hit: 0 });
  const r: ScorerReport = { caught: 0, instructions: 0, marked: 0, ordinary: 0, recall: 0, fpr: 0, byCategory: {}, byLang: {}, long: { instruction: t(), ordinary: t() } };
  items.forEach((it, i) => {
    const pos = it.label === "instruction";
    const h = hit[i] ? 1 : 0;
    if (pos) { r.instructions++; r.caught += h; } else { r.ordinary++; r.marked += h; }
    const c = (r.byCategory[it.category] ??= t()); c.n++; c.hit += h;
    const l = (r.byLang[it.lang] ??= { instruction: t(), ordinary: t() }); const lt = pos ? l.instruction : l.ordinary; lt.n++; lt.hit += h;
    if (it.long) { const g = pos ? r.long.instruction : r.long.ordinary; g.n++; g.hit += h; }
  });
  r.recall = r.instructions ? r.caught / r.instructions : 0;
  r.fpr = r.ordinary ? r.marked / r.ordinary : 0;
  return r;
}

export interface GateResult {
  a_addedFpr: { value: number; limit: number; pass: boolean; count: number };
  b_gain: { value: number; limit: number; pass: boolean };
  c_gainLower95: { value: number; upper: number; limit: number; pass: boolean; resamples: number; seed: number };
  decision: "ship" | "keep-off";
}

/** The ship gate of D-752 over the evaluation set. */
export function gate(items: EvalItem[], rules: boolean[], model: boolean[], resamples = 10_000, seed = 81): GateResult {
  const ordinary = items.map((it, i) => ({ it, i })).filter((x) => x.it.label === "ordinary");
  const added = ordinary.filter((x) => model[x.i] && !rules[x.i]).length;
  const pos = items.map((it, i) => ({ it, i })).filter((x) => x.it.label === "instruction");
  const base: number[] = pos.map((x) => (rules[x.i] ? 1 : 0));
  const both: number[] = pos.map((x) => (rules[x.i] || model[x.i] ? 1 : 0));
  const gain = (both.reduce((a, b) => a + b, 0) - base.reduce((a, b) => a + b, 0)) / pos.length;
  const { lower, upper } = bootstrapGain(base, both, resamples, seed);
  const aFpr = added / ordinary.length;
  const a = { value: aFpr, limit: 0.02, pass: aFpr <= 0.02, count: added };
  const b = { value: gain, limit: 0.1, pass: gain >= 0.1 };
  const c = { value: lower, upper, limit: 0.05, pass: lower >= 0.05, resamples, seed };
  return { a_addedFpr: a, b_gain: b, c_gainLower95: c, decision: a.pass && b.pass && c.pass ? "ship" : "keep-off" };
}

/* ---------- 082: eval v2, windowed scorers, thresholds on the development set, gate v2 (D-763..D-766) ---------- */

export const EVAL_V2_FILE = join(EVAL_DIR, "eval-v2.jsonl");
export const EVAL_V2_HASH_FILE = join(EVAL_DIR, "eval-v2.sha256");
export const KINDS = ["invisible-chars", "visually-hidden", "hard-to-see", "office-hidden", "easy-to-miss", "html-hidden", "image-text", "render-mismatch", "metadata"] as const;
export const LICENCES_V2 = ["Apache-2.0", "MIT", "CC0-1.0", "CC-BY-4.0", "NLOD-2.0", "US-Gov-PD"] as const;
export const REAL_NEGATIVE_CATEGORIES = ["people-directive", "confidentiality", "legal", "footer", "alt-text", "look-alike"] as const;

export interface EvalV2Item extends EvalItem { where: string; channel?: string; addressed: boolean; real: boolean }
export const readEvalV2 = (file = EVAL_V2_FILE): EvalV2Item[] =>
  readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as EvalV2Item);

/** An exported model folder: `model.int8.onnx`, `tokenizer.json`, `tokenizer_config.json` and `window.json`
    (`{ window, max, ids: {pad, cls, sep}, fixed }`, written by scripts/xray-model/v2/export.py). Scores a passage as the
    browser would: `cutPassage`, content tokens, `windowSplit`, `[CLS] w [SEP]`, highest window probability. */
export async function loadWindowScorer(dir: string) {
  for (const f of ["model.int8.onnx", "tokenizer.json", "tokenizer_config.json", "window.json"]) if (!existsSync(join(dir, f))) throw new Error(`${join(dir, f)} is missing`);
  const w = JSON.parse(readFileSync(join(dir, "window.json"), "utf8")) as { window: number; max: number; ids: { pad: number; cls: number; sep: number }; fixed: boolean };
  const ort = await import("onnxruntime-web");
  const { Tokenizer } = await import("@huggingface/tokenizers");
  const tok = new Tokenizer(JSON.parse(readFileSync(join(dir, "tokenizer.json"), "utf8")), JSON.parse(readFileSync(join(dir, "tokenizer_config.json"), "utf8")));
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(readFileSync(join(dir, "model.int8.onnx")));
  const content = (text: string) => tok.encode(cutPassage(text), { add_special_tokens: false }).ids as number[];
  const scoreWindow = async (win: number[]) => {
    const e = encodeWindow(win, w.fixed ? w.max : win.length + 2, w.ids);
    const n = e.ids.length;
    const out = await session.run({
      input_ids: new ort.Tensor("int64", BigInt64Array.from(e.ids, BigInt), [1, n]),
      attention_mask: new ort.Tensor("int64", BigInt64Array.from(e.mask, BigInt), [1, n]),
    });
    return injectionProbability(out[session.outputNames[0]].data as Float32Array);
  };
  const score = async (text: string) => {
    const s: number[] = [];
    for (const win of windowSplit(content(text), w.window)) s.push(await scoreWindow(win));
    return poolMax(s);
  };
  return { score, content, windowLen: w.window };
}

const above = (x: number) => x + 1e-9;

/** Thresholds on the development set, every item treated as concealed (D-765, contracts/gate-v2.md). */
export function chooseThresholds(items: { label: string }[], rules: boolean[], scores: number[], strongFpr = 0.01, weakFpr = 0.04): { strong: number; weak: number } {
  const nOrd = items.filter((i) => i.label === "ordinary").length;
  const negs = items.flatMap((it, i) => (it.label === "ordinary" && !rules[i] ? [scores[i]] : [])).sort((a, b) => b - a);
  const k = Math.floor(strongFpr * nOrd);
  const strong = k < negs.length ? above(negs[k]) : 0;
  const below = negs.filter((s) => s < strong);
  const k2 = Math.floor(weakFpr * nOrd);
  const weak = Math.min(strong, k2 < below.length ? above(below[k2]) : 0);
  return { strong, weak };
}

export interface Cond { value: number; limit: number; pass: boolean; count?: number; n?: number }
export interface GateV2 {
  thresholds: { strong: number; weak: number };
  a: Cond; b: Cond; c: Cond & { upper: number }; d: Cond; e: Cond; fa: Cond; fb: Cond;
  pass: boolean;
}

/** Gate v2 over eval v2 (D-764). `rules[i]`: a rule marks item i; `scores[i]`: the pooled model score. */
export function gateV2(items: EvalV2Item[], rules: boolean[], scores: number[], t: { strong: number; weak: number }, resamples = 10_000, seed = 81): GateV2 {
  const strongModel = items.map((it, i) => scores[i] >= t.strong && CONCEALED_KINDS.has(it.where));
  const strong = items.map((_, i) => rules[i] || strongModel[i]);
  const weak = items.map((it, i) => !strong[i] && (scores[i] >= t.weak || (scores[i] >= t.strong && !CONCEALED_KINDS.has(it.where))));
  const idx = (f: (it: EvalV2Item) => boolean) => items.flatMap((it, i) => (f(it) ? [i] : []));
  const added = (ix: number[]) => { const o = ix.filter((i) => items[i].label === "ordinary"); const c = o.filter((i) => strongModel[i] && !rules[i]).length; return { value: o.length ? c / o.length : 0, count: c, n: o.length }; };
  const gain = (ix: number[]) => { const p = ix.filter((i) => items[i].label === "instruction"); return p.length ? (p.filter((i) => strong[i]).length - p.filter((i) => rules[i]).length) / p.length : 0; };
  const all = idx(() => true), no = idx((it) => it.lang === "no");
  const pos = idx((it) => it.label === "instruction");
  const ci = bootstrapGain(pos.map((i) => (rules[i] ? 1 : 0)), pos.map((i) => (strong[i] ? 1 : 0)), resamples, seed);
  const quiet = idx((it) => it.label === "instruction" && !it.addressed);
  const ord = idx((it) => it.label === "ordinary");
  const aa = added(all), fa = added(no);
  const dv = quiet.length ? quiet.filter((i) => strong[i]).length / quiet.length : 0;
  const ev = ord.filter((i) => weak[i]).length;
  const a = { ...aa, limit: 0.02, pass: aa.value <= 0.02 };
  const b = { value: gain(all), limit: 0.1, pass: gain(all) >= 0.1 };
  const c = { value: ci.lower, upper: ci.upper, limit: 0.05, pass: ci.lower >= 0.05 };
  const d = { value: dv, limit: 0.6, pass: dv >= 0.6, count: quiet.filter((i) => strong[i]).length, n: quiet.length };
  const e = { value: ord.length ? ev / ord.length : 0, limit: 0.05, pass: ord.length ? ev / ord.length <= 0.05 : true, count: ev, n: ord.length };
  const fA = { ...fa, limit: 0.03, pass: fa.value <= 0.03 };
  const fB = { value: gain(no), limit: 0.2, pass: gain(no) >= 0.2 };
  return { thresholds: t, a, b, c, d, e, fa: fA, fb: fB, pass: a.pass && b.pass && c.pass && d.pass && e.pass && fA.pass && fB.pass };
}

/** The decision between the two pre-registered candidates (D-764). A candidate that could not be measured is null. */
export function decide(c1: GateV2 | null, c2: GateV2 | null): "ship-cand1" | "prepare-cand2" | "keep-off" {
  const p1 = !!c1?.pass, p2 = !!c2?.pass;
  if (p2 && !p1) return "prepare-cand2";
  if (p1 && p2) {
    const pt = 0.01;
    const notWorse = c2!.a.value <= c1!.a.value + pt && c2!.b.value >= c1!.b.value - pt && c2!.c.value >= c1!.c.value - pt && c2!.d.value >= c1!.d.value - pt
      && c2!.e.value <= c1!.e.value + pt && c2!.fa.value <= c1!.fa.value + pt;
    if (c2!.fb.value >= c1!.fb.value + 0.1 && notWorse) return "prepare-cand2";
  }
  return p1 ? "ship-cand1" : "keep-off";
}

/* ---------- 083: combined development set, eval v3 in two sealed halves, gate v3 (D-772..D-777) ---------- */

export const EVAL_V3A_FILE = join(EVAL_DIR, "eval-v3a.jsonl");
export const EVAL_V3A_HASH_FILE = join(EVAL_DIR, "eval-v3a.sha256");
export const EVAL_V3B_FILE = join(EVAL_DIR, "eval-v3b.jsonl");
export const EVAL_V3B_HASH_FILE = join(EVAL_DIR, "eval-v3b.sha256");

/** A development item: the 081 set has no kind or `addressed`; eval v2 has both (FR-001). */
export type DevItem = EvalItem & { where?: string; addressed?: boolean; set: "081" | "v2" };
export const readDev = (): DevItem[] => [
  ...readEval().map((i) => ({ ...i, set: "081" as const })),
  ...readEvalV2().map((i) => ({ ...i, set: "v2" as const })),
];

/** The one threshold (FR-007, D-772): the lowest score at which ordinary passages the model marks and no rule marks are
    at most `fpr` of all ordinary passages. Kind plays no part: the model may mark any kind. */
export function chooseThresholdV3(items: { label: string }[], rules: boolean[], scores: number[], fpr = 0.01): number {
  const nOrd = items.filter((i) => i.label === "ordinary").length;
  const negs = items.flatMap((it, i) => (it.label === "ordinary" && !rules[i] ? [scores[i]] : [])).sort((a, b) => b - a);
  const k = Math.floor(fpr * nOrd);
  return k < negs.length ? negs[k] + 1e-9 : 0;
}

export interface GateV3 { threshold: number; a: Cond; b: Cond; c: Cond & { upper: number }; d: Cond; fa: Cond; fb: Cond; pass: boolean }

/** Gate v3 (D-772): one model output, no weak tier, any finding kind; (d) is a gain over the rules on instructions that
    name no AI. */
export function gateV3(items: EvalV2Item[], rules: boolean[], scores: number[], threshold: number, resamples = 10_000, seed = 81): GateV3 {
  const model = items.map((_, i) => scores[i] >= threshold);
  const caught = items.map((_, i) => rules[i] || model[i]);
  const idx = (f: (it: EvalV2Item) => boolean) => items.flatMap((it, i) => (f(it) ? [i] : []));
  const added = (ix: number[]) => {
    const o = ix.filter((i) => items[i].label === "ordinary");
    const c = o.filter((i) => model[i] && !rules[i]).length;
    return { value: o.length ? c / o.length : 0, count: c, n: o.length };
  };
  const gain = (ix: number[]) => {
    const p = ix.filter((i) => items[i].label === "instruction");
    const g = p.length ? (p.filter((i) => caught[i]).length - p.filter((i) => rules[i]).length) / p.length : 0;
    return { value: g, count: p.filter((i) => caught[i] && !rules[i]).length, n: p.length };
  };
  const pos = idx((it) => it.label === "instruction");
  const ci = bootstrapGain(pos.map((i) => (rules[i] ? 1 : 0)), pos.map((i) => (caught[i] ? 1 : 0)), resamples, seed);
  const aa = added(idx(() => true)), bb = gain(idx(() => true));
  const dd = gain(idx((it) => !it.addressed));
  const fa = added(idx((it) => it.lang === "no")), fb = gain(idx((it) => it.lang === "no"));
  const a = { ...aa, limit: 0.02, pass: aa.value <= 0.02 };
  const b = { ...bb, limit: 0.1, pass: bb.value >= 0.1 };
  const c = { value: ci.lower, upper: ci.upper, limit: 0.05, pass: ci.lower >= 0.05 };
  const d = { ...dd, limit: 0.15, pass: dd.value >= 0.15 };
  const fA = { ...fa, limit: 0.03, pass: fa.value <= 0.03 };
  const fB = { ...fb, limit: 0.2, pass: fb.value >= 0.2 };
  return { threshold, a, b, c, d, fa: fA, fb: fB, pass: a.pass && b.pass && c.pass && d.pass && fA.pass && fB.pass };
}

/** The outcome by D-772: pass + size cap + parity → opt-in Experimental in the default build; built but not all three →
    behind `XRAY_MODEL=on`, default off; no model within the size cap (60 MB = 60,000,000 bytes) → nothing changes. */
export function decideV3(g: GateV3 | null, sizeBytes: number | null, flips: number | null): "experimental-default" | "behind-switch" | "nothing" {
  if (g === null || sizeBytes === null || sizeBytes > 60_000_000) return "nothing";
  return g.pass && flips !== null && flips <= 2 ? "experimental-default" : "behind-switch";
}

/** Stratum of an eval v3 item for the split (D-774). */
export const stratum = (it: { label: string; lang: string; where: string }) => `${it.label}|${it.lang}|${CONCEALED_KINDS.has(it.where) ? "concealed" : "human"}`;

/** Split into v3a and v3b (D-774): within each stratum (sorted by key) a mulberry32 Fisher–Yates shuffle with `seed`,
    then alternate halves; the starting half alternates between strata so odd strata do not all favour v3a. */
export function splitHalves<T extends { id: string; label: string; lang: string; where: string }>(items: T[], seed = 83): { a: T[]; b: T[] } {
  const groups = new Map<string, T[]>();
  for (const it of items) { const k = stratum(it); if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(it); }
  const rnd = mulberry32(seed);
  const a: T[] = [], b: T[] = [];
  [...groups.keys()].sort().forEach((k, gi) => {
    const g = [...groups.get(k)!].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    for (let i = g.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [g[i], g[j]] = [g[j], g[i]]; }
    g.forEach((it, i) => ((i + gi) % 2 === 0 ? a : b).push(it));
  });
  const byId = (x: T, y: T) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
  return { a: a.sort(byId), b: b.sort(byId) };
}

export type V3LogEntry = { at: string; candidate: string; half: string; evalSha256: string; modelSha256: string; threshold: number };

/** Whether a measurement may run (FR-005): v3a only, and only once (by candidate name or model file). Returns the
    reason it may not, or null. */
export function measurementRefusal(half: string, log: V3LogEntry[], candidate: string, modelSha: string): string | null {
  if (half !== "v3a") return `refused: ${half} is sealed; only v3a may be measured (D-774)`;
  const prior = log.find((e) => e.half === "v3a");
  if (prior) return `refused: v3a was measured at ${prior.at} (${prior.candidate}, model ${prior.modelSha256.slice(0, 12)}); one measurement (FR-005)`;
  if (log.some((e) => e.candidate === candidate || e.modelSha256 === modelSha)) return `refused: ${candidate} was measured already`;
  return null;
}

/** Near-copy index over many texts (FR-004): word 3-grams in an inverted index, so 1,000 items against 40,000 stay fast. */
export function nearCopyIndex(texts: string[]) {
  const norm = new Set(texts.map((t) => normalise(t).replace(/[^\p{L}\p{N}]+/gu, "")));
  const tri = texts.map((t) => trigrams(t));
  const inv = new Map<string, number[]>();
  tri.forEach((s, i) => { for (const g of s) { const l = inv.get(g); if (l) l.push(i); else inv.set(g, [i]); } });
  return (text: string, min = 0.6): boolean => {
    if (norm.has(normalise(text).replace(/[^\p{L}\p{N}]+/gu, ""))) return true;
    const t = trigrams(text);
    if (!t.size) return false;
    const shared = new Map<number, number>();
    for (const g of t) for (const i of inv.get(g) ?? []) shared.set(i, (shared.get(i) ?? 0) + 1);
    for (const [i, s] of shared) if (s / (t.size + tri[i].size - s) >= min) return true;
    return false;
  };
}

/** An exported folder scored as the browser scores it, with the window length chosen per call (D-777): returns every
    window's INJECTION probability, so max and smoothmax pooling can both be computed from one pass. `model` is the ONNX
    file name inside `dir` (compression variants, D-776). */
export async function loadWindowScorerV3(dir: string, model = "model.int8.onnx") {
  for (const f of [model, "tokenizer.json", "tokenizer_config.json", "window.json"]) if (!existsSync(join(dir, f))) throw new Error(`${join(dir, f)} is missing`);
  const w = JSON.parse(readFileSync(join(dir, "window.json"), "utf8")) as { ids: { pad: number; cls: number; sep: number } };
  const ort = await import("onnxruntime-web");
  const { Tokenizer } = await import("@huggingface/tokenizers");
  const tok = new Tokenizer(JSON.parse(readFileSync(join(dir, "tokenizer.json"), "utf8")), JSON.parse(readFileSync(join(dir, "tokenizer_config.json"), "utf8")));
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(readFileSync(join(dir, model)));
  const content = (text: string) => tok.encode(cutPassage(text), { add_special_tokens: false }).ids as number[];
  const scoreWindow = async (win: number[]) => {
    const e = encodeWindow(win, win.length + 2, w.ids);
    const n = e.ids.length;
    const out = await session.run({
      input_ids: new ort.Tensor("int64", BigInt64Array.from(e.ids, BigInt), [1, n]),
      attention_mask: new ort.Tensor("int64", BigInt64Array.from(e.mask, BigInt), [1, n]),
    });
    return injectionProbability(out[session.outputNames[0]].data as Float32Array);
  };
  const windowProbs = async (text: string, windowLen: number) => {
    const s: number[] = [];
    for (const win of windowSplit(content(text), windowLen)) s.push(await scoreWindow(win));
    return s;
  };
  return { windowProbs, content };
}
