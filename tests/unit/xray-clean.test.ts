/* 079 T037: the clean copies (FR-017, SC-007). Every Word fixture and the invoice example is cleaned and checked again:
   none of the removed kinds remains and the visible text is the original's (without its invisible characters). Pasted
   text keeps emoji, Arabic and CJK; look-alikes change only on request. A PDF rebuilt from page pictures has no text,
   scripts, attachments, forms or metadata. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import JSZip from "jszip";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { stripInvisible } from "../../site/src/xray/checks/unicode";
import { cleanDocx } from "../../site/src/xray/clean/ooxml-clean";
import { fewColours, rebuildPdf } from "../../site/src/xray/clean/pdf-rebuild";
import { cleanText } from "../../site/src/xray/clean/text-clean";
import type { Finding } from "../../site/src/xray/core/types";
import { analyseDocx } from "../../site/src/xray/formats/docx";
import { FIXTURES, analyseBytes, bytesOf, manifest, openPdfNode } from "../helpers/xray";

const EXAMPLES = join(FIXTURES, "../../../site/public/tools/x-ray/examples");
/** What a Word clean copy must not show again. Visible kinds (hard to see, headers, footnotes, text boxes) stay. */
const REMOVED_KINDS = new Set(["office-hidden", "visually-hidden", "invisible-chars", "metadata", "active-content", "external-load"]);
const REMOVED_CODES = new Set(["tracked-deletion", "moved-from", "comment", "alt-text", "tracked-insertion"]);
const removedKind = (f: Finding) => REMOVED_KINDS.has(f.kind) || REMOVED_CODES.has(f.reason.code);

async function roundTrip(name: string, bytes: Uint8Array) {
  const before = await analyseDocx(bytes, name, "");
  const clean = await cleanDocx(bytes, name);
  const after = await analyseDocx(clean.bytes, clean.fileName, "");
  return { before, after, clean };
}

describe("X-ray Word clean copy", () => {
  const files = manifest().fixtures.filter((x) => x.format === "docx" && !x.file.includes("/") && !x.refused).map((x) => x.file);
  for (const file of files) {
    it(file, async () => {
      const { before, after, clean } = await roundTrip(file, bytesOf(file));
      expect(after.analysis.document.opened).toBe("full");
      expect(after.analysis.findings.filter(removedKind).map((f) => `${f.kind}/${f.reason.code}: ${f.text}`)).toEqual([]);
      expect(after.visibleText).toBe(stripInvisible(before.visibleText).text);
      expect(clean.fileName).toMatch(/\.xray-clean\.docx$/);
      if (before.analysis.findings.some(removedKind)) expect(clean.removed.length).toBeGreaterThan(0);
    });
  }

  it("the invoice example", async () => {
    const b = new Uint8Array(readFileSync(join(EXAMPLES, "invoice.docx")));
    const { before, after, clean } = await roundTrip("invoice.docx", b);
    expect(before.analysis.findings.filter(removedKind).length).toBeGreaterThan(2);
    expect(after.analysis.findings.filter(removedKind)).toEqual([]);
    expect(after.visibleText).toBe(stripInvisible(before.visibleText).text);
    expect(clean.removed.map((r) => r.kind)).toEqual(expect.arrayContaining(["hidden-run", "comment", "invisible-chars", "metadata"]));
  });

  it("turns a .docm into a .docx without the macro project", async () => {
    const { clean } = await roundTrip("docx-macro.docm", bytesOf("docx-macro.docm"));
    expect(clean.fileName).toBe("docx-macro.xray-clean.docx");
    const zip = await JSZip.loadAsync(clean.bytes);
    expect(Object.keys(zip.files).some((p) => /vba/i.test(p))).toBe(false);
    const ct = await zip.file("[Content_Types].xml")!.async("string");
    expect(ct).not.toMatch(/macroEnabled|vbaProject/i);
    expect(ct).toContain("wordprocessingml.document.main+xml");
    expect(await zip.file("word/_rels/document.xml.rels")!.async("string")).not.toMatch(/vbaProject/);
  });

  it("accepts tracked insertions and drops deletions", async () => {
    const { before, clean } = await roundTrip("docx-tracked.docx", bytesOf("docx-tracked.docx"));
    const xml = await (await JSZip.loadAsync(clean.bytes)).file("word/document.xml")!.async("string");
    expect(xml).not.toMatch(/<w:(del|ins|delText)\b/);
    expect(clean.removed.find((r) => r.kind === "deleted-text")?.count).toBeGreaterThan(0);
    expect(before.analysis.findings.some((f) => f.reason.code === "tracked-deletion")).toBe(true);
  });

  it("removes outside template and image links but leaves no dangling reference", async () => {
    for (const file of ["docx-external-template.docx", "docx-external-image.docx"]) {
      const { clean } = await roundTrip(file, bytesOf(file));
      const zip = await JSZip.loadAsync(clean.bytes);
      for (const p of Object.keys(zip.files).filter((x) => x.endsWith(".rels"))) expect(await zip.file(p)!.async("string")).not.toMatch(/TargetMode="External"/);
      const all = await Promise.all(Object.keys(zip.files).filter((x) => x.endsWith(".xml")).map((p) => zip.file(p)!.async("string")));
      expect(all.join("\n")).not.toMatch(/r:(link|id)="rId(Img|Tpl|Template)/);
      expect(all.join("\n")).not.toMatch(/attachedTemplate/);
    }
  });

  it("refuses a file the ZIP guard refuses", async () => {
    await expect(cleanDocx(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]), "x.docx")).rejects.toThrow(/refused/);
  });
});

