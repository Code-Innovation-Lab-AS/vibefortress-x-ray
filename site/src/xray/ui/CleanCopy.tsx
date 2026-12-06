/* The clean copy and the report (US2, FR-017, contracts/report.md). Everything is made on this device: the Word copy
   and the text copy in the analysis worker, the PDF pictures by pdf.js on the page and the new PDF by pdf-lib (loaded
   when first asked for). Downloads are object URLs, revoked once the browser has taken them. */
import { useEffect, useRef, useState } from "react";
import { S } from "../core/strings";
import type { Analysis, CleanCopy as Clean } from "../core/types";
import { buildReport, reportJson } from "../report/report-json";
import { reportHtml } from "../report/report-html";
import { pdfCopyNotice, pdfRemoved } from "../clean/pdf-removed";
import type { AnalyseClient } from "../workers/client";
import { pagesForCopy } from "./pdfDriver";

export type Source =
  | { kind: "pdf"; bytes: Uint8Array; password?: string }
  | { kind: "docx"; bytes: Uint8Array }
  | { kind: "text"; text: string; pasted: boolean };

const SOURCE_URL = (import.meta.env.XRAY_SOURCE_URL as string | undefined) || undefined;

/** "résumé.pdf" → "résumé"; pasted text → "pasted-text". Only characters every system accepts in a file name. */
export function baseName(name: string): string {
  const b = name.replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/\s+/g, "-").replace(/^[-.]+|-+$/g, "");
  return (b || "document").toLowerCase() === "pasted-text" ? "pasted-text" : b || "document";
}

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const btn = "min-h-[44px] rounded-[8px] px-4 text-[15px] ring-1 ring-inset ring-line-strong hover:bg-bg-soft disabled:opacity-50 aria-disabled:opacity-50";
const primary = "min-h-[44px] rounded-[8px] bg-ink px-4 text-[15px] text-bg disabled:opacity-50 aria-disabled:opacity-50";

