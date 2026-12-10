/* Vibefortress X-ray, the tool (T027). Mounted on the client only by site/src/pages/XRay.tsx. On mount it starts the
   analysis worker and pdf.js's worker, so every phase-1 file is on the device before a file is opened (D-722).
   A file is checked like this: size, then type from its contents, then the format's path; one file at a time. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { LIMITS, checkSize } from "../core/limits";
import { decodeText, sniff } from "../core/sniff";
import { S } from "../core/strings";
import type { Analysis, DocKind } from "../core/types";
import { computeVerdict, orderFindings } from "../core/verdict";
import { refusalOf, type ZipRefusal } from "../formats/zipguard";
import { MIME, imageSize, overPixelLimit } from "../formats/image";
import { extendAnalysis, imageTextFindings, pageCompareFindings } from "../checks/ocr-findings";
import type { CheckRun, Rect } from "../core/types";
import { MODEL_ENGINE, MODEL_OFFERED, OCR_ENGINE } from "../core/engines";
import { applyModelScores, MODEL_MAX_PASSAGES, modelPassageCount, modelPassages } from "../checks/instructions-model";

import type { OcrEngine } from "./ocrDriver";
import type { ModelEngine } from "./modelDriver";
import { NetCounter, type CounterView } from "../net/counter";
import { AnalyseClient } from "../workers/client";
import { InputCard, NetAside, type InputHandle } from "./InputCard";
import { Examples } from "./Examples";
import { GithubFetcher } from "./githubDriver";
import { measureMarkup } from "./htmlDriver";
import { pastedKind } from "../formats/markdown";
import { githubRawUrl, type FetchFailure } from "../net/github";
import { CleanCopy, type Source } from "./CleanCopy";
import { exampleBytes, EXAMPLES, type ExampleId } from "./examples-data";
import { Blocked, Checked, Cta, Engine, type EngineState, FileBar, Headline, NetSection, Password, PhoneWarn, Refused, Working } from "./Sections";
import { Viewer } from "./Viewer";
import { showsComparison } from "./compare";
import { PdfLocked, checkPdf, openPdf, startPdfWorker, type PageImage } from "./pdfDriver";
import { RunGate } from "./runGate";
import type { Human } from "./HumanViews";
import "./xray.css";

type Phase =
  | { s: "idle" }
  | { s: "warn"; file: File }
  | { s: "locked"; name: string; bytes: Uint8Array; sha: string; wrong: boolean }
  | { s: "working"; label: string; prog?: { page: number; total: number } }
  | { s: "done"; t: number; a: Analysis; human: Human; notice?: string; source?: Source; ocr?: OcrRun; scoring?: number }
  | { s: "refused"; message: string };

/** Text recognition over a finished check (US5): pages read so far, and whether it is reading now. */
interface OcrRun { done: number; busy?: string }
/** Pages text recognition reads at once before asking to continue (T053). */
const OCR_PAGES = 50;
const ocrApplies = (a: Analysis, h: Human) => a.document.opened !== "failed" && (h.kind === "image" || (h.kind === "pdf" && h.images.length > 0));

/** The pixels of a picture kept as a Blob. */
async function pixelsOf(blob: Blob): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const bmp = await createImageBitmap(blob);
  try {
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, bmp.width, bmp.height);
    ctx.drawImage(bmp, 0, 0);
    return { data: ctx.getImageData(0, 0, bmp.width, bmp.height).data, width: bmp.width, height: bmp.height };
  } finally { bmp.close(); }
}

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

const SOURCE_URL = (import.meta.env.XRAY_SOURCE_URL as string | undefined) || undefined;

