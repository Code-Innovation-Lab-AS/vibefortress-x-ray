/* Excel files (US6, T058, research R8). Read with JSZip and @xmldom/xmldom like Word. An AI that reads a workbook
   (pandas, openpyxl, a converter to Markdown) gets every cell value, hidden or not; a person sees only the visible
   sheets, rows and columns, and not text coloured like its cell or formatted to show nothing (";;;"). Found: hidden and
   very hidden sheets, hidden rows and columns, font colour against fill, tiny fonts, the ";;;" format, comments and
   threaded comments, defined names holding text, macros, external links and metadata. The human view is a grid of the
   visible sheets. The ZIP is opened through the guard on inflated bytes (`zipload.ts`). */
import type JSZip from "jszip";
import { FindingSet, addUnicodeFindings } from "../core/findings";
import type { Analysis, CheckRun, OfficeView, Part } from "../core/types";
import { attr, classifyRun, descendants, kid, kids, parseXml, readRels, type El } from "../checks/ooxml";
import { officeActive, officeMetadata, readPart, relsOf, resolveTarget, themeColours, tinted } from "./office-common";
import { loadZip } from "./zipload";

type Key = { kind: "office-hidden" | "visually-hidden" | "hard-to-see" | "easy-to-miss"; code: string; ratio?: number; pt?: number } | null;
const THEME_ORDER = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
const INDEXED: Record<number, string> = { 0: "000000", 1: "FFFFFF", 2: "FF0000", 3: "00FF00", 4: "0000FF", 5: "FFFF00", 8: "000000", 9: "FFFFFF", 10: "FF0000", 22: "C0C0C0", 23: "808080", 64: "000000", 65: "FFFFFF" };
/** Cells read for one workbook; past this the rest is not checked and the check says so. */
export const XLSX_CELL_LIMIT = 200_000;
const VIEW_ROWS = 200, VIEW_COLS = 30;

/** An Excel colour element (rgb ARGB, theme with tint, indexed) to RRGGBB; undefined for automatic. */
function excelColour(el: El | undefined, theme: Record<string, string>): string | undefined {
  if (!el) return undefined;
  let rgb: string | undefined;
  const a = attr(el, "rgb"), t = attr(el, "theme"), ix = attr(el, "indexed");
  if (a && /^[0-9A-Fa-f]{8}$/.test(a)) rgb = a.slice(2).toUpperCase();
  else if (a && /^[0-9A-Fa-f]{6}$/.test(a)) rgb = a.toUpperCase();
  else if (t !== null) rgb = theme[THEME_ORDER[Number(t)] ?? ""];
  else if (ix !== null) rgb = INDEXED[Number(ix)];
  if (!rgb) return undefined;
  const tint = Number(attr(el, "tint") ?? 0);
  return tinted(rgb, tint);
}

interface Xf { colour?: string; sz?: number; fill: string | null; hiddenFormat: boolean }
function readStyles(xml: string | null, theme: Record<string, string>): Xf[] {
  if (!xml) return [];
  const root = parseXml(xml).documentElement;
  const fmts = new Map(kids(kid(root, "numFmts"), "numFmt").map((f) => [attr(f, "numFmtId") ?? "", attr(f, "formatCode") ?? ""]));
  const fonts = kids(kid(root, "fonts"), "font").map((f) => ({ colour: excelColour(kid(f, "color"), theme), sz: Number(attr(kid(f, "sz"), "val")) || undefined }));
  const fills = kids(kid(root, "fills"), "fill").map((f): string | null => {
    const p = kid(f, "patternFill");
    if (!p) return null;   // gradient: the colour behind the text is not one colour
    const type = attr(p, "patternType") ?? "none";
    if (type === "none") return "FFFFFF";
    if (type === "solid") return excelColour(kid(p, "fgColor"), theme) ?? "000000";
    return null;
  });
  return kids(kid(root, "cellXfs"), "xf").map((x) => {
    const font = fonts[Number(attr(x, "fontId") ?? 0)] ?? {};
    const code = fmts.get(attr(x, "numFmtId") ?? "") ?? "";
    const sections = code.replace(/"[^"]*"/g, "x").split(";");
    return { colour: font.colour, sz: font.sz, fill: fills[Number(attr(x, "fillId") ?? 0)] ?? "FFFFFF", hiddenFormat: sections.length >= 3 && code.replace(/\s/g, "").replace(/;/g, "") === "" };
  });
}

