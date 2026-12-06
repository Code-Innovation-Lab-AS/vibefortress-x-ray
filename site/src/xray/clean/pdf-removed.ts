/* What a PDF clean copy leaves behind, counted from the check (D-733), and the pages it cannot hold (T083, D-741): the copy
   draws at most LIMITS.pdfPages pages, the same limit as the check, and says so before and after it is made. */
import { LIMITS } from "../core/limits";
import { S } from "../core/strings";
import type { Analysis } from "../core/types";

/** Removal list: pages with a text layer, scripts and actions, attachments, forms, metadata fields, pages left out.
    `copied` is the number of pages the copy holds. Kinds with a count of 0 are left out. */
export function pdfRemoved(a: Pick<Analysis, "document" | "findings">, kinds: readonly string[], copied: number) {
  const n = (codes: string[]) => a.findings.filter((f) => codes.includes(f.reason.code)).length;
  const counts: Record<string, number> = {
    "text-layer": a.document.parts.filter((p) => p.id.startsWith("page") && p.text.trim()).length,
    script: n(["javascript", "open-action", "launch", "auto-action", "uri-action"]),
    attachment: n(["attachment"]),
    form: n(["form"]),
    metadata: n(["metadata-field"]),
    "pages-left-out": Math.max(0, (a.document.pages ?? 0) - copied),
  };
  return kinds.map((kind) => ({ kind, count: counts[kind] ?? 0 })).filter((r) => r.count > 0);
}

/** The sentence shown before a copy is made of a PDF longer than the limit, or null. */
export function pdfCopyNotice(a: Pick<Analysis, "document">): string | null {
  const total = a.document.pages ?? 0;
  return total > LIMITS.pdfPages ? S.cleanPdfPageLimit(LIMITS.pdfPages, total) : null;
}
