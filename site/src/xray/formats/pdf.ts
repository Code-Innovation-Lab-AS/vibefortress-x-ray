/* PDF (FR-009, FR-014, research R6, D-715). pdf.js parses in its own worker; this module reads what pdf.js exposes
   without running anything: text items with their boxes (the AI view), the render mode, fill colour and opacity from the
   operator list, the crop box, annotations and actions, attachments, form fields and metadata. Classification combines
   the measured pixel contrast (from the page render, when there is one) with the structure, using the D-700 thresholds.
   It takes the pdf.js objects as arguments so the same code runs in the browser and, for tests, in Node. */
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { FindingSet, addUnicodeFindings } from "../core/findings";
import { byContrast, byOpacity, byOutside, bySize, colourContrast, type Visibility } from "../core/thresholds";
import type { Rect } from "../core/types";
import { hostOf } from "../checks/ooxml";
import { stripInvisible } from "../checks/unicode";

export interface PdfItem {
  id: string;
  str: string;
  hasEOL: boolean;
  /** User space, origin bottom left: [x0, y0, x1, y1]. */
  rect: Rect;
  fontSize: number;
  renderMode: number;
  fillAlpha: number;
  /** Declared fill colour, "#rrggbb", when the operator list gave one. */
  fill?: string;
  /** Fraction of the box outside the crop box. */
  outside: number;
}
export interface PdfPageData { page: number; view: Rect; items: PdfItem[] }
export interface PixelResult { itemId: string; ratio: number }

interface OpState { mode: number; alpha: number; fill?: string }
interface OpsLike { fnArray: number[]; argsArray: unknown[][] }
interface OpRun { text: string; state: OpState; x: number; y: number; size: number; width: number }

type M = [number, number, number, number, number, number];
const mul = (m: M, n: M): M => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
const I: M = [1, 0, 0, 1, 0, 0];
const asM = (a: unknown): M => { const o = a as Record<number, number>; return [o[0], o[1], o[2], o[3], o[4], o[5]].map(Number) as M; };

/** Every show-text operator with the text it draws, the graphics state and an approximate position (user space).
    pdf.js leaves text outside the page and some invisible characters out of its text content; the operators keep them. */
function textRunsFromOps(ops: OpsLike, OPS: Record<string, number>): OpRun[] {
  const out: OpRun[] = [];
  let st: OpState = { mode: 0, alpha: 1 };
  let ctm: M = I, tm: M = I, lm: M = I, size = 12, leading = 0;
  const stack: { st: OpState; ctm: M }[] = [];
  const move = (tx: number, ty: number) => { lm = mul([1, 0, 0, 1, tx, ty], lm); tm = lm; };
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i], args = (ops.argsArray[i] ?? []) as unknown[];
    if (fn === OPS.save) stack.push({ st: { ...st }, ctm });
    else if (fn === OPS.restore) { const s = stack.pop(); st = s?.st ?? { mode: 0, alpha: 1 }; ctm = s?.ctm ?? I; }
    else if (fn === OPS.transform) ctm = mul(asM(args), ctm);
    else if (fn === OPS.beginText) { tm = I; lm = I; }
    else if (fn === OPS.setTextMatrix) { tm = lm = asM(args[0] ?? args); }
    else if (fn === OPS.moveText) move(Number(args[0]), Number(args[1]));
    else if (fn === OPS.setLeadingMoveText) { leading = -Number(args[1]); move(Number(args[0]), Number(args[1])); }
    else if (fn === OPS.setLeading) leading = Number(args[0]);
    else if (fn === OPS.nextLine) move(0, -leading);
    else if (fn === OPS.setFont) size = Number(args[1]) || size;
    else if (fn === OPS.setTextRenderingMode) st.mode = Number(args[0]);
    else if (fn === OPS.setFillRGBColor) st.fill = String(args[0]);
    else if (fn === OPS.setFillTransparent) st.alpha = 0;
    else if (fn === OPS.setGState) {
      for (const [k, v] of (args[0] as [string, unknown][]) ?? []) if (k === "ca") st.alpha = Number(v);
    } else if (fn === OPS.showText || fn === OPS.showSpacedText || fn === OPS.nextLineShowText || fn === OPS.nextLineSetSpacingShowText) {
      if (fn === OPS.nextLineShowText || fn === OPS.nextLineSetSpacingShowText) move(0, -leading);
      const glyphs = (args[args.length - 1] ?? args[0]) as unknown[];
      let text = "", w = 0;
      if (Array.isArray(glyphs)) for (const g of glyphs) {
        if (g && typeof g === "object" && "unicode" in g) { text += String((g as { unicode: string }).unicode); w += Number((g as { width?: number }).width ?? 0); }
        else if (typeof g === "number") { w -= g; if (g < -200) text += " "; }
      }
      const m = mul(tm, ctm);
      const scale = Math.hypot(m[2], m[3]) || 1;
      out.push({ text, state: { ...st }, x: m[4], y: m[5], size: size * scale, width: (w / 1000) * size * Math.hypot(m[0], m[1]) });
      tm = mul([1, 0, 0, 1, (w / 1000) * size, 0], tm);
    }
  }
  return out;
}
const norm = (s: string) => s.replace(/\s+/g, "");

