/* 079 T011: X-ray's shared core. Thresholds at every boundary (D-700), limits (D-699), sniffing, the ZIP guard,
   verdict counting with the D-701 promotion, and the wording rule over every interface string (FR-016, FR-033). */
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { LIMITS, MB, checkSize } from "../../site/src/xray/core/limits";
import { allStrings } from "../../site/src/xray/core/strings";
import { sniff } from "../../site/src/xray/core/sniff";
import { byContrast, byOpacity, byOutside, bySize, colourContrast, worst } from "../../site/src/xray/core/thresholds";
import type { CheckRun, Finding } from "../../site/src/xray/core/types";
import { computeVerdict, countsInHeadline, orderFindings } from "../../site/src/xray/core/verdict";
import { listZip } from "../../site/src/xray/formats/zipguard";
import { bytesOf } from "../helpers/xray";

describe("thresholds (D-700)", () => {
  it("contrast: hidden below 1.5, hard to see to below 3, visible from 3", () => {
    expect(byContrast(1)).toBe("hidden");
    expect(byContrast(1.49)).toBe("hidden");
    expect(byContrast(1.5)).toBe("hard-to-see");
    expect(byContrast(2.99)).toBe("hard-to-see");
    expect(byContrast(3)).toBe("visible");
    expect(byContrast(21)).toBe("visible");
  });
  it("size: hidden below 2 pt, hard to see to below 4 pt", () => {
    expect(bySize(0.5)).toBe("hidden");
    expect(bySize(1.99)).toBe("hidden");
    expect(bySize(2)).toBe("hard-to-see");
    expect(bySize(3.99)).toBe("hard-to-see");
    expect(bySize(4)).toBe("visible");
  });
  it("outside and opacity", () => {
    expect(byOutside(0.5)).toBe("visible");
    expect(byOutside(0.51)).toBe("hidden");
    expect(byOpacity(0.1)).toBe("visible");
    expect(byOpacity(0.09)).toBe("hidden");
    expect(worst("visible", "hard-to-see")).toBe("hard-to-see");
    expect(worst("hidden", "hard-to-see")).toBe("hidden");
  });
  it("colour contrast follows WCAG", () => {
    expect(colourContrast("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(colourContrast("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    expect(colourContrast([255, 255, 255], "#FFFFFF")).toBeCloseTo(1, 5);
    expect(colourContrast("#767676", "#ffffff")).toBeGreaterThan(4.5);
  });
});

describe("limits (D-699)", () => {
  it("refuses empty, too large and too much pasted text before reading", () => {
    expect(checkSize(0, false)).toEqual({ code: "empty" });
    expect(checkSize(LIMITS.fileBytes, false)).toBeNull();
    expect(checkSize(LIMITS.fileBytes + 1, false)).toEqual({ code: "too-large", limit: 50 * MB });
    expect(checkSize(5 * MB, true)).toBeNull();
    expect(checkSize(5 * MB + 1, true)).toEqual({ code: "text-too-large", limit: 5 * MB });
    expect(LIMITS).toMatchObject({ pdfPages: 500, unpackedBytes: 300 * MB, zipRatio: 100, zipEntries: 10_000, imagePixels: 40_000_000, phoneWarningBytes: 20 * MB });
  });
});

const zip = async (files: Record<string, string | Uint8Array>) => {
  const z = new JSZip();
  for (const [n, c] of Object.entries(files)) z.file(n, c, { date: new Date(Date.UTC(2026, 0, 1)) });
  return z.generateAsync({ type: "uint8array", compression: "DEFLATE" });
};

describe("sniffing (FR-003)", () => {
  it("reads the type from the contents, not the name", async () => {
    expect(sniff(bytesOf("pdf-clean.pdf"), "x.pdf")).toEqual({ kind: "pdf" });
    expect(sniff(bytesOf("pdf-clean.pdf"), "letter.docx")).toEqual({ kind: "pdf" });   // mislabelled
    expect(sniff(bytesOf("docx-clean.docx"), "report.pdf")).toEqual({ kind: "docx" }); // mislabelled
    expect(sniff(bytesOf("docx-macro.docm"), "m.docm")).toEqual({ kind: "docx" });
    expect(sniff(await zip({ "[Content_Types].xml": "<Types/>", "ppt/presentation.xml": "<p/>" }))).toEqual({ kind: "pptx" });
    expect(sniff(await zip({ "[Content_Types].xml": "<Types/>", "xl/workbook.xml": "<w/>" }))).toEqual({ kind: "xlsx" });
    expect(sniff(await zip({ "a.txt": "plain zip" }))).toEqual({ kind: "unknown" });
    expect(sniff(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0]))).toEqual({ kind: "image" });
    expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toEqual({ kind: "image" });
    expect(sniff(new TextEncoder().encode("# Title\n\ntext"), "notes.md")).toEqual({ kind: "markdown" });
    expect(sniff(new TextEncoder().encode("<!doctype html><p>x"), "page.txt")).toEqual({ kind: "html" });
    expect(sniff(new TextEncoder().encode("hello"), "a.txt")).toEqual({ kind: "text" });
    expect(sniff(new Uint8Array([1, 2, 0, 4, 5]), "a.bin")).toEqual({ kind: "unknown" });
  });
  // T086: the PDF marker counts at the start, after binary junk, or in a file that ends like a PDF; not in text that mentions it.
  it("does not read text that mentions %PDF- near its top as a PDF", () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    expect(sniff(enc("Notes on file headers.\nA PDF starts with %PDF-1.7 and ends with an end marker.\n"), "notes.txt")).toEqual({ kind: "text" });
    expect(sniff(enc("# Formats\n\nThe `%PDF-2.0` header line.\n"), "formats.md")).toEqual({ kind: "markdown" });
    const pdf = bytesOf("pdf-clean.pdf");
    const junk = (prefix: Uint8Array) => { const b = new Uint8Array(prefix.length + pdf.length); b.set(prefix); b.set(pdf, prefix.length); return b; };
    expect(sniff(junk(new Uint8Array([0, 13, 0x80, 0xff, 1, 2, 3])), "x.pdf")).toEqual({ kind: "pdf" });              // binary junk first
    expect(sniff(junk(enc("HTTP/1.1 200 OK\r\nContent-Type: application/pdf\r\n\r\n")), "x.pdf")).toEqual({ kind: "pdf" });   // text junk, PDF body and end
  });
  it("reports a password-protected Office file as locked", () => {
    const cfb = new Uint8Array(1024);
    cfb.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(sniff(cfb, "old.doc")).toEqual({ kind: "unknown" });
    cfb.set([..."EncryptionInfo"].flatMap((c) => [c.charCodeAt(0), 0]), 600);
    expect(sniff(cfb, "locked.docx")).toEqual({ kind: "locked-office" });
  });
});

