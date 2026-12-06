/* Reads a ZIP's central directory and refuses dangerous archives before anything is inflated (D-699, D-716):
   more than 10,000 entries, more than 300 MB unpacked, a ratio above 100:1, names that leave the archive, encrypted entries.
   The declared sizes can lie, so `formats/zipload.ts` checks the same limits again on the bytes really inflated (T085). */
import { LIMITS } from "../core/limits";

export interface ZipEntry { name: string; compressed: number; uncompressed: number; encrypted: boolean; method: number; offset: number }
export type ZipRefusal = "too-many" | "too-big" | "ratio" | "path" | "encrypted" | "broken";
export type ZipListing = { ok: true; entries: ZipEntry[]; uncompressed: number } | { ok: false; refusal: ZipRefusal };

/** Thrown where an archive is opened and refused; the message carries the refusal across the worker boundary. */
export class ZipRefused extends Error {
  constructor(public refusal: ZipRefusal) { super(`zip-refused:${refusal}`); this.name = "ZipRefused"; }
}
/** The refusal in a message that crossed the worker boundary, if it is one. */
export const refusalOf = (message: string): ZipRefusal | null => (/^zip-refused:(too-many|too-big|ratio|path|encrypted|broken)$/.exec(message)?.[1] as ZipRefusal | undefined) ?? null;

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

export const isZip = (b: Uint8Array) => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

export function listZip(b: Uint8Array): ZipListing {
  // End of central directory: 22 bytes plus a comment of up to 65,535 bytes, searched from the end.
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xffff); i--) {
    if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x05 && b[i + 3] === 0x06) { eocd = i; break; }
  }
  if (eocd < 0) return { ok: false, refusal: "broken" };
  const count = u16(b, eocd + 10);
  const size = u32(b, eocd + 12);
  const offset = u32(b, eocd + 16);
  if (count === 0xffff || offset === 0xffffffff) return { ok: false, refusal: "too-big" };   // ZIP64: never an ordinary Office file
  if (count > LIMITS.zipEntries) return { ok: false, refusal: "too-many" };
  if (offset + size > b.length) return { ok: false, refusal: "broken" };
  const entries: ZipEntry[] = [];
  let p = offset, total = 0;
  const dec = new TextDecoder("utf-8", { fatal: false });
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || u32(b, p) !== 0x02014b50) return { ok: false, refusal: "broken" };
    const flags = u16(b, p + 8), method = u16(b, p + 10);
    const compressed = u32(b, p + 20), uncompressed = u32(b, p + 24), local = u32(b, p + 42);
    const nameLen = u16(b, p + 28), extraLen = u16(b, p + 30), commentLen = u16(b, p + 32);
    if (compressed === 0xffffffff || uncompressed === 0xffffffff) return { ok: false, refusal: "too-big" };
    const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
    if (name.includes("..") || name.startsWith("/") || name.startsWith("\\") || /^[A-Za-z]:/.test(name) || name.includes("\0")) return { ok: false, refusal: "path" };
    if (flags & 1) return { ok: false, refusal: "encrypted" };
    entries.push({ name, compressed, uncompressed, encrypted: false, method, offset: local });
    total += uncompressed;
    p += 46 + nameLen + extraLen + commentLen;
  }
  if (total > LIMITS.unpackedBytes) return { ok: false, refusal: "too-big" };
  if (total / Math.max(1, b.length) > LIMITS.zipRatio) return { ok: false, refusal: "ratio" };
  return { ok: true, entries, uncompressed: total };
}
