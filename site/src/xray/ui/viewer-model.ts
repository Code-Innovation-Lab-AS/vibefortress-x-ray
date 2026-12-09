/* The viewer's model (082, T003): pure functions over an Analysis, so they are tested without a browser.
   Numbering follows the engine's order (instruction first, D-701); every number is the same in the list, the pins, the
   strips, the AI text and the scrubber (FR-003). Marks carry a pattern and a label, never colour alone (FR-004). */
import { S } from "../core/strings";
import type { Analysis, Finding, Rect } from "../core/types";
import { computeVerdict } from "../core/verdict";
import { countWords } from "../core/words";
import { groupOf, kindText, type Group } from "./format";

/** The four looks of a mark (XRayViewer legend). */
export type Look = "ins" | "hid" | "hard" | "also";
export const lookOf = (g: Group): Look => (g === "instruction" ? "ins" : g === "hidden" ? "hid" : g === "hard" ? "hard" : "also");
export const LOOK_LEGEND: { look: Look; label: string }[] = [
  { look: "ins", label: S.groupInstruction }, { look: "hid", label: S.groupHidden }, { look: "hard", label: S.groupHard }, { look: "also", label: S.groupAlso },
];

/** Where a finding sits on the viewer's surface. */
export type Loc =
  | { s: "box"; page: number; rect?: Rect }          // a PDF page (rect in PDF space) or the picture (page 0, rect in pixels)
  | { s: "flow"; partId: string; start: number; end: number }
  | { s: "off" };

export type Surface = "pages" | "picture" | "lines" | "paras";

export interface Numbered {
  f: Finding;
  n: number;
  group: Group;
  look: Look;
  title: string;
  loc: Loc;
}

/** A short title for a finding: the design's "White text on white", "0.5 pt text", "HTML comment". */
export function titleOf(f: Finding): string {
  const t = S.title[f.reason.code];
  return t ? t(f.reason.measured ?? {}) : kindText(f);
}

/** The surface a document is drawn on in "Both". */
export function surfaceOf(kind: Analysis["document"]["kind"]): Surface {
  if (kind === "pdf") return "pages";
  if (kind === "image") return "picture";
  if (kind === "text" || kind === "markdown" || kind === "html") return "lines";
  return "paras";
}

function locate(f: Finding, a: Analysis, surface: Surface): Loc {
  const g = groupOf(f);
  if (g === "metadata") return { s: "off" };
  if (surface === "pages") {
    if (f.place.page && g !== "active") return f.place.rect ? { s: "box", page: f.place.page, rect: f.place.rect } : { s: "box", page: f.place.page };
    return { s: "off" };
  }
  if (surface === "picture") return f.place.partId === "ocr" && f.place.rect ? { s: "box", page: 0, rect: f.place.rect } : { s: "off" };
  const span = a.spans.find((s) => s.findingIds.includes(f.id));
  const part = span && a.document.parts.find((p) => p.id === span.partId);
  if (span && part?.visibleToPerson) return { s: "flow", partId: span.partId, start: span.start, end: span.end };
  return { s: "off" };
}

export function numberFindings(a: Analysis): Numbered[] {
  const surface = surfaceOf(a.document.kind);
  return a.findings.map((f, i) => {
    const group = groupOf(f);
    return { f, n: i + 1, group, look: lookOf(group), title: titleOf(f), loc: locate(f, a, surface) };
  });
}

/* ---------- Steps: 0 human, 1..N a finding, N+1 AI ---------- */
export type Eyes = "human" | "both" | "ai";
export const eyesOf = (step: number, total: number): Eyes => (step <= 0 ? "human" : step > total ? "ai" : "both");
export const clampStep = (step: number, total: number) => Math.max(0, Math.min(total + 1, Math.round(step)));
/** The dotted scrubber up to 9 findings, the stepper above (D-764). */
export const STEPPER_ABOVE = 9;
export const usesStepper = (total: number) => total > STEPPER_ABOVE;

/* ---------- Words ---------- */
export interface WordBar {
  total: number;
  segs: { key: "seen" | "hidden" | "hard" | "meta"; words: number; label: string }[];
  instructionWords: number;
}