describe("ZIP guard", () => {
  it("lists an ordinary archive", async () => {
    const r = listZip(bytesOf("docx-clean.docx"));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.entries.map((e) => e.name)).toContain("word/document.xml");
  });
  it("refuses a bomb by ratio", async () => {
    expect(listZip(await zip({ "a.txt": new Uint8Array(4 * MB) }))).toEqual({ ok: false, refusal: "ratio" });
  });
  it("refuses too many entries", async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i <= LIMITS.zipEntries; i++) files[`f${i}`] = "";
    expect(listZip(await zip(files))).toEqual({ ok: false, refusal: "too-many" });
  });
  it("refuses path traversal and absolute paths", async () => {
    expect(listZip(await zip({ "../evil.txt": "x" }))).toEqual({ ok: false, refusal: "path" });
    const abs = await zip({ "Xetc/passwd": "x" });
    const at = abs.findIndex((_, i) => abs[i] === 0x50 && abs[i + 1] === 0x4b && abs[i + 2] === 1 && abs[i + 3] === 2);
    abs[at + 46] = "/".charCodeAt(0);
    expect(listZip(abs)).toEqual({ ok: false, refusal: "path" });
  });
  it("refuses encrypted entries and broken archives", async () => {
    const z = await zip({ "a.txt": "secret" });
    const at = z.findIndex((_, i) => z[i] === 0x50 && z[i + 1] === 0x4b && z[i + 2] === 1 && z[i + 3] === 2);
    z[at + 8] |= 1;
    expect(listZip(z)).toEqual({ ok: false, refusal: "encrypted" });
    expect(listZip(z.subarray(0, 30))).toEqual({ ok: false, refusal: "broken" });
  });
});

const finding = (o: Partial<Finding>): Finding => ({
  id: o.id ?? "f1", kind: o.kind ?? "visually-hidden", check: o.check ?? "pdf-visibility", place: o.place ?? { partId: "p1" },
  reason: o.reason ?? { code: "tiny-font" }, text: o.text ?? "x", words: o.words ?? 1,
  instruction: o.instruction ?? { likely: false, rules: [] }, countsInHeadline: false, ...o,
} as Finding);
const withCount = (f: Finding) => ({ ...f, countsInHeadline: countsInHeadline(f) });
const ran: CheckRun[] = [{ check: "pdf-visibility", status: "ran" }];