export function CleanCopy({ a, source, client }: { a: Analysis; source: Source; client: AnalyseClient }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [made, setMade] = useState<Pick<Clean, "method" | "dpi" | "removed"> | null>(null);
  const [sharper, setSharper] = useState(false);
  const [lookalikes, setLookalikes] = useState(false);
  const [copied, setCopied] = useState(false);
  const checkedAt = useRef(new Date());
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const base = baseName(a.document.name);
  const dpi = sharper ? 300 : 150;

  // Buttons stay focusable while a copy is made (aria-disabled, not disabled), so keyboard focus is never lost.
  const run = async (label: string, f: () => Promise<void>) => {
    if (busy) return;
    setBusy(label); setError(false); setCopied(false);
    try { await f(); } catch { if (live.current) setError(true); } finally { if (live.current) setBusy(null); }
  };

  const cleanWord = () => run(S.cleanWorking, async () => {
    if (source.kind !== "docx") return;
    const r = await client.cleanDocx(a.document.name, source.bytes.slice().buffer);
    download(r.fileName, r.bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    if (live.current) setMade({ method: "strip", removed: r.removed });
  });
  const cleanPdf = () => run(S.cleanWorking, async () => {
    if (source.kind !== "pdf") return;
    const pages = await pagesForCopy(source.bytes, source.password, dpi, (p, t) => live.current && setBusy(S.cleanPdfProgress(p, t)));
    const { rebuildPdf, PDF_REMOVED_KINDS } = await import("../clean/pdf-rebuild");
    const out = await rebuildPdf(pages);
    download(`${base}.xray-clean.pdf`, out as BlobPart, "application/pdf");
    if (live.current) setMade({ method: "rebuild-images", dpi, removed: pdfRemoved(a, PDF_REMOVED_KINDS, pages.length) });
  });
  const copyText = () => run(S.cleanWorking, async () => {
    if (source.kind !== "text") return;
    const r = await client.cleanText(source.text, lookalikes);
    await navigator.clipboard.writeText(r.text);
    if (live.current) { setCopied(true); setMade({ method: "text-only", removed: r.removed }); }
  });
  const report = (as: "html" | "json") => {
    if (busy) return;
    const r = buildReport(a, { checkedAt: checkedAt.current, source: SOURCE_URL, clean: made ?? undefined });
    if (as === "json") download(`${base}.xray-report.json`, reportJson(r), "application/json");
    else download(`${base}.xray-report.html`, reportHtml(r, a), "text/html");
  };

  const removed = made?.removed.filter((r) => r.count > 0) ?? [];
  return (
    <section aria-labelledby="xr-clean" className="grid gap-3 rounded-[12px] bg-bg-soft p-4 sm:p-5">
      <h3 id="xr-clean" className="text-[1.1rem]">{S.cleanTitle}</h3>
      {source.kind === "docx" && <p className="text-[15px]">{S.cleanDocxRemoves}</p>}
      {source.kind === "pdf" && <><p className="text-[15px]">{S.cleanPdfRemoves(dpi)}</p><p className="text-[15px] text-muted">{S.cleanPdfNote}</p></>}
      {source.kind === "pdf" && pdfCopyNotice(a) && <p className="text-[15px] font-medium">{pdfCopyNotice(a)}</p>}
      {source.kind === "text" && <p className="text-[15px]">{S.cleanTextRemoves}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {source.kind === "docx" && <button type="button" className={primary} aria-disabled={busy ? true : undefined} onClick={() => void cleanWord()}>{S.cleanDocx}</button>}
        {source.kind === "pdf" && <>
          <button type="button" className={primary} aria-disabled={busy ? true : undefined} onClick={() => void cleanPdf()}>{S.cleanPdf}</button>
          <button type="button" className={btn} aria-disabled={busy ? true : undefined} disabled={!a.visibleText} onClick={() => !busy && download(`${base}.visible-text.txt`, a.visibleText ?? "", "text/plain;charset=utf-8")}>{S.cleanVisibleText}</button>
        </>}
        {source.kind === "text" && <button type="button" className={primary} aria-disabled={busy ? true : undefined} onClick={() => void copyText()}>{copied ? S.cleanCopied : S.cleanCopyText}</button>}
        <button type="button" className={btn} aria-disabled={busy ? true : undefined} onClick={() => report("html")}>{S.reportHtml}</button>
        <button type="button" className={btn} aria-disabled={busy ? true : undefined} onClick={() => report("json")}>{S.reportJson}</button>
      </div>
      {source.kind === "pdf" && (
        <label className="flex min-h-[44px] items-center gap-2 text-[15px]">
          <input type="checkbox" className="xr-check" checked={sharper} onChange={(e) => setSharper(e.target.checked)} disabled={!!busy} />{S.cleanPdfSharper}
        </label>
      )}
      {source.kind === "text" && (
        <label className="flex min-h-[44px] items-center gap-2 text-[15px]">
          <input type="checkbox" className="xr-check" checked={lookalikes} onChange={(e) => { setLookalikes(e.target.checked); setCopied(false); }} disabled={!!busy} />{S.cleanLookalikes}
        </label>
      )}
      <div role="status" aria-live="polite" className="text-[15px]">
        {busy && <span className="inline-flex items-center gap-2"><span className="xr-spinner" aria-hidden="true" />{busy}</span>}
        {!busy && copied && <span>{S.cleanCopied}</span>}
        {!busy && made && <span className="block">{removed.length ? S.removedSummary(removed.map((r) => `${S.removedKind[r.kind] ?? r.kind} (${r.count})`).join(", ")) : S.removedNothing}</span>}
      </div>
      {error && <p role="alert" className="text-[15px]">{S.cleanFailed}</p>}
      <p className="text-[14px] text-muted">{S.cleanNoGuarantee}</p>
    </section>
  );
}