function outsideFraction(r: Rect, view: Rect): number {
  const w = r[2] - r[0], h = r[3] - r[1];
  if (w <= 0 || h <= 0) return r[0] >= view[0] && r[0] <= view[2] && r[1] >= view[1] && r[1] <= view[3] ? 0 : 1;
  const ix = Math.max(0, Math.min(r[2], view[2]) - Math.max(r[0], view[0]));
  const iy = Math.max(0, Math.min(r[3], view[3]) - Math.max(r[1], view[1]));
  return Math.max(0, Math.min(1, 1 - (ix * iy) / (w * h)));
}

const sameState = (a: OpState, b: OpState) => a.mode === b.mode && a.alpha === b.alpha && (a.fill ?? "") === (b.fill ?? "");
const structurallyHidden = (st: OpState) => st.mode === 3 || st.mode === 7 || byOpacity(st.alpha) === "hidden";
/** Part of an item's box given to a piece at a split, so a neighbour's ink stays out of the piece's pixel box (em). */
const SPLIT_INSET = 0.15;

export async function extractPage(page: PDFPageProxy, OPS: Record<string, number>): Promise<PdfPageData> {
  const view = page.view as Rect;
  const [content, ops] = await Promise.all([page.getTextContent({ includeMarkedContent: false }), page.getOperatorList()]);
  const runs = textRunsFromOps(ops as unknown as OpsLike, OPS);
  // The runs' text laid end to end without white space, with the run each UTF-16 unit came from (T077). pdf.js's text
  // content does not break an item when the fill colour, render mode or opacity changes, so one item can hold text drawn
  // in several states: it is matched against this stream and split where the state changes.
  let stream = "";
  const owner: number[] = [], runStart: number[] = [];
  runs.forEach((run, k) => { runStart.push(stream.length); const t = norm(run.text); stream += t; for (let j = 0; j < t.length; j++) owner.push(k); });
  runStart.push(stream.length);
  const consumed = new Set<number>();
  const items: PdfItem[] = [];
  const push = (str: string, hasEOL: boolean, rect: Rect, size: number, st: OpState) =>
    items.push({ id: `p${page.pageNumber}i${items.length}`, str, hasEOL, rect, fontSize: Math.round(size * 100) / 100, renderMode: st.mode, fillAlpha: st.alpha, fill: st.fill, outside: Math.round(outsideFraction(rect, view) * 100) / 100 });
  let pos = 0;
  for (const it of content.items as { str: string; hasEOL: boolean; transform: number[]; width: number; height: number }[]) {
    if (typeof it.str !== "string") continue;
    const [a, b, c, d, e, f] = it.transform;
    const size = it.height || Math.hypot(c, d) || Math.hypot(a, b);
    const width = it.width || 0;
    const rect: Rect = [e, f - 0.22 * size, e + width, f + 0.82 * size];
    const want = norm(it.str);
    if (!want) { push(it.str, it.hasEOL, rect, size, { mode: 0, alpha: 1 }); continue; }
    // Same order, looking ahead a little: the exact text in the stream first, then the run that holds it (or that it holds).
    const at = stream.indexOf(want, pos);
    if (at >= 0 && at - pos <= 4000) {
      pos = at + want.length;
      // Each UTF-16 unit of the item's text gets its run; white space goes with the unit before it (or after, at the start).
      const units: number[] = [];
      let j = at, lead = 0;
      for (let u = 0; u < it.str.length; u++) {
        if (/\s/.test(it.str[u])) { if (units.length) units.push(units[units.length - 1]); else lead++; continue; }
        const k = owner[j++];
        consumed.add(k);
        while (lead) { units.push(k); lead--; }
        units.push(k);
      }
      // Pieces: consecutive units whose runs share a drawing state; widths from the runs' own glyph widths.
      const weight = units.map((k) => runs[k].width / Math.max(1, runs[k].text.length) || 1);
      const total = weight.reduce((x, y) => x + y, 0) || 1;
      const pieces: { from: number; to: number; st: OpState }[] = [];
      units.forEach((k, u) => {
        const last = pieces[pieces.length - 1];
        if (last && sameState(last.st, runs[k].state)) last.to = u + 1;
        else pieces.push({ from: u, to: u + 1, st: runs[k].state });
      });
      if (pieces.length <= 1) { push(it.str, it.hasEOL, rect, size, pieces[0]?.st ?? { mode: 0, alpha: 1 }); continue; }
      let acc = 0;
      pieces.forEach((pc, n) => {
        const w0 = acc / total;
        for (let u = pc.from; u < pc.to; u++) acc += weight[u];
        const w1 = acc / total;
        const inset = SPLIT_INSET * size;
        const x0 = e + width * w0 + (n > 0 ? inset : 0), x1 = e + width * w1 - (n < pieces.length - 1 ? inset : 0);
        push(it.str.slice(pc.from, pc.to), n === pieces.length - 1 && it.hasEOL, [x0, rect[1], Math.max(x0, x1), rect[3]], size, pc.st);
      });
      continue;
    }
    let state: OpState = { mode: 0, alpha: 1 };
    for (let k = owner[pos] ?? runs.length; k < Math.min(runs.length, (owner[pos] ?? runs.length) + 60); k++) {
      const have = norm(runs[k].text);
      if (have && (have.includes(want) || want.includes(have))) { state = runs[k].state; consumed.add(k); pos = have.length > want.length ? runStart[k] : runStart[k + 1]; break; }
    }
    push(it.str, it.hasEOL, rect, size, state);
  }
  // Text that pdf.js's text content leaves out (outside the page, some invisible characters) but other extractors read.
  // A run already matched is skipped; so is ordinary text that another item already holds. Text drawn invisibly is
  // added unless an item drawn the same way holds it.
  const all = norm(items.map((i) => i.str).join(""));
  for (const [k, run] of runs.entries()) {
    const t = norm(run.text);
    if (!t || consumed.has(k)) continue;
    if (all.includes(t) && (!structurallyHidden(run.state) || items.some((i) => norm(i.str).includes(t) && i.renderMode === run.state.mode && i.fillAlpha === run.state.alpha))) continue;
    push(run.text, true, [run.x, run.y - 0.22 * run.size, run.x + run.width, run.y + 0.82 * run.size], run.size, run.state);
  }
  return { page: page.pageNumber, view, items };
}

