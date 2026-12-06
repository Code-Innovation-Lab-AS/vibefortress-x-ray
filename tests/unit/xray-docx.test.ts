/* 079 T025: the Word reader (research R8). Every DOCX fixture item is found with the right kind, reason and headline
   counting (D-701); the clean control has nothing; the AI view's parts carry the hidden story parts. */
import { describe, expect, it } from "vitest";
import { analyseDocx } from "../../site/src/xray/formats/docx";
import { bytesOf, manifest, matches } from "../helpers/xray";

const run = (file: string) => analyseDocx(bytesOf(file), file, "");
const COUNTS: Record<string, boolean> = { "office-hidden": true, "visually-hidden": true, "invisible-chars": true, "active-content": false, "external-load": false };

describe("X-ray Word reader", () => {
  for (const f of manifest().fixtures.filter((x) => x.format === "docx" && !x.file.includes("/") && !x.refused)) {
    it(f.file, async () => {
      const { analysis } = await run(f.file);
      if (f.control) { expect(analysis.findings).toEqual([]); return; }
      for (const p of f.items) {
        const hit = analysis.findings.find((x) => matches(x, p));
        expect(hit, `${p.kind}/${p.code} ${p.text}`).toBeDefined();
        const counts = COUNTS[p.kind] ?? Boolean(p.instruction);
        expect(hit!.countsInHeadline, `${p.kind} counts`).toBe(counts);
      }
    });
  }

  it("keeps the person's text out of the hidden findings and in the visible text", async () => {
    const { analysis, visibleText } = await run("docx-hidden-run.docx");
    const hidden = analysis.findings[0].text;
    expect(visibleText).not.toContain(hidden);
    expect(analysis.document.parts.find((p) => p.id === "body")?.text).toContain(hidden);
  });

  it("gives headers, comments and metadata their own parts of the AI view", async () => {
    const labels = async (f: string) => (await run(f)).analysis.document.parts.map((p) => p.label).join(" | ");
    expect(await labels("docx-header.docx")).toMatch(/header/i);
    expect(await labels("docx-comment.docx")).toMatch(/comment/i);
    expect(await labels("docx-metadata.docx")).toMatch(/metadata|properties/i);
  });

  it("names the host of external templates and images", async () => {
    const t = (await run("docx-external-template.docx")).analysis.findings[0];
    expect(t.reason.measured?.host).toMatch(/\./);
    const i = (await run("docx-external-image.docx")).analysis.findings[0];
    expect(i.reason.measured?.host).toMatch(/\./);
  });
});

describe("X-ray Word display copy (D-730)", () => {
  it("points linked and external pictures at an embedded placeholder, keeps everything else", async () => {
    const JSZip = (await import("jszip")).default;
    const { displayCopy } = await import("../../site/src/xray/ui/docxDisplay");
    const original = bytesOf("docx-external-image.docx");
    const copy = await displayCopy(original.slice().buffer);
    expect(copy.replaced).toBeGreaterThan(0);
    const zip = await JSZip.loadAsync(copy.bytes);
    expect(zip.file("word/media/xray-placeholder.png")).not.toBeNull();
    for (const n of Object.keys(zip.files).filter((x) => x.endsWith(".rels"))) {
      const rels = await zip.file(n)!.async("string");
      for (const m of rels.match(/<Relationship\b[^>]*\/>/g) ?? []) if (!/hyperlink"/.test(m)) expect(m, n).not.toMatch(/TargetMode="External"/);
    }
    const doc = await zip.file("word/document.xml")!.async("string");
    for (const b of doc.match(/<a:blip\b[^>]*>/g) ?? []) expect(b).toMatch(/r:embed="/);
    // The analysis of the copy still sees the document's text; the clean control is untouched.
    const clean = bytesOf("docx-clean.docx");
    expect((await displayCopy(clean.slice().buffer)).replaced).toBe(0);
  });

  // T084: relationships are read as XML, so single quotes and open and close tags are handled too.
  it("replaces external pictures whatever the relationship's quoting or tag form", async () => {
    const JSZip = (await import("jszip")).default;
    const { DOMParser } = await import("@xmldom/xmldom");
    const { displayCopy } = await import("../../site/src/xray/ui/docxDisplay");
    const copy = await displayCopy(bytesOf("docx-external-image-quoted.docx").slice().buffer);
    expect(copy.replaced).toBeGreaterThan(0);
    const zip = await JSZip.loadAsync(copy.bytes);
    const rels = await zip.file("word/_rels/document.xml.rels")!.async("string");
    const els = [...(new DOMParser().parseFromString(rels, "text/xml") as unknown as Document).getElementsByTagName("Relationship")];
    expect(els.length).toBeGreaterThan(2);
    for (const el of els) {
      expect(el.getAttribute("TargetMode"), el.getAttribute("Id") ?? "").not.toBe("External");
      expect(el.getAttribute("Target") ?? "").not.toMatch(/^https?:/);
    }
    expect(els.find((e) => e.getAttribute("Id") === "rIdImg")?.getAttribute("Target")).toBe("/word/media/xray-placeholder.png");
  });

});

// T085: the central directory's sizes can lie; the limits hold on the bytes really inflated, in every path that opens a ZIP.
describe("X-ray ZIP guard on inflated bytes", () => {
  it("passes the declared listing but refuses on the real inflated size", async () => {
    const b = bytesOf("docx-size-lie.docx");
    expect(b.length).toBeLessThan(20_000);
    const { listZip } = await import("../../site/src/xray/formats/zipguard");
    expect(listZip(b).ok).toBe(true);   // the declared sizes look harmless
    const { cleanDocx } = await import("../../site/src/xray/clean/ooxml-clean");
    const { displayCopy } = await import("../../site/src/xray/ui/docxDisplay");
    await expect(run("docx-size-lie.docx")).rejects.toMatchObject({ refusal: "ratio" });
    await expect(cleanDocx(b, "docx-size-lie.docx")).rejects.toMatchObject({ refusal: "ratio" });
    await expect(displayCopy(b.slice().buffer)).rejects.toMatchObject({ refusal: "ratio" });
  });
  it("refuses an entry whose real size differs from the declared one, even under the limits", async () => {
    const JSZip = (await import("jszip")).default;
    const { lieAboutSize } = await import("../../scripts/xray-fixtures");
    const { checkInflated } = await import("../../site/src/xray/formats/zipload");
    const zip = new JSZip();
    zip.file("a.txt", "x".repeat(5000), { date: new Date(0) });
    zip.file("b.txt", "hello", { date: new Date(0) });
    const ok = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    expect((await checkInflated(ok)).entries.length).toBe(2);
    await expect(checkInflated(lieAboutSize(ok, "a.txt", 4000))).rejects.toMatchObject({ refusal: "broken" });
  });
});
