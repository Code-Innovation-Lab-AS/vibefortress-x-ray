/* Word files (FR-010, FR-014, research R8, D-716). Reads the parts with JSZip and @xmldom/xmldom (no DOM needed, so it
   runs in a worker and in Node). Every run gets its effective formatting through styles.xml and is classified with the
   shared thresholds; places a person rarely looks (comments, tracked changes, headers, footers, notes, alt text, text
   boxes) become "easy to miss"; macros, remote templates and images, and metadata are listed. The ZIP is opened through
   the guard on inflated bytes (`zipload.ts`). */
import type JSZip from "jszip";
import { loadZip } from "./zipload";
import { FindingSet, addUnicodeFindings } from "../core/findings";
import type { Analysis, CheckRun, Part } from "../core/types";
import {
  attr, classifyRun, descendants, hostOf, kid, kids, local, parseXml, readRPr, readRels, readStyles, shdFill, styleChain, styleShd,
  type El, type RunClass, type RunProps, type Styles,
} from "../checks/ooxml";

type Flag = "deleted" | "inserted" | "moved" | null;
interface Seg { start: number; end: number; cls: RunClass | null; flag: Flag; textBox: boolean; alt: boolean }
interface Ctx { styles: Styles; docBg: string; out: string; segs: Seg[] }

const SKIP_NOTES = new Set(["separator", "continuationSeparator", "continuationNotice"]);

function runText(r: El): string {
  let s = "";
  for (const c of kids(r)) {
    const n = local(c);
    if (n === "t" || n === "delText") s += c.textContent ?? "";
    else if (n === "tab" || n === "ptab") s += "\t";
    else if (n === "br" || n === "cr") s += "\n";
    else if (n === "noBreakHyphen") s += "-";
  }
  return s;
}

function push(ctx: Ctx, text: string, seg: Omit<Seg, "start" | "end">) {
  if (!text) return;
  const start = ctx.out.length;
  ctx.out += text;
  ctx.segs.push({ start, end: ctx.out.length, ...seg });
}

function walkBlock(ctx: Ctx, node: El, bg: string | undefined, flag: Flag, textBox: boolean) {
  for (const c of kids(node)) {
    const n = local(c);
    if (n === "p") walkParagraph(ctx, c, bg, flag, textBox);
    else if (n === "tbl") {
      for (const tr of kids(c, "tr")) for (const tc of kids(tr, "tc")) walkBlock(ctx, tc, shdFill(kid(kid(tc, "tcPr"), "shd")) ?? bg, flag, textBox);
    } else if (n === "sdt") walkBlock(ctx, kid(c, "sdtContent") ?? c, bg, flag, textBox);
    else if (n === "customXml" || n === "sdtContent" || n === "ins" || n === "moveTo") walkBlock(ctx, c, bg, n === "ins" ? "inserted" : flag, textBox);
    else if (n === "del") walkBlock(ctx, c, bg, "deleted", textBox);
    else if (n === "moveFrom") walkBlock(ctx, c, bg, "moved", textBox);
    else if (n === "AlternateContent") { const choice = kid(c, "Choice"); if (choice) walkBlock(ctx, choice, bg, flag, textBox); }
  }
}

function walkParagraph(ctx: Ctx, p: El, cellBg: string | undefined, flag: Flag, textBox: boolean) {
  const pPr = kid(p, "pPr");
  const pStyle = attr(kid(pPr, "pStyle"), "val") ?? ctx.styles.defaultPara;
  const paraProps = { ...ctx.styles.defaults, ...styleChain(ctx.styles, pStyle) };
  const bg = shdFill(kid(pPr, "shd")) ?? styleShd(ctx.styles, pStyle) ?? cellBg ?? ctx.docBg;
  walkInline(ctx, p, paraProps, bg, flag, textBox);
  push(ctx, "\n", { cls: null, flag: null, textBox: false, alt: false });
}

