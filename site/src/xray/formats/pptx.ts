/* PowerPoint files (US6, T057, research R8). The same approach as Word: the parts are read with JSZip and
   @xmldom/xmldom, every run's declared colour and size is held against the D-700 thresholds and the colour behind it,
   and parts a person rarely looks at are "easy to miss". Found: hidden slides (show="0"), hidden shapes (hidden="1"),
   shapes mostly outside the slide, white or tiny text, speaker notes, comments (legacy and modern), alt text, macros,
   outside links and metadata. The human view is an approximate layout of the visible slides from the shapes'
   positions. The ZIP is opened through the guard on inflated bytes (`zipload.ts`). */
import type JSZip from "jszip";
import { FindingSet, addUnicodeFindings } from "../core/findings";
import type { Analysis, CheckRun, OfficeView, Part, Rect } from "../core/types";
import { attr, classifyRun, descendants, kid, kids, local, parseXml, readRels, type El, type RunClass } from "../checks/ooxml";
import { officeActive, officeMetadata, readPart, relsOf, resolveTarget, themeColours, tinted } from "./office-common";
import { loadZip } from "./zipload";

type Key = { kind: "office-hidden" | "visually-hidden" | "hard-to-see" | "easy-to-miss"; code: string; ratio?: number; pt?: number; outside?: number } | null;
interface Seg { start: number; end: number; key: Key }
interface Ctx { out: string; segs: Seg[] }
interface Xf { ox: number; oy: number; sx: number; sy: number; cx: number; cy: number }   // child space → slide space
const IDENTITY: Xf = { ox: 0, oy: 0, sx: 1, sy: 1, cx: 0, cy: 0 };

const SCHEME: Record<string, string> = { tx1: "dk1", bg1: "lt1", tx2: "dk2", bg2: "lt2" };

/** A DrawingML colour element (srgbClr, schemeClr, sysClr) to RRGGBB, with lumMod/lumOff/tint/shade approximated. */
export function drawingColour(el: El | undefined, theme: Record<string, string>): string | undefined {
  if (!el) return undefined;
  const n = local(el);
  let rgb: string | undefined;
  if (n === "srgbClr") rgb = attr(el, "val") ?? undefined;
  else if (n === "sysClr") rgb = attr(el, "lastClr") ?? undefined;
  else if (n === "schemeClr") { const v = attr(el, "val") ?? ""; rgb = theme[SCHEME[v] ?? v]; }
  else if (n === "prstClr") rgb = attr(el, "val") === "white" ? "FFFFFF" : attr(el, "val") === "black" ? "000000" : undefined;
  if (!rgb || !/^[0-9A-Fa-f]{6}$/.test(rgb)) return undefined;
  rgb = rgb.toUpperCase();
  const num = (name: string) => { const v = attr(kid(el, name), "val"); return v === null ? null : Number(v) / 100000; };
  const lumMod = num("lumMod"), lumOff = num("lumOff"), tint = num("tint"), shade = num("shade");
  if (lumOff) rgb = tinted(rgb, lumOff);
  else if (lumMod !== null && lumMod < 1) rgb = tinted(rgb, lumMod - 1);
  if (tint !== null && tint < 1) rgb = tinted(rgb, 1 - tint);
  if (shade !== null && shade < 1) rgb = tinted(rgb, shade - 1);
  return rgb;
}
/** The colour of a solid fill, or null for a fill that is not one colour (picture, gradient, pattern), undefined for none. */
function fillOf(el: El | undefined, theme: Record<string, string>): string | null | undefined {
  if (!el) return undefined;
  const solid = kid(el, "solidFill");
  if (solid) return drawingColour(kids(solid)[0], theme) ?? null;
  if (kid(el, "blipFill") || kid(el, "gradFill") || kid(el, "pattFill")) return null;
  return undefined;
}
/** A slide's, layout's or master's background: a colour, null when it is a picture or gradient, undefined when not set. */
function backgroundOf(root: El | undefined, theme: Record<string, string>): string | null | undefined {
  const bg = kid(kid(root, "cSld"), "bg");
  if (!bg) return undefined;
  const pr = kid(bg, "bgPr");
  if (pr) return fillOf(pr, theme);
  const ref = kid(bg, "bgRef");
  if (ref) return drawingColour(kids(ref)[0], theme) ?? null;
  return undefined;
}

