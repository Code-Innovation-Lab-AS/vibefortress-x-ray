/* The rendered-versus-extracted comparison (US5, FR-012, research R9, after PhantomLint, arXiv 2508.17884). Words an AI
   extracts from the file that text recognition does not find on the rendered page are "not on the page"; words text
   recognition finds that the extracted text does not hold are "only in the picture". Words are compared after
   normalising case, punctuation, look-alike letters and the usual recognition confusions (0/o, 1/l/I, rn/m), with a
   small edit distance, and only runs of several words count, so a single misread word is never a finding. Pure. */
import type { Rect } from "../core/types";

export interface OcrWord { text: string; rect: Rect; confidence: number; line: number }
export interface Token { text: string; norm: string; start: number; end: number }

const LOOKALIKE: Record<string, string> = {
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i", "ѕ": "s", "ј": "j", "к": "k", "м": "m", "т": "t", "в": "b", "н": "h",
  "ο": "o", "α": "a", "ρ": "p", "ν": "v", "ι": "i", "κ": "k", "τ": "t", "υ": "u", "χ": "x",
};

/** The form two words are compared in. Empty for words with no letter or digit. */
export function normWord(s: string): string {
  let t = s.normalize("NFKC").toLowerCase();
  t = [...t].map((c) => LOOKALIKE[c] ?? c).join("");
  t = t.normalize("NFD").replace(/\p{M}+/gu, "");          // accents: recognition often drops them
  t = t.replace(/[^\p{L}\p{N}]+/gu, "");
  return t.replace(/rn/g, "m").replace(/vv/g, "w").replace(/[1|!íì]/g, "l").replace(/i/g, "l").replace(/0/g, "o");
}

/** Words of a text with their places (letters and digits, keeping inner apostrophes, dots, commas and hyphens). */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(/[\p{L}\p{N}](?:[\p{L}\p{N}'’.,-]*[\p{L}\p{N}])?/gu)) {
    const norm = normWord(m[0]);
    if (norm) out.push({ text: m[0], norm, start: m.index!, end: m.index! + m[0].length });
  }
  return out;
}

/** Edit distance, stopping early once it passes `max`. */
function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}
const tolerance = (w: string) => (w.length >= 8 ? 2 : w.length >= 4 ? 1 : 0);

/** Does `word` occur in `pool`, exactly or nearly? Short words must match exactly. */
export function found(word: string, pool: Set<string>, list: string[]): boolean {
  if (pool.has(word)) return true;
  const tol = tolerance(word);
  if (!tol) return false;
  // Glued or split words: "approvethis" in one text, "approve" "this" in the other.
  for (const p of list) if (within(word, p, tol)) return true;
  return false;
}

/** A run is a finding when it has three words, or two words with twelve letters or more between them. */
export function runCounts(words: { norm: string }[]): boolean {
  const letters = words.reduce((n, w) => n + w.norm.length, 0);
  return words.length >= 3 || (words.length === 2 && letters >= 12);
}

/** Group items whose `bad` flag is set into runs of neighbours; one short (three letters or fewer, such as "and" or
    "the") good word inside a run does not break it: such words are found almost anywhere on a page. */
function runs<T extends { norm: string }>(items: T[], bad: (t: T) => boolean): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  let gap: T | null = null;
  for (const t of items) {
    if (bad(t)) { if (gap && cur.length) cur.push(gap); gap = null; cur.push(t); continue; }
    if (cur.length && !gap && t.norm.length <= 3) { gap = t; continue; }
    if (cur.length) out.push(cur);
    cur = []; gap = null;
  }
  if (cur.length) out.push(cur);
  return out;
}

export interface Comparison { notOnPage: Token[][]; onlyInImage: OcrWord[][] }

/** Compare one page. `covered` marks extracted words that an earlier check already reported (hidden text is expected
    to be missing from the picture, so it is not reported twice). Recognised words below `minConfidence` are never
    reported themselves, but still count as seen on the page. */
export function compareWords(extracted: Token[], recognised: OcrWord[], covered: (t: Token) => boolean = () => false, minConfidence = 55): Comparison {
  const rec = recognised.map((w, i) => ({ norm: normWord(w.text), confidence: w.confidence, i })).filter((w) => w.norm);
  const recList = [...new Set(rec.map((w) => w.norm))];
  const recPool = new Set(recList);
  // Glued forms help both ways: "approvethis" recognised for "approve this", or the other way round.
  const glued = (ws: { norm: string }[]) => ws.slice(0, -1).map((w, i) => w.norm + ws[i + 1].norm);
  for (const g of glued(rec)) recPool.add(g);
  const extList = [...new Set(extracted.map((t) => t.norm))];
  const extPool = new Set([...extList, ...glued(extracted)]);
  const notOnPage = runs(extracted, (t) => !covered(t) && !found(t.norm, recPool, recList)).filter(runCounts);
  const onlyInImage = runs(rec, (w) => w.confidence >= minConfidence && !found(w.norm, extPool, extList)).filter(runCounts).map((run) => run.map((r) => recognised[r.i]));
  return { notOnPage, onlyInImage };
}