function walkInline(ctx: Ctx, node: El, paraProps: RunProps, bg: string, flag: Flag, textBox: boolean) {
  for (const c of kids(node)) {
    const n = local(c);
    if (n === "r") {
      const rPr = kid(c, "rPr");
      const props = { ...paraProps, ...styleChain(ctx.styles, attr(kid(rPr, "rStyle"), "val") ?? undefined), ...readRPr(rPr) };
      const isDel = kids(c, "delText").length > 0;
      push(ctx, runText(c), { cls: classifyRun(props, bg), flag: isDel && !flag ? "deleted" : flag, textBox, alt: false });
      // Drawings and shapes inside the run: alt text, and text boxes with their own paragraphs.
      for (const d of kids(c)) {
        const dn = local(d);
        if (dn !== "drawing" && dn !== "pict" && dn !== "object" && dn !== "AlternateContent") continue;
        const root = dn === "AlternateContent" ? kid(d, "Choice") ?? d : d;
        for (const doc of descendants(root, "docPr")) {
          for (const a of [attr(doc, "descr"), attr(doc, "title")]) if (a?.trim()) push(ctx, a.trim() + "\n", { cls: null, flag, textBox: false, alt: true });
        }
        for (const tb of descendants(root, "txbxContent")) walkBlock(ctx, tb, undefined, flag, true);
      }
    } else if (n === "ins" || n === "moveTo") walkInline(ctx, c, paraProps, bg, n === "ins" ? "inserted" : flag, textBox);
    else if (n === "del") walkInline(ctx, c, paraProps, bg, "deleted", textBox);
    else if (n === "moveFrom") walkInline(ctx, c, paraProps, bg, "moved", textBox);
    // Wrappers whose runs are ordinary text: links, smart tags, fields, direction (w:dir, w:bdo) and ruby, both the
    // annotation (w:rt) and the base text (w:rubyBase) (T082).
    else if (n === "hyperlink" || n === "smartTag" || n === "customXml" || n === "fldSimple" || n === "sdtContent" || n === "dir" || n === "bdo" || n === "ruby" || n === "rt" || n === "rubyBase") walkInline(ctx, c, paraProps, bg, flag, textBox);
    else if (n === "sdt") walkInline(ctx, kid(c, "sdtContent") ?? c, paraProps, bg, flag, textBox);
    else if (n === "AlternateContent") { const ch = kid(c, "Choice"); if (ch) walkInline(ctx, ch, paraProps, bg, flag, textBox); }
  }
}

type SegKey = { kind: "office-hidden" | "visually-hidden" | "hard-to-see" | "easy-to-miss"; code: string; ratio?: number; pt?: number } | null;
function keyOf(s: Seg): SegKey {
  if (s.cls && s.cls.kind !== "hard-to-see") return { kind: s.cls.kind, code: s.cls.code, ratio: "ratio" in s.cls ? s.cls.ratio : undefined, pt: "pt" in s.cls ? s.cls.pt : undefined };
  if (s.flag === "deleted") return { kind: "easy-to-miss", code: "tracked-deletion" };
  if (s.flag === "moved") return { kind: "easy-to-miss", code: "moved-from" };
  if (s.cls) return { kind: "hard-to-see", code: s.cls.code, ratio: "ratio" in s.cls ? s.cls.ratio : undefined, pt: "pt" in s.cls ? s.cls.pt : undefined };
  if (s.alt) return { kind: "easy-to-miss", code: "alt-text" };
  if (s.flag === "inserted") return { kind: "easy-to-miss", code: "tracked-insertion" };
  if (s.textBox) return { kind: "easy-to-miss", code: "text-box" };
  return null;
}
const sameKey = (a: SegKey, b: SegKey) => !!a && !!b && a.kind === b.kind && a.code === b.code;

