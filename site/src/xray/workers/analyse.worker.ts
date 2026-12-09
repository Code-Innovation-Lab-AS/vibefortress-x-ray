/* The analysis worker: parsing and checks run here so the page never freezes (FR-032). It never fetches anything:
   files arrive as buffers, results leave as messages to the page that started it. */
import "./net-relay";
import { inkContrast } from "../checks/contrast";
import { FindingSet } from "../core/findings";
import { S } from "../core/strings";
import type { Analysis, CheckRun, Part } from "../core/types";
import { analyseDocx } from "../formats/docx";
import { pageFindings, structureFindings } from "../formats/pdf";
import { analyseText } from "../formats/text";
import { analyseMarkup } from "../formats/markup";
import { analyseImage } from "../formats/image";
import { analysePptx } from "../formats/pptx";
import { analyseXlsx } from "../formats/xlsx";
import { cleanDocx, cleanPptx, cleanXlsx } from "../clean/ooxml-clean";
import { cleanText } from "../clean/text-clean";
import type { FromWorker, ToWorker } from "./protocol";

const post = (m: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
const pdfJobs = new Map<number, { set: FindingSet; parts: Part[]; visible: string[]; pixelFailures: number[] }>();
let current = 0;

function ranges(pages: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    out.push(i === j ? `${pages[i]}` : `${pages[i]} to ${pages[j]}`);
    i = j;
  }
  return out.join(", ");
}

async function handle(m: ToWorker) {
  // Clean copies are asked for after a check, so they never wait behind a newer job and never cancel one.
  if (m.type === "clean-docx" || m.type === "clean-office" || m.type === "clean-text") {
    try {
      if (m.type === "clean-docx" || m.type === "clean-office") {
        const input = new Uint8Array(m.bytes);
        const r = m.type === "clean-docx" ? await cleanDocx(input, m.name) : m.kind === "pptx" ? await cleanPptx(input, m.name) : await cleanXlsx(input, m.name);
        const buf = r.bytes.buffer.slice(r.bytes.byteOffset, r.bytes.byteOffset + r.bytes.byteLength) as ArrayBuffer;
        post({ type: "cleaned", job: m.job, bytes: buf, fileName: r.fileName, removed: r.removed }, [buf]);
      } else {
        const r = cleanText(m.text, m.replaceLookalikes, m.cuts ?? []);
        post({ type: "cleaned", job: m.job, text: r.text, removed: r.removed });
      }
    } catch (e) { post({ type: "failed", job: m.job, message: e instanceof Error ? e.message : String(e) }); }
    return;
  }
  if (m.type === "stop") { pdfJobs.delete(m.job); current = Math.max(current, m.job + 1); return; }
  if (m.job < current) return;
  current = m.job;
  try {
    if (m.type === "text") post({ type: "result", job: m.job, analysis: analyseText(m.name, m.text, m.bytes, m.sha256) });
    else if (m.type === "markup") post({ type: "result", job: m.job, analysis: analyseMarkup(m.name, m.text, m.bytes, m.sha256, m.kind) });
    else if (m.type === "docx") {
      const { analysis, visibleText } = await analyseDocx(new Uint8Array(m.bytes), m.name, m.sha256);
      analysis.visibleText = visibleText;
      post({ type: "result", job: m.job, analysis });
    } else if (m.type === "office") {
      const bytes = new Uint8Array(m.bytes);
      post({ type: "result", job: m.job, analysis: m.kind === "pptx" ? await analysePptx(bytes, m.name, m.sha256) : await analyseXlsx(bytes, m.name, m.sha256) });
    } else if (m.type === "image") {
      post({ type: "result", job: m.job, analysis: await analyseImage(new Uint8Array(m.bytes), m.name, m.sha256, m.ocr) });
    } else if (m.type === "pdf-page") {
      let st = pdfJobs.get(m.job);
      if (!st) { st = { set: new FindingSet(), parts: [], visible: [], pixelFailures: [] }; pdfJobs.set(m.job, st); }
      let pixels: Map<string, number> | null = null;
      if (m.image) {
        pixels = new Map();
        for (const b of m.boxes) pixels.set(b.itemId, inkContrast(m.image.data, m.image.width, m.image.height, b.rect).ratio);
      } else st.pixelFailures.push(m.data.page);
      const { partText, visibleText } = pageFindings(st.set, m.data, pixels);
      st.parts.push({ id: `page${m.data.page}`, label: S.partLabelPage(m.data.page), visibleToPerson: true, text: partText });
      st.visible.push(visibleText);
      post({ type: "page-done", job: m.job, page: m.data.page });
    } else if (m.type === "pdf-done") {
      const st = pdfJobs.get(m.job) ?? { set: new FindingSet(), parts: [], visible: [], pixelFailures: [] };
      pdfJobs.delete(m.job);
      const { metaText } = structureFindings(st.set, m.structure);
      const parts = [...st.parts];
      if (metaText) parts.push({ id: "meta", label: "Document properties", visibleToPerson: false, text: metaText });
      const notes: string[] = [];
      if (m.checked < m.pages && m.stoppedAt === undefined) notes.push(S.notePageLimit(m.checked + 1, m.pages));
      if (m.stoppedAt !== undefined) notes.push(S.noteStopped(m.stoppedAt));
      if (m.failedPages.length) notes.push(S.notePagesFailed(ranges(m.failedPages)));
      const pixelNote = st.pixelFailures.length ? S.notePagesFailed(ranges(st.pixelFailures)) : "";
      const checks: CheckRun[] = [
        { check: "pdf-visibility", status: notes.length || pixelNote ? "failed-partly" : "ran", ...(notes.length || pixelNote ? { note: [...notes, pixelNote].filter(Boolean).join(" ") } : {}) },
        { check: "pdf-structure", status: notes.length ? "failed-partly" : "ran", ...(notes.length ? { note: notes.join(" ") } : {}) },
        { check: "unicode", status: "ran" },
        { check: "instructions-rules", status: "ran" },
        { check: "active-content", status: "ran" },
        { check: "metadata", status: "ran" },
        { check: "render-compare", status: "skipped", note: S.noteRenderCompare },
        { check: "image-text", status: "skipped", note: S.noteImageText },
        { check: "office-hidden", status: "not-applicable" },
      ];
      const opened = m.checked === 0 ? "failed" : notes.length ? "partial" : "full";
      const analysis: Analysis = {
        document: { name: m.name, kind: "pdf", bytes: m.bytes, sha256: m.sha256, parts, opened, locked: false, pages: m.pages },
        findings: st.set.findings, spans: st.set.spans, checks, visibleText: st.visible.join("\n"),
      };
      post({ type: "result", job: m.job, analysis });
    }
  } catch (e) {
    if (m.type === "pdf-page") { pdfJobs.get(m.job)?.pixelFailures.push(m.data.page); post({ type: "page-done", job: m.job, page: m.data.page }); return; }
    post({ type: "failed", job: m.job, message: e instanceof Error ? e.message : String(e) });
  }
}

let queue = Promise.resolve();
self.onmessage = (e: MessageEvent<ToWorker>) => { queue = queue.then(() => handle(e.data)); };
