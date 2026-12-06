/* Pasted text or a .txt file: one part, the Unicode checks, the instruction rules on what they decode (T026). */
import { FindingSet, addUnicodeFindings } from "../core/findings";
import type { Analysis, CheckRun, DocKind } from "../core/types";

export function analyseText(name: string, text: string, bytes: number, sha256: string, kind: DocKind = "text"): Analysis {
  const set = new FindingSet();
  const partId = "text";
  addUnicodeFindings(set, text, partId, {}, true);
  const checks: CheckRun[] = [
    { check: "unicode", status: "ran" },
    { check: "instructions-rules", status: "ran" },
    { check: "pdf-visibility", status: "not-applicable" },
    { check: "office-hidden", status: "not-applicable" },
    { check: "active-content", status: "not-applicable" },
    { check: "metadata", status: "not-applicable" },
  ];
  return {
    document: { name, kind, bytes, sha256, opened: "full", locked: false, parts: [{ id: partId, label: name, visibleToPerson: true, text }] },
    findings: set.findings, spans: set.spans, checks,
  };
}