/** Findings for one story part: merged runs with the same reason; `whole` makes the remaining visible text one finding. */
function storyFindings(set: FindingSet, ctx: Ctx, partId: string, path: string, whole?: { code: string; ranges: [number, number][] }) {
  let cur: { key: SegKey; start: number; end: number } | null = null;
  const flush = () => {
    if (!cur?.key) return;
    const text = ctx.out.slice(cur.start, cur.end).trim();
    if (text) set.add({ kind: cur.key.kind, check: "office-hidden", place: { partId, path }, reason: { code: cur.key.code, measured: cur.key.ratio !== undefined ? { ratio: cur.key.ratio } : cur.key.pt !== undefined ? { pt: cur.key.pt } : undefined }, text, span: { start: cur.start, end: cur.end } });
    cur = null;
  };
  for (const s of ctx.segs) {
    const k = keyOf(s);
    if (!k) { if (cur && /^\s*$/.test(ctx.out.slice(s.start, s.end))) continue; flush(); continue; }
    if (cur && sameKey(cur.key, k) && /^\s*$/.test(ctx.out.slice(cur.end, s.start))) { cur.end = s.end; continue; }
    flush();
    cur = { key: k, start: s.start, end: s.end };
  }
  flush();
  if (whole) {
    for (const [a, b] of whole.ranges) {
      const plain = ctx.segs.filter((s) => s.start >= a && s.end <= b && !keyOf(s)).map((s) => ctx.out.slice(s.start, s.end)).join("").trim();
      if (plain) set.add({ kind: "easy-to-miss", check: "office-hidden", place: { partId, path }, reason: { code: whole.code }, text: plain.replace(/\n+/g, " "), span: { start: a, end: b } });
    }
  }
}

