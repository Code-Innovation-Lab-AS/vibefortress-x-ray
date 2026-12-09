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
import { markupCuts } from "../clean/text-clean";

export type Source =
  | { kind: "pdf"; bytes: Uint8Array; password?: string }
  | { kind: "docx"; bytes: Uint8Array }
  | { kind: "pptx" | "xlsx"; bytes: Uint8Array }
  | { kind: "image"; bytes: Uint8Array; gif: boolean }
  | { kind: "text"; text: string; pasted: boolean }
  | { kind: "markup"; text: string; format: "html" | "markdown" };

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

/** What the copy leaves out, counted from the findings before it is made (XRayResult, "Left out of the copy"). */
function leftOut(a: Analysis, source: Source): { label: string; count: string }[] {
  const by = (p: (f: Analysis["findings"][number]) => boolean) => a.findings.filter(p).length;
  const hidden = by((f) => f.countsInHeadline && f.kind !== "invisible-chars");
  const chars = by((f) => f.kind === "invisible-chars");
  const meta = by((f) => f.kind === "metadata");
  const active = by((f) => f.kind === "active-content" || f.kind === "external-load");
  const rows = [
    { label: S.leftHidden, count: hidden ? S.leftPassages(hidden) : S.noneFound },
    { label: S.leftChars, count: chars ? S.leftRuns(chars) : S.noneFound },
  ];
  if (source.kind === "pdf") rows.push({ label: S.leftLayer, count: S.leftPages(a.document.pages ?? a.document.parts.filter((p) => p.id.startsWith("page")).length) });
  if (source.kind !== "text" && source.kind !== "markup") rows.push({ label: S.leftMeta, count: meta ? S.leftFields(meta) : S.noneFound });
  rows.push({ label: S.leftActive, count: active ? S.leftItems(active) : S.noneFound });
  return rows;
}