describe("X-ray text clean copy", () => {
  const texts = manifest().fixtures.filter((x) => x.format === "text");
  for (const f of texts) {
    it(f.file, async () => {
      const original = new TextDecoder().decode(bytesOf(f.file));
      const c = cleanText(original);
      const after = await analyseBytes(f.file, new TextEncoder().encode(c.text));
      if (f.control) { expect(c.text).toBe(original); expect(c.removed).toEqual([]); return; }
      expect(after.filter((x) => x.kind === "invisible-chars" && x.reason.code !== "mixed-script")).toEqual([]);
    });
  }

  it("replaces look-alike letters only when asked", () => {
    const original = new TextDecoder().decode(bytesOf("text-mixed-script.txt"));
    expect(cleanText(original).text).toBe(original);
    const c = cleanText(original, true);
    expect(c.text).not.toBe(original);
    expect(c.removed.find((r) => r.kind === "lookalike")?.count).toBeGreaterThan(0);
    expect([...c.text].some((ch) => /[Ѐ-ӿͰ-Ͽ]/.test(ch))).toBe(false);
  });

  it("keeps emoji sequences, flags and Arabic joiners", () => {
    const s = "Family 👨‍👩‍👧 and 🏴󠁧󠁢󠁳󠁣󠁴󠁿, Persian می‌خواهم.";
    expect(cleanText(s).text).toBe(s);
  });
});

// A minimal PNG writer for synthetic page pictures (RGB, no filter).
function crc32(b: Uint8Array): number {
  let c = ~0;
  for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c >>> 0;
}
function png(w: number, h: number, px: (x: number, y: number) => [number, number, number]): Uint8Array {
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13); const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 2;
  const raw = new Uint8Array(h * (1 + w * 3));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(px(x, y), y * (1 + w * 3) + 1 + x * 3);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array())];
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0;
  for (const p of parts) { all.set(p, o); o += p.length; }
  return all;
}

describe("X-ray PDF clean copy", () => {
  it("is pictures only: no text, scripts, attachments, forms or metadata", async () => {
    const page = png(62, 88, (x, y) => (y % 10 < 2 && x > 5 && x < 56 ? [20, 20, 20] : [255, 255, 255]));
    const out = await rebuildPdf([
      { widthPt: 595.28, heightPt: 841.89, bytes: page, format: "png" },
      { widthPt: 612, heightPt: 792, bytes: page, format: "png" },
    ]);
    const raw = new TextDecoder("latin1").decode(out);
    for (const bad of ["/JavaScript", "/OpenAction", "/EmbeddedFiles", "/AcroForm", "/Metadata", "/AA", "/URI", "/Launch"]) expect(raw, bad).not.toContain(bad);
    expect(raw.match(/\/Annots\s*\[[^\]]*\]/g)?.every((a) => /\[\s*\]/.test(a)) ?? true).toBe(true);   // pdf-lib writes an empty list
    const pdf = await openPdfNode(out);
    try {
      expect(pdf.numPages).toBe(2);
      const [w, h] = (await pdf.getPage(2)).view.slice(2);
      expect([w, h]).toEqual([612, 792]);
      for (let p = 1; p <= 2; p++) {
        const pg = await pdf.getPage(p);
        expect((await pg.getTextContent()).items).toEqual([]);
        const ops = (await pg.getOperatorList()).fnArray;
        expect(ops).not.toContain(pdfjs.OPS.showText);
        expect(ops).toContain(pdfjs.OPS.paintImageXObject);
      }
      const meta = await pdf.getMetadata();
      const info = meta.info as Record<string, unknown>;
      expect(info.Producer ?? "").toBe("");
      expect(info.Creator ?? "").toBe("");
      expect(info.Author).toBeUndefined();
      expect(meta.metadata).toBeNull();
    } finally { await pdf.loadingTask.destroy(); }
  });

  it("chooses PNG for few colours and JPEG for photos", () => {
    const flat = new Uint8ClampedArray(400 * 400 * 4).fill(255);
    expect(fewColours(flat)).toBe(true);
    const noisy = flat.map((_, i) => (i * 2654435761) >>> 24);
    expect(fewColours(noisy)).toBe(false);
  });
});
