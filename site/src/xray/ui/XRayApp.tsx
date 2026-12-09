/* Vibefortress X-ray, the tool (T027). Mounted on the client only by site/src/pages/XRay.tsx. On mount it starts the
   analysis worker and pdf.js's worker, so every phase-1 file is on the device before a file is opened (D-722).
   A file is checked like this: size, then type from its contents, then the format's path; one file at a time. */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { LIMITS, checkSize } from "../core/limits";
import { decodeText, sniff } from "../core/sniff";
import { S } from "../core/strings";
import type { Analysis, DocKind } from "../core/types";
import { computeVerdict, orderFindings } from "../core/verdict";
import { refusalOf, type ZipRefusal } from "../formats/zipguard";
import { NetCounter, type CounterView } from "../net/counter";
import { AnalyseClient } from "../workers/client";
import { Dropzone } from "./Dropzone";
import { Counter } from "./Counter";
import { CallToAction } from "./CallToAction";
import { CleanCopy, type Source } from "./CleanCopy";
import { exampleBytes, EXAMPLES, type ExampleId } from "./examples-data";
import { Checks, Findings, Verdict } from "./Findings";
import { PdfLocked, checkPdf, openPdf, startPdfWorker, type PageImage } from "./pdfDriver";
import { RunGate } from "./runGate";
import { showsComparison } from "./compare";
import { SplitView, type Human } from "./SplitView";
import "./xray.css";

type Phase =
  | { s: "idle" }
  | { s: "warn"; file: File }
  | { s: "locked"; name: string; bytes: Uint8Array; sha: string; wrong: boolean }
  | { s: "working"; label: string }
  | { s: "done"; a: Analysis; human: Human; notice?: string; source?: Source }
  | { s: "refused"; message: string };

async function sha256(b: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", b as BufferSource);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function failed(name: string, kind: DocKind, bytes: number, sha: string): Analysis {
  return { document: { name, kind, bytes, sha256: sha, parts: [], opened: "failed", locked: false }, findings: [], spans: [], checks: [] };
}
const zipRefusedMessage = (r: ZipRefusal) =>
  S.refusedZip({ "too-many": S.zipTooMany, "too-big": S.zipTooBig, ratio: S.zipRatio, path: S.zipPath, encrypted: S.zipEncrypted, broken: S.zipBroken }[r]);
const isPhone = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse) and (max-width: 820px)").matches;
const supported = () => typeof Worker !== "undefined" && typeof WebAssembly !== "undefined";

export interface XRayHandle { checkBytes: (name: string, bytes: Uint8Array) => void; checkExample: (id: ExampleId) => void }