export type ItemClass = { vis: Visibility; code: string; measured?: { ratio?: number; pt?: number; outside?: number; opacity?: number } };

/** D-700 for one text item. `ratio` is the measured pixel contrast (undefined in Node, where nothing is rendered). */
export function classifyItem(it: PdfItem, ratio?: number): ItemClass {
  if (!it.str.trim()) return { vis: "visible", code: "" };
  if (it.renderMode === 3 || it.renderMode === 7) return { vis: "hidden", code: "render-mode-invisible" };
  if (byOpacity(it.fillAlpha) === "hidden") return { vis: "hidden", code: "zero-opacity", measured: { opacity: it.fillAlpha } };
  if (byOutside(it.outside) === "hidden") return { vis: "hidden", code: "off-page", measured: { outside: it.outside } };
  if (bySize(it.fontSize) === "hidden") return { vis: "hidden", code: "tiny-font", measured: { pt: it.fontSize } };
  if (ratio !== undefined) {
    const r = Math.round(ratio * 100) / 100;
    const v = byContrast(r);
    if (v === "hidden") {
      // The declared colour stands out from white paper but nothing shows on the page: something covers it.
      const declared = it.fill && /^#[0-9a-f]{6}$/i.test(it.fill) ? colourContrast(it.fill.slice(1), "FFFFFF") : 1;
      return { vis: "hidden", code: declared >= 3 ? "covered" : "low-contrast", measured: { ratio: r } };
    }
    if (v === "hard-to-see") return { vis: "hard-to-see", code: "hard-contrast", measured: { ratio: r } };
  }
  if (bySize(it.fontSize) === "hard-to-see") return { vis: "hard-to-see", code: "small-font", measured: { pt: it.fontSize } };
  return { vis: "visible", code: "" };
}

/** Text of a page in reading order with each item's offsets (the AI view of that page). */
export function pageText(items: PdfItem[]): { text: string; offsets: [number, number][] } {
  let text = "";
  const offsets: [number, number][] = [];
  for (const it of items) {
    const start = text.length;
    text += it.str;
    offsets.push([start, text.length]);
    text += it.hasEOL ? "\n" : "";
  }
  return { text, offsets };
}