/** The relationship id of an element (r:id), not its own id attribute. */
const relId = (el: El) => el.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || el.getAttribute("r:id") || "";
const nvOf = (el: El) => kid(el, "nvSpPr") ?? kid(el, "nvPicPr") ?? kid(el, "nvGrpSpPr") ?? kid(el, "nvGraphicFramePr") ?? kid(el, "nvCxnSpPr");
const cNvPr = (el: El) => kid(nvOf(el), "cNvPr");
const phKey = (el: El) => { const ph = kid(kid(nvOf(el), "nvPr"), "ph"); return ph ? { type: attr(ph, "type") ?? "body", idx: attr(ph, "idx") } : null; };
const xfrmOf = (el: El) => kid(kid(el, "spPr") ?? kid(el, "grpSpPr"), "xfrm") ?? kid(el, "xfrm");
function rectOf(x: El | undefined): Rect | null {
  const off = kid(x, "off"), ext = kid(x, "ext");
  if (!off || !ext) return null;
  return [Number(attr(off, "x")) || 0, Number(attr(off, "y")) || 0, Number(attr(ext, "cx")) || 0, Number(attr(ext, "cy")) || 0];
}
const apply = (t: Xf, r: Rect): Rect => [t.ox + (r[0] - t.cx) * t.sx, t.oy + (r[1] - t.cy) * t.sy, r[2] * t.sx, r[3] * t.sy];

/** Positions of the placeholders of a layout or master, by "type|idx" and by type, for shapes that inherit theirs. */
function placeholders(root: El | undefined): Map<string, Rect> {
  const out = new Map<string, Rect>();
  if (!root) return out;
  for (const sp of descendants(root, "sp")) {
    const k = phKey(sp), r = rectOf(xfrmOf(sp));
    if (!k || !r) continue;
    if (k.idx) out.set(`idx:${k.idx}`, r);
    if (!out.has(`type:${k.type}`)) out.set(`type:${k.type}`, r);
  }
  return out;
}

/** Share of a rectangle outside the slide (0 to 1). */
function outsideShare(r: Rect, w: number, h: number): number {
  const [x, y, cw, ch] = r;
  if (cw <= 0 || ch <= 0) return x < 0 || y < 0 || x > w || y > h ? 1 : 0;
  const ix = Math.max(0, Math.min(x + cw, w) - Math.max(x, 0)), iy = Math.max(0, Math.min(y + ch, h) - Math.max(y, 0));
  return 1 - (ix * iy) / (cw * ch);
}

function push(ctx: Ctx, text: string, key: Key) {
  if (!text) return;
  const start = ctx.out.length;
  ctx.out += text;
  ctx.segs.push({ start, end: ctx.out.length, key });
}
const keyOfRun = (c: RunClass | null): Key => (c ? { kind: c.kind, code: c.code, ratio: "ratio" in c ? c.ratio : undefined, pt: "pt" in c ? c.pt : undefined } : null);

interface ShapeOut { rect: Rect; lines: string[]; marked: boolean }
interface SlideEnv { theme: Record<string, string>; bg: string | null; w: number; h: number; ph: Map<string, Rect>[]; shapes: ShapeOut[] }