export default function XRayApp({ onReady, counter, hero, onMode }: { onReady?: (h: XRayHandle) => void; counter?: NetCounter; hero?: ReactNode; onMode?: (m: "empty" | "result") => void }) {
  const [phase, setPhase] = useState<Phase>({ s: "idle" });
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const input = useRef<InputHandle>(null);
  const fileName = useRef<{ name: string; kind?: string } | null>(null);
  const [fetched, setFetched] = useState<string | undefined>(undefined);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<{ a: Analysis; human: Human } | null>(null);
  const previewStop = useRef(false);
  const [previewRun, setPreviewRun] = useState(0);
  const [password, setPassword] = useState("");
  const [ok] = useState(supported);
  const client = useRef<AnalyseClient | null>(null);
  const gate = useRef<RunGate | null>(null);
  const stopFlag = useRef(false);
  const verdictRef = useRef<HTMLElement>(null);
  const images = useRef<PageImage[]>([]);
  const net = useRef(counter ?? new NetCounter(location.origin));
  const ocr = useRef<OcrEngine | null>(null);
  const [ocrState, setOcrState] = useState<EngineState>({ s: "not-loaded" });
  const ocrStop = useRef(false);
  const model = useRef<ModelEngine | null>(null);
  const [modelState, setModelState] = useState<EngineState>({ s: "not-loaded" });
  const github = useRef<GithubFetcher | null>(null);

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
        net.current.addEntries("page", list.getEntries().map((e) => { const r = e as PerformanceResourceTiming; return { url: r.name, at: performance.timeOrigin + r.startTime, bytes: r.transferSize ?? 0, workerStart: r.workerStart ?? 0, delivery: (r as { deliveryType?: string }).deliveryType }; }));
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
    setPhase({ s: "done", t, a, human, notice, source: a.document.opened === "failed" ? undefined : source });
    requestAnimationFrame(() => verdictRef.current?.focus());
    if (ocr.current && ocrApplies(a, human)) void recognise(t, a, human, 1);
    if (model.current) void score(t, a);
  };

  /** The optional model's second opinion (US7, T064): every passage of the result not scored yet. The scores are added
      to the result shown at that moment (text recognition may have added findings meanwhile); they never clear a finding. */
  const score = async (t: number, a: Analysis) => {
    const engine = model.current;
    const passages = modelPassages(a);
    if (!engine || !passages.length || !live(t)) return;
    setPhase((p) => (p.s === "done" && p.t === t ? { ...p, scoring: passages.length } : p));
    try {
      const results = await engine.score(passages);
      setPhase((p) => (p.s === "done" && p.t === t ? { ...p, scoring: undefined, a: applyModelScores(p.a, results, MODEL_ENGINE.name, engine.threshold) } : p));
    } catch {
      setPhase((p) => (p.s === "done" && p.t === t ? { ...p, scoring: undefined, a: { ...p.a, checks: [...p.a.checks.filter((c) => c.check !== "instructions-model"), { check: "instructions-model", status: "failed-partly", note: S.modelFailed }] } } : p));
    }
  };

  const loadModel = async () => {
    if (!MODEL_OFFERED || model.current || modelState.s === "loading") return;
    setModelState({ s: "loading", pct: 0 });
    try {
      const { ModelEngine } = await import("./modelDriver");
      model.current = await ModelEngine.load((pct) => setModelState({ s: "loading", pct }), (source, entries) => { net.current.addEntries(`worker:${source}`, entries); refresh(); });
      setModelState({ s: "ready" });
      const p = phaseRef.current;
      if (p.s === "done") void score(p.t, p.a);
    } catch { model.current = null; setModelState({ s: "failed" }); }
  };

  /** Text recognition over a finished check (US5, T053): the image, or PDF pages `from` to `from + 49`, then the
      comparison; what it finds is added to the result. A newer check, or Stop, ends it between pages. */
  const recognise = async (t: number, a: Analysis, human: Human, from: number) => {
    const engine = ocr.current;
    if (!engine || !live(t)) return;
    const busy = (label: string) => setPhase((p) => (p.s === "done" && p.t === t ? { ...p, ocr: { done: p.ocr?.done ?? 0, busy: label } } : p));
    ocrStop.current = false;
    let next = a;
    let done = from - 1;
    try {
      if (human.kind === "image") {
        busy(S.ocrImage);
        const px = await pixelsOf(human.blob);
        const r = await engine.recognise(px.data, px.width, px.height);
        next = extendAnalysis(a, (set) => {
          const part = imageTextFindings(set, r.words, r.contrast);
          return { parts: part ? [part] : [], checks: [{ check: "image-text", status: "ran", ...(r.words.length ? {} : { note: S.ocrNoneOnImage }) }] };
        });
        done = 1;
      } else if (human.kind === "pdf") {
        const pages = human.images.filter((i) => i.page >= from).slice(0, OCR_PAGES);
        const results: { img: typeof pages[number]; words: Awaited<ReturnType<OcrEngine["recognise"]>> }[] = [];
        const failed: number[] = [];
        let stoppedAt: number | undefined;
        for (const img of pages) {
          if (!live(t)) return;
          if (ocrStop.current) { stoppedAt = img.page; break; }
          busy(S.ocrPage(img.page, human.images.length));
          try { const px = await pixelsOf(img.blob); results.push({ img, words: await engine.recognise(px.data, px.width, px.height) }); }
          catch { failed.push(img.page); }
          done = img.page;
        }
        const total = human.images.length;
        next = extendAnalysis(a, (set) => {
          const parts = [];
          for (const { img, words } of results) {
            const part = a.document.parts.find((p) => p.id === `page${img.page}`);
            if (!part) continue;
            const [vx0, , vx1, vy1] = img.view;
            const s = img.width / (vx1 - vx0);
            const toPage = (r: Rect): Rect => [vx0 + r[0] / s, vy1 - r[3] / s, vx0 + r[2] / s, vy1 - r[1] / s];
            const covered = a.spans.filter((sp) => sp.partId === part.id);
            const extra = pageCompareFindings(set, { page: img.page, part, covered, words: words.words, contrast: words.contrast, toPage });
            if (extra) parts.push(extra);
          }
          const notes: string[] = [];
          if (stoppedAt !== undefined) notes.push(S.noteOcrStopped(stoppedAt));
          else if (done < total) notes.push(S.noteOcrPageLimit(done + 1, total));
          if (failed.length) notes.push(S.noteOcrFailed(failed.join(", ")));
          const status: CheckRun["status"] = failed.length ? "failed-partly" : notes.length ? "skipped" : "ran";
          const note = notes.length ? { note: notes.join(" ") } : {};
          return { parts, checks: [{ check: "image-text", status, ...note }, { check: "render-compare", status, ...note }] };
        });
      }
    } catch {
      next = extendAnalysis(a, () => ({ parts: [], checks: [{ check: "image-text", status: "failed-partly", note: S.engineFailed }] }));
    }
    if (!live(t)) return;
    setPhase((p) => (p.s === "done" && p.t === t ? { ...p, a: next, ocr: { done } } : p));
    if (model.current) void score(t, next);
  };

  const loadOcr = async () => {
    if (ocr.current || ocrState.s === "loading") return;
    setOcrState({ s: "loading", pct: 0 });
    try {
      const { OcrEngine } = await import("./ocrDriver");
      ocr.current = await OcrEngine.load((pct) => setOcrState({ s: "loading", pct }), (m) => { net.current.addEntries(`worker:${m.source}`, m.entries); refresh(); });
      setOcrState({ s: "ready" });
      // A result already on the page gets read now.
      const p = phaseRef.current;
      if (p.s === "done" && !p.ocr && ocrApplies(p.a, p.human)) void recognise(p.t, p.a, p.human, 1);
    } catch { ocr.current = null; setOcrState({ s: "failed" }); }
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
        onProgress: (p, n) => { if (live(t)) setPhase({ s: "working", label: S.progressPage(p, n), prog: { page: p, total: n } }); },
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
    previewStop.current = true;       // the empty page's preview gives way to a real check (D-766)
    fileName.current = { name, kind: opts.paste ? undefined : name.split(".").pop()?.toUpperCase() };
    if (!opts.note?.startsWith("Fetched")) setFetched(undefined);
    net.current.begin(Date.now());
    refresh();
    const refused = checkSize(bytes.length, !!opts.paste);
    if (refused) {
      setPhase({ s: "refused", message: refused.code === "empty" ? S.refusedEmpty : refused.code === "text-too-large" ? S.refusedTextTooLarge(refused.limit!) : S.refusedTooLarge(refused.limit!) });
      return;
    }
    // Pasted text that is clearly Markdown or HTML is read as such (D-758).
    const sniffed = opts.paste ? { kind: pastedKind(decodeText(bytes)) } : sniff(bytes, name);
    if (sniffed.kind === "zip-refused") { setPhase({ s: "refused", message: zipRefusedMessage(sniffed.refusal) }); return; }
    if (sniffed.kind === "unknown") { setPhase({ s: "refused", message: S.refusedUnknownType }); return; }
    if ((sniffed.kind === "html" || sniffed.kind === "markdown") && bytes.length > LIMITS.pastedTextBytes) { setPhase({ s: "refused", message: S.refusedMarkupTooLarge(LIMITS.pastedTextBytes) }); return; }
    let size: ReturnType<typeof imageSize> = null;
    if (sniffed.kind === "image") {
      size = imageSize(bytes);
      if (size && overPixelLimit(size)) { setPhase({ s: "refused", message: S.refusedImagePixels }); return; }
    }
    setPhase({ s: "working", label: S.reading });
    const sha = await sha256(bytes);
    if (!live(t)) return;
    if (sniffed.kind === "locked-office") { finish(t, { ...failed(name, "docx", bytes.length, sha), document: { ...failed(name, "docx", bytes.length, sha).document, locked: "office" } }, { kind: "text", text: "" }, S.lockedOffice); return; }
    if (sniffed.kind === "pdf") { await runPdf(t, name, bytes, sha); return; }
    release();
    if (sniffed.kind === "image") {
      setPhase({ s: "working", label: S.progressParts });
      const blob = new Blob([bytes as BlobPart], { type: size ? MIME[size.type] : "application/octet-stream" });
      let dims: { width: number; height: number };
      try { const bmp = await createImageBitmap(blob); dims = { width: bmp.width, height: bmp.height }; bmp.close(); }
      catch { finish(t, failed(name, "image", bytes.length, sha), { kind: "text", text: "" }, S.failedRead); return; }
      if (dims.width * dims.height > LIMITS.imagePixels) { setPhase({ s: "refused", message: S.refusedImagePixels }); return; }
      const url = URL.createObjectURL(blob);
      images.current.push({ page: 0, url, blob, width: dims.width, height: dims.height, view: [0, 0, dims.width, dims.height] });
      try {
        const a = await c.image(name, bytes.slice().buffer, sha, ocr.current ? "pending" : "skipped");
        if (a.document.opened === "failed") a.document.opened = "full";   // the browser decoded it, so the header was only unusual
        finish(t, a, { kind: "image", url, blob, ...dims }, opts.note, { kind: "image", bytes, gif: size?.type === "gif" });
      } catch { finish(t, failed(name, "image", bytes.length, sha), { kind: "text", text: "" }, S.failedRead); }
      return;
    }
    if (sniffed.kind === "pptx" || sniffed.kind === "xlsx") {
      const kind = sniffed.kind;
      setPhase({ s: "working", label: S.progressParts });
      try {
        const a = await c.office(name, bytes.slice().buffer, sha, kind);
        finish(t, a, { kind: "office", view: a.office! }, opts.note, { kind, bytes });
      } catch (e) {
        if (!live(t)) return;
        const refusal = refusalOf(e instanceof Error ? e.message : "");
        if (refusal) setPhase({ s: "refused", message: zipRefusedMessage(refusal) });
        else finish(t, failed(name, kind, bytes.length, sha), { kind: "text", text: "" }, S.failedRead);
      }
      return;
    }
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
    if (sniffed.kind === "html" || sniffed.kind === "markdown") {
      // HTML and Markdown (US8): the source in the worker, then the drawn copy measured on the page (htmlDriver).
      const kind = sniffed.kind;
      setPhase({ s: "working", label: S.progressParts });
      const text = decodeText(bytes);
      try {
        const a = await c.markup(name, text, bytes.length, sha, kind);
        if (!live(t)) return;
        const { analysis, view } = await measureMarkup(a, (url) => { net.current.addBlocked(url, Date.now()); refresh(); });
        finish(t, analysis, { kind: "html", html: view, markdown: kind === "markdown" }, opts.note, { kind: "markup", text, format: kind });
      } catch { finish(t, failed(name, kind, bytes.length, sha), { kind: "text", text }, S.failedRead); }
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

  /** "Fetch from GitHub" (US8, FR-023): the address is checked here first, so a refused one never starts a request;
      the worker checks it again and makes the one request. Counting starts with the click. */
  const onGithub = async (url: string) => {
    if (!gate.current) return;
    net.current.begin(Date.now());
    refresh();
    const addr = githubRawUrl(url);
    if (!addr.ok) { setPhase({ s: "refused", message: addr.reason === "not-a-file" ? S.githubRefusedPath : S.githubRefusedHost }); return; }
    const t = gate.current.start();
    setPhase({ s: "working", label: S.githubFetching });
    github.current ??= new GithubFetcher((m) => { net.current.addEntries(`worker:${m.source}`, m.entries); refresh(); });
    const r = await github.current.fetch(addr.url);
    if (!live(t)) return;
    if (r.type === "fetch-failed") {
      const why: Record<FetchFailure, string> = { "not-allowed-host": S.githubRefusedHost, "not-a-file": S.githubRefusedPath, "not-found": S.githubNotFound, "too-large": S.githubTooLarge, offline: S.githubOffline, error: S.githubError };
      setPhase({ s: "refused", message: why[r.reason] });
      return;
    }
    const host = new URL(r.finalUrl).host;
    await checkBytes(r.name || "file", new Uint8Array(r.bytes), { note: S.fetchedFrom(r.name, host) });
    setFetched(`fetched from ${host}`);
  };

  // The empty page's preview (D-766): the made-up résumé, checked on this device as soon as the workers are up. The
  // counter does not start, focus stays where it is, and any real check stops it.
  useEffect(() => {
    if (!ok) return;
    let alive = true;
    const imgs: PageImage[] = [];
    const stopped = () => !alive || previewStop.current;
    (async () => {
      const c = client.current;
      if (!c) return;
      const bytes = exampleBytes("resume");
      const sha = await sha256(bytes);
      const pdf = await openPdf(bytes);
      try {
        const a = await checkPdf({ pdf, client: c, name: EXAMPLES.resume.file, bytes: bytes.length, sha256: sha, onProgress: () => {}, onImage: (img) => { imgs.push(img); }, stopped, onJob: () => {}, cancelled: stopped });
        if (stopped()) return;
        a.findings = orderFindings(a.findings);
        setPreview({ a, human: { kind: "pdf", images: imgs } });
      } finally { void pdf.loadingTask.destroy(); }
    })().catch(() => { /* the preview is a bonus: the page works without it */ });
    return () => { alive = false; for (const i of imgs) URL.revokeObjectURL(i.url); };
  }, [ok, previewRun]);

  // A real check that stopped the preview before it was drawn: once the empty page shows again with no check running,
  // draw the preview again so the page is whole (082 review, D-768).
  useEffect(() => {
    if ((phase.s === "idle" || phase.s === "refused") && !preview && previewStop.current) { previewStop.current = false; setPreviewRun((n) => n + 1); }
  }, [phase.s, preview]);

  const result = phase.s === "done";
  useEffect(() => { onMode?.(result ? "result" : "empty"); }, [result, onMode]);

  // A file can be dropped anywhere on the page (XRayEmpty: "Or drop one anywhere on this page").
  useEffect(() => {
    if (!ok) return;
    let depth = 0;
    const has = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");
    const enter = (e: DragEvent) => { if (!has(e)) return; depth++; setDragging(true); };
    const over = (e: DragEvent) => { if (has(e)) e.preventDefault(); };
    const leave = (e: DragEvent) => { if (!has(e)) return; depth = Math.max(0, depth - 1); if (!depth) setDragging(false); };
    const drop = (e: DragEvent) => {
      if (!has(e)) return;
      e.preventDefault(); depth = 0; setDragging(false);
      if (phaseRef.current.s === "working") return;
      const files = [...(e.dataTransfer?.files ?? [])];
      if (files.length) { window.scrollTo({ top: 0 }); void onFilesRef.current(files); }
    };
    window.addEventListener("dragenter", enter); window.addEventListener("dragover", over); window.addEventListener("dragleave", leave); window.addEventListener("drop", drop);
    return () => { window.removeEventListener("dragenter", enter); window.removeEventListener("dragover", over); window.removeEventListener("dragleave", leave); window.removeEventListener("drop", drop); };
  }, [ok]);
  const onFilesRef = useRef(onFiles);
  onFilesRef.current = onFiles;

  if (!ok) return <div style={{ background: "var(--xr-card)", borderRadius: 28, padding: "clamp(18px, 3vw, 40px)" }}>{hero}<p style={{ marginTop: 20 }}>{S.needsBrowser}</p></div>;
  const busy = phase.s === "working";
  const again = () => { release(); setPhase({ s: "idle" }); window.scrollTo({ top: 0 }); };

  if (phase.s === "done") {
    const p = phase;
    const v = computeVerdict(p.a.document, p.a.findings, p.a.checks);
    const ocrOn = ocrApplies(p.a, p.human);
    const pages = p.human.kind === "pdf" ? p.human.images.length : 1;
    const more = p.ocr && !p.ocr.busy && p.ocr.done > 0 && p.ocr.done < pages ? { from: p.ocr.done + 1, to: pages } : null;
    const ocrBusy = p.ocr?.busy || more ? (
      <div role="status" aria-live="polite" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        {p.ocr?.busy && <><span className="xr-spinner" aria-hidden="true" /><span>{p.ocr.busy}</span><button type="button" className="xr-btn" onClick={() => { ocrStop.current = true; }}>{S.stop}</button></>}
        {more && <button type="button" className="xr-btn" onClick={() => void recognise(p.t, p.a, p.human, more.from)}>{S.ocrContinue(more.from, more.to)}</button>}
      </div>
    ) : undefined;
    const modelOn = MODEL_OFFERED && p.a.document.opened !== "failed" && (modelState.s !== "ready" ? modelPassages(p.a).length > 0 : true);
    const deeper = [
      ocrOn && <Engine key="ocr" engine={OCR_ENGINE} title={S.engineOcrName} what={S.engineOcrWhat} action={S.engineLoadOcr} state={ocrState} onLoad={() => void loadOcr()} view={view} busy={ocrBusy} />,
      modelOn && <Engine key="model" engine={MODEL_ENGINE} title={S.engineModelName} badge={S.engineExperimental} what={S.engineModelWhat} extra={S.engineModelExtra} disclaimer={S.engineModelDisclaimer} action={S.engineLoadModel} state={modelState} onLoad={() => void loadModel()} view={view}
        ready={<p className="xr-disclaimer" style={{ margin: 0, fontSize: 14.5 }}>{S.modelLoaded}{modelPassageCount(p.a) > MODEL_MAX_PASSAGES ? ` ${S.modelCapped(MODEL_MAX_PASSAGES)}` : ""}</p>}
        busy={p.scoring ? <div role="status" style={{ display: "flex", alignItems: "center", gap: 10 }}><span className="xr-spinner" aria-hidden="true" /><span>{S.modelScoring(p.scoring)}</span></div> : undefined} />,
    ];
    const gap = v.nothingFound && ocrOn && ocrState.s === "not-loaded" ? (
      <>
        <p style={{ margin: 0, color: "var(--xr-muted)" }}>{S.nothingGap}</p>
        <div><button type="button" className="xr-btn xr-btn-lime" onClick={() => void loadOcr()}>{S.engineLoadOcr}</button></div>
      </>
    ) : undefined;
    return (
      <>
        <FileBar a={p.a} view={view} onAgain={again} fetchedFrom={fetched} />
        <Headline ref={verdictRef} a={p.a} headline={v.headline} notice={p.notice} nothing={v.nothingFound && p.a.document.opened !== "failed"} checks={p.a.checks} gap={gap} />
        <Blocked view={view} />
        {p.a.document.opened !== "failed" && (showsComparison(p.a.findings) ? (
          <section aria-label="Compare the two views" style={{ background: "var(--xr-card)", borderRadius: 28, padding: "clamp(18px, 3vw, 40px)" }}>
            <Viewer key={`${p.t}:${p.a.document.sha256}`} a={p.a} human={p.human} />
          </section>
        ) : p.a.document.parts.some((part) => part.text.trim()) && (
          // Nothing the AI reads that a person does not see: both sides would be the same, so say so instead of comparing.
          <SameView partial={v.headline === S.headlineNothingPartial} more={p.a.findings.length > 0}>
            {p.a.findings.length > 0 && <Viewer key={`${p.t}:${p.a.document.sha256}`} a={p.a} human={p.human} page={false} />}
          </SameView>
        ))}
        {p.source && client.current && <CleanCopy key={p.a.document.sha256 + p.a.document.name} a={p.a} source={p.source} client={client.current} />}
        {p.a.checks.length > 0 && <Checked a={p.a} deeper={deeper} />}
        <NetSection view={view} offline={offline} />
        <Cta />
      </>
    );
  }

  const state = phase.s === "working" ? <Working name={fileName.current?.name} kind={fileName.current?.kind} label={phase.label} progress={phase.prog} onStop={() => { stopFlag.current = true; }} />
    : phase.s === "refused" ? <Refused message={phase.message} onChoose={() => { setPhase({ s: "idle" }); input.current?.choose(); }} onPaste={() => { setPhase({ s: "idle" }); input.current?.paste(); }} />
    : phase.s === "warn" ? <PhoneWarn text={S.phoneWarning(phase.file.size)} onContinue={() => void onFiles([phase.file], true)} onCancel={() => setPhase({ s: "idle" })} />
    : phase.s === "locked" ? <Password wrong={phase.wrong} value={password} onChange={setPassword}
      onSubmit={() => { if (gate.current) void runPdf(gate.current.start(), phase.name, phase.bytes, phase.sha, password); setPassword(""); }} />
    : null;
  const check = (id: ExampleId) => void checkBytes(EXAMPLES[id].file, exampleBytes(id));
  return (
    <div style={{ background: "var(--xr-card)", borderRadius: 28, padding: "clamp(18px, 3vw, 40px)", display: "flex", flexDirection: "column", gap: "clamp(20px, 3vw, 32px)" }}>
      {hero}
      <div style={{ display: "flex", flexWrap: "wrap-reverse", gap: "24px clamp(24px, 4vw, 56px)", alignItems: "flex-end" }}>
        <div style={{ flex: "1 1 400px", minWidth: 0, display: "flex", flexDirection: "column", gap: 18 }}>
          {state}
          <div hidden={!!state}><InputCard ref={input} onFiles={(f) => void onFiles(f)} onText={onText} onGithub={(u) => void onGithub(u)} disabled={busy} dragging={dragging} /></div>
          <NetAside sourceUrl={SOURCE_URL} />
          <Examples onCheck={busy ? undefined : check} shown={preview ? "resume" : undefined} />
        </div>
        <PreviewColumn preview={preview} />
      </div>
    </div>
  );
}

/** XRayEmpty's right column: the made-up résumé in the viewer, without the list and the tray. */
export function PreviewColumn({ preview }: { preview: { a: Analysis; human: Human } | null }) {
  return (
    <div style={{ flex: "1 1 460px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
      <div><div className="xr-eyebrow">{S.previewEyebrow}</div><div style={{ fontSize: 18, fontWeight: 600 }}>{S.previewTitle}</div></div>
      {preview ? <Viewer a={preview.a} human={preview.human} rail={false} bar={false} />
        : <div style={{ minHeight: 420, borderRadius: 20, background: "var(--xr-canvas)", display: "grid", placeItems: "center", padding: 20, color: "var(--xr-muted)", textAlign: "center" }}><p style={{ margin: 0 }}>{S.previewLoading}</p></div>}
    </div>
  );
}

/** In place of the slider when a person and an AI read the same text. Anything else found (scripts, metadata) is listed under it. */
function SameView({ partial, more, children }: { partial: boolean; more: boolean; children?: ReactNode }) {
  return (
    <section aria-labelledby="xr-same" style={{ background: "var(--xr-card)", borderRadius: 28, padding: "clamp(18px, 3vw, 40px)", display: "flex", flexDirection: "column", gap: 24 }}>
      <div style={{ display: "flex", gap: 18, alignItems: "flex-start" }}>
        <svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true" style={{ flex: "none" }}>
          <circle cx="24" cy="24" r="23" fill="var(--xr-soft)" />
          <path d="M9 24s5.5-8.5 15-8.5S39 24 39 24s-5.5 8.5-15 8.5S9 24 9 24z" fill="none" stroke="var(--xr-ink)" strokeWidth="2" strokeLinejoin="round" />
          <path d="M18.5 24.5l3.8 3.8 7.2-7.6" fill="none" stroke="var(--xr-ink)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
          <h2 id="xr-same" style={{ margin: 0, fontSize: "clamp(22px, 2.6vw, 30px)", fontWeight: 600, letterSpacing: "-0.02em", lineHeight: 1.15 }}>{S.sameTitle}</h2>
          <p style={{ margin: 0, fontSize: 16, color: "var(--xr-muted)", maxWidth: 680 }}>{S.sameBody}</p>
          {partial && <p style={{ margin: 0, fontSize: 16, color: "var(--xr-muted)" }}>{S.samePartial}</p>}
          {more && <p style={{ margin: 0, fontSize: 16, color: "var(--xr-muted)" }}>{S.sameMore}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}
