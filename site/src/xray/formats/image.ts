/* Images (US5, FR-012, research R9, T053, T054). Pure parts that run in the analysis worker and in Node: the size from
   the file's header (checked against the 40-megapixel limit before anything is decoded), PNG text chunks, metadata text
   through exifr (EXIF, XMP, IPTC), and the contrast boost that turns near-background text black for text recognition.
   Decoding and drawing happen on the page (createImageBitmap, a canvas); recognition in the OCR worker. */
import exifr from "exifr";
import { FindingSet, addUnicodeFindings } from "../core/findings";
import { LIMITS } from "../core/limits";
import type { Analysis, CheckRun, Part } from "../core/types";
import { S } from "../core/strings";

export type ImageType = "png" | "jpeg" | "gif" | "webp";
const u16be = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32be = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const u16le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u24le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);

export function imageType(b: Uint8Array): ImageType | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  return null;
}
export const MIME: Record<ImageType, string> = { png: "image/png", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

/** Width and height from the header, without decoding (null when the header cannot be read). */
export function imageSize(b: Uint8Array): { type: ImageType; width: number; height: number } | null {
  const type = imageType(b);
  if (!type) return null;
  if (type === "png") return b.length >= 24 ? { type, width: u32be(b, 16), height: u32be(b, 20) } : null;
  if (type === "gif") return b.length >= 10 ? { type, width: u16le(b, 6), height: u16le(b, 8) } : null;
  if (type === "webp") {
    const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (kind === "VP8X" && b.length >= 30) return { type, width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
    if (kind === "VP8 " && b.length >= 30) return { type, width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
    if (kind === "VP8L" && b.length >= 25) { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { type, width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }; }
    return null;
  }
  // JPEG: walk the segments to the first start-of-frame.
  let o = 2;
  while (o + 9 < b.length) {
    if (b[o] !== 0xff) return null;
    const m = b[o + 1];
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01 || m === 0xff) { o += m === 0xff ? 1 : 2; continue; }
    if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type, width: u16be(b, o + 7), height: u16be(b, o + 5) };
    o += 2 + u16be(b, o + 2);
  }
  return null;
}
export const overPixelLimit = (s: { width: number; height: number }) => s.width * s.height > LIMITS.imagePixels;

/** PNG text chunks: tEXt (Latin-1), zTXt (deflated Latin-1) and iTXt (UTF-8, maybe deflated). Keyword and text. */
export async function pngTextChunks(b: Uint8Array): Promise<{ chunk: string; keyword: string; text: string }[]> {
  const out: { chunk: string; keyword: string; text: string }[] = [];
  if (imageType(b) !== "png") return out;
  const latin1 = new TextDecoder("latin1"), utf8 = new TextDecoder();
  let o = 8;
  while (o + 12 <= b.length) {
    const len = u32be(b, o);
    const type = String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]);
    const data = b.subarray(o + 8, Math.min(b.length, o + 8 + len));
    o += 12 + len;
    if (type === "IEND") break;
    if (type !== "tEXt" && type !== "zTXt" && type !== "iTXt") continue;
    const nul = data.indexOf(0);
    if (nul < 0) continue;
    const keyword = latin1.decode(data.subarray(0, nul));
    try {
      if (type === "tEXt") out.push({ chunk: type, keyword, text: latin1.decode(data.subarray(nul + 1)) });
      else if (type === "zTXt") out.push({ chunk: type, keyword, text: latin1.decode(await inflate(data.subarray(nul + 2))) });
      else {
        const compressed = data[nul + 1] === 1;
        let p = nul + 3;
        const langEnd = data.indexOf(0, p); if (langEnd < 0) continue;
        const keyEnd = data.indexOf(0, langEnd + 1); if (keyEnd < 0) continue;
        p = keyEnd + 1;
        const body = data.subarray(p);
        out.push({ chunk: type, keyword, text: utf8.decode(compressed ? await inflate(body) : body) });
      }
    } catch { /* a broken chunk: skipped, the rest is still read */ }
  }
  return out;
}

/** zlib inflate with a limit (a text chunk is never allowed to unpack past 5 MB). */
async function inflate(data: Uint8Array, limit = 5 * 1024 * 1024): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate");
  const writer = ds.writable.getWriter();
  void writer.write(data as Uint8Array<ArrayBuffer>).then(() => writer.close()).catch(() => {});
  const reader = ds.readable.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > limit) { await reader.cancel().catch(() => {}); throw new Error("text chunk too large"); }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.byteLength; }
  return out;
}

