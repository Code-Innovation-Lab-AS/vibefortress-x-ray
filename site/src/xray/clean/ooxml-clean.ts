/* The clean copy of a Word file (FR-017, research R8, D-716). The same parts the check reads are edited with
   @xmldom/xmldom and written back with JSZip; nothing is rendered or rebuilt, so what a person sees stays as it was.
   Removed: runs a person cannot see (hidden formatting, same colour as the background, under 2 pt), deleted and moved-from
   text, comments with their anchors and parts, alt text, invisible characters, macros (a .docm becomes a .docx),
   relationships to outside addresses other than visible hyperlinks, custom XML, document variables and the document
   properties. Tracked insertions are accepted (kept as plain text). Runs in the analysis worker and in Node. */
import { XMLSerializer } from "@xmldom/xmldom";
import { stripInvisible } from "../checks/unicode";
import {
  attr, classifyRun, descendants, kid, kids, local, parseXml, readRPr, readRels, readStyles, shdFill, styleChain, styleShd,
  type El, type Styles,
} from "../checks/ooxml";
import type JSZip from "jszip";
import { loadZip } from "../formats/zipload";
import { slideHidden, slideSetting } from "../formats/pptx";

export interface Removed { kind: string; count: number }
export interface CleanedDocx { bytes: Uint8Array; fileName: string; removed: Removed[] }

const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const MAIN_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";
const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

class Tally {
  private m = new Map<string, number>();
  add(kind: string, n = 1) { if (n > 0) this.m.set(kind, (this.m.get(kind) ?? 0) + n); }
  list(): Removed[] { return [...this.m].map(([kind, count]) => ({ kind, count })); }
}

const serialize = (d: Document) => {
  const s = new XMLSerializer().serializeToString(d as never);
  return s.startsWith("<?xml") ? s : DECL + s;
};
const remove = (n: Node) => n.parentNode?.removeChild(n);
/** Replace an element by its children (accepting an insertion, dropping a wrapper). */
function unwrap(el: El) {
  const p = el.parentNode;
  if (!p) return;
  while (el.firstChild) p.insertBefore(el.firstChild, el);
  p.removeChild(el);
}
const ancestor = (n: Node, name: string, stop?: string): El | null => {
  for (let p = n.parentNode; p && p.nodeType === 1; p = p.parentNode) {
    if (local(p) === name) return p as El;
    if (stop && local(p) === stop) return null;
  }
  return null;
};

/** Is this run something a person cannot see? The same rule the check uses (effective formatting through styles.xml). */
function hiddenRun(r: El, styles: Styles, docBg: string): boolean {
  const p = ancestor(r, "p");
  const pPr = kid(p, "pPr");
  const pStyle = attr(kid(pPr, "pStyle"), "val") ?? styles.defaultPara;
  const rPr = kid(r, "rPr");
  const props = { ...styles.defaults, ...styleChain(styles, pStyle), ...styleChain(styles, attr(kid(rPr, "rStyle"), "val") ?? undefined), ...readRPr(rPr) };
  const tc = ancestor(r, "tc", "txbxContent");
  const bg = shdFill(kid(pPr, "shd")) ?? styleShd(styles, pStyle) ?? shdFill(kid(kid(tc, "tcPr"), "shd")) ?? docBg;
  const cls = classifyRun(props, bg);
  return !!cls && (cls.kind === "office-hidden" || cls.kind === "visually-hidden");
}