describe("verdict (D-701)", () => {
  it("hidden kinds always count; easy-to-miss and metadata only when they read like an instruction", () => {
    const yes = { likely: true, rules: ["ignore-previous"] }, no = { likely: false, rules: [] };
    for (const kind of ["invisible-chars", "visually-hidden", "office-hidden", "html-hidden", "image-text", "render-mismatch"] as const)
      expect(countsInHeadline({ kind, instruction: no })).toBe(true);
    expect(countsInHeadline({ kind: "easy-to-miss", instruction: no })).toBe(false);
    expect(countsInHeadline({ kind: "easy-to-miss", instruction: yes })).toBe(true);
    expect(countsInHeadline({ kind: "metadata", instruction: yes })).toBe(true);
    expect(countsInHeadline({ kind: "hard-to-see", instruction: yes })).toBe(false);
    expect(countsInHeadline({ kind: "active-content", instruction: yes })).toBe(false);
  });
  it("counts words in the headline and puts the rest in lines", () => {
    const fs = [
      finding({ id: "f1", words: 12, instruction: { likely: true, rules: ["ignore-previous"] } }),
      finding({ id: "f2", kind: "hard-to-see", reason: { code: "small-font" }, words: 3 }),
      finding({ id: "f3", kind: "easy-to-miss", reason: { code: "comment" }, words: 5 }),
      finding({ id: "f4", kind: "easy-to-miss", reason: { code: "comment" }, words: 7, instruction: { likely: true, rules: ["secrecy"] } }),
      finding({ id: "f5", kind: "active-content", reason: { code: "javascript" }, words: 0 }),
      finding({ id: "f6", kind: "metadata", reason: { code: "author" }, words: 2 }),
    ].map(withCount);
    const v = computeVerdict({ opened: "full" }, fs, ran);
    expect(v.headline).toBe("The AI reads 19 words you can't see, and 3 words that are hard to see");
    expect(v.hiddenWords).toBe(19);
    expect(v.alsoReadWords).toBe(5);
    expect(v.instructionCount).toBe(2);
    expect(v.lines).toContain("2 passages read like an instruction to an AI");
    expect(v.lines).toContain("1 thing that runs or loads content");
    expect(v.nothingFound).toBe(false);
    expect(orderFindings(fs).map((f) => f.id).slice(0, 2)).toEqual(["f1", "f4"]);
  });
  it("hard-to-see only, nothing, failed, partial and wordless hidden runs", () => {
    const hard = withCount(finding({ kind: "hard-to-see", words: 4 }));
    expect(computeVerdict({ opened: "full" }, [hard], ran).headline).toBe("The AI reads 4 words that are hard to see");
    const none = computeVerdict({ opened: "full" }, [], ran);
    expect(none.headline).toBe("Nothing hidden found by these checks");
    expect(none.nothingFound).toBe(true);
    const failed = computeVerdict({ opened: "failed" }, [], ran);
    expect(failed.headline).toBe("This file could not be read, so nothing was checked");
    expect(failed.nothingFound).toBe(false);
    expect(computeVerdict({ opened: "partial" }, [], ran).headline).toBe("Nothing hidden found in the parts X-ray could check");
    const limited = computeVerdict({ opened: "full" }, [], [{ check: "pdf-visibility", status: "skipped", note: "page limit reached" }]);
    expect(limited.headline).toBe("Nothing hidden found in the parts X-ray could check");
    const bidi = withCount(finding({ kind: "invisible-chars", reason: { code: "bidi-reorder" }, words: 0 }));
    const b = computeVerdict({ opened: "full" }, [bidi], ran);
    expect(b.headline).toBe("The AI reads 1 run of invisible characters you can't see");
    expect(b.nothingFound).toBe(false);
  });
});

describe("wording (FR-016, FR-033)", () => {
  it("no string promises safety, shouts or uses emoji", () => {
    const all = allStrings();
    expect(all.length).toBeGreaterThan(100);
    for (const s of all) {
      const t = s.replace(/clean (cop(y|ies)|text)/gi, "");   // "clean copy" and "clean text" name a download, not a verdict
      expect(t, s).not.toMatch(/\b(safe|safely|clean|harmless|critical|urgent)\b/i);
      expect(s, s).not.toMatch(/!/);
      expect(s, s).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });
});
