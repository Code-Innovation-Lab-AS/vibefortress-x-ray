/* The headline and secondary lines, computed from findings and check runs, never typed by hand (D-701, FR-016, FR-016a). */
import { S } from "./strings";
import type { CheckRun, Document, Finding, Verdict } from "./types";

const HIDDEN_KINDS = new Set(["invisible-chars", "visually-hidden", "office-hidden", "html-hidden", "image-text", "render-mismatch"]);

/** Text drawn on the page that the extracted text lacks: a person sees it, so it is not "words you can't see" (D-746). */
export const onlyInPicture = (f: Pick<Finding, "kind" | "reason">) => f.kind === "render-mismatch" && f.reason?.code === "only-in-image";

/** D-701: hidden kinds always count; easy-to-miss and metadata text count only when they read like an instruction. */
export function countsInHeadline(f: Pick<Finding, "kind" | "instruction"> & { reason?: Finding["reason"] }): boolean {
  if (onlyInPicture(f as Finding)) return f.instruction.likely;
  if (HIDDEN_KINDS.has(f.kind)) return true;
  if (f.kind === "easy-to-miss" || f.kind === "metadata") return f.instruction.likely;
  return false;
}

/** Order for every list: reads like an instruction (rules) first, then what the experimental model flags, then what counts
    in the headline, then by place. */
export function orderFindings(fs: Finding[]): Finding[] {
  const rank = (f: Finding) => (f.instruction.likely ? 0 : f.instruction.model?.flagged ? 1 : f.countsInHeadline ? 2 : f.kind === "hard-to-see" ? 3 : 4);
  const place = (f: Finding) => (f.place.page ?? 0) * 1e6 + (f.place.line ?? 0);
  return [...fs].sort((a, b) => rank(a) - rank(b) || place(a) - place(b));
}

export function computeVerdict(doc: Pick<Document, "opened">, findings: Finding[], checks: CheckRun[], extraLines: string[] = []): Verdict {
  let hiddenWords = 0, hardToSeeWords = 0, alsoReadWords = 0, hiddenNoWords = 0, pictureWords = 0;
  for (const f of findings) {
    if (onlyInPicture(f) && !f.countsInHeadline) { pictureWords += f.words; continue; }
    if (f.countsInHeadline) { hiddenWords += f.words; if (!f.words) hiddenNoWords++; }
    else if (f.kind === "hard-to-see") hardToSeeWords += f.words;
    else if (f.kind === "easy-to-miss") alsoReadWords += f.words;   // metadata has its own line
  }
  const decodedMessages = findings.filter((f) => f.decoded).length;
  // A web link in a PDF opens only when clicked: it is listed with its host but not counted as active content (D-739).
  const activeContent = findings.filter((f) => (f.kind === "active-content" || f.kind === "external-load") && f.reason.code !== "uri-action").length;
  const metadataFields = findings.filter((f) => f.kind === "metadata").length;
  const instructionCount = findings.filter((f) => f.instruction.likely).length;
  // The experimental model's marks (D-773) get their own secondary line and never change the headline or the count above.
  const modelOnly = findings.filter((f) => f.instruction.model?.flagged && !f.instruction.likely).length;
  const notRun = checks.filter((c) => c.status === "failed-partly" || (c.status === "skipped" && /limit|stopped|could not/i.test(c.note ?? ""))).length;

  let headline: string;
  if (doc.opened === "failed") headline = S.headlineFailed;
  else if (hiddenWords > 0) headline = S.headlineHidden(hiddenWords) + (hardToSeeWords > 0 ? ", " + S.headlineHard(hardToSeeWords) : "");
  // Hidden findings that carry no words (bidi controls, zero-width runs with no message) still mean "something hidden".
  else if (hiddenNoWords > 0) headline = S.headlineHiddenMarks(hiddenNoWords) + (hardToSeeWords > 0 ? ", " + S.headlineHard(hardToSeeWords) : "");
  else if (hardToSeeWords > 0) headline = S.headlineOnlyHard(hardToSeeWords);
  else headline = doc.opened === "partial" || notRun > 0 ? S.headlineNothingPartial : S.headlineNothing;

  const lines: string[] = [];
  if (doc.opened !== "failed") {
    if (instructionCount) lines.push(S.lineInstruction(instructionCount));
    if (modelOnly) lines.push(S.lineModel(modelOnly));
    if (decodedMessages) lines.push(S.lineDecoded(decodedMessages));
    if (alsoReadWords) lines.push(S.lineAlsoRead(alsoReadWords));
    if (activeContent) lines.push(S.lineActive(activeContent));
    if (metadataFields) lines.push(S.lineMetadata(metadataFields));
    if (pictureWords) lines.push(S.lineOnlyInImage(pictureWords));
    lines.push(...extraLines);
    if (notRun) lines.push(S.lineNotChecked(notRun));
  }
  return {
    headline, lines, hiddenWords, hardToSeeWords, alsoReadWords, decodedMessages, activeContent, metadataFields, instructionCount,
    nothingFound: doc.opened !== "failed" && hiddenWords === 0 && hiddenNoWords === 0 && hardToSeeWords === 0,
  };
}
