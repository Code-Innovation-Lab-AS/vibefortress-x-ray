/* The clean copy of a PDF (FR-017, D-702): a new file made of one picture per page, written with pdf-lib. Nothing of
   the original file is copied, so no text layer, script, attachment, form, link or metadata can travel with it. The
   pictures are made on the page (pdf.js draws each page to a canvas at 150 or 300 dpi); this file only assembles them,
   so it runs in Node for the tests. Producer and Creator are empty and no XMP metadata is written. */
import { PDFDocument } from "pdf-lib";

export interface PageImage {
  /** The page's size in points, as the original's crop box. */
  widthPt: number;
  heightPt: number;
  /** An encoded picture of the page. */
  bytes: Uint8Array;
  format: "jpeg" | "png";
}

export async function rebuildPdf(pages: PageImage[]): Promise<Uint8Array> {
  if (!pages.length) throw new Error("no pages");
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (const p of pages) {
    const img = p.format === "jpeg" ? await doc.embedJpg(p.bytes) : await doc.embedPng(p.bytes);
    const page = doc.addPage([p.widthPt, p.heightPt]);
    page.drawImage(img, { x: 0, y: 0, width: p.widthPt, height: p.heightPt });
  }
  doc.setProducer("");
  doc.setCreator("");
  return doc.save({ useObjectStreams: false });
}

/** Removed kinds for the summary: a rebuilt file drops all of them, whatever the original held. */
export const PDF_REMOVED_KINDS = ["text-layer", "script", "attachment", "form", "metadata", "pages-left-out"] as const;

/** Few colours (a text page, a diagram) look sharper and weigh less as PNG; photos as JPEG. Samples about 4,000 pixels. */
export function fewColours(rgba: Uint8ClampedArray, limit = 48): boolean {
  const seen = new Set<number>();
  const px = rgba.length / 4;
  const step = Math.max(1, Math.floor(px / 4000));
  for (let i = 0; i < px; i += step) {
    const o = i * 4;
    seen.add(((rgba[o] >> 3) << 10) | ((rgba[o + 1] >> 3) << 5) | (rgba[o + 2] >> 3));
    if (seen.size > limit) return false;
  }
  return true;
}
