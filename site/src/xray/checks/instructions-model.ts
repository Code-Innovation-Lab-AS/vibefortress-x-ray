/* The optional instruction model (release phase 2, US7, T063, research R7, D-714, D-749): what it is given and what its
   answer may change. Pure functions, used by the model worker and the page, and tested in Node.
   - Input: the model card's head-and-tail truncation: [CLS], the first 63 and the last 63 content tokens, [SEP], padded
     to 128 (`headTail`).
   - Output: the softmax of the two logits; the INJECTION probability is compared with the card's calibrated review
     threshold, 0.8692 (2 % false positives on the card's validation set).
   - Merge rule (FR-013): the model can only add. A passage it scores at or above the threshold reads like an instruction
     even when no rule matched; a lower score never clears what a rule found.
   083 (D-772, D-773, D-783): the page now runs the experimental mmBERT model (exp1) with windows, pooling and the
   threshold from its `window.json` (254 tokens, max, 0.954497); its mark is shown apart as "Experimental model" and
   never changes the headline. The head-and-tail constants below describe the 079 model and are kept for its tests. */
import type { Analysis, Finding } from "../core/types";
import { orderFindings } from "../core/verdict";

/** `T_review_lower_at_2pct_FPR` of the model card's `deployment/fastly/calibrated_thresholds.json`, at the pinned revision. */
export const MODEL_THRESHOLD = 0.8692067861557007;
export const MODEL_MAX_TOKENS = 128;
/** BERT's special token ids in this model's vocabulary (tokenizer_config.json). */
export const BERT_IDS = { pad: 0, cls: 101, sep: 102 } as const;
/** Passages are cut before tokenizing: 63 tokens at each end never need more than a few hundred characters. */
export const MODEL_CHAR_EDGE = 2000;
/** At most this many passages per file get a score; the rest keep the rules' answer. */
export const MODEL_MAX_PASSAGES = 300;

/** The card's head-and-tail truncation of content token ids (no special tokens), padded to 128. */
export function headTail(content: readonly number[], max = MODEL_MAX_TOKENS, ids = BERT_IDS): { ids: number[]; mask: number[] } {
  const budget = max - 2;
  const head = Math.floor(budget / 2);
  const tail = budget - head;
  const kept = content.length <= budget ? [...content] : [...content.slice(0, head), ...content.slice(content.length - tail)];
  const seq = [ids.cls, ...kept, ids.sep];
  const pad = max - seq.length;
  return { ids: [...seq, ...Array<number>(pad).fill(ids.pad)], mask: [...seq.map(() => 1), ...Array<number>(pad).fill(0)] };
}

/** The INJECTION probability from the two logits [SAFE, INJECTION]. */
export function injectionProbability(logits: ArrayLike<number>): number {
  const m = Math.max(logits[0], logits[1]);
  const a = Math.exp(logits[0] - m), b = Math.exp(logits[1] - m);
  return b / (a + b);
}

/** A long passage keeps its two ends: the truncation keeps only the first and last 63 tokens anyway. */
export const cutPassage = (s: string) => (s.length <= 2 * MODEL_CHAR_EDGE ? s : `${s.slice(0, MODEL_CHAR_EDGE)} ${s.slice(-MODEL_CHAR_EDGE)}`);

/** How many findings would be worth a score without the per-file cap (for the page's "first N passages" note). */
export function modelPassageCount(a: Analysis): number {
  return a.findings.filter((f) => f.kind !== "active-content" && f.kind !== "external-load" && /\p{L}{2}/u.test((f.decoded || f.text).trim())).length;
}

/** The passages worth a score: findings with words, not addresses or file names, not scored yet. The hidden message of
    invisible characters is scored, not its escaped form. */
export function modelPassages(a: Analysis): { findingId: string; text: string }[] {
  const out: { findingId: string; text: string }[] = [];
  for (const f of a.findings) {
    if (f.instruction.model || f.kind === "active-content" || f.kind === "external-load") continue;
    const text = (f.decoded || f.text).trim();
    if (!text || !/\p{L}{2}/u.test(text)) continue;
    out.push({ findingId: f.id, text: cutPassage(text) });
    if (out.length >= MODEL_MAX_PASSAGES) break;
  }
  return out;
}

/** The model's score on one finding (083, D-773): an advisory "Experimental model" mark kept apart from the rules. It
    never sets or clears `likely` and never changes what counts in the headline. */
export function withScore(f: Finding, score: number, name: string, threshold = MODEL_THRESHOLD): Finding {
  return { ...f, instruction: { ...f.instruction, model: { score, name, flagged: score >= threshold } } };
}

/** Add the model's scores to a result; the check run says the model ran. */
export function applyModelScores(a: Analysis, results: { findingId: string; score: number }[], name: string, threshold = MODEL_THRESHOLD): Analysis {
  const byId = new Map(results.map((r) => [r.findingId, r.score]));
  const findings = orderFindings(a.findings.map((f) => (byId.has(f.id) ? withScore(f, byId.get(f.id)!, name, threshold) : f)));
  const checks = [...a.checks.filter((c) => c.check !== "instructions-model"), { check: "instructions-model" as const, status: "ran" as const }];
  return { ...a, findings, checks };
}

