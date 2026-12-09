/* The clean copy of an image (US5, FR-017, T054): the picture is drawn on a canvas on this device and saved again, so
   nothing but its pixels travels: no EXIF, XMP, IPTC, PNG text chunks or position. A GIF keeps its first frame as a
   PNG (a canvas cannot write GIF). Runs on the page (createImageBitmap, OffscreenCanvas). */
import type { Analysis } from "../core/types";
import { MIME, imageType } from "../formats/image";

export interface CleanedImage { bytes: Uint8Array; fileName: string; mime: string; removed: { kind: string; count: number }[] }

export async function cleanImage(bytes: Uint8Array, a: Analysis, base: string): Promise<CleanedImage> {
  const type = imageType(bytes);
  if (!type) throw new Error("not an image");
  const out = type === "gif" ? "png" : type;
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: MIME[type] }));
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d")!;
    if (out === "jpeg") { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, bitmap.width, bitmap.height); }
    ctx.drawImage(bitmap, 0, 0);
    const blob = await canvas.convertToBlob({ type: MIME[out], quality: 0.92 });
    const fields = a.findings.filter((f) => f.kind === "metadata" && f.reason.code === "image-metadata-field").length;
    const gps = a.findings.filter((f) => f.reason.code === "gps-position").length;
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()), mime: MIME[out], fileName: `${base}.xray-clean.${out === "jpeg" ? "jpg" : out}`,
      removed: [{ kind: "image-metadata", count: fields }, { kind: "gps-position", count: gps }],
    };
  } finally { bitmap.close(); }
}
