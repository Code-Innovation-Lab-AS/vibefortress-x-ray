/* The report as data (contracts/report.md, version 1). Holds only what the visitor gave and what the checks found:
   no device information, no address. Hidden text is complete, never shortened. `tool.source` appears only once the
   public repository exists (XRAY_SOURCE_URL at build, D-728). */
import type { Analysis, CleanCopy, Report } from "../core/types";
import { computeVerdict, orderFindings } from "../core/verdict";

export const XRAY_NAME = "Vibefortress X-ray";
export const XRAY_VERSION = "1.0.0";

export function buildReport(a: Analysis, opts: { checkedAt: Date; source?: string; clean?: Pick<CleanCopy, "method" | "dpi" | "removed"> }): Report {
  const v = computeVerdict(a.document, a.findings, a.checks);
  const d = a.document;
  return {
    version: 1,
    tool: { name: XRAY_NAME, version: XRAY_VERSION, ...(opts.source ? { source: opts.source } : {}) },
    checkedAt: opts.checkedAt.toISOString(),
    document: { name: d.name, kind: d.kind, bytes: d.bytes, sha256: d.sha256, opened: d.opened, ...(d.pages !== undefined ? { pages: d.pages } : {}) },
    verdict: {
      headline: v.headline, hiddenWords: v.hiddenWords, hardToSeeWords: v.hardToSeeWords, alsoReadWords: v.alsoReadWords,
      decodedMessages: v.decodedMessages, activeContent: v.activeContent, metadataFields: v.metadataFields,
    },
    findings: orderFindings(a.findings).map((f) => ({ ...f, decoded: f.decoded ?? null, instruction: { ...f.instruction, model: f.instruction.model ?? null } })),
    checks: a.checks.map((c) => ({ ...c })),
    ...(opts.clean ? { cleanCopy: { method: opts.clean.method, ...(opts.clean.dpi ? { dpi: opts.clean.dpi } : {}), removed: opts.clean.removed } } : {}),
  };
}

export const reportJson = (r: Report) => JSON.stringify(r, null, 2) + "\n";
