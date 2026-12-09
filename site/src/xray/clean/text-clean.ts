/* The clean copy of pasted text, HTML and Markdown (FR-017, research R17). Invisible characters go, except the ones
   emoji sequences and Arabic and Indic scripts need (checkUnicode does not report those, so stripInvisible keeps them).
   Look-alike letters from another alphabet are replaced only when the visitor ticks that option.
   HTML and Markdown (release phase 3, US8): the source with the ranges the checks found cut out first: comments, hidden
   elements, unused link definitions, scripts and event handlers (cutRanges, from the findings' places). The rest of
   the file stays as it was. */
import { escapeInvisible, stripInvisible } from "../checks/unicode";
import type { Analysis } from "../core/types";
import type { Removed } from "./ooxml-clean";

export interface Cut { start: number; end: number; kind: string }

export function cleanText(text: string, replaceLookalikes = false, cuts: Cut[] = []): { text: string; removed: Removed[] } {
  const removed: Removed[] = [];
  const c = cutRanges(text, cuts);
  for (const [kind, count] of c.counts) removed.push({ kind, count });
  const a = stripInvisible(c.text, false);
  if (a.removed) removed.push({ kind: "invisible-chars", count: a.removed });
  if (!replaceLookalikes) return { text: a.text, removed };
  const b = stripInvisible(a.text, true);
  if (b.removed) removed.push({ kind: "lookalike", count: b.removed });
  return { text: b.text, removed };
}

/** Cut the ranges out of the text. Overlapping or nested ranges count once, under the outer range's kind. A line left
    empty by a cut goes too, so the copy has no gaps where a comment or a definition stood. */
export function cutRanges(text: string, cuts: Cut[]): { text: string; counts: Map<string, number> } {
  const sorted = cuts.filter((c) => c.end > c.start && c.start >= 0 && c.end <= text.length).sort((a, b) => a.start - b.start || b.end - a.end);
  const counts = new Map<string, number>();
  let out = "", at = 0;
  for (const c of sorted) {
    if (c.start < at) continue;   // inside a range already cut
    let start = c.start, end = c.end;
    const lineStart = text.lastIndexOf("\n", start - 1) + 1;
    const nl = text.indexOf("\n", end);
    const lineEnd = nl < 0 ? text.length : nl;
    if (!text.slice(lineStart, start).trim() && !text.slice(end, lineEnd).trim() && lineStart >= at) {
      start = lineStart; end = nl < 0 ? lineEnd : nl + 1;
      // A blank line on both sides of the cut line: keep one of them.
      if ((out + text.slice(at, start)).endsWith("\n\n") && text[end] === "\n") end++;
    }
    out += text.slice(at, start);
    at = end;
    counts.set(c.kind, (counts.get(c.kind) ?? 0) + 1);
  }
  return { text: out + text.slice(at), counts };
}

/** Kinds of finding the HTML and Markdown copy removes, and the name each removal is counted under. */
const ACTIVE_CUT: Record<string, string> = { "html-script": "script", "html-event-handler": "script", "html-js-link": "script", "meta-refresh": "script", "html-embed": "script" };
const norm = (s: string) => s.replace(/\s+/g, " ").trim();
export function markupCuts(a: Analysis): Cut[] {
  const cuts: Cut[] = [];
  const byId = new Map(a.findings.map((f) => [f.id, f]));
  const source = a.document.parts[0]?.text ?? "";
  // Markdown places found by searching the source are cut only when they hold exactly the finding's text, so a wrong
  // match never removes visible text. Comments and definitions have exact places; HTML places are whole elements.
  const exact = (code: string) => a.markup?.kind !== "markdown" || code === "html-comment" || code === "md-definition";
  for (const s of a.spans) {
    for (const id of s.findingIds) {
      const f = byId.get(id);
      if (!f) continue;
      const kind = f.kind === "active-content" ? ACTIVE_CUT[f.reason.code]
        : f.reason.code === "html-comment" ? "comment"
        : f.reason.code === "md-definition" ? "md-definition"
        : f.kind === "html-hidden" || f.kind === "visually-hidden" ? "hidden-part" : undefined;
      if (!kind) continue;
      if (!exact(f.reason.code) && norm(escapeInvisible(source.slice(s.start, s.end))) !== norm(f.text)) continue;
      cuts.push({ start: s.start, end: s.end, kind });
    }
  }
  return cuts;
}