/** Fields whose value is free text a person or a program wrote: words are counted and the instruction rules run. */
const FREE_TEXT = new Set([
  "ImageDescription", "UserComment", "XPComment", "XPTitle", "XPSubject", "XPKeywords", "XPAuthor", "Artist", "Copyright",
  "description", "title", "subject", "creator", "rights", "Headline", "Caption", "Caption-Abstract", "Keywords", "ObjectName", "Writer-Editor",
  "Byline", "Credit", "Source", "SpecialInstructions", "Instructions", "UsageTerms", "Label", "Comment", "Description", "Software",
]);
/** Fields that identify the device or the program but are not free text. */
const IDENTIFYING = new Set(["Make", "Model", "LensModel", "SerialNumber", "BodySerialNumber", "OwnerName", "CameraOwnerName", "HostComputer", "CreatorTool", "DateTimeOriginal"]);

export interface MetaField { field: string; value: string; source: string; freeText: boolean }

const textOf = (v: unknown): string | null => {
  if (v == null) return null;
  if (typeof v === "string") return v.replace(/\0+$/g, "").trim() || null;
  if (typeof v === "number") return String(v);
  if (v instanceof Uint8Array) {
    // EXIF UserComment: an 8-byte character code, then the text.
    const code = new TextDecoder("latin1").decode(v.subarray(0, 8));
    const body = v.subarray(8);
    const s = code.startsWith("UNICODE") ? new TextDecoder("utf-16be").decode(body) : new TextDecoder().decode(code.startsWith("ASCII") || code.startsWith("\0") ? body : v);
    return s.replace(/\0+$/g, "").trim() || null;
  }
  if (Array.isArray(v)) { const parts = v.map(textOf).filter(Boolean); return parts.length ? parts.join("; ") : null; }
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("value" in o) return textOf(o.value);
    const vals = Object.values(o).map(textOf).filter(Boolean);
    return vals.length ? vals.join("; ") : null;
  }
  return null;
};

/** Every text field of an image's metadata, plus GPS as a position. */
export async function imageMetadata(b: Uint8Array): Promise<{ fields: MetaField[]; gps: { latitude: number; longitude: number } | null }> {
  const fields: MetaField[] = [];
  let gps: { latitude: number; longitude: number } | null = null;
  let parsed: Record<string, Record<string, unknown> | undefined> | undefined;
  try {
    parsed = await exifr.parse(b, { tiff: true, ifd0: {}, exif: true, gps: true, xmp: true, iptc: true, icc: false, jfif: false, ihdr: false, userComment: true, mergeOutput: false, translateValues: false, reviveValues: false, sanitize: true });
  } catch { parsed = undefined; }
  const seen = new Set<string>();
  const push = (field: string, v: unknown, source: string) => {
    const value = textOf(v);
    if (!value) return;
    const key = `${field}|${value}`;
    if (seen.has(key)) return;
    seen.add(key);
    fields.push({ field, value, source, freeText: FREE_TEXT.has(field) });
  };
  for (const [seg, tags] of Object.entries(parsed ?? {})) {
    if (!tags) continue;
    if (seg === "userComment") { push("UserComment", tags, "EXIF"); continue; }   // exifr gives it a segment of its own
    if (typeof tags !== "object") continue;
    if (seg === "gps") {
      const t = tags as Record<string, unknown>;
      const lat = t.latitude as number | undefined, lon = t.longitude as number | undefined;
      if (typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon)) gps = { latitude: lat, longitude: lon };
      continue;
    }
    // XMP arrives as one object per namespace (dc, photoshop, ...); EXIF as ifd0 and exif; IPTC as iptc.
    const source = seg === "ifd0" || seg === "exif" ? "EXIF" : seg === "iptc" ? "IPTC" : seg === "ifd1" || seg === "interop" ? "EXIF" : "XMP";
    for (const [field, v] of Object.entries(tags)) {
      if (!FREE_TEXT.has(field) && !IDENTIFYING.has(field)) continue;
      // Windows XP fields (XPComment, XPTitle, ...) are UTF-16LE bytes.
      push(field, field.startsWith("XP") && v instanceof Uint8Array ? new TextDecoder("utf-16le").decode(v) : v, source);
    }
  }
  for (const c of await pngTextChunks(b)) {
    if (c.keyword === "XML:com.adobe.xmp") continue;   // XMP in a PNG is read by exifr above
    const value = c.text.replace(/\0+$/g, "").trim();
    if (value) { const key = `${c.keyword}|${value}`; if (!seen.has(key)) { seen.add(key); fields.push({ field: c.keyword, value, source: `PNG ${c.chunk}`, freeText: true }); } }
  }
  return { fields, gps };
}