/** The paragraphs of a text body: runs classified against `behind` (null: unknown background, no colour check). */
function textBody(ctx: Ctx, body: El, env: SlideEnv, behind: string | null, shapeKey: Key, visible: string[] | null): boolean {
  let marked = false;
  for (const p of kids(body, "p")) {
    let line = "";
    for (const r of kids(p)) {
      const n = local(r);
      if (n !== "r" && n !== "fld" && n !== "br") continue;
      if (n === "br") { push(ctx, "\n", null); line += "\n"; continue; }
      const text = kid(r, "t")?.textContent ?? "";
      const rPr = kid(r, "rPr");
      const colour = drawingColour(kids(kid(rPr, "solidFill"))[0], env.theme);
      const sz = attr(rPr, "sz");
      const cls = classifyRun({ color: behind === null ? undefined : colour, sz: sz && /^\d+$/.test(sz) ? Number(sz) / 50 : undefined }, behind ?? "FFFFFF");
      const key = shapeKey ?? keyOfRun(cls);
      if (key && key.kind !== "hard-to-see") marked = true;
      push(ctx, text, key);
      if (!key || key.kind === "hard-to-see") line += text;
    }
    push(ctx, "\n", null);
    visible?.push(line);
  }
  return marked;
}

/** Walk a shape tree (slide, group). Hidden shapes and shapes outside the slide make their whole text one finding. */
function walkTree(ctx: Ctx, tree: El, env: SlideEnv, t: Xf, parentKey: Key) {
  for (const el of kids(tree)) {
    const n = local(el);
    if (n !== "sp" && n !== "grpSp" && n !== "graphicFrame" && n !== "pic" && n !== "cxnSp") continue;
    const nv = cNvPr(el);
    const own = xfrmOf(el);
    let rect = rectOf(own);
    if (!rect) { const k = phKey(el); if (k) for (const m of env.ph) { rect = m.get(`idx:${k.idx}`) ?? m.get(`type:${k.type}`) ?? null; if (rect) break; } }
    const placed = rect ? apply(t, rect) : null;
    let key = parentKey;
    if (!key && attr(nv, "hidden") === "1") key = { kind: "office-hidden", code: "hidden-shape" };
    if (!key && placed) { const out = outsideShare(placed, env.w, env.h); if (out > 0.5) key = { kind: "visually-hidden", code: "off-page", outside: Math.round(out * 100) / 100 }; }
    // Alt text of pictures and shapes.
    for (const a of [attr(nv, "descr"), attr(nv, "title")]) if (a?.trim()) push(ctx, a.trim() + "\n", key ?? { kind: "easy-to-miss", code: "alt-text" });
    if (n === "grpSp") {
      const x = kid(kid(el, "grpSpPr"), "xfrm");
      const off = rectOf(x), chOff = kid(x, "chOff"), chExt = kid(x, "chExt");
      let child = t;
      if (off && chOff && chExt) {
        const cw = Number(attr(chExt, "cx")) || 1, chh = Number(attr(chExt, "cy")) || 1;
        const g = apply(t, off);
        child = { ox: g[0], oy: g[1], sx: g[2] / cw, sy: g[3] / chh, cx: Number(attr(chOff, "x")) || 0, cy: Number(attr(chOff, "y")) || 0 };
      }
      walkTree(ctx, el, env, child, key);
      continue;
    }
    const fill = fillOf(kid(el, "spPr"), env.theme);
    const behind = fill === undefined ? env.bg : fill;
    const visible: string[] = [];
    let marked = false;
    if (n === "sp") { const body = kid(el, "txBody"); if (body) marked = textBody(ctx, body, env, behind, key, key ? null : visible); }
    else if (n === "graphicFrame") {
      for (const tc of descendants(el, "tc")) {
        const body = kid(tc, "txBody");
        const cellFill = fillOf(kid(tc, "tcPr"), env.theme);
        if (body) marked = textBody(ctx, body, env, cellFill === undefined ? behind : cellFill, key, key ? null : visible) || marked;
      }
    }
    // A shape whose text a person cannot see is still drawn, empty, with the outline that marks a finding. Hidden shapes
    // and shapes off the slide are not drawn: a person does not see them.
    if (placed && !key && (marked || visible.some((l) => l.trim()))) env.shapes.push({ rect: placed, lines: visible, marked });
  }
}

