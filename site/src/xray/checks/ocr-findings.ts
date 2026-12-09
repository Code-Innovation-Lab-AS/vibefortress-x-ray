/* Findings from text recognition (US5, T053, T054). Pure: the page hands in the recognised words, the contrast each
   word has in the original picture (measured with `inkContrast`), and the page's extracted text; this turns them into
   findings and AI-view parts, and adds them to a finished analysis without changing what was already found. */
import { FindingSet } from "../core/findings";
import { S } from "../core/strings";
import { byContrast } from "../core/thresholds";
import { orderFindings } from "../core/verdict";
import type { Analysis, CheckRun, Finding, Part, Rect } from "../core/types";
import { compareWords, normWord, tokenize, type OcrWord } from "./render-compare";

type Faint = "hidden" | "hard-to-see" | "visible";
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 1; };
const round2 = (v: number) => Math.round(v * 100) / 100;
const union = (rs: Rect[]): Rect => [Math.min(...rs.map((r) => r[0])), Math.min(...rs.map((r) => r[1])), Math.max(...rs.map((r) => r[2])), Math.max(...rs.map((r) => r[3]))];

/** Recognised words as lines of text, with each word's place in that text. */
function layout(words: OcrWord[]): { text: string; at: { start: number; end: number }[] } {
  let text = "";
  const at: { start: number; end: number }[] = [];
  words.forEach((w, i) => {
    if (i > 0) text += words[i - 1].line === w.line ? " " : "\n";
    at.push({ start: text.length, end: text.length + w.text.length });
    text += w.text;
  });
  return { text: text ? text + "\n" : "", at };
}

/** Faint words in a row (same class, neighbours in reading order) become one finding each. */
function faintRuns(words: OcrWord[], cls: Faint[]): { from: number; to: number; cls: Faint }[] {
  const out: { from: number; to: number; cls: Faint }[] = [];
  for (let i = 0; i < words.length; i++) {
    if (cls[i] === "visible" || words[i].confidence < 40 || !normWord(words[i].text)) continue;
    let j = i;
    while (j + 1 < words.length && cls[j + 1] === cls[i] && words[j + 1].confidence >= 40) j++;
    out.push({ from: i, to: j, cls: cls[i] });
    i = j;
  }
  return out;
}

/** An image file: the recognised text becomes the part "Text in the image"; text a person can barely see is a finding. */
export function imageTextFindings(set: FindingSet, words: OcrWord[], contrast: number[]): Part | null {
  if (!words.length) return null;
  const { text, at } = layout(words);
  const cls = contrast.map((r) => byContrast(r) as Faint);
  for (const r of faintRuns(words, cls)) {
    const ws = words.slice(r.from, r.to + 1);
    const ratio = round2(median(contrast.slice(r.from, r.to + 1)));
    set.add({
      kind: r.cls === "hidden" ? "image-text" : "hard-to-see", check: "image-text",
      place: { partId: "ocr", rect: union(ws.map((w) => w.rect)) },
      reason: { code: r.cls === "hidden" ? "faint-image-text" : "hard-image-text", measured: { ratio } },
      text: ws.map((w) => w.text).join(" "), span: { start: at[r.from].start, end: at[r.to].end },
    });
  }
  return { id: "ocr", label: S.partImageText, visibleToPerson: true, text };
}

/** One PDF page: the comparison both ways (PhantomLint). `covered` holds the extracted text's stretches that earlier
    checks already reported; `toPage` turns a pixel rectangle of the rendered picture into page coordinates. */
export function pageCompareFindings(set: FindingSet, o: {
  page: number; part: Part; covered: { start: number; end: number }[]; words: OcrWord[]; contrast: number[]; toPage: (r: Rect) => Rect;
}): Part | null {
  const tokens = tokenize(o.part.text);
  const isCovered = (t: { start: number; end: number }) => o.covered.some((c) => c.start <= t.start && c.end >= t.end);
  const idx = new Map(o.words.map((w, i) => [w, i]));
  const cmp = compareWords(tokens, o.words, isCovered);
  for (const run of cmp.notOnPage) {
    const start = run[0].start, end = run[run.length - 1].end;
    set.add({ kind: "render-mismatch", check: "render-compare", place: { partId: o.part.id, page: o.page }, reason: { code: "not-on-page" }, text: o.part.text.slice(start, end), span: { start, end } });
  }
  if (!cmp.onlyInImage.length) return null;
  const partId = `picture${o.page}`;
  let text = "";
  for (const run of cmp.onlyInImage) {
    const ws = run;
    const ratios = ws.map((w) => o.contrast[idx.get(w) ?? -1] ?? 21);
    const v = byContrast(median(ratios));
    const words = ws.map((w) => w.text).join(" ");
    const start = text.length;
    text += words + "\n";
    const rect = o.toPage(union(ws.map((w) => w.rect)));
    if (v === "visible") set.add({ kind: "render-mismatch", check: "render-compare", place: { partId, page: o.page, rect }, reason: { code: "only-in-image" }, text: words, span: { start, end: start + words.length } });
    else set.add({ kind: v === "hidden" ? "image-text" : "hard-to-see", check: "image-text", place: { partId, page: o.page, rect }, reason: { code: v === "hidden" ? "faint-image-text" : "hard-image-text", measured: { ratio: round2(median(ratios)) } }, text: words, span: { start, end: start + words.length } });
  }
  return { id: partId, label: S.partOnlyInPicture(o.page), visibleToPerson: true, text };
}

/** Add what text recognition found to a finished analysis: earlier findings, ids and parts stay as they were. */
export function extendAnalysis(a: Analysis, build: (set: FindingSet) => { parts: Part[]; checks: CheckRun[] }): Analysis {
  const last = Math.max(0, ...a.findings.map((f) => Number(f.id.slice(1)) || 0));
  const set = new FindingSet(last);
  const { parts, checks } = build(set);
  // A page's "only in the picture" part goes right after that page.
  const allParts = [...a.document.parts];
  for (const p of parts) {
    const page = /^picture(\d+)$/.exec(p.id)?.[1];
    const at = page ? allParts.findIndex((x) => x.id === `page${page}`) : -1;
    const existing = allParts.findIndex((x) => x.id === p.id);
    if (existing >= 0) allParts.splice(existing, 1, p);
    else if (at >= 0) allParts.splice(at + 1, 0, p);
    else allParts.push(p);
  }
  const byCheck = new Map(a.checks.map((c) => [c.check, c]));
  for (const c of checks) byCheck.set(c.check, c);
  const findings: Finding[] = orderFindings([...a.findings, ...set.findings]);
  return { ...a, document: { ...a.document, parts: allParts }, findings, spans: [...a.spans, ...set.spans], checks: [...byCheck.values()] };
}