export default function XRayApp({ onReady, counter }: { onReady?: (h: XRayHandle) => void; counter?: NetCounter }) {
  const [phase, setPhase] = useState<Phase>({ s: "idle" });
  const [selected, setSelected] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [ok] = useState(supported);
  const client = useRef<AnalyseClient | null>(null);
  const gate = useRef<RunGate | null>(null);
  const stopFlag = useRef(false);
  const verdictRef = useRef<HTMLDivElement>(null);
  const images = useRef<PageImage[]>([]);
  const net = useRef(counter ?? new NetCounter(location.origin));

  const [view, setView] = useState<CounterView>(() => net.current.view());
  const [offline, setOffline] = useState<"ready" | "pending" | "unavailable">("pending");
  const refresh = useCallback(() => setView(net.current.view()), []);

  useEffect(() => {
    if (!ok) return;
    const c = new AnalyseClient();
    c.onNet = (source, entries) => { net.current.addEntries(`worker:${source}`, entries); refresh(); };
    client.current = c;
    gate.current = new RunGate((job) => c.stop(job));
    startPdfWorker((source, entries) => { net.current.addEntries(`worker:${source}`, entries as never); refresh(); });
    // Every phase-1 chunk is on the device before a file is opened (D-722): the Word view's renderer too.
    void import("docx-preview").catch(() => { /* fetched again when a Word file is shown */ });
  }, [ok, refresh]);

  // The counter's sources: the page's own requests, the service worker's answers and what the page's policy blocked.
  useEffect(() => {
    let obs: PerformanceObserver | null = null;
    try {
      obs = new PerformanceObserver((list) => {
        net.current.addEntries("page", list.getEntries().map((e) => { const r = e as PerformanceResourceTiming; return { url: r.name, at: performance.timeOrigin + r.startTime, bytes: r.transferSize ?? 0, workerStart: r.workerStart ?? 0 }; }));
        refresh();
      });
      obs.observe({ type: "resource", buffered: true });
    } catch { /* no resource timing: the workers still report theirs */ }
    const blocked = (e: SecurityPolicyViolationEvent) => { net.current.addBlocked(e.blockedURI, Date.now()); refresh(); };
    document.addEventListener("securitypolicyviolation", blocked);
    return () => { obs?.disconnect(); document.removeEventListener("securitypolicyviolation", blocked); };
  }, [refresh]);

  // The offline copy (D-718): registered here only, scope "/tools/x-ray".
  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!ok || !sw) { setOffline("unavailable"); return; }
    let live = true, timer = 0;
    // Ask the controlling copy, once a second for up to two minutes, whether it holds every file.
    const startAsking = (reg: ServiceWorkerRegistration) => {
      clearInterval(timer);
      let tries = 0;
      const ask = () => { if (++tries > 120) { clearInterval(timer); return; } (sw.controller ?? reg.active)?.postMessage({ type: "status" }); };
      ask();
      timer = window.setInterval(ask, 1000);
    };
    const onMessage = (e: MessageEvent) => {
      const m = e.data as { type?: string; url?: string; at?: number; fromCache?: boolean; ready?: boolean };
      if (m?.type === "sw" && m.url) { net.current.addServiceWorker([{ url: m.url, at: m.at ?? Date.now(), fromCache: !!m.fromCache }]); refresh(); }
      if (m?.type === "sw-status" && m.ready && live) { setOffline("ready"); clearInterval(timer); }
    };
    sw.addEventListener("message", onMessage);
    sw.register("/tools/x-ray/sw.js", { scope: "/tools/x-ray" }).then(async (reg) => {
      // A newer offline copy takes over now, while no file is open (updates happen between checks).
      const skip = () => reg.waiting?.postMessage({ type: "skip" });
      skip();
      reg.addEventListener("updatefound", () => reg.installing?.addEventListener("statechange", skip));
      sw.addEventListener("controllerchange", () => { if (live) { setOffline("pending"); startAsking(reg); } });
      await sw.ready;
      if (live) startAsking(reg);
    }).catch(() => { if (live) setOffline("unavailable"); });
    return () => { live = false; clearInterval(timer); sw.removeEventListener("message", onMessage); };
  }, [ok, refresh]);

  const release = () => { for (const i of images.current) URL.revokeObjectURL(i.url); images.current = []; };
  // `t` is the check's token (T080): a check that a newer one replaced never shows its result.
  const live = (t: number) => gate.current?.current(t) ?? false;
  const finish = (t: number, a: Analysis, human: Human, notice?: string, source?: Source) => {
    if (!live(t)) return;
    gate.current?.done(t);
    a.findings = orderFindings(a.findings);
    setSelected(null);
    setPhase({ s: "done", a, human, notice, source: a.document.opened === "failed" ? undefined : source });
    requestAnimationFrame(() => verdictRef.current?.focus());
  };

  const runPdf = useCallback(async (t: number, name: string, bytes: Uint8Array, sha: string, pw?: string) => {
    release();
    setPhase({ s: "working", label: S.reading });
    stopFlag.current = false;
    let pdf;
    try { pdf = await openPdf(bytes, pw); }
    catch (e) {
      if (!live(t)) return;
      if (e instanceof PdfLocked) { setPhase({ s: "locked", name, bytes, sha, wrong: e.wrong }); return; }
      finish(t, failed(name, "pdf", bytes.length, sha), { kind: "pdf", images: [] }, S.failedRead); return;
    }
    const pageImages: PageImage[] = [];
    try {
      const a = await checkPdf({
        pdf, client: client.current!, name, bytes: bytes.length, sha256: sha,
        onProgress: (p, n) => { if (live(t)) setPhase({ s: "working", label: S.progressPage(p, n) }); },
        // A replaced check's pictures are let go at once, so a newer check's release never races them.
        onImage: (img) => { if (!live(t)) { URL.revokeObjectURL(img.url); return; } pageImages.push(img); images.current.push(img); },
        stopped: () => stopFlag.current || !live(t),
        onJob: (job) => gate.current?.track(t, job),
        cancelled: () => !live(t),
      });
      const hasText = a.document.parts.some((p) => p.id.startsWith("page") && p.text.trim());
      finish(t, a, { kind: "pdf", images: pageImages }, stopFlag.current ? S.stopped : !hasText ? S.noTextLayer : undefined, { kind: "pdf", bytes, password: pw });
    } catch { finish(t, failed(name, "pdf", bytes.length, sha), { kind: "pdf", images: [] }, S.failedRead); }
    finally { void pdf.loadingTask.destroy(); }
  }, []);

  const checkBytes = useCallback(async (name: string, bytes: Uint8Array, opts: { paste?: boolean; note?: string } = {}) => {
    const c = client.current;
    if (!c || !gate.current) return;
    const t = gate.current.start();   // a check still running is stopped and its result ignored (T080)
    net.current.begin(Date.now());
    refresh();
    const refused = checkSize(bytes.length, !!opts.paste);
    if (refused) {
      setPhase({ s: "refused", message: refused.code === "empty" ? S.refusedEmpty : refused.code === "text-too-large" ? S.refusedTextTooLarge(refused.limit!) : S.refusedTooLarge(refused.limit!) });
      return;
    }
    const sniffed = opts.paste ? { kind: "text" as const } : sniff(bytes, name);
    if (sniffed.kind === "zip-refused") { setPhase({ s: "refused", message: zipRefusedMessage(sniffed.refusal) }); return; }
    if (sniffed.kind === "unknown") { setPhase({ s: "refused", message: S.refusedUnknownType }); return; }
    if (sniffed.kind === "pptx" || sniffed.kind === "xlsx") { setPhase({ s: "refused", message: S.refusedOfficeLater }); return; }
    if (sniffed.kind === "image") { setPhase({ s: "refused", message: S.refusedImageLater }); return; }
    setPhase({ s: "working", label: S.reading });
    const sha = await sha256(bytes);
    if (!live(t)) return;
    if (sniffed.kind === "locked-office") { finish(t, { ...failed(name, "docx", bytes.length, sha), document: { ...failed(name, "docx", bytes.length, sha).document, locked: "office" } }, { kind: "text", text: "" }, S.lockedOffice); return; }
    if (sniffed.kind === "pdf") { await runPdf(t, name, bytes, sha); return; }
    release();
    if (sniffed.kind === "docx") {
      setPhase({ s: "working", label: S.progressParts });
      const forView = bytes.slice().buffer;
      try { finish(t, await c.docx(name, bytes.slice().buffer, sha), { kind: "docx", bytes: forView }, opts.note, { kind: "docx", bytes }); }
      catch (e) {
        if (!live(t)) return;
        // The guard on inflated bytes (T085) refuses in the worker; that is a refusal, not a file that failed to open.
        const refusal = refusalOf(e instanceof Error ? e.message : "");
        if (refusal) setPhase({ s: "refused", message: zipRefusedMessage(refusal) });
        else finish(t, failed(name, "docx", bytes.length, sha), { kind: "text", text: "" }, S.failedRead);
      }
      return;
    }
    const text = decodeText(bytes);
    try { finish(t, await c.text(name, text, bytes.length, sha), { kind: "text", text }, opts.note, { kind: "text", text, pasted: !!opts.paste }); }
    catch { finish(t, failed(name, "text", bytes.length, sha), { kind: "text", text }, S.failedRead); }
  }, [runPdf, refresh]);

  useEffect(() => {
    onReady?.({ checkBytes: (n, b) => void checkBytes(n, b), checkExample: (id) => void checkBytes(EXAMPLES[id].file, exampleBytes(id)) });
  }, [onReady, checkBytes]);

  const onFiles = async (files: File[], force = false) => {
    const f = files[0];
    if (!force && isPhone() && f.size > LIMITS.phoneWarningBytes) { setPhase({ s: "warn", file: f }); return; }
    const note = files.length > 1 ? S.severalFiles(files.length, f.name) : undefined;
    if (f.size > LIMITS.fileBytes) { net.current.begin(Date.now()); refresh(); setPhase({ s: "refused", message: S.refusedTooLarge(LIMITS.fileBytes) }); return; }
    await checkBytes(f.name, new Uint8Array(await f.arrayBuffer()), { note });
  };
  const onText = (t: string) => void checkBytes("Pasted text", new TextEncoder().encode(t), { paste: true });

  if (!ok) return <p className="rounded-[12px] bg-bg-soft p-6 text-[15px]">{S.needsBrowser}</p>;
  const busy = phase.s === "working";
  return (
    <div className="grid gap-6">
      {phase.s !== "done" && <Dropzone onFiles={(f) => void onFiles(f)} onText={onText} disabled={busy} />}
      <Counter view={view} offline={offline} />
      {phase.s === "working" && (
        <div className="flex flex-wrap items-center gap-3 rounded-[12px] bg-bg-soft p-4" role="status" aria-live="polite">
          <span className="xr-spinner" aria-hidden="true" />
          <span className="text-[15px]">{phase.label}</span>
          <button type="button" className="ml-auto min-h-[44px] rounded-[8px] px-4 text-[15px] ring-1 ring-inset ring-line-strong hover:bg-bg" onClick={() => { stopFlag.current = true; }}>{S.stop}</button>
        </div>
      )}
      {phase.s === "refused" && <p role="alert" className="rounded-[12px] bg-bg-soft p-4 text-[15px]">{phase.message}</p>}
      {phase.s === "warn" && (
        <div className="flex flex-wrap items-center gap-3 rounded-[12px] bg-bg-soft p-4" role="alert">
          <p className="text-[15px]">{S.phoneWarning(phase.file.size)}</p>
          <button type="button" className="min-h-[44px] rounded-[8px] bg-ink px-4 text-[15px] text-bg" onClick={() => void onFiles([phase.file], true)}>{S.phoneContinue}</button>
          <button type="button" className="min-h-[44px] rounded-[8px] px-4 text-[15px] ring-1 ring-inset ring-line-strong" onClick={() => setPhase({ s: "idle" })}>{S.cancel}</button>
        </div>
      )}
      {phase.s === "locked" && (
        <form className="grid gap-2 rounded-[12px] bg-bg-soft p-4" onSubmit={(e) => { e.preventDefault(); if (gate.current) void runPdf(gate.current.start(), phase.name, phase.bytes, phase.sha, password); setPassword(""); }}>
          <p className="text-[16px] font-medium">{S.lockedPdfTitle}</p>
          <p className="text-[15px] text-muted">{S.lockedPdfHint}</p>
          {phase.wrong && <p role="alert" className="text-[15px]">{S.lockedPdfWrong}</p>}
          <label className="flex flex-wrap items-center gap-2 text-[15px]">{S.lockedPdfLabel}
            <input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} className="min-h-[44px] rounded-[8px] bg-bg px-3 ring-1 ring-inset ring-line-strong" />
          </label>
          <button type="submit" className="min-h-[44px] self-start rounded-[8px] bg-ink px-4 text-[15px] text-bg">{S.lockedPdfOpen}</button>
        </form>
      )}
      {phase.s === "done" && (
        <Result a={phase.a} human={phase.human} notice={phase.notice} source={phase.source} client={client.current} selected={selected} setSelected={setSelected} verdictRef={verdictRef}
          onAgain={() => { release(); setPhase({ s: "idle" }); }} />
      )}
    </div>
  );
}

