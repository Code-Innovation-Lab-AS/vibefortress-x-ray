/* The optional instruction model (release phase 2, US7, T063, research R7, D-714, D-749): what it is given and what its
   answer may change. Pure functions, used by the model worker and the page, and tested in Node.
   - Input: the model card's head-and-tail truncation: [CLS], the first 63 and the last 63 content tokens, [SEP], padded
     to 128 (`headTail`).
   - Output: the softmax of the two logits; the INJECTION probability is compared with the card's calibrated review
     threshold, 0.8692 (2 % false positives on the card's validation set).
   - Merge rule (FR-013): the model can only add. A passage it scores at or above the threshold reads like an instruction
     even when no rule matched; a lower score never clears what a rule found. */
import type { Analysis, Finding } from "../core/types";
import { countsInHeadline, orderFindings } from "../core/verdict";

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

/** The model's score on one finding; it may set `likely`, never clear it. */
export function withScore(f: Finding, score: number, name: string): Finding {
  const instruction = { ...f.instruction, model: { score, name }, likely: f.instruction.likely || score >= MODEL_THRESHOLD };
  const next = { ...f, instruction };
  return { ...next, countsInHeadline: f.countsInHeadline || countsInHeadline(next) };
}

/** Add the model's scores to a result; the check run says the model ran. */
export function applyModelScores(a: Analysis, results: { findingId: string; score: number }[], name: string): Analysis {
  const byId = new Map(results.map((r) => [r.findingId, r.score]));
  const findings = orderFindings(a.findings.map((f) => (byId.has(f.id) ? withScore(f, byId.get(f.id)!, name) : f)));
  const checks = [...a.checks.filter((c) => c.check !== "instructions-model"), { check: "instructions-model" as const, status: "ran" as const }];
  return { ...a, findings, checks };
}

/** Which way the model leans on a scored finding, and whether it is the only reason the finding reads like an instruction. */
export function modelView(f: Finding): { likely: boolean; score: number; alone: boolean; disagrees: boolean } | null {
  const m = f.instruction.model;
  if (!m) return null;
  const likely = m.score >= MODEL_THRESHOLD;
  return { likely, score: m.score, alone: likely && f.instruction.rules.length === 0, disagrees: !likely && f.instruction.likely };
}