/** The analysis of an image without text recognition: its metadata text, checked like any other hidden text. */
export async function analyseImage(b: Uint8Array, name: string, sha256: string, ocr: "skipped" | "pending" = "skipped"): Promise<Analysis> {
  const size = imageSize(b);
  const set = new FindingSet();
  const parts: Part[] = [];
  const { fields, gps } = await imageMetadata(b);
  if (fields.length || gps) {
    let text = "";
    for (const f of fields) {
      const line = `${f.field} (${f.source}): ${f.value}`;
      const start = text.length;
      text += line + "\n";
      set.add({ kind: "metadata", check: "image-metadata", place: { partId: "meta" }, reason: { code: "image-metadata-field", measured: { field: f.field } }, text: f.value, words: f.freeText ? undefined : 0, span: { start: start + line.length - f.value.length, end: start + line.length } });
    }
    if (gps) {
      const pos = `${gps.latitude.toFixed(5)}, ${gps.longitude.toFixed(5)}`;
      const line = `GPS position: ${pos}`;
      const start = text.length;
      text += line + "\n";
      set.add({ kind: "metadata", check: "image-metadata", place: { partId: "meta" }, reason: { code: "gps-position" }, text: pos, words: 0, span: { start: start + line.length - pos.length, end: start + line.length } });
    }
    parts.push({ id: "meta", label: S.partImageMetadata, visibleToPerson: false, text });
    addUnicodeFindings(set, text, "meta");
  }
  const checks: CheckRun[] = [
    { check: "image-metadata", status: "ran" },
    { check: "image-text", status: ocr === "pending" ? "ran" : "skipped", ...(ocr === "pending" ? {} : { note: S.noteOcrNotLoaded }) },
    { check: "unicode", status: "ran" },
    { check: "instructions-rules", status: "ran" },
  ];
  return { document: { name, kind: "image", bytes: b.length, sha256, parts, opened: size ? "full" : "failed", locked: false }, findings: set.findings, spans: set.spans, checks };
}

/** The contrast boost before recognition (research R9): grey, a histogram stretch, then a local adaptive threshold, so
    text a few levels away from its background becomes black on white. RGBA in, RGBA out (black or white). */
export function boostContrast(data: Uint8ClampedArray | Uint8Array, width: number, height: number): Uint8ClampedArray {
  const n = width * height;
  const grey = new Float32Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0, o = 0; i < n; i++, o += 4) {
    const a = data[o + 3] / 255;
    const v = a * (0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]) + (1 - a) * 255;
    grey[i] = v;
    hist[Math.min(255, Math.round(v))]++;
  }
  // Stretch between the 0.5th and 99.5th percentiles.
  const cut = n * 0.005;
  let lo = 0, hi = 255, acc = 0;
  for (; lo < 255; lo++) { acc += hist[lo]; if (acc > cut) break; }
  acc = 0;
  for (; hi > 0; hi--) { acc += hist[hi]; if (acc > cut) break; }
  const span = hi - lo;
  if (span > 0) for (let i = 0; i < n; i++) grey[i] = Math.max(0, Math.min(255, ((grey[i] - lo) / span) * 255));
  // Integral images of values and squares, for the local mean and spread in a window around each pixel.
  const W = width + 1;
  const sum = new Float64Array(W * (height + 1)), sq = new Float64Array(W * (height + 1));
  for (let y = 0; y < height; y++) {
    let rs = 0, rq = 0;
    for (let x = 0; x < width; x++) {
      const v = grey[y * width + x];
      rs += v; rq += v * v;
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + rs;
      sq[(y + 1) * W + x + 1] = sq[y * W + x + 1] + rq;
    }
  }
  const r = Math.max(8, Math.round(Math.min(width, height) / 24));
  const out = new Uint8ClampedArray(n * 4);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(height, y + r + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(width, x + r + 1);
      const count = (x1 - x0) * (y1 - y0);
      const s = sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0];
      const q = sq[y1 * W + x1] - sq[y0 * W + x1] - sq[y1 * W + x0] + sq[y0 * W + x0];
      const mean = s / count;
      const sd = Math.sqrt(Math.max(0, q / count - mean * mean));
      const v = grey[y * width + x];
      const ink = v < mean - Math.max(1.5, 0.12 * sd) && sd > 0.4;
      const o = (y * width + x) * 4;
      const c = ink ? 0 : 255;
      out[o] = out[o + 1] = out[o + 2] = c; out[o + 3] = 255;
    }
  }
  return out;
}