export function wordBar(a: Analysis): WordBar {
  const total = a.document.parts.reduce((s, p) => s + countWords(p.text), 0);
  const v = computeVerdict(a.document, a.findings, a.checks);
  let other = 0, allMeta = true;
  for (const f of a.findings) {
    if (f.countsInHeadline || f.kind === "hard-to-see") continue;
    if (f.kind === "metadata" || f.kind === "easy-to-miss") { other += f.words; if (f.kind !== "metadata" && f.words) allMeta = false; }
  }
  const hidden = v.hiddenWords, hard = v.hardToSeeWords;
  const sum = hidden + hard + other;
  const big = Math.max(total, sum);
  const segs: WordBar["segs"] = [
    { key: "seen" as const, words: Math.max(0, big - sum), label: S.segSeen },
    { key: "hidden" as const, words: hidden, label: S.segHidden },
    { key: "hard" as const, words: hard, label: S.segHard },
    { key: "meta" as const, words: other, label: allMeta ? S.segMeta : S.segOff },
  ].filter((s) => s.words > 0 || s.key === "seen");
  const instructionWords = a.findings.filter((f) => f.instruction.likely).reduce((s, f) => s + f.words, 0);
  return { total: big, segs, instructionWords };
}

/* ---------- The develop sequence (D-765) ---------- */
export interface DevelopStep { step: number; at: number; count: string; label: string }
export const DEVELOP_FIRST_MS = 900;
export const DEVELOP_EVERY_MS = 1100;
export const DEVELOP_MAX = 5;

/** The stops of the opening sequence: which finding develops when, and what the counter says. Empty when there is
    nothing to develop; the viewer then opens on finding 1 directly. */
export function developPlan(list: Numbered[], hiddenWords: number, hardWords: number): DevelopStep[] {
  const located = list.filter((x) => x.loc.s !== "off").slice(0, DEVELOP_MAX);
  if (!located.length || located[0].n !== 1) return [];
  // The sequence walks the numbers in order, so it only uses the run 1, 2, 3 ... of located findings.
  const run: Numbered[] = [];
  for (const x of located) { if (x.n !== run.length + 1) break; run.push(x); }
  let cum = 0;
  return run.map((x, i) => {
    if (x.f.countsInHeadline) cum += x.f.words;
    const last = i === run.length - 1;
    const shown = last ? Math.max(cum, hiddenWords) : cum;
    return { step: x.n, at: DEVELOP_FIRST_MS + i * DEVELOP_EVERY_MS, count: `+${shown.toLocaleString("en")}`, label: last && hardWords ? S.developHard(hardWords) : S.developCount };
  });
}

/* ---------- Pages ---------- */
export interface PageMarks { page: number; marks: number; instructions: number }
export function pageMarks(list: Numbered[], pages: number): PageMarks[] {
  return Array.from({ length: pages }, (_, i) => {
    const on = list.filter((x) => x.loc.s === "box" && x.loc.page === i + 1);
    return { page: i + 1, marks: on.length, instructions: on.filter((x) => x.group === "instruction").length };
  });
}

/** The top of a box on its page, from 0 to 1 (PDF space has its origin at the bottom left). */
export function boxTop(rect: Rect | undefined, view: Rect): number {
  if (!rect) return 0;
  const [, vy0, , vy1] = view;
  return Math.min(1, Math.max(0, (vy1 - rect[3]) / (vy1 - vy0)));
}
/** The lower edge, where the page is cut to open the gap. */
export function boxBottom(rect: Rect | undefined, view: Rect): number {
  if (!rect) return 0;
  const [, vy0, , vy1] = view;
  return Math.min(1, Math.max(0, (vy1 - rect[1]) / (vy1 - vy0)));
}

/** Pins at nearly the same height sit side by side: each pin gets a column (0, 1, 2 ...). */
export function pinColumns(tops: { n: number; top: number }[], minGap = 0.025): Map<number, number> {
  const out = new Map<number, number>();
  const sorted = [...tops].sort((x, y) => x.top - y.top || x.n - y.n);
  let groupTop = -1, col = 0;
  for (const t of sorted) {
    if (groupTop >= 0 && t.top - groupTop < minGap) col++;
    else { groupTop = t.top; col = 0; }
    out.set(t.n, col);
  }
  return out;
}

