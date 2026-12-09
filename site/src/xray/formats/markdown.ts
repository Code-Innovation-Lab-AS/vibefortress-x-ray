/* Markdown (release phase 3, US8, research R10, D-757): AGENTS.md, SKILL.md, READMEs. What an AI reads is the Markdown
   source; what a person sees is the rendered page. Three steps:
   - the Markdown source itself (micromark's events, with exact places): HTML comments, and link reference definitions
     that nothing uses, which no renderer shows (`[//]: # (a note)` is the usual way to hide a line);
   - the HTML it turns into (micromark with GFM and raw HTML kept, GitHub's tag filter off so scripts and styles are
     seen as what they are) through the HTML source pass, its places found by searching the Markdown;
   - for the page, the copy a person sees: the same HTML with GitHub's tag filter on, as GitHub draws it, measured by
     the style pass in the browser. */
import { micromark, parse, postprocess, preprocess } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";
import type { FindingSet } from "../core/findings";
import { countWords } from "../core/words";
import { htmlSourcePass, lineAt, locator, type HtmlCopy } from "./html";

type Exit = Record<string, unknown>;
const filtered = gfmHtml();
// The same extension without GitHub's tag filter (it hooks only these two exits): <script> stays a script for the checks.
const unfiltered = { ...filtered, exit: { ...(filtered.exit as Exit) } };
delete (unfiltered.exit as Exit).htmlFlowData;
delete (unfiltered.exit as Exit).htmlTextData;

/** Markdown to HTML; `asGithub` applies GitHub's tag filter (the page a person sees). */
export const markdownHtml = (src: string, asGithub: boolean) =>
  micromark(src, { allowDangerousHtml: true, extensions: [gfm()], htmlExtensions: [asGithub ? filtered : (unfiltered as typeof filtered)] });

/** Plain styling for the rendered Markdown, the same in the measured copy and the human view. */
export const MARKDOWN_STYLE = "body{font:16px/1.6 system-ui,-apple-system,'Segoe UI',sans-serif;color:#1f2328;background:#fff;margin:16px;max-width:860px}" +
  "img{max-width:100%}pre{background:#f6f8fa;padding:12px;overflow:auto}code{font-family:ui-monospace,Menlo,monospace;font-size:90%}" +
  "table{border-collapse:collapse}td,th{border:1px solid #d0d7de;padding:4px 8px}blockquote{margin:0;padding-left:12px;border-left:4px solid #d0d7de;color:#59636e}" +
  "a{color:#0969da}h1,h2{border-bottom:1px solid #d0d7de;padding-bottom:4px}";

const normLabel = (s: string) => s.replace(/[\t\n\r ]+/g, " ").trim().toLowerCase().toUpperCase();
const COMMENT = /<!--([\s\S]*?)(?:-->|$)/g;

interface Def { start: number; end: number; label: string; dest: string; title: string }

/** The Markdown-only places (comments, unused definitions), with their exact places in the source. */
export function markdownSourceFindings(set: FindingSet, src: string, partId: string): void {
  const events = postprocess(parse({ extensions: [gfm()] }).document().write(preprocess()(src, undefined, true)));
  const defs: Def[] = [];
  const used = new Set<string>();
  let def: Def | null = null;
  const slice = (t: { start: { offset: number }; end: { offset: number } }) => src.slice(t.start.offset, t.end.offset);
  for (const [kind, token] of events) {
    if (kind === "enter") {
      if (token.type === "htmlFlow" || token.type === "htmlText") {
        const raw = slice(token);
        for (const m of raw.matchAll(COMMENT)) {
          const text = m[1].trim();
          if (!text) continue;
          const start = token.start.offset + m.index!;
          set.add({ kind: "html-hidden", check: "html-hidden", place: { partId, line: lineAt(src, start) }, reason: { code: "html-comment" }, text, span: { start, end: start + m[0].length } });
        }
      } else if (token.type === "definition") def = { start: token.start.offset, end: token.end.offset, label: "", dest: "", title: "" };
      else if (def && token.type === "definitionLabelString") def.label = slice(token);
      else if (def && token.type === "definitionDestinationString") def.dest = slice(token);
      else if (def && token.type === "definitionTitleString") def.title = slice(token);
      else if (token.type === "referenceString" || token.type === "labelText") used.add(normLabel(slice(token)));
    } else if (token.type === "definition" && def) { defs.push(def); def = null; }
  }
  for (const d of defs) {
    if (used.has(normLabel(d.label))) continue;
    // What it carries: its words (a label like "//" and a destination like "#" carry none).
    const text = [d.label, d.dest, d.title].filter((x) => countWords(x) > 0).join(" ");
    if (!text) continue;
    set.add({ kind: "html-hidden", check: "html-hidden", place: { partId, line: lineAt(src, d.start) }, reason: { code: "md-definition" }, text, words: countWords([d.label, d.title].join(" ")) || countWords(text), span: { start: d.start, end: d.end } });
  }
}

/** Every source check of a Markdown file except Unicode (the caller runs that on the source). Returns the copy to draw. */
export function markdownSourcePass(set: FindingSet, src: string, partId: string): HtmlCopy {
  markdownSourceFindings(set, src, partId);
  htmlSourcePass(set, markdownHtml(src, false), { partId, comments: false, locate: locator(src), lineSource: src });
  const page = `<!doctype html><html><head><meta charset="utf-8"><style>${MARKDOWN_STYLE}</style></head><body>${markdownHtml(src, true)}</body></html>`;
  // The style pass measures the GitHub-filtered page; its element numbers are not used (places come from searching).
  return { html: page, locs: null };
}

/** Pasted text that is clearly Markdown or HTML is read as such (D-758); anything else stays plain text. */
export function pastedKind(text: string): "text" | "markdown" | "html" {
  const head = text.slice(0, 4096);
  if (/^\s*<(?:!doctype\s+html|html|head|body)\b/i.test(head)) return "html";
  if (/^#{1,6} \S/m.test(head) || /^(?:```|~~~)/m.test(head) || /<!--[\s\S]*?-->/.test(text) || /<details\b/i.test(text) ||
      /^\s{0,3}\[[^\]]+\]:\s*\S/m.test(text) || /!?\[[^\]\n]*\]\([^)\s]+(?:\s+"[^"]*")?\)/.test(text) || /^---\r?\n[\s\S]*?\r?\n---\r?\n/.test(head)) return "markdown";
  return "text";
}