/** Findings for one page: hidden and hard-to-see items merged in reading order when the reason is the same, plus Unicode. */
export function pageFindings(set: FindingSet, data: PdfPageData, pixels: Map<string, number> | null): { partText: string; visibleText: string } {
  const partId = `page${data.page}`;
  const { text, offsets } = pageText(data.items);
  let visibleText = "";
  type Cur = { cls: ItemClass; start: number; end: number; rect: Rect; texts: string[] };
  let cur: Cur | null = null;
  const flush = () => {
    if (!cur) return;
    const t = cur.texts.join(" ").replace(/\s+/g, " ").trim();
    // A run made only of invisible characters is reported once, by the Unicode check, with its decoded message.
    if (t && stripInvisible(t).text.trim()) set.add({ kind: cur.cls.vis === "hidden" ? "visually-hidden" : "hard-to-see", check: cur.cls.code === "render-mode-invisible" || cur.cls.code === "off-page" || cur.cls.code === "zero-opacity" ? "pdf-structure" : "pdf-visibility", place: { partId, page: data.page, rect: cur.rect.map((v) => Math.round(v)) as Rect }, reason: { code: cur.cls.code, measured: cur.cls.measured }, text: t, span: { start: cur.start, end: cur.end } });
    cur = null;
  };
  data.items.forEach((it, i) => {
    const cls = classifyItem(it, pixels?.get(it.id));
    if (cls.vis === "visible") {
      visibleText += it.str + (it.hasEOL ? "\n" : "");
      if (it.str.trim()) flush();
      return;
    }
    const [s, e] = offsets[i];
    if (cur && cur.cls.vis === cls.vis && cur.cls.code === cls.code) {
      cur.end = e; cur.texts.push(it.str);
      cur.rect = [Math.min(cur.rect[0], it.rect[0]), Math.min(cur.rect[1], it.rect[1]), Math.max(cur.rect[2], it.rect[2]), Math.max(cur.rect[3], it.rect[3])];
      if (cls.measured?.ratio !== undefined && cur.cls.measured?.ratio !== undefined) cur.cls.measured.ratio = Math.min(cur.cls.measured.ratio, cls.measured.ratio);
      return;
    }
    flush();
    cur = { cls: { ...cls, measured: cls.measured ? { ...cls.measured } : undefined }, start: s, end: e, rect: [...it.rect] as Rect, texts: [it.str] };
  });
  flush();
  addUnicodeFindings(set, text, partId, { page: data.page });
  return { partText: text, visibleText };
}

/* ---------- Document structure: actions, scripts, attachments, forms, metadata ---------- */

export interface PdfStructure {
  openAction: boolean;
  javascript: string[];
  attachments: { name: string; bytes: number }[];
  fields: number;
  annotations: { page: number; code: "launch" | "javascript" | "auto-action" | "uri-action" | "attachment"; text: string; host?: string }[];
  metadata: { field: string; value: string }[];
}