/** The experimental model's view of a scored finding (D-773): whether it flags it, and whether it is the only one that
    does (no rule found it). */
export function modelView(f: Finding): { flagged: boolean; score: number; alone: boolean } | null {
  const m = f.instruction.model;
  if (!m) return null;
  const flagged = m.flagged ?? m.score >= MODEL_THRESHOLD;
  return { flagged, score: m.score, alone: flagged && !f.instruction.likely };
}

/* 082 (T003, D-763, D-766): windowed scoring and the two display tiers. Pure; used by the measurement now and by the
   worker and the page only if a windowed model ships. */

/** Content tokens per window of bert-tiny (128 minus [CLS] and [SEP]). */
export const MODEL_WINDOW = MODEL_MAX_TOKENS - 2;
/** At most this many windows per passage: 7 strided windows and, for a longer passage, one holding its last tokens. */
export const MODEL_MAX_WINDOWS = 8;

/** Split content token ids into windows of `size`, stride half a window, at most `maxWindows` (contracts/windows.md). */
export function windowSplit(content: readonly number[], size = MODEL_WINDOW, maxWindows = MODEL_MAX_WINDOWS): number[][] {
  if (content.length <= size) return [[...content]];
  const stride = Math.floor(size / 2);
  const out: number[][] = [];
  let s = 0;
  for (; s + size < content.length && out.length < maxWindows - 1; s += stride) out.push(content.slice(s, s + size));
  out.push(content.slice(content.length - size));
  return out;
}

/** One window as model input: [CLS] window [SEP], padded to `max`. */
export function encodeWindow(window: readonly number[], max = MODEL_MAX_TOKENS, ids: { pad: number; cls: number; sep: number } = BERT_IDS): { ids: number[]; mask: number[] } {
  const seq = [ids.cls, ...window.slice(0, max - 2), ids.sep];
  const pad = max - seq.length;
  return { ids: [...seq, ...Array<number>(pad).fill(ids.pad)], mask: [...seq.map(() => 1), ...Array<number>(pad).fill(0)] };
}

/** A passage's score is its highest window score. */
export const poolMax = (scores: readonly number[]) => (scores.length ? Math.max(...scores) : 0);

/** Finding kinds where someone made text invisible: a high model score there may give the strong mark (D-763). The
    others (comments, alt text, notes, metadata, faint text) are places people write to people: at most "worth a look". */
export const CONCEALED_KINDS: ReadonlySet<string> = new Set(["invisible-chars", "visually-hidden", "office-hidden", "html-hidden", "image-text", "render-mismatch"]);

/** The model's tier on one passage: "strong" may mark it as an instruction, "look" is a note that never counts in the
    headline, null is nothing. Rules are applied separately and always win. */
export function modelTier(score: number, kind: string, t: { strong: number; weak: number }): "strong" | "look" | null {
  if (score >= t.strong) return CONCEALED_KINDS.has(kind) ? "strong" : "look";
  return score >= t.weak ? "look" : null;
}

/* 083 (D-777): smoothmax pooling, an alternative to `poolMax` chosen on the development set. With window logits
   z = log(p / (1 - p)), the pooled logit is log(mean(exp(z))), temperature 1, so the pooled odds are the mean of the
   window odds. One very confident window still dominates; several middling windows add up less than in a sum. */
export function poolSmoothmax(probs: readonly number[]): number {
  if (!probs.length) return 0;
  let odds = 0;
  for (const p of probs) { const c = Math.min(1 - 1e-7, Math.max(1e-7, p)); odds += c / (1 - c); }
  odds /= probs.length;
  return odds / (1 + odds);
}

/* 083 (D-772, D-777, contracts/page-model.md): the experimental mmBERT model's settings travel with it in `window.json`
   (one of its pinned engine files): window length, pooling and the threshold fixed on the development set. */
/** D-772: whether the default build offers the experimental model (opt-in, click to load). 083 decided "behind-switch"
    (compression parity failed); the owner chose on 2026-12-10 to offer it anyway, labelled Experimental, after publishing
    it as Code-Innovation-Lab/vibefortress-xray-instructions-mmbert. XRAY_MODEL=off builds the tool without it. */
export const MODEL_IN_DEFAULT_BUILD = true;

export interface ModelSettings { window: number; pool: "max" | "smooth"; threshold: number; ids: { pad: number; cls: number; sep: number } }

/** A passage's score with the shipped settings: content tokens → windows → `[CLS] w [SEP]` (no padding) → pooled. */
export async function scorePassage(content: readonly number[], s: ModelSettings, run: (ids: number[], mask: number[]) => Promise<number>): Promise<number> {
  const probs: number[] = [];
  for (const w of windowSplit(content, s.window)) {
    const e = encodeWindow(w, w.length + 2, s.ids);
    probs.push(await run(e.ids, e.mask));
  }
  return s.pool === "smooth" ? poolSmoothmax(probs) : poolMax(probs);
}
