/* Turning raw hits into findings: ids, word counts, the instruction rules and D-701's headline rule in one place. */
import { checkUnicode, escapeInvisible, type UnicodeHit } from "../checks/unicode";
import { instructionFor } from "../checks/instructions";
import { countsInHeadline } from "./verdict";
import { countWords } from "./words";
import type { CheckId, Finding, FindingKind, Place, Reason, Span } from "./types";

export class FindingSet {
  readonly findings: Finding[] = [];
  readonly spans: Span[] = [];
  /** `start`: the number of the last finding already made, when findings are added to a finished check (text recognition). */
  constructor(private n = 0) {}
  add(f: { kind: FindingKind; check: CheckId; place: Place; reason: Reason; text: string; decoded?: string | null; words?: number; span?: { start: number; end: number } }): Finding {
    const id = `f${++this.n}`;
    const instruction = instructionFor(f.text, f.decoded);
    const words = f.words ?? countWords(f.decoded || f.text);
    const finding: Finding = { id, kind: f.kind, check: f.check, place: f.place, reason: f.reason, text: escapeInvisible(f.text), decoded: f.decoded ?? null, words, instruction, countsInHeadline: false };
    finding.countsInHeadline = countsInHeadline(finding);
    this.findings.push(finding);
    if (f.span && f.span.end > f.span.start) this.spans.push({ partId: f.place.partId, start: f.span.start, end: f.span.end, findingIds: [id] });
    return finding;
  }
}

const lineAt = (text: string, offset: number) => { let n = 1; for (let i = 0; i < offset && i < text.length; i++) if (text.charCodeAt(i) === 10) n++; return n; };

/** Unicode findings for one part's text. `place` adds the page or path; lines are counted for plain text. */
export function addUnicodeFindings(set: FindingSet, text: string, partId: string, place: Omit<Place, "partId"> = {}, withLines = false): UnicodeHit[] {
  const hits = checkUnicode(text);
  for (const h of hits) {
    const deceptive = h.code === "mixed-script";
    const words = deceptive ? countWords(text.slice(h.start, h.end)) : h.decoded ? countWords(h.decoded) : h.code.startsWith("bidi") ? countWords(text.slice(h.start, h.end).replace(/[‪-‮⁦-⁩]/g, "")) : 0;
    set.add({
      kind: deceptive ? "easy-to-miss" : "invisible-chars", check: "unicode",
      place: { partId, ...place, ...(withLines ? { line: lineAt(text, h.start) } : {}) },
      reason: { code: h.code, measured: { count: h.count } }, text: h.text, decoded: h.decoded ?? null, words, span: { start: h.start, end: h.end },
    });
  }
  return hits;
}