/* ---------- Lines of a flowing surface ---------- */
export interface FlowLine { no: number; start: number; end: number; text: string }
export function linesOf(text: string): FlowLine[] {
  const out: FlowLine[] = [];
  let start = 0, no = 1;
  for (const line of text.split("\n")) { out.push({ no, start, end: start + line.length, text: line }); start += line.length + 1; no++; }
  return out;
}

/** A flowing part cut into rows: each line (or paragraph) without its hidden ranges, and after it one strip for the
    findings whose span starts on it. A line whose every character is hidden shows only as its strip. */
export type FlowRow = { t: "line"; no: number; text: string } | { t: "strip"; no: number; items: Numbered[] };
export function flowRows(text: string, items: Numbered[]): FlowRow[] {
  const spans = items.flatMap((x) => (x.loc.s === "flow" ? [{ x, start: x.loc.start, end: x.loc.end }] : []))
    .sort((p, q) => p.start - q.start || p.x.n - q.x.n);
  const rows: FlowRow[] = [];
  // One sweep: `active` holds the spans that start on or before this line and may still reach it (sorted by start), so
  // a large file costs lines + spans, not lines × spans (082 review, D-768).
  let next = 0;
  let active: typeof spans = [];
  for (const line of linesOf(text)) {
    while (next < spans.length && spans[next].start <= line.end) active.push(spans[next++]);
    active = active.filter((s) => s.end > line.start || (s.start === s.end && s.start >= line.start));
    const cov = active.filter((s) => (s.start < line.end && s.end > line.start) || (s.start === s.end && s.start >= line.start && s.start <= line.end));
    let visible = "", pos = line.start;
    for (const s of cov) { if (s.start > pos) visible += text.slice(pos, Math.min(s.start, line.end)); pos = Math.max(pos, s.end); }
    if (pos < line.end) visible += text.slice(pos, line.end);
    if (!cov.length) rows.push({ t: "line", no: line.no, text: line.text });
    else if (visible.trim()) rows.push({ t: "line", no: line.no, text: visible });
    const starting = active.filter((s) => s.start >= line.start);
    if (starting.length) rows.push({ t: "strip", no: line.no, items: starting.map((s) => s.x) });
  }
  return rows;
}

/** A long flowing part is not drawn line by line in full: past FOLD_OVER rows, the first FOLD_HEAD rows and FOLD_CONTEXT
    rows around every strip stay, and each longer run of plain lines folds into one row that opens FOLD_CHUNK lines at a
    time (082 review, D-768). `open` holds the row indexes already opened. Strips never fold, so every finding has its place. */
export const FOLD_OVER = 400, FOLD_HEAD = 40, FOLD_CONTEXT = 3, FOLD_CHUNK = 400;
export type ShownRow = { r: FlowRow; i: number } | { fold: true; from: number; to: number; lines: number };
export function foldRows(rows: FlowRow[], open: ReadonlySet<number> = new Set()): ShownRow[] {
  if (rows.length <= FOLD_OVER) return rows.map((r, i) => ({ r, i }));
  const keep = new Uint8Array(rows.length);
  for (let i = 0; i < Math.min(FOLD_HEAD, rows.length); i++) keep[i] = 1;
  rows.forEach((r, i) => {
    if (r.t !== "strip") return;
    for (let k = Math.max(0, i - FOLD_CONTEXT); k <= Math.min(rows.length - 1, i + FOLD_CONTEXT); k++) keep[k] = 1;
  });
  for (const i of open) if (i >= 0 && i < rows.length) keep[i] = 1;
  const out: ShownRow[] = [];
  for (let i = 0; i < rows.length;) {
    if (keep[i]) { out.push({ r: rows[i], i }); i++; continue; }
    let j = i;
    while (j < rows.length && !keep[j]) j++;
    if (j - i <= 2) { for (let k = i; k < j; k++) out.push({ r: rows[k], i: k }); }
    else out.push({ fold: true, from: i, to: j, lines: j - i });
    i = j;
  }
  return out;
}