function findings(set: FindingSet, ctx: Ctx, partId: string, path: string) {
  let cur: { key: NonNullable<Key>; start: number; end: number } | null = null;
  const flush = () => {
    if (!cur) return;
    const text = ctx.out.slice(cur.start, cur.end).trim();
    const m = cur.key.ratio !== undefined ? { ratio: cur.key.ratio } : cur.key.pt !== undefined ? { pt: cur.key.pt } : cur.key.outside !== undefined ? { outside: cur.key.outside } : undefined;
    if (text) set.add({ kind: cur.key.kind, check: "office-hidden", place: { partId, path }, reason: { code: cur.key.code, measured: m }, text, span: { start: cur.start, end: cur.end } });
    cur = null;
  };
  const same = (a: Key, b: Key) => !!a && !!b && a.kind === b.kind && a.code === b.code;
  for (const s of ctx.segs) {
    if (!s.key) { if (cur && /^\s*$/.test(ctx.out.slice(s.start, s.end))) continue; flush(); continue; }
    if (cur && same(cur.key, s.key) && /^\s*$/.test(ctx.out.slice(cur.end, s.start))) { cur.end = s.end; continue; }
    flush();
    cur = { key: s.key, start: s.start, end: s.end };
  }
  flush();
}

/** What a slide inherits: the theme colours, the colour behind its text (null: a picture or gradient) and the placeholder
    positions of its layout and master. Shared with the clean copy. */
export async function slideSetting(zip: JSZip, path: string, themes = new Map<string, Record<string, string>>()) {
  const slide = parseXml((await readPart(zip, path)) ?? "<x/>").documentElement;
  const rels = readRels(await readPart(zip, relsOf(path)));
  let layoutPath: string | null = null;
  for (const [, r] of rels) if (r.type === "slideLayout" && !r.external) layoutPath = resolveTarget(path, r.target);
  const layout = layoutPath ? parseXml((await readPart(zip, layoutPath)) ?? "<x/>").documentElement : undefined;
  let masterPath: string | null = null;
  if (layoutPath) for (const [, r] of readRels(await readPart(zip, relsOf(layoutPath)))) if (r.type === "slideMaster") masterPath = resolveTarget(layoutPath, r.target);
  const master = masterPath ? parseXml((await readPart(zip, masterPath)) ?? "<x/>").documentElement : undefined;
  let theme = themes.get(masterPath ?? "");
  if (!theme) {
    let themePath: string | null = null;
    if (masterPath) for (const [, r] of readRels(await readPart(zip, relsOf(masterPath)))) if (r.type === "theme") themePath = resolveTarget(masterPath, r.target);
    theme = themeColours(themePath ? await readPart(zip, themePath) : null);
    themes.set(masterPath ?? "", theme);
  }
  const bgSlide = backgroundOf(slide, theme), bgLayout = backgroundOf(layout, theme), bgMaster = backgroundOf(master, theme);
  const bg = bgSlide !== undefined ? bgSlide : bgLayout !== undefined ? bgLayout : bgMaster !== undefined ? bgMaster : theme.lt1;
  return { theme, bg, ph: [placeholders(layout), placeholders(master)] };
}

/** For the clean copy: the shapes of a slide a person cannot see (hidden, or more than half off the slide) and the runs
    of the remaining shapes a person cannot see (colour like the background, under 2 pt), by the same rules as the check. */