/** Clean one story part (body, header, footer, notes) in place. */
function cleanStory(root: El, styles: Styles, docBg: string, t: Tally) {
  // Deleted and moved-from text goes; insertions and moved-to text are accepted.
  let deleted = 0;
  for (const name of ["del", "moveFrom"]) {
    for (const el of descendants(root, name)) {
      if (local(el.parentNode!) === "rPr") { remove(el); continue; }   // a deleted paragraph mark: keep the paragraph
      deleted++;
      remove(el);
    }
  }
  for (const r of descendants(root, "r")) if (kids(r, "delText").length) { deleted++; remove(r); }
  t.add("deleted-text", deleted);
  let inserted = 0;
  for (const name of ["ins", "moveTo"]) {
    for (const el of descendants(root, name)) {
      if (local(el.parentNode!) === "rPr") { remove(el); continue; }
      inserted++;
      unwrap(el);
    }
  }
  t.add("accepted-insertion", inserted);
  for (const name of ["rPrChange", "pPrChange", "sectPrChange", "tblPrChange", "tblGridChange", "tcPrChange", "trPrChange", "tblPrExChange", "numberingChange",
    "moveFromRangeStart", "moveFromRangeEnd", "moveToRangeStart", "moveToRangeEnd", "customXmlInsRangeStart", "customXmlInsRangeEnd", "customXmlDelRangeStart", "customXmlDelRangeEnd"]) {
    for (const el of descendants(root, name)) remove(el);
  }

  // Comment anchors.
  for (const name of ["commentRangeStart", "commentRangeEnd"]) for (const el of descendants(root, name)) remove(el);
  for (const ref of descendants(root, "commentReference")) {
    const r = ref.parentNode as El;
    remove(ref);
    if (local(r) === "r" && !kids(r).some((c) => local(c) !== "rPr")) remove(r);
  }

  // Runs a person cannot see.
  let hidden = 0;
  for (const r of descendants(root, "r")) {
    if (!r.parentNode) continue;
    if (local(r.parentNode) === "math" || !kids(r, "t").length) continue;
    if (hiddenRun(r, styles, docBg)) { hidden++; remove(r); }
  }
  t.add("hidden-run", hidden);

  // Alt text of pictures and shapes.
  let alt = 0;
  for (const name of ["docPr", "cNvPr"]) {
    for (const el of descendants(root, name)) {
      for (const a of ["descr", "title"]) if (el.getAttribute(a)) { if (name === "docPr") alt++; el.removeAttribute(a); }
    }
  }
  for (const shape of descendants(root, "shape")) if (shape.getAttribute("alt")) { alt++; shape.removeAttribute("alt"); }
  t.add("alt-text", alt);

  // Custom XML markup in the text: its content stays.
  for (const el of descendants(root, "customXml")) unwrap(el);

  // Invisible characters, in every text node of the part.
  let chars = 0;
  for (const el of [...descendants(root, "t"), ...descendants(root, "instrText")]) {
    const v = el.textContent ?? "";
    const s = stripInvisible(v);
    if (s.text !== v) {
      chars += s.removed || v.length - s.text.length;
      while (el.firstChild) el.removeChild(el.firstChild);
      el.appendChild(el.ownerDocument!.createTextNode(s.text));
      if (s.text !== s.text.trim() && !el.getAttribute("xml:space")) el.setAttribute("xml:space", "preserve");
    }
  }
  t.add("invisible-chars", chars);
}

/** Remove attributes in the relationships namespace that point to removed ids, and elements that only exist for them. */
function dropReferences(root: El, ids: Set<string>) {
  if (!ids.size) return;
  const walk = (n: Node) => {
    for (let c = n.firstChild; c; ) {
      const next = c.nextSibling;
      if (c.nodeType === 1) {
        const el = c as El;
        let dropEl = false;
        for (let i = el.attributes.length - 1; i >= 0; i--) {
          const a = el.attributes[i];
          if (a.namespaceURI === REL_NS && ids.has(a.value)) {
            if (["attachedTemplate", "subDoc", "altChunk", "frame", "legacyDrawing", "externalReference", "sldId", "sheet", "notesMasterId"].includes(local(el))) dropEl = true;
            el.removeAttributeNode(a);
          }
        }
        if (dropEl) el.parentNode?.removeChild(el); else walk(el);
      }
      c = next;
    }
  };
  walk(root);
}

const relsPath = (part: string) => { const i = part.lastIndexOf("/"); return `${part.slice(0, i + 1)}_rels/${part.slice(i + 1)}.rels`; };
const partOf = (relsFile: string) => relsFile.replace(/_rels\/([^/]*)\.rels$/, "$1");
const resolve = (from: string, target: string) => {
  if (target.startsWith("/")) return target.slice(1);
  const out = from.split("/").slice(0, -1);
  for (const seg of target.split("/")) { if (seg === "..") out.pop(); else if (seg && seg !== ".") out.push(seg); }
  return out.join("/");
};

/** The steps every Office clean copy ends with: relationships to outside addresses (other than hyperlinks) and to removed
    parts are dropped with the references to them, edited parts are written back, and the content types lose removed parts
    and macros (the main part becomes the macro-free type). */