/** "AB12" → column 28 (1-based), row 12. */
export function cellRef(ref: string): { c: number; r: number } {
  const m = /^([A-Z]+)(\d+)$/i.exec(ref) ?? ["", "A", "1"];
  let c = 0;
  for (const ch of m[1].toUpperCase()) c = c * 26 + ch.charCodeAt(0) - 64;
  return { c, r: Number(m[2]) };
}
export const colName = (c: number) => { let s = ""; for (let n = c; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

const stringOf = (si: El) => [...kids(si, "t"), ...kids(si, "r").flatMap((r) => kids(r, "t"))].map((t) => t.textContent ?? "").join("");

function cellText(c: El, shared: string[]): string {
  const t = attr(c, "t");
  if (t === "inlineStr") return stringOf(kid(c, "is") ?? c);
  const v = kid(c, "v")?.textContent ?? "";
  if (t === "s") return shared[Number(v)] ?? "";
  if (t === "b") return v === "1" ? "TRUE" : v === "0" ? "FALSE" : v;
  return v;
}

export async function analyseXlsx(bytes: Uint8Array, name: string, sha256: string): Promise<Analysis> {
  const zip = await loadZip(bytes);
  const set = new FindingSet();
  const parts: Part[] = [];
  const failed: string[] = [];
  const wbXml = await readPart(zip, "xl/workbook.xml");
  if (!wbXml) throw new Error("no xl/workbook.xml");
  const wb = parseXml(wbXml).documentElement;
  const wbRels = readRels(await readPart(zip, "xl/_rels/workbook.xml.rels"));
  let themePath: string | null = null, stylesPath = "xl/styles.xml", sharedPath = "xl/sharedStrings.xml";
  for (const [, r] of wbRels) {
    if (r.external) continue;
    if (r.type === "theme") themePath = resolveTarget("xl/workbook.xml", r.target);
    if (r.type === "styles") stylesPath = resolveTarget("xl/workbook.xml", r.target);
    if (r.type === "sharedStrings") sharedPath = resolveTarget("xl/workbook.xml", r.target);
  }
  const theme = themeColours(themePath ? await readPart(zip, themePath) : null);
  const styles = readStyles(await readPart(zip, stylesPath), theme);
  const sharedXml = await readPart(zip, sharedPath);
  const shared = sharedXml ? kids(parseXml(sharedXml).documentElement, "si").map(stringOf) : [];
  const view: Extract<OfficeView, { kind: "sheets" }> = { kind: "sheets", sheets: [] };
  let cells = 0, overLimit = false;
  const comments: { text: string; where: string; path: string }[] = [];

  const sheets = kids(kid(wb, "sheets"), "sheet");
  for (const [i, sh] of sheets.entries()) {
    const sheetName = attr(sh, "name") ?? `Sheet ${i + 1}`;
    const rel = wbRels.get(sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || sh.getAttribute("r:id") || "");
    if (!rel || rel.external || rel.type !== "worksheet") continue;   // chart sheets and dialog sheets hold no cells
    const path = resolveTarget("xl/workbook.xml", rel.target);
    const state = attr(sh, "state") ?? "visible";
    try {
      const xml = await readPart(zip, path);
      if (!xml) { failed.push(path); continue; }
      const root = parseXml(xml).documentElement;
      const hiddenCols = new Set<number>();
      for (const col of kids(kid(root, "cols"), "col")) {
        if (attr(col, "hidden") !== "1" && attr(col, "hidden") !== "true") continue;
        const from = Number(attr(col, "min")) || 1, to = Math.min(Number(attr(col, "max")) || from, 16384);
        for (let c = from; c <= to && c - from < 16384; c++) hiddenCols.add(c);
      }
      const sheetKey: Key = state === "hidden" ? { kind: "office-hidden", code: "hidden-sheet" } : state === "veryHidden" ? { kind: "office-hidden", code: "very-hidden-sheet" } : null;
      let out = "";
      const segs: { start: number; end: number; key: Key; ref: string }[] = [];
      const viewRows: { r: number; cells: { c: number; text: string }[] }[] = [];
      let maxCol = 0, more = false;
      for (const row of kids(kid(root, "sheetData"), "row")) {
        if (overLimit) break;
        const rowHidden = attr(row, "hidden") === "1" || attr(row, "hidden") === "true";
        let line = "";
        const vcells: { c: number; text: string }[] = [];
        for (const c of kids(row, "c")) {
          if (++cells > XLSX_CELL_LIMIT) { overLimit = true; break; }
          const text = cellText(c, shared);
          if (!text) continue;
          const ref = attr(c, "r") ?? "";
          const { c: col, r } = cellRef(ref);
          const xf = styles[Number(attr(c, "s") ?? 0)] ?? { fill: "FFFFFF", hiddenFormat: false };
          let key: Key = sheetKey ?? (rowHidden ? { kind: "office-hidden", code: "hidden-row" } : hiddenCols.has(col) ? { kind: "office-hidden", code: "hidden-column" } : null);
          if (!key && xf.hiddenFormat) key = { kind: "visually-hidden", code: "hidden-format" };
          if (!key) {
            const cls = classifyRun({ color: xf.fill === null ? undefined : xf.colour ?? "000000", sz: xf.sz ? xf.sz * 2 : undefined }, xf.fill ?? "FFFFFF");
            if (cls) key = { kind: cls.kind, code: cls.code, ratio: "ratio" in cls ? cls.ratio : undefined, pt: "pt" in cls ? cls.pt : undefined };
          }
          if (line) { out += "\t"; }
          const start = out.length;
          out += text;
          line += text;
          segs.push({ start, end: out.length, key, ref: ref || `${colName(col)}${r}` });
          if (state === "visible" && !rowHidden && !hiddenCols.has(col)) {
            const shown = !key || key.kind === "hard-to-see";
            if (viewRows.length < VIEW_ROWS && col <= VIEW_COLS) { vcells.push({ c: col, text: shown ? text : "" }); maxCol = Math.max(maxCol, col); }
            else more = true;
          }
        }
        if (line) out += "\n";
        if (vcells.length) viewRows.push({ r: Number(attr(row, "r")) || viewRows.length + 1, cells: vcells });
      }
      const id = `sheet${i + 1}`;
      if (out.trim()) {
        const label = `Sheet "${sheetName}"${state === "hidden" ? " (hidden)" : state === "veryHidden" ? " (very hidden)" : ""}`;
        parts.push({ id, label, visibleToPerson: state === "visible", text: out });
        // Neighbouring cells with the same reason become one finding (a hidden column is one finding, not one per cell).
        let cur: { key: NonNullable<Key>; start: number; end: number } | null = null;
        const flush = () => {
          if (!cur) return;
          const m = cur.key.ratio !== undefined ? { ratio: cur.key.ratio } : cur.key.pt !== undefined ? { pt: cur.key.pt } : undefined;
          set.add({ kind: cur.key.kind, check: "office-hidden", place: { partId: id, path }, reason: { code: cur.key.code, measured: m }, text: out.slice(cur.start, cur.end).replace(/\t/g, " ").trim(), span: { start: cur.start, end: cur.end } });
          cur = null;
        };
        for (const s of segs) {
          if (!s.key) { flush(); continue; }
          if (cur && cur.key.code === s.key.code && cur.key.kind === s.key.kind && /^[\t\n]*$/.test(out.slice(cur.end, s.start))) { cur.end = s.end; continue; }
          flush();
          cur = { key: s.key, start: s.start, end: s.end };
        }
        flush();
        addUnicodeFindings(set, out, id, { path });
      }
      if (state === "visible") view.sheets.push({ name: sheetName, partId: id, rows: viewRows, cols: maxCol, more });

      // Comments and threaded comments of this sheet.
      for (const [, r] of readRels(await readPart(zip, relsOf(path)))) {
        if (r.external || (r.type !== "comments" && r.type !== "threadedComment")) continue;
        const cp = resolveTarget(path, r.target);
        const cx = await readPart(zip, cp);
        if (!cx) continue;
        const croot = parseXml(cx).documentElement;
        for (const cm of [...descendants(croot, "comment"), ...descendants(croot, "threadedComment")]) {
          const text = (descendants(cm, "t").map((t) => t.textContent ?? "").join("") || (kid(cm, "text")?.textContent ?? "")).trim();
          if (text) comments.push({ text, where: `${sheetName}!${attr(cm, "ref") ?? ""}`, path: cp });
        }
      }
    } catch { failed.push(path); }
  }

  if (comments.length) {
    let text = "";
    const at: { start: number; end: number }[] = [];
    // A threaded comment is also written as a legacy note with the same text: keep one.
    const seen = new Set<string>();
    const unique = comments.filter((c) => { const k = c.where + "|" + c.text.replace(/^\[Threaded comment\][\s\S]*?Comment:\s*/i, ""); if (seen.has(k)) return false; seen.add(k); return true; });
    for (const c of unique) { const head = `${c.where}: `; at.push({ start: text.length + head.length, end: text.length + head.length + c.text.length }); text += head + c.text + "\n"; }
    parts.push({ id: "comments", label: "Comments", visibleToPerson: false, text });
    unique.forEach((c, i) => set.add({ kind: "easy-to-miss", check: "office-hidden", place: { partId: "comments", path: c.path }, reason: { code: "comment" }, text: c.text, span: at[i] }));
    addUnicodeFindings(set, text, "comments");
  }

  // Defined names that hold text instead of a cell range.
  let ntext = "";
  const names: { value: string; start: number }[] = [];
  for (const dn of kids(kid(wb, "definedNames"), "definedName")) {
    const raw = (dn.textContent ?? "").trim();
    const m = /^=?\s*"((?:[^"]|"")*)"\s*$/.exec(raw);
    if (!m) continue;
    const value = m[1].replace(/""/g, '"');
    if (!value.trim()) continue;
    const head = `${attr(dn, "name") ?? "name"}: `;
    names.push({ value, start: ntext.length + head.length });
    ntext += head + value + "\n";
  }
  if (names.length) {
    parts.push({ id: "names", label: "Defined names", visibleToPerson: false, text: ntext });
    for (const nm of names) set.add({ kind: "easy-to-miss", check: "office-hidden", place: { partId: "names", path: "xl/workbook.xml" }, reason: { code: "defined-name" }, text: nm.value, span: { start: nm.start, end: nm.start + nm.value.length } });
    addUnicodeFindings(set, ntext, "names");
  }

  await officeActive(zip, set, view.sheets[0]?.partId ?? "meta");
  await officeMetadata(zip, set, parts);

  const notes = [...(failed.length ? [failed.join(", ")] : []), ...(overLimit ? [`Cell limit: only the first ${XLSX_CELL_LIMIT.toLocaleString("en")} cells were checked.`] : [])];
  const checks: CheckRun[] = [
    { check: "office-hidden", status: failed.length || overLimit ? "failed-partly" : "ran", ...(notes.length ? { note: notes.join(" ") } : {}) },
    { check: "unicode", status: "ran" },
    { check: "instructions-rules", status: "ran" },
    { check: "active-content", status: "ran" },
    { check: "metadata", status: "ran" },
    { check: "pdf-visibility", status: "not-applicable" },
  ];
  const worksheets = sheets.length;
  const opened = worksheets && failed.length >= worksheets ? "failed" : failed.length || overLimit ? "partial" : "full";
  return { document: { name, kind: "xlsx", bytes: bytes.length, sha256, parts, opened, locked: false }, findings: set.findings, spans: set.spans, checks, office: view };
}