const tick = <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
const dl = <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11" /><path d="M7 11l5 5 5-5" /><path d="M5 20h14" /></svg>;
const btn = "xr-btn";
const primary = "xr-btn xr-btn-lime";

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
  const cleanOffice = () => run(S.cleanWorking, async () => {
    if (source.kind !== "pptx" && source.kind !== "xlsx") return;
    const r = await client.cleanOffice(a.document.name, source.bytes.slice().buffer, source.kind);
    download(r.fileName, r.bytes, source.kind === "pptx" ? "application/vnd.openxmlformats-officedocument.presentationml.presentation" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    if (live.current) setMade({ method: "strip", removed: r.removed });
  });
  const cleanPicture = () => run(S.cleanWorking, async () => {
    if (source.kind !== "image") return;
    const { cleanImage } = await import("../clean/image-clean");
    const r = await cleanImage(source.bytes, a, base);
    download(r.fileName, r.bytes as BlobPart, r.mime);
    if (live.current) setMade({ method: "re-encode", removed: r.removed });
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
  const cleanMarkup = (asFile: boolean) => run(S.cleanWorking, async () => {
    if (source.kind !== "markup") return;
    const r = await client.cleanText(source.text, lookalikes, markupCuts(a));
    if (asFile) download(`${base}.xray-clean.${source.format === "html" ? "html" : "md"}`, r.text, `${source.format === "html" ? "text/html" : "text/markdown"};charset=utf-8`);
    else { await navigator.clipboard.writeText(r.text); if (live.current) setCopied(true); }
    if (live.current) setMade({ method: "text-only", removed: r.removed });
  });
  const report = (as: "html" | "json") => {
    if (busy) return;
    const r = buildReport(a, { checkedAt: checkedAt.current, source: SOURCE_URL, clean: made ?? undefined });
    if (as === "json") download(`${base}.xray-report.json`, reportJson(r), "application/json");
    else download(`${base}.xray-report.html`, reportHtml(r, a), "text/html");
  };

  const removed = made?.removed.filter((r) => r.count > 0) ?? [];
  const what = source.kind === "docx" ? S.cleanDocxRemoves : source.kind === "pptx" ? S.cleanPptxRemoves : source.kind === "xlsx" ? S.cleanXlsxRemoves
    : source.kind === "pdf" ? S.copyPdf : source.kind === "text" ? S.cleanTextRemoves : source.kind === "markup" ? (source.format === "html" ? S.cleanHtmlRemoves : S.cleanMarkdownRemoves)
    : `${S.cleanImageRemoves}${source.kind === "image" && source.gif ? ` ${S.cleanImageGif}` : ""}`;
  const off = busy ? true : undefined;
  return (
    <section aria-labelledby="xr-take" className="xr-card" style={{ padding: "clamp(18px, 3vw, 40px)", display: "flex", flexDirection: "column", gap: 22 }}>
      <h2 id="xr-take" style={{ margin: 0, fontSize: "clamp(26px, 3vw, 34px)", fontWeight: 500, letterSpacing: "-0.02em" }}>{S.takeTitle}</h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "stretch" }}>
        <div style={{ flex: "2 1 460px", minWidth: 0, background: "var(--xr-soft)", borderRadius: 20, padding: 22, display: "flex", flexWrap: "wrap", gap: "20px 32px" }}>
          <div style={{ flex: "1 1 260px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>{S.copyTitle}</h3>
            <p style={{ margin: 0, color: "var(--xr-muted)" }}>{what}</p>
            {source.kind === "xlsx" && <p style={{ margin: 0, color: "var(--xr-muted)" }}>{S.cleanXlsxKept}</p>}
            {source.kind === "pdf" && pdfCopyNotice(a) && <p style={{ margin: 0, fontWeight: 500 }}>{pdfCopyNotice(a)}</p>}
            {source.kind === "pdf" && (
              <fieldset style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column" }}>
                <legend style={{ padding: 0, fontSize: 14, color: "var(--xr-muted)" }}>{S.sharpness}</legend>
                <label style={{ minHeight: 44, display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 500 }}><input type="radio" name="xr-dpi" checked={!sharper} onChange={() => setSharper(false)} disabled={!!busy} className="xr-radio" />{S.dpi150}</label>
                <label style={{ minHeight: 44, display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 500 }}><input type="radio" name="xr-dpi" checked={sharper} onChange={() => setSharper(true)} disabled={!!busy} className="xr-radio" />{S.dpi300}</label>
              </fieldset>
            )}
            {(source.kind === "text" || source.kind === "markup") && (
              <label style={{ minHeight: 44, display: "flex", alignItems: "center", gap: 8 }}>
                <input type="checkbox" className="xr-check" checked={lookalikes} onChange={(e) => { setLookalikes(e.target.checked); setCopied(false); }} disabled={!!busy} />{S.cleanLookalikes}
              </label>
            )}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {source.kind === "docx" && <button type="button" className={primary} aria-disabled={off} onClick={() => void cleanWord()}>{dl}{S.cleanDocx}</button>}
              {source.kind === "pdf" && <>
                <button type="button" className={primary} aria-disabled={off} onClick={() => void cleanPdf()}>{dl}{S.downloadClean}</button>
                <button type="button" className={btn} aria-disabled={off} disabled={!a.visibleText} onClick={() => !busy && download(`${base}.visible-text.txt`, a.visibleText ?? "", "text/plain;charset=utf-8")}>{S.downloadVisible}</button>
              </>}
              {(source.kind === "pptx" || source.kind === "xlsx") && <button type="button" className={primary} aria-disabled={off} onClick={() => void cleanOffice()}>{dl}{S.cleanDocx}</button>}
              {source.kind === "image" && <button type="button" className={primary} aria-disabled={off} onClick={() => void cleanPicture()}>{dl}{S.cleanImage}</button>}
              {source.kind === "text" && <button type="button" className={primary} aria-disabled={off} onClick={() => void copyText()}>{copied ? S.cleanCopied : S.cleanCopyText}</button>}
              {source.kind === "markup" && <>
                <button type="button" className={primary} aria-disabled={off} onClick={() => void cleanMarkup(true)}>{dl}{S.cleanMarkupDownload}</button>
                <button type="button" className={btn} aria-disabled={off} onClick={() => void cleanMarkup(false)}>{copied ? S.cleanCopied : S.cleanCopyText}</button>
              </>}
            </div>
            <div role="status" aria-live="polite" style={{ fontSize: 15 }}>
              {busy && <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span className="xr-spinner" aria-hidden="true" />{busy}</span>}
              {!busy && copied && <span>{S.cleanCopied}</span>}
              {!busy && made && <span style={{ display: "block" }}>{removed.length ? S.removedSummary(removed.map((r) => `${S.removedKind[r.kind] ?? r.kind} (${r.count})`).join(", ")) : S.removedNothing}</span>}
            </div>
            {error && <p role="alert" style={{ margin: 0 }}>{S.cleanFailed}</p>}
          </div>
          <div style={{ flex: "1 1 220px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="xr-eyebrow">{S.leftOut}</div>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8, fontSize: 15 }}>
              {leftOut(a, source).map((r) => <li key={r.label} style={{ display: "flex", alignItems: "center", gap: 9 }}><span aria-hidden="true" style={{ flex: "none", display: "inline-flex" }}>{tick}</span><span>{r.label}</span><span className="xr-mono" style={{ fontSize: 13, color: "var(--xr-muted)" }}>{r.count}</span></li>)}
            </ul>
            <p style={{ margin: 0, fontSize: 13.5, color: "var(--xr-muted)" }}>{S.cleanNoGuarantee}</p>
          </div>
        </div>
        <div style={{ flex: "1 1 300px", minWidth: 0, background: "var(--xr-soft)", borderRadius: 20, padding: 22, display: "flex", flexDirection: "column", gap: 12 }}>
          <h3 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>{S.reportCardTitle}</h3>
          <p style={{ margin: 0, color: "var(--xr-muted)" }}>{S.reportCardText}</p>
          <div className="xr-mono" style={{ fontSize: 13, color: "var(--xr-muted)", overflowWrap: "anywhere" }}>{S.fingerprint(a.document.sha256)}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button type="button" className={btn} aria-disabled={off} onClick={() => report("html")}>{dl}{S.downloadReport}</button>
            <button type="button" className={btn} aria-disabled={off} onClick={() => report("json")}>{S.asJson}</button>
          </div>
        </div>
      </div>
    </section>
  );
}