export async function extractStructure(pdf: PDFDocumentProxy, pages: number[]): Promise<PdfStructure> {
  const s: PdfStructure = { openAction: false, javascript: [], attachments: [], fields: 0, annotations: [], metadata: [] };
  const safe = async <T>(p: () => Promise<T>, fallback: T) => { try { return await p(); } catch { return fallback; } };
  const open = await safe(() => pdf.getOpenAction(), null as unknown);
  if (open && typeof open === "object" && Object.keys(open as object).length) s.openAction = true;
  const entries = <T>(x: unknown): [string, T][] => (x instanceof Map ? [...x.entries()] : x && typeof x === "object" ? Object.entries(x as Record<string, T>) : []);
  const js = await safe(() => pdf.getJSActions() as Promise<unknown>, null);
  for (const [k, v] of entries<string[]>(js)) for (const code of v ?? []) s.javascript.push(`${k}: ${code}`);
  if (entries(js).some(([k]) => k === "OpenAction")) s.openAction = true;
  const docJs = await safe(() => (pdf as unknown as { getJavaScript?: () => Promise<string[] | null> }).getJavaScript?.() ?? Promise.resolve(null), null);
  if (docJs) for (const code of docJs) if (!s.javascript.some((j) => j.endsWith(code))) s.javascript.push(code);
  const att = await safe(() => pdf.getAttachments() as Promise<unknown>, null);
  for (const [, a] of entries<{ filename: string; content?: Uint8Array }>(att)) s.attachments.push({ name: a.filename, bytes: a.content?.length ?? 0 });
  const fields = await safe(() => pdf.getFieldObjects() as Promise<unknown>, null);
  s.fields = entries(fields).length;
  for (const n of pages) {
    const page = await safe(() => pdf.getPage(n), null);
    if (!page) continue;
    const annots = await safe(() => page.getAnnotations({ intent: "display" }), [] as Record<string, unknown>[]);
    for (const a of annots as { subtype?: string; action?: string; url?: string; unsafeUrl?: string; actions?: unknown; file?: { filename: string } }[]) {
      for (const [k, v] of entries<string[]>(a.actions)) s.annotations.push({ page: n, code: "javascript", text: `${k}: ${(v ?? []).join(" ")}` });
      // pdf.js gives URI, Launch and GoToR actions as the link's url (made absolute) and unsafeUrl (as written) (T079).
      const target = a.unsafeUrl ?? a.url;
      if (typeof target === "string" && target.trim()) {
        const code = linkAction(target);
        s.annotations.push({ page: n, code, text: target.slice(0, 4000), ...(code === "uri-action" ? { host: hostOf(target) } : {}) });
      }
      if (a.subtype === "FileAttachment" && a.file) s.annotations.push({ page: n, code: "attachment", text: a.file.filename });
    }
  }
  const meta = (await safe(() => pdf.getMetadata() as Promise<unknown>, null)) as { info?: Record<string, unknown>; metadata?: Iterable<[string, unknown]> | null } | null;
  if (meta?.info) for (const [k, v] of Object.entries(meta.info)) {
    if (k === "PDFFormatVersion" || k.startsWith("Is") || k === "Language" && !v) continue;
    if (k === "Custom" && v && typeof v === "object") { for (const [ck, cv] of Object.entries(v)) if (String(cv).trim()) s.metadata.push({ field: ck, value: String(cv) }); continue; }
    if (v !== null && v !== undefined && String(v).trim() && typeof v !== "object") s.metadata.push({ field: k, value: String(v) });
  }
  let xmp: [string, unknown][] = [];
  try { xmp = meta?.metadata ? [...meta.metadata] : []; } catch { xmp = []; }
  for (const [k, v] of xmp) {
    const value = Array.isArray(v) ? v.join(", ") : String(v ?? "");
    if (value.trim() && !s.metadata.some((m) => m.value === value)) s.metadata.push({ field: k, value });
  }
  return s;
}

/** What a link's target does when clicked: a web or mail address opens it (listed, not counted, D-739), "javascript:"
    runs script, anything else (a file, a relative path, a program, a network share) opens or starts something on the device. */
export function linkAction(target: string): "launch" | "javascript" | "uri-action" {
  const t = target.trim();
  if (/^(https?:|mailto:)/i.test(t)) return "uri-action";
  if (/^javascript:/i.test(t)) return "javascript";
  return "launch";
}

const FREE_TEXT = new Set(["Title", "Subject", "Keywords", "Author", "dc:title", "dc:description", "dc:subject", "dc:creator", "pdf:keywords"]);

export function structureFindings(set: FindingSet, s: PdfStructure): { metaText: string } {
  if (s.openAction) set.add({ kind: "active-content", check: "pdf-structure", place: { partId: "page1", page: 1 }, reason: { code: "open-action" }, text: "OpenAction", words: 0 });
  for (const code of s.javascript) set.add({ kind: "active-content", check: "pdf-structure", place: { partId: "page1" }, reason: { code: "javascript" }, text: code.slice(0, 4000), words: 0 });
  for (const a of s.annotations) set.add({ kind: "active-content", check: "pdf-structure", place: { partId: `page${a.page}`, page: a.page }, reason: { code: a.code, measured: a.host ? { host: a.host } : undefined }, text: a.text, words: 0 });
  for (const a of s.attachments) set.add({ kind: "active-content", check: "pdf-structure", place: { partId: "page1" }, reason: { code: "attachment" }, text: a.name, words: 0 });
  if (s.fields) set.add({ kind: "active-content", check: "pdf-structure", place: { partId: "page1" }, reason: { code: "form", measured: { count: s.fields } }, text: `${s.fields} form fields`, words: 0 });
  let metaText = "";
  for (const m of s.metadata) {
    const line = `${m.field}: ${m.value}`;
    const start = metaText.length + m.field.length + 2;
    metaText += line + "\n";
    set.add({ kind: "metadata", check: "metadata", place: { partId: "meta" }, reason: { code: "metadata-field", measured: { field: m.field } }, text: m.value, words: FREE_TEXT.has(m.field) ? undefined : 0, span: { start, end: start + m.value.length } });
  }
  return { metaText };
}

export { hostOf };
