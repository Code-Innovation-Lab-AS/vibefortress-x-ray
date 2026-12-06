/* Opening a ZIP (DOCX now, PPTX and XLSX later) for the analysis, the clean copy and the Word view (T085, D-740).
   `listZip` checks what the central directory declares; declared sizes can lie and JSZip inflates the real stream, so
   every entry is inflated here once first, as a stream with a running budget: more than 300 MB in all, or more than
   100 times the file's size, stops at once. An entry whose real size differs from its declared size is refused too.
   Only then does JSZip open the file. Runs in the worker, on the page and in Node (DecompressionStream, no dependency). */
import JSZip from "jszip";
import { LIMITS } from "../core/limits";
import { ZipRefused, listZip, type ZipEntry } from "./zipguard";

const CHUNK = 64 * 1024;
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** Inflate raw DEFLATE data, counting the output; stops reading as soon as it passes `limit`. */
async function inflatedSize(data: Uint8Array, limit: number): Promise<number> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  const feeding = (async () => {
    for (let o = 0; o < data.length; o += CHUNK) await writer.write(data.subarray(o, o + CHUNK) as Uint8Array<ArrayBuffer>);
    await writer.close();
  })().catch(() => { /* the reader stopped or the data is broken: the reader's side decides */ });
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > limit) { await reader.cancel().catch(() => {}); break; }
    }
  } catch { await feeding; throw new ZipRefused("broken"); }
  await feeding;
  return n;
}

/** The guard on what the archive really holds. Resolves with the listing, or rejects with ZipRefused. */
export async function checkInflated(b: Uint8Array): Promise<{ entries: ZipEntry[]; inflated: number }> {
  const listing = listZip(b);
  if (!listing.ok) throw new ZipRefused(listing.refusal);
  const byRatio = LIMITS.zipRatio * Math.max(1, b.length);
  const budget = Math.min(LIMITS.unpackedBytes, byRatio);
  const over = () => new ZipRefused(LIMITS.unpackedBytes <= byRatio ? "too-big" : "ratio");
  let total = 0;
  for (const e of listing.entries) {
    const at = e.offset;
    if (at + 30 > b.length || u32(b, at) !== 0x04034b50) throw new ZipRefused("broken");
    const start = at + 30 + u16(b, at + 26) + u16(b, at + 28);
    if (start + e.compressed > b.length) throw new ZipRefused("broken");
    const data = b.subarray(start, start + e.compressed);
    let size: number;
    if (e.method === 0) size = e.compressed;
    else if (e.method === 8) size = e.compressed === 0 ? 0 : await inflatedSize(data, budget - total);
    else throw new ZipRefused("broken");   // JSZip reads only stored and deflated entries
    total += size;
    if (total > budget) throw over();
    if (size !== e.uncompressed) throw new ZipRefused("broken");
  }
  return { entries: listing.entries, inflated: total };
}

/** Open a ZIP after the guard: the only way X-ray's code opens one. */
export async function loadZip(b: Uint8Array): Promise<JSZip> {
  await checkInflated(b);
  return JSZip.loadAsync(b);
}