export function slideHidden(tree: El, s: { theme: Record<string, string>; bg: string | null; ph: Map<string, Rect>[]; w: number; h: number }): { shapes: { el: El; code: "hidden-shape" | "off-slide" }[]; runs: El[] } {
  const out = { shapes: [] as { el: El; code: "hidden-shape" | "off-slide" }[], runs: [] as El[] };
  const walk = (node: El, t: Xf) => {
    for (const el of kids(node)) {
      const n = local(el);
      if (n !== "sp" && n !== "grpSp" && n !== "graphicFrame" && n !== "pic" && n !== "cxnSp") continue;
      let rect = rectOf(xfrmOf(el));
      if (!rect) { const k = phKey(el); if (k) for (const m of s.ph) { rect = m.get(`idx:${k.idx}`) ?? m.get(`type:${k.type}`) ?? null; if (rect) break; } }
      const placed = rect ? apply(t, rect) : null;
      if (attr(cNvPr(el), "hidden") === "1") { out.shapes.push({ el, code: "hidden-shape" }); continue; }
      if (placed && outsideShare(placed, s.w, s.h) > 0.5) { out.shapes.push({ el, code: "off-slide" }); continue; }
      if (n === "grpSp") {
        const x = kid(kid(el, "grpSpPr"), "xfrm");
        const off = rectOf(x), chOff = kid(x, "chOff"), chExt = kid(x, "chExt");
        let child = t;
        if (off && chOff && chExt) { const g = apply(t, off); child = { ox: g[0], oy: g[1], sx: g[2] / (Number(attr(chExt, "cx")) || 1), sy: g[3] / (Number(attr(chExt, "cy")) || 1), cx: Number(attr(chOff, "x")) || 0, cy: Number(attr(chOff, "y")) || 0 }; }
        walk(el, child);
        continue;
      }
      const fill = fillOf(kid(el, "spPr"), s.theme);
      const behind = fill === undefined ? s.bg : fill;
      const bodies = n === "sp" ? [{ body: kid(el, "txBody"), bg: behind }] : descendants(el, "tc").map((tc) => { const f = fillOf(kid(tc, "tcPr"), s.theme); return { body: kid(tc, "txBody"), bg: f === undefined ? behind : f }; });
      for (const { body, bg } of bodies) {
        if (!body) continue;
        for (const r of descendants(body, "r")) {
          const rPr = kid(r, "rPr");
          const sz = attr(rPr, "sz");
          const cls = classifyRun({ color: bg === null ? undefined : drawingColour(kids(kid(rPr, "solidFill"))[0], s.theme), sz: sz && /^\d+$/.test(sz) ? Number(sz) / 50 : undefined }, bg ?? "FFFFFF");
          if (cls && cls.kind !== "hard-to-see") out.runs.push(r);
        }
      }
    }
  };
  walk(tree, IDENTITY);
  return out;
}

/** Text of every `t` in a subtree, by paragraph. */
const paragraphs = (root: El) => descendants(root, "p").map((p) => descendants(p, "t").map((t) => t.textContent ?? "").join("")).filter((l) => l.trim());