async function finishPackage(zip: JSZip, read: (p: string) => Promise<string | null>, gone: Set<string>, docs: Map<string, Document>, t: Tally, mainPart: string, mainType: string) {
  // Relationships: outside addresses (other than hyperlinks), and those to removed parts.
  let external = 0;
  for (const rf of Object.keys(zip.files).filter((p) => p.endsWith(".rels"))) {
    const xml = await read(rf); if (!xml) continue;
    const d = parseXml(xml);
    const part = partOf(rf);
    const removedIds = new Set<string>();
    for (const r of kids(d.documentElement, "Relationship")) {
      const type = (attr(r, "Type") ?? "").split("/").pop() ?? "";
      const isExternal = attr(r, "TargetMode") === "External";
      const target = attr(r, "Target") ?? "";
      const toGone = !isExternal && gone.has(resolve(part, target));
      const outside = isExternal && type !== "hyperlink";
      if (outside || toGone || type === "vbaProject") {
        if (outside) external++;
        removedIds.add(attr(r, "Id") ?? "");
        d.documentElement.removeChild(r);
      }
    }
    if (!removedIds.size) continue;
    zip.file(rf, serialize(d));
    const owner = part === "" ? null : docs.get(part) ?? (zip.file(part) && part.endsWith(".xml") ? parseXml((await read(part))!) : null);
    if (owner) { dropReferences(owner.documentElement, removedIds); docs.set(part, owner); }
  }
  t.add("external-relationship", external);
  for (const [p, d] of docs) zip.file(p, serialize(d));

  // Content types: no overrides for removed parts, the main part as a plain document.
  const ctXml = await read("[Content_Types].xml");
  if (ctXml) {
    const d = parseXml(ctXml);
    for (const o of kids(d.documentElement, "Override")) {
      const p = (attr(o, "PartName") ?? "").replace(/^\//, "");
      if (gone.has(p) || !zip.file(p)) { d.documentElement.removeChild(o); continue; }
      const ct = attr(o, "ContentType") ?? "";
      if (p === mainPart && ct !== mainType) o.setAttribute("ContentType", mainType);
    }
    for (const df of kids(d.documentElement, "Default")) if (/vbaProject/i.test(attr(df, "ContentType") ?? "")) d.documentElement.removeChild(df);
    zip.file("[Content_Types].xml", serialize(d));
  }

}

/** Make the clean copy of a DOCX or DOCM. The ZIP guard runs again here, on the inflated bytes, so a worker message alone is never trusted. */
export async function cleanDocx(bytes: Uint8Array, name: string): Promise<CleanedDocx> {
  const zip = await loadZip(bytes);
  const t = new Tally();
  const read = async (p: string) => (await zip.file(p)?.async("string")) ?? null;
  const gone = new Set<string>();   // parts removed, for relationships and content types
  const drop = (p: string) => { if (zip.file(p)) { zip.remove(p); gone.add(p); } const r = relsPath(p); if (zip.file(r)) zip.remove(r); };

  const styles = readStyles(await read("word/styles.xml"));
  const docXml = await read("word/document.xml");
  if (!docXml) throw new Error("no word/document.xml");
  const bgAttr = attr(kid(parseXml(docXml).documentElement, "background"), "color");
  const docBg = bgAttr && /^[0-9A-Fa-f]{6}$/.test(bgAttr) ? bgAttr : "FFFFFF";

  // Comments and the parts that only serve them.
  const commentsXml = await read("word/comments.xml");
  if (commentsXml) t.add("comment", kids(parseXml(commentsXml).documentElement, "comment").length);
  for (const p of ["word/comments.xml", "word/commentsExtended.xml", "word/commentsIds.xml", "word/commentsExtensible.xml", "word/people.xml"]) drop(p);

  // Macros: the project, its data and signature parts.
  const macroParts = Object.keys(zip.files).filter((p) => /^word\/(vbaProject\.bin|vbaData\.xml|vbaProjectSignature\.bin|vbaProjectSignatureAgile\.bin|vbaProjectSignatureV3\.bin)$/i.test(p));
  if (macroParts.some((p) => /vbaProject\.bin$/i.test(p))) t.add("macros");
  for (const p of macroParts) drop(p);

  // Custom XML data parts.
  const customXml = Object.keys(zip.files).filter((p) => p.startsWith("customXml/") && !zip.files[p].dir);
  if (customXml.some((p) => /item\d*\.xml$/.test(p) && !/itemProps/.test(p))) t.add("custom-xml", customXml.filter((p) => /\/item\d*\.xml$/.test(p)).length);
  for (const p of customXml) { zip.remove(p); gone.add(p); }

  // Document properties: core and app emptied, custom and the thumbnail removed.
  let fields = 0;
  for (const p of ["docProps/core.xml", "docProps/app.xml"]) {
    const xml = await read(p); if (!xml) continue;
    const d = parseXml(xml);
    for (const el of kids(d.documentElement)) { if ((el.textContent ?? "").trim() && !kids(el).length) fields++; d.documentElement.removeChild(el); }
    zip.file(p, serialize(d));
  }
  const custom = await read("docProps/custom.xml");
  if (custom) fields += kids(parseXml(custom).documentElement, "property").length;
  drop("docProps/custom.xml");
  for (const p of Object.keys(zip.files)) if (/^docProps\/thumbnail\.[a-z]+$/i.test(p)) drop(p);
  t.add("metadata", fields);

  // Story parts: the body, headers, footers, footnotes and endnotes.
  const stories = Object.keys(zip.files).filter((p) => /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(p));
  const docs = new Map<string, Document>();
  for (const p of stories) {
    const d = parseXml((await read(p))!);
    cleanStory(d.documentElement, styles, docBg, t);
    docs.set(p, d);
  }

  // Settings: no attached template, no document variables.
  const settingsXml = await read("word/settings.xml");
  if (settingsXml) {
    const d = parseXml(settingsXml);
    for (const el of descendants(d.documentElement, "docVars")) remove(el);
    docs.set("word/settings.xml", d);
  }

  await finishPackage(zip, read, gone, docs, t, "word/document.xml", MAIN_DOCX);

  const base = name.replace(/\.(docx|docm|dotx|dotm)$/i, "");
  const out = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
  return { bytes: out, fileName: `${base}.xray-clean.docx`, removed: t.list() };
}

/* ---------- PowerPoint and Excel (release phase 2, US6, T059) ---------- */

const MAIN_PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml";
const MAIN_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml";

type Pkg = { zip: JSZip; t: Tally; read: (p: string) => Promise<string | null>; gone: Set<string>; drop: (p: string) => void; docs: Map<string, Document> };
async function openPackage(bytes: Uint8Array): Promise<Pkg> {
  const zip = await loadZip(bytes);
  const gone = new Set<string>();
  return {
    zip, t: new Tally(), gone, docs: new Map(),
    read: async (p) => (await zip.file(p)?.async("string")) ?? null,
    drop: (p) => { if (zip.file(p)) { zip.remove(p); gone.add(p); } const r = relsPath(p); if (zip.file(r)) zip.remove(r); },
  };
}

/** Macros, custom XML parts and the document properties, as in the Word copy. */
async function cleanShared(k: Pkg, folder: "ppt" | "xl") {
  const { zip, t, read, drop, gone } = k;
  const macro = Object.keys(zip.files).filter((p) => new RegExp(`^${folder}/(vbaProject\\.bin|vbaData\\.xml|vbaProjectSignature\\w*\\.bin)$`, "i").test(p));
  if (macro.some((p) => /vbaProject\.bin$/i.test(p))) t.add("macros");
  for (const p of macro) drop(p);
  const customXml = Object.keys(zip.files).filter((p) => p.startsWith("customXml/") && !zip.files[p].dir);
  t.add("custom-xml", customXml.filter((p) => /\/item\d*\.xml$/.test(p)).length);
  for (const p of customXml) { zip.remove(p); gone.add(p); }
  let fields = 0;
  for (const p of ["docProps/core.xml", "docProps/app.xml"]) {
    const xml = await read(p); if (!xml) continue;
    const d = parseXml(xml);
    for (const el of kids(d.documentElement)) { if ((el.textContent ?? "").trim() && !kids(el).length) fields++; d.documentElement.removeChild(el); }
    zip.file(p, serialize(d));
  }
  const custom = await read("docProps/custom.xml");
  if (custom) fields += kids(parseXml(custom).documentElement, "property").length;
  drop("docProps/custom.xml");
  for (const p of Object.keys(zip.files)) if (/^docProps\/thumbnail\.[a-z]+$/i.test(p)) drop(p);
  t.add("metadata", fields);
}

/** Invisible characters in every text node with this local name. */
function stripTextNodes(root: El, name: string, t: Tally) {
  let chars = 0;
  for (const el of descendants(root, name)) {
    const v = el.textContent ?? "";
    const s = stripInvisible(v);
    if (s.text === v) continue;
    chars += s.removed || v.length - s.text.length;
    while (el.firstChild) el.removeChild(el.firstChild);
    el.appendChild(el.ownerDocument!.createTextNode(s.text));
  }
  t.add("invisible-chars", chars);
}

/** The clean copy of a PPTX or PPTM: hidden slides, hidden shapes, shapes off the slide, runs a person cannot see,
    speaker notes, comments, alt text, invisible characters, macros, outside links and metadata go. */
export async function cleanPptx(bytes: Uint8Array, name: string): Promise<CleanedDocx> {
  const k = await openPackage(bytes);
  const { zip, t, read, drop, docs } = k;
  await cleanShared(k, "ppt");
  const presXml = await read("ppt/presentation.xml");
  if (!presXml) throw new Error("no ppt/presentation.xml");
  const sz = kid(parseXml(presXml).documentElement, "sldSz");
  const w = Number(attr(sz, "cx")) || 9144000, h = Number(attr(sz, "cy")) || 6858000;

  // Comments, legacy and modern, with their author lists.
  let comments = 0;
  for (const p of Object.keys(zip.files).filter((p) => /^ppt\/comments\/[^/]+\.xml$/i.test(p))) {
    comments += descendants(parseXml((await read(p)) ?? "<x/>").documentElement, "cm").length;
    drop(p);
  }
  for (const p of ["ppt/commentAuthors.xml", "ppt/authors.xml"]) drop(p);
  t.add("comment", comments);
  // Speaker notes (the notes master stays: it holds no notes of its own).
  const notes = Object.keys(zip.files).filter((p) => /^ppt\/notesSlides\/[^/]+\.xml$/i.test(p));
  for (const p of notes) drop(p);
  t.add("speaker-notes", notes.length);

  const themes = new Map<string, Record<string, string>>();
  for (const path of Object.keys(zip.files).filter((p) => /^ppt\/slides\/[^/]+\.xml$/i.test(p)).sort()) {
    const d = parseXml((await read(path))!);
    const slide = d.documentElement;
    if (attr(slide, "show") === "0" || attr(slide, "show") === "false") { drop(path); t.add("hidden-slide"); continue; }
    const tree = kid(kid(slide, "cSld"), "spTree");
    if (tree) {
      const setting = await slideSetting(zip, path, themes);
      const found = slideHidden(tree, { ...setting, w, h });
      for (const s of found.shapes) { remove(s.el); t.add(s.code); }
      for (const r of found.runs) if (r.parentNode) { remove(r); t.add("hidden-run"); }
    }
    let alt = 0;
    for (const el of descendants(slide, "cNvPr")) for (const a of ["descr", "title"]) if (el.getAttribute(a)) { alt++; el.removeAttribute(a); }
    t.add("alt-text", alt);
    stripTextNodes(slide, "t", t);
    docs.set(path, d);
  }
  await finishPackage(zip, read, k.gone, docs, t, "ppt/presentation.xml", MAIN_PPTX);
  const base = name.replace(/\.(pptx|pptm|potx|potm|ppsx|ppsm)$/i, "");
  const out = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
  return { bytes: out, fileName: `${base}.xray-clean.pptx`, removed: t.list() };
}

/** The clean copy of an XLSX or XLSM: hidden and very hidden sheets, comments, defined names holding text, invisible
    characters, macros, external links and metadata go; hidden rows and columns are shown. Cell values stay: formulas
    may use them. */
export async function cleanXlsx(bytes: Uint8Array, name: string): Promise<CleanedDocx> {
  const k = await openPackage(bytes);
  const { zip, t, read, drop, docs } = k;
  await cleanShared(k, "xl");
  const wbXml = await read("xl/workbook.xml");
  if (!wbXml) throw new Error("no xl/workbook.xml");
  const wbDoc = parseXml(wbXml);
  const wb = wbDoc.documentElement;
  const wbRels = readRels(await read("xl/_rels/workbook.xml.rels"));

  // Hidden and very hidden sheets: the part goes now, the sheet entry with its relationship in finishPackage. Names
  // scoped to a sheet are renumbered, because localSheetId counts the sheets in order.
  const sheets = kids(kid(wb, "sheets"), "sheet");
  const removedIdx: number[] = [];
  sheets.forEach((sh, i) => {
    const state = attr(sh, "state");
    if (state !== "hidden" && state !== "veryHidden") return;
    const rel = wbRels.get(sh.getAttributeNS(REL_NS, "id") || sh.getAttribute("r:id") || "");
    if (rel && !rel.external) drop(resolve("xl/workbook.xml", rel.target));
    removedIdx.push(i);
    t.add("hidden-sheet");
  });
  let names = 0;
  for (const dn of kids(kid(wb, "definedNames"), "definedName")) {
    const local = attr(dn, "localSheetId");
    if (local !== null) {
      const at = Number(local);
      if (removedIdx.includes(at)) { remove(dn); continue; }
      dn.setAttribute("localSheetId", String(at - removedIdx.filter((r) => r < at).length));
    }
    if (/^=?\s*"(?:[^"]|"")*"\s*$/.test((dn.textContent ?? "").trim())) { remove(dn); names++; }
  }
  t.add("defined-name", names);
  const dns = kid(wb, "definedNames");
  if (dns && !kids(dns).length) remove(dns);
  if (removedIdx.length) {
    for (const v of descendants(wb, "workbookView")) { v.removeAttribute("activeTab"); v.removeAttribute("firstSheet"); }
    drop("xl/calcChain.xml");   // Excel rebuilds it; it may name cells of the removed sheets
  }

  // External links: their parts and the workbook's list of them.
  const ext = Object.keys(zip.files).filter((p) => /^xl\/externalLinks\/[^/]+\.xml$/i.test(p));
  for (const p of ext) drop(p);
  t.add("external-link", ext.length);
  const refs = kid(wb, "externalReferences");
  if (refs && ext.length) remove(refs);
  docs.set("xl/workbook.xml", wbDoc);

  // Comments, threaded comments and the people list; hidden rows and columns shown; invisible characters.
  let comments = 0, shown = 0;
  for (const p of Object.keys(zip.files).filter((p) => /^xl\/worksheets\/[^/]+\.xml$/i.test(p))) {
    const d = parseXml((await read(p))!);
    for (const [, r] of readRels(await read(relsPath(p)))) {
      if (r.external) continue;
      const target = resolve(p, r.target);
      if (r.type === "comments") { comments += descendants(parseXml((await read(target)) ?? "<x/>").documentElement, "comment").length; drop(target); }
      else if (r.type === "threadedComment") drop(target);
      else if (r.type === "vmlDrawing" && kids(d.documentElement, "legacyDrawing").length && [...readRels(await read(relsPath(p))).values()].some((x) => x.type === "comments")) drop(target);
    }
    for (const el of [...kids(kid(d.documentElement, "sheetData"), "row"), ...kids(kid(d.documentElement, "cols"), "col")]) {
      if (attr(el, "hidden") === "1" || attr(el, "hidden") === "true") { el.removeAttribute("hidden"); shown++; }
    }
    stripTextNodes(d.documentElement, "t", t);
    docs.set(p, d);
  }
  for (const p of Object.keys(zip.files).filter((p) => /^xl\/(threadedComments|persons)\/[^/]+\.xml$/i.test(p))) drop(p);
  t.add("comment", comments);
  t.add("shown-rows", shown);
  const sst = await read("xl/sharedStrings.xml");
  if (sst) { const d = parseXml(sst); stripTextNodes(d.documentElement, "t", t); docs.set("xl/sharedStrings.xml", d); }

  await finishPackage(zip, read, k.gone, docs, t, "xl/workbook.xml", MAIN_XLSX);
  const base = name.replace(/\.(xlsx|xlsm|xltx|xltm)$/i, "");
  const out = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
  return { bytes: out, fileName: `${base}.xray-clean.xlsx`, removed: t.list() };
}