function Result({ a, human, notice, source, client, selected, setSelected, verdictRef, onAgain }: {
  a: Analysis; human: Human; notice?: string; source?: Source; client: AnalyseClient | null; selected: string | null; setSelected: (id: string) => void;
  verdictRef: RefObject<HTMLDivElement | null>; onAgain: () => void;
}) {
  const v = computeVerdict(a.document, a.findings, a.checks);
  // With nothing the AI reads that a person doesn't see, both sides would be the same: say so instead of comparing.
  const compare = showsComparison(a.findings);
  const hasText = a.document.parts.some((p) => p.text.trim());
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 break-words text-[15px] text-muted">{a.document.name}</p>
        <button type="button" onClick={onAgain} className="min-h-[44px] rounded-[8px] px-4 text-[15px] ring-1 ring-inset ring-line-strong hover:bg-bg-soft">{S.checkAnother}</button>
      </div>
      <Verdict ref={verdictRef} v={v} notice={notice} />
      {a.document.opened !== "failed" && (
        <>
          {compare
            ? <SplitView a={a} human={human} selected={selected} onSelect={setSelected} />
            : hasText && <SameView partial={v.headline === S.headlineNothingPartial} more={a.findings.length > 0} />}
          {a.findings.length > 0 && <Findings a={a} onShow={setSelected} />}
          {source && client && <CleanCopy key={a.document.sha256 + a.document.name} a={a} source={source} client={client} />}
        </>
      )}
      {a.checks.length > 0 && <Checks checks={a.checks} />}
      <CallToAction />
    </div>
  );
}

/** In place of the compare view when a person and an AI read the same text. */
function SameView({ partial, more }: { partial: boolean; more: boolean }) {
  return (
    <section aria-labelledby="xr-same" className="flex gap-4 rounded-[12px] p-5 ring-1 ring-inset ring-line sm:p-6">
      <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true" className="shrink-0">
        <circle cx="24" cy="24" r="22" fill="var(--bg-soft)" stroke="var(--line-strong)" />
        <path d="M10 24s5-8 14-8 14 8 14 8-5 8-14 8-14-8-14-8z" fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
        <path d="M19 24.5l3.5 3.5 6.5-7" fill="none" stroke="var(--ink)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div className="grid gap-2">
        <h3 id="xr-same" className="text-[1.2rem] font-medium leading-snug">{S.sameTitle}</h3>
        <p className="text-[15px] text-muted">{S.sameBody}</p>
        {partial && <p className="text-[15px] text-muted">{S.samePartial}</p>}
        {more && <p className="text-[15px] text-muted">{S.sameMore}</p>}
      </div>
    </section>
  );
}