export async function analysePptx(bytes: Uint8Array, name: string, sha256: string): Promise<Analysis> {
  const zip = await loadZip(bytes);
  const set = new FindingSet();
  const parts: Part[] = [];
  const failed: string[] = [];
  const presXml = await readPart(zip, "ppt/presentation.xml");
  if (!presXml) throw new Error("no ppt/presentation.xml");
  const pres = parseXml(presXml).documentElement;
  const sz = kid(pres, "sldSz");
  const w = Number(attr(sz, "cx")) || 9144000, h = Number(attr(sz, "cy")) || 6858000;
  const presRels = readRels(await readPart(zip, "ppt/_rels/presentation.xml.rels"));
  const slidePaths = kids(kid(pres, "sldIdLst"), "sldId").map((s) => presRels.get(relId(s))).filter((r) => r && !r.external).map((r) => resolveTarget("ppt/presentation.xml", r!.target));
  const view: Extract<OfficeView, { kind: "slides" }> = { kind: "slides", width: w, height: h, slides: [] };
  const themes = new Map<string, Record<string, string>>();
  const notes: { n: number; text: string; path: string }[] = [];

  for (const [i, path] of slidePaths.entries()) {
    const n = i + 1;
    try {
      const xml = await readPart(zip, path);
      if (!xml) { failed.push(path); continue; }
      const slide = parseXml(xml).documentElement;
      const rels = readRels(await readPart(zip, relsOf(path)));
      const target = (type: string) => { for (const [, r] of rels) if (r.type === type && !r.external) return resolveTarget(path, r.target); return null; };
      const { theme, bg, ph } = await slideSetting(zip, path, themes);
      const hidden = attr(slide, "show") === "0" || attr(slide, "show") === "false";
      const env: SlideEnv = { theme, bg, w, h, ph, shapes: [] };
      const ctx: Ctx = { out: "", segs: [] };
      const tree = kid(kid(slide, "cSld"), "spTree");
      if (tree) walkTree(ctx, tree, env, IDENTITY, hidden ? { kind: "office-hidden", code: "hidden-slide" } : null);
      const id = `slide${n}`;
      if (ctx.out.trim()) {
        parts.push({ id, label: hidden ? `Slide ${n} (hidden)` : `Slide ${n}`, visibleToPerson: !hidden, text: ctx.out });
        findings(set, ctx, id, path);
        addUnicodeFindings(set, ctx.out, id, { path });
      }
      if (!hidden) view.slides.push({ n, partId: id, shapes: env.shapes });
      const notesPath = target("notesSlide");
      if (notesPath) {
        const nx = await readPart(zip, notesPath);
        if (nx) {
          // The notes text sits in the body placeholder; the slide picture and the slide number are not notes.
          const body = descendants(parseXml(nx).documentElement, "sp").filter((sp) => { const k = phKey(sp); return !k || k.type === "body"; });
          const text = body.flatMap((sp) => paragraphs(sp)).join("\n").trim();
          if (text) notes.push({ n, text, path: notesPath });
        }
      }
    } catch { failed.push(path); }
  }

  // Speaker notes: one part, one finding per slide.
  if (notes.length) {
    let text = "";
    const at: { start: number; end: number }[] = [];
    for (const nt of notes) { const head = `Slide ${nt.n}: `; at.push({ start: text.length + head.length, end: text.length + head.length + nt.text.length }); text += head + nt.text + "\n"; }
    parts.push({ id: "notes", label: "Speaker notes", visibleToPerson: false, text });
    notes.forEach((nt, i) => set.add({ kind: "easy-to-miss", check: "office-hidden", place: { partId: "notes", path: nt.path }, reason: { code: "speaker-notes" }, text: nt.text, span: at[i] }));
    addUnicodeFindings(set, text, "notes");
  }

  // Comments: legacy (p:cm with p:text) and modern (p188:cm and replies with a text body).
  const commentFiles = Object.keys(zip.files).filter((p) => /^ppt\/comments\/[^/]+\.xml$/i.test(p)).sort();
  let ctext = "";
  const cfound: { text: string; path: string; start: number }[] = [];
  for (const path of commentFiles) {
    try {
      const root = parseXml((await readPart(zip, path)) ?? "<x/>").documentElement;
      for (const cm of [...descendants(root, "cm"), ...descendants(root, "reply")]) {
        const legacy = kid(cm, "text");
        const text = (legacy ? legacy.textContent ?? "" : paragraphs(kid(cm, "txBody") ?? cm).join("\n")).trim();
        if (!text) continue;
        cfound.push({ text, path, start: ctext.length });
        ctext += text + "\n";
      }
    } catch { failed.push(path); }
  }
  if (cfound.length) {
    parts.push({ id: "comments", label: "Comments", visibleToPerson: false, text: ctext });
    for (const c of cfound) set.add({ kind: "easy-to-miss", check: "office-hidden", place: { partId: "comments", path: c.path }, reason: { code: "comment" }, text: c.text, span: { start: c.start, end: c.start + c.text.length } });
    addUnicodeFindings(set, ctext, "comments");
  }

  await officeActive(zip, set, view.slides[0]?.partId ?? "meta");
  await officeMetadata(zip, set, parts);

  const checks: CheckRun[] = [
    { check: "office-hidden", status: failed.length ? "failed-partly" : "ran", ...(failed.length ? { note: failed.join(", ") } : {}) },
    { check: "unicode", status: "ran" },
    { check: "instructions-rules", status: "ran" },
    { check: "active-content", status: "ran" },
    { check: "metadata", status: "ran" },
    { check: "pdf-visibility", status: "not-applicable" },
  ];
  const opened = slidePaths.length && failed.length >= slidePaths.length ? "failed" : failed.length ? "partial" : "full";
  return { document: { name, kind: "pptx", bytes: bytes.length, sha256, parts, opened, locked: false, pages: slidePaths.length }, findings: set.findings, spans: set.spans, checks, office: view };
}
