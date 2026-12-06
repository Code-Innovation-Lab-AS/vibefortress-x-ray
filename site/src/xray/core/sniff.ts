/* The type of a file from its contents (FR-003); the name only breaks ties between text kinds. */
import type { DocKind } from "./types";
import { isZip, listZip, type ZipRefusal } from "../formats/zipguard";

export type Sniffed =
  | { kind: DocKind }
  | { kind: "locked-office" }
  | { kind: "zip-refused"; refusal: ZipRefusal }
  | { kind: "unknown" };

const starts = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const CFB = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/** "EncryptionInfo" as UTF-16LE: the stream an encrypted Office file carries inside its compound-file container. */
function hasUtf16(b: Uint8Array, word: string): boolean {
  const pat = [...word].flatMap((c) => [c.charCodeAt(0), 0]);
  outer: for (let i = 0; i + pat.length <= b.length; i++) {
    for (let j = 0; j < pat.length; j++) if (b[i + j] !== pat[j]) continue outer;
    return true;
  }
  return false;
}

function looksLikeText(b: Uint8Array): boolean {
  if (starts(b, [0xff, 0xfe]) || starts(b, [0xfe, 0xff])) return true;   // UTF-16 with a byte order mark
  const head = b.subarray(0, 8192);
  let control = 0;
  for (const c of head) {
    if (c === 0) return false;
    if (c < 9 || (c > 13 && c < 32)) control++;
  }
  return control <= head.length * 0.02;
}

/** "%%EOF" in the last 1 KB, where every PDF writer puts its end marker. */
const endsLikePdf = (b: Uint8Array) => new TextDecoder("latin1").decode(b.subarray(Math.max(0, b.length - 1024))).includes("%%EOF");

export function sniff(b: Uint8Array, name = ""): Sniffed {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  // A PDF may have up to 1 KB of junk before its header. The marker counts at the very start, after junk that is not
  // text, or when the file also ends like a PDF; text that only mentions "%PDF-" near its top stays text (T086).
  const head = new TextDecoder("latin1").decode(b.subarray(0, 1024));
  const marker = /%PDF-\d/.exec(head);
  if (marker && (marker.index === 0 || !looksLikeText(b.subarray(0, marker.index)) || endsLikePdf(b))) return { kind: "pdf" };
  if (isZip(b)) {
    const z = listZip(b);
    if (!z.ok) return { kind: "zip-refused", refusal: z.refusal };
    const names = new Set(z.entries.map((e) => e.name));
    if (!names.has("[Content_Types].xml")) return { kind: "unknown" };
    if (names.has("word/document.xml")) return { kind: "docx" };
    if (names.has("ppt/presentation.xml")) return { kind: "pptx" };
    if (names.has("xl/workbook.xml")) return { kind: "xlsx" };
    return { kind: "unknown" };
  }
  if (starts(b, CFB)) return hasUtf16(b, "EncryptionInfo") ? { kind: "locked-office" } : { kind: "unknown" };
  if (starts(b, [0x89, 0x50, 0x4e, 0x47]) || starts(b, [0xff, 0xd8, 0xff]) || starts(b, [0x47, 0x49, 0x46, 0x38]) ||
      (starts(b, [0x52, 0x49, 0x46, 0x46]) && starts(b, [0x57, 0x45, 0x42, 0x50], 8))) return { kind: "image" };
  if (!looksLikeText(b)) return { kind: "unknown" };
  if (ext === "md" || ext === "markdown") return { kind: "markdown" };
  if (ext === "html" || ext === "htm" || /^\s*<(!doctype html|html)/i.test(new TextDecoder().decode(b.subarray(0, 512)))) return { kind: "html" };
  return { kind: "text" };
}

/** Decode a text file: UTF-8, or UTF-16 when it starts with a byte order mark. */
export function decodeText(b: Uint8Array): string {
  if (starts(b, [0xff, 0xfe])) return new TextDecoder("utf-16le").decode(b.subarray(2));
  if (starts(b, [0xfe, 0xff])) return new TextDecoder("utf-16be").decode(b.subarray(2));
  if (starts(b, [0xef, 0xbb, 0xbf])) return new TextDecoder().decode(b.subarray(3));
  return new TextDecoder().decode(b);
}