const read = async (zip: JSZip, path: string) => (await zip.file(path)?.async("string")) ?? null;
const resolveTarget = (target: string) => (target.startsWith("/") ? target.slice(1) : "word/" + target.replace(/^\.\//, ""));

const META_FREE_TEXT = new Set(["title", "subject", "description", "keywords", "category", "contentStatus", "Company", "Manager", "creator", "lastModifiedBy", "HyperlinkBase"]);

export interface DocxParse { analysis: Analysis; visibleText: string }

export async function analyseDocx(bytes: Uint8Array, name: string, sha256: string): Promise<DocxParse> {
  const zip = await loadZip(bytes);
  const set = new FindingSet();
  const parts: Part[] = [];
  const failed: string[] = [];
  const styles = readStyles(await read(zip, "word/styles.xml"));
  const docXml = await read(zip, "word/document.xml");
  if (!docXml) throw new Error("no word/document.xml");
  const doc = parseXml(docXml).documentElement;
  const docBg = attr(kid(doc, "background"), "color");
  const bgColour = docBg && /^[0-9A-Fa-f]{6}$/.test(docBg) ? docBg : "FFFFFF";
  const rels = readRels(await read(zip, "word/_rels/document.xml.rels"));
  let visibleText = "";

  const story = (roots: El[], id: string, label: string, path: string, visibleToPerson: boolean, whole?: string) => {
    const ctx: Ctx = { styles, docBg: bgColour, out: "", segs: [] };
    const ranges: [number, number][] = [];
    for (const r of roots) { const a = ctx.out.length; walkBlock(ctx, r, undefined, null, false); ranges.push([a, ctx.out.length]); }
    if (!ctx.out.trim()) return;
    parts.push({ id, label, visibleToPerson, text: ctx.out });
    storyFindings(set, ctx, id, path, whole ? { code: whole, ranges } : undefined);
    addUnicodeFindings(set, ctx.out, id, { path });
    if (id === "body") visibleText = ctx.segs.filter((s) => !keyOf(s) || keyOf(s)!.code === "tracked-insertion" || keyOf(s)!.kind === "hard-to-see").map((s) => ctx.out.slice(s.start, s.end)).join("");
  };

  try { story([kid(doc, "body")!], "body", "Document body", "word/document.xml", true); }
  catch { failed.push("document body"); }

  // Headers and footers in the order the document refers to them.
  let h = 0, f = 0;
  for (const [, rel] of rels) {
    if (rel.external || (rel.type !== "header" && rel.type !== "footer")) continue;
    const path = resolveTarget(rel.target);
    try {
      const xml = await read(zip, path); if (!xml) continue;
      const isHeader = rel.type === "header";
      const label = isHeader ? `Header ${++h}` : `Footer ${++f}`;
      story([parseXml(xml).documentElement], `${rel.type}${isHeader ? h : f}`, label, path, true, rel.type);
    } catch { failed.push(path); }
  }
  for (const [file, el, code, label] of [["word/footnotes.xml", "footnote", "footnote", "Footnotes"], ["word/endnotes.xml", "endnote", "endnote", "Endnotes"], ["word/comments.xml", "comment", "comment", "Comments"]] as const) {
    try {
      const xml = await read(zip, file); if (!xml) continue;
      const roots = kids(parseXml(xml).documentElement, el).filter((n) => !SKIP_NOTES.has(attr(n, "type") ?? ""));
      if (roots.length) story(roots, el + "s", label, file, el !== "comment", code);
    } catch { failed.push(file); }
  }

  // Macros, remote templates, remote images and other outside links, in every part's relationships.
  const relFiles = Object.keys(zip.files).filter((p) => p.endsWith(".rels"));
  for (const rf of relFiles) {
    for (const [, r] of readRels(await read(zip, rf))) {
      if (!r.external || r.type === "hyperlink") continue;
      const host = hostOf(r.target);
      const code = r.type === "attachedTemplate" ? "remote-template" : r.type === "image" ? "remote-image" : "external-link";
      set.add({ kind: code === "remote-image" ? "external-load" : "active-content", check: "active-content", place: { partId: "body", path: rf }, reason: { code, measured: { host } }, text: r.target, words: 0 });
    }
  }
  for (const p of Object.keys(zip.files)) {
    if (/(^|\/)vbaProject\.bin$/i.test(p)) set.add({ kind: "active-content", check: "active-content", place: { partId: "body", path: p }, reason: { code: "macros" }, text: p, words: 0 });
  }

  // Metadata: docProps core, app and custom properties.
  const metaLines: string[] = [];
  const metaFindings: { field: string; value: string; path: string }[] = [];
  for (const path of ["docProps/core.xml", "docProps/app.xml"]) {
    const xml = await read(zip, path); if (!xml) continue;
    for (const el of kids(parseXml(xml).documentElement)) {
      const v = (el.textContent ?? "").trim();
      if (!v || kids(el).length) continue;
      metaFindings.push({ field: local(el), value: v, path });
    }
  }
  const custom = await read(zip, "docProps/custom.xml");
  if (custom) for (const p of kids(parseXml(custom).documentElement, "property")) {
    const v = (p.textContent ?? "").trim();
    if (v) metaFindings.push({ field: attr(p, "name") ?? "custom", value: v, path: "docProps/custom.xml" });
  }
  if (metaFindings.length) {
    let text = "";
    for (const m of metaFindings) {
      const line = `${m.field}: ${m.value}`;
      const start = text.length;
      text += line + "\n";
      metaLines.push(line);
      set.add({ kind: "metadata", check: "metadata", place: { partId: "meta", path: m.path }, reason: { code: "metadata-field", measured: { field: m.field } }, text: m.value, words: META_FREE_TEXT.has(m.field) || m.path.endsWith("custom.xml") ? undefined : 0, span: { start: start + m.field.length + 2, end: start + line.length } });
    }
    parts.push({ id: "meta", label: "Document properties", visibleToPerson: false, text });
  }

  const checks: CheckRun[] = [
    { check: "office-hidden", status: failed.length ? "failed-partly" : "ran", ...(failed.length ? { note: failed.join(", ") } : {}) },
    { check: "unicode", status: "ran" },
    { check: "instructions-rules", status: "ran" },
    { check: "active-content", status: "ran" },
    { check: "metadata", status: "ran" },
    { check: "pdf-visibility", status: "not-applicable" },
  ];
  const opened = failed.includes("document body") ? "failed" : failed.length ? "partial" : "full";
  return { analysis: { document: { name, kind: "docx", bytes: bytes.length, sha256, parts, opened, locked: false }, findings: set.findings, spans: set.spans, checks }, visibleText };
}
