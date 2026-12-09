/* The page's side of a PDF check (research R6, D-715): pdf.js parses in its own worker, this renders each page at 2× to
   one reused canvas, hands the text items, their pixel boxes and the pixels to the analysis worker, and keeps a picture
   of each page for the human view. One page at a time; stoppable between pages. Engine files come only from our origin. */
import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { LIMITS } from "../core/limits";
import type { Analysis } from "../core/types";
import { extractPage, extractStructure } from "../formats/pdf";
import type { AnalyseClient } from "../workers/client";

export const PDFJS_VERSION = pdfjs.version;
export const ENGINE_BASE = `/tools/x-ray/engines/pdfjs/${pdfjs.version}/`;
let port: Worker | null = null;

/** Start pdf.js's worker early (D-722), so nothing is fetched once a file is opened. */
export function startPdfWorker(onNet: (source: string, entries: unknown[]) => void) {
  if (port) return;
  port = new Worker(new URL("../workers/pdf.worker.ts", import.meta.url), { type: "module", name: "pdf" });
  port.addEventListener("message", (e: MessageEvent) => { if (e.data?.type === "net") onNet(e.data.source, e.data.entries); });
  pdfjs.GlobalWorkerOptions.workerPort = port;
}

export class PdfLocked extends Error { constructor(public wrong: boolean) { super(wrong ? "wrong password" : "password needed"); } }

export async function openPdf(bytes: Uint8Array, password?: string): Promise<PDFDocumentProxy> {
  const abs = (p: string) => new URL(ENGINE_BASE + p, location.origin).href;
  try {
    return await pdfjs.getDocument({
      data: bytes.slice(), password, useWorkerFetch: true, cMapPacked: true,
      cMapUrl: abs("cmaps/"), standardFontDataUrl: abs("standard_fonts/"), wasmUrl: abs("wasm/"), iccUrl: abs("iccs/"),
      enableXfa: false, isEvalSupported: false,
    } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  } catch (e) {
    const err = e as { name?: string; code?: number };
    if (err?.name === "PasswordException") throw new PdfLocked(err.code === 2);
    throw e;
  }
}

/** A page as drawn at 2x: the picture for the human view, kept as a Blob too, so text recognition can read it later
    (the page's policy forbids fetching even a blob: address). */
export interface PageImage { page: number; url: string; blob: Blob; width: number; height: number; view: [number, number, number, number] }

export async function checkPdf(opts: {
  pdf: PDFDocumentProxy; client: AnalyseClient; name: string; bytes: number; sha256: string;
  onProgress: (page: number, total: number) => void; onImage: (img: PageImage) => void; stopped: () => boolean;
  /** The worker job this check feeds (so a newer check can stop it), and whether a newer check has replaced this one. */
  onJob?: (job: number) => void; cancelled?: () => boolean;
}): Promise<Analysis> {
  const { pdf, client } = opts;
  const total = pdf.numPages;
  const limit = Math.min(total, LIMITS.pdfPages);
  const job = client.newJob();
  const done = client.expect(job);
  done.catch(() => { /* stopped by a newer check: awaited below, never left unhandled */ });
  opts.onJob?.(job);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  let checked = 0, stoppedAt: number | undefined;
  const failedPages: number[] = [];
  for (let n = 1; n <= limit; n++) {
    if (opts.stopped()) { stoppedAt = n; break; }
    opts.onProgress(n, limit);
    try {
      const page = await pdf.getPage(n);
      const data = await extractPage(page, pdfjs.OPS as unknown as Record<string, number>);
      const viewport = page.getViewport({ scale: 2 });
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      let image: { data: Uint8ClampedArray; width: number; height: number } | undefined;
      try {
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        const id = ctx.getImageData(0, 0, canvas.width, canvas.height);
        image = { data: id.data, width: id.width, height: id.height };
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
        if (blob) opts.onImage({ page: n, url: URL.createObjectURL(blob), blob, width: canvas.width, height: canvas.height, view: data.view });
      } catch { /* the page could not be drawn: structure checks still run, the pixel check is marked as failed for it */ }
      // One box per item; an item drawn in more than one state was split by extractPage, so each piece is measured alone (T077).
      const boxes = data.items.map((it) => {
        const [x0, y0] = viewport.convertToViewportPoint(it.rect[0], it.rect[1]);
        const [x1, y1] = viewport.convertToViewportPoint(it.rect[2], it.rect[3]);
        return { itemId: it.id, rect: [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)] as [number, number, number, number] };
      });
      client.send({ type: "pdf-page", job, data, boxes, image }, image ? [image.data.buffer] : []);
      page.cleanup();
      checked = n;
    } catch { failedPages.push(n); }
  }
  if (opts.cancelled?.()) throw new Error("stopped");
  const structure = await extractStructure(pdf, Array.from({ length: checked }, (_, i) => i + 1));
  client.send({ type: "pdf-done", job, name: opts.name, bytes: opts.bytes, sha256: opts.sha256, pages: total, checked, structure, stoppedAt, failedPages });
  const r = await done;
  if (r.type !== "result") throw new Error("unexpected answer");
  return r.analysis;
}

/** The pictures of a PDF's clean copy (D-702): every page drawn at `dpi` on a white page, PNG when it has few colours,
    JPEG otherwise. The file is opened again from its bytes, so the check's state is not needed. At most LIMITS.pdfPages
    pages, like the check; the copy's notice and removal list name the pages left out (T083, `clean/pdf-removed.ts`). */
export async function pagesForCopy(bytes: Uint8Array, password: string | undefined, dpi: number, onPage: (page: number, total: number) => void) {
  const { fewColours } = await import("../clean/pdf-rebuild");
  const pdf = await openPdf(bytes, password);
  const out: { widthPt: number; heightPt: number; bytes: Uint8Array; format: "jpeg" | "png" }[] = [];
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  try {
    const total = Math.min(pdf.numPages, LIMITS.pdfPages);
    for (let n = 1; n <= total; n++) {
      onPage(n, total);
      const page = await pdf.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: dpi / 72 });
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport, annotationMode: pdfjs.AnnotationMode.ENABLE }).promise;
      const format = fewColours(ctx.getImageData(0, 0, canvas.width, canvas.height).data) ? "png" : "jpeg";
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, format === "png" ? "image/png" : "image/jpeg", 0.85));
      if (!blob) throw new Error("page could not be drawn");
      out.push({ widthPt: size.width, heightPt: size.height, bytes: new Uint8Array(await blob.arrayBuffer()), format });
      page.cleanup();
    }
  } finally { canvas.width = canvas.height = 0; void pdf.loadingTask.destroy(); }
  return out;
}
