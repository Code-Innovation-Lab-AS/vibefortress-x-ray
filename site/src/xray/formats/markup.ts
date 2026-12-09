/* An HTML or Markdown file (release phase 3, US8): the source checks, run in the analysis worker and in Node tests.
   The result carries the copy the page draws for the style pass (ui/htmlDriver.ts), which adds what styling hides. */
import { FindingSet, addUnicodeFindings } from "../core/findings";
import type { Analysis, CheckRun } from "../core/types";
import { htmlSourcePass } from "./html";
import { markdownSourcePass } from "./markdown";

export const SOURCE_PART = "source";

export function analyseMarkup(name: string, text: string, bytes: number, sha256: string, kind: "html" | "markdown"): Analysis {
  const set = new FindingSet();
  addUnicodeFindings(set, text, SOURCE_PART, {}, true);
  const copy = kind === "html" ? htmlSourcePass(set, text, { partId: SOURCE_PART, comments: true }) : markdownSourcePass(set, text, SOURCE_PART);
  const checks: CheckRun[] = [
    { check: "unicode", status: "ran" },
    { check: "instructions-rules", status: "ran" },
    // The style pass runs on the page and updates this line; until then only the source was read.
    { check: "html-hidden", status: "ran" },
    { check: "active-content", status: "ran" },
    { check: "metadata", status: kind === "html" ? "ran" : "not-applicable" },
    { check: "pdf-visibility", status: "not-applicable" },
    { check: "office-hidden", status: "not-applicable" },
  ];
  return {
    document: { name, kind, bytes, sha256, opened: "full", locked: false, parts: [{ id: SOURCE_PART, label: name, visibleToPerson: true, text }] },
    findings: set.findings, spans: set.spans, checks, markup: { kind, ...copy },
  };
}
