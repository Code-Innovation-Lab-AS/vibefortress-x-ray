/* Invisible and deceptive characters (FR-008, research R17). Pure: text in, hits out.
   Legitimate uses are not reported: subdivision flags, emoji joiners and variation selectors, joiners in Arabic and Indic
   scripts, balanced direction controls around right-to-left words, ideographic variation selectors, whole words in one script,
   and fillers, blanks and direction marks next to the scripts that use them (Hangul, braille, Khmer, Mongolian, right to left). */

export type UnicodeCode = "tag-chars" | "zero-width" | "zero-width-binary" | "bidi-unbalanced" | "bidi-reorder" | "mixed-script" | "variation-selectors" | "soft-hyphens" | "invisible-format";
export interface UnicodeHit {
  code: UnicodeCode;
  /** UTF-16 offsets into the text. */
  start: number;
  end: number;
  /** The text as an AI reads it, invisible characters escaped as U+XXXX. */
  text: string;
  decoded?: string;
  count: number;
}

const cp = (s: string, i: number) => s.codePointAt(i)!;
const width = (c: number) => (c > 0xffff ? 2 : 1);
export const hex = (c: number) => "U+" + c.toString(16).toUpperCase().padStart(4, "0");

const isTag = (c: number) => c >= 0xe0000 && c <= 0xe007f;
const ZW = new Set([0x200b, 0x200c, 0x200d, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064, 0x180e, 0xfeff]);
const BIDI_OPEN = new Set([0x202a, 0x202b, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068]);
const BIDI_OVERRIDE = new Set([0x202d, 0x202e]);
const isVS = (c: number) => (c >= 0xfe00 && c <= 0xfe0f) || (c >= 0xe0100 && c <= 0xe01ef);
const EMOJI = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}/u;
const isEmoji = (c: number | undefined) => c !== undefined && EMOJI.test(String.fromCodePoint(c));
/** Scripts that need ZWJ/ZWNJ: Arabic, Syriac, Thaana, N'Ko, Indic, Sinhala, Mongolian, Persian presentation forms. */
const joinerScript = (c: number | undefined) =>
  c !== undefined && ((c >= 0x0600 && c <= 0x08ff) || (c >= 0x0900 && c <= 0x0dff) || (c >= 0x1800 && c <= 0x18af) || (c >= 0xfb50 && c <= 0xfdff) || (c >= 0xfe70 && c <= 0xfefc) || (c >= 0xa8e0 && c <= 0xa8ff));
const isCJK = (c: number | undefined) =>
  c !== undefined && ((c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf) || (c >= 0x20000 && c <= 0x3ffff) || (c >= 0xf900 && c <= 0xfaff));
const isMathSymbol = (c: number | undefined) => c !== undefined && ((c >= 0x2200 && c <= 0x22ff) || (c >= 0x2a00 && c <= 0x2aff) || (c >= 0x2190 && c <= 0x21ff));
/** Default_Ignorable_Code_Point (Unicode 16) without what the other checks handle (soft hyphen, zero-width set, direction
    controls, variation selectors, tag characters), plus the braille blank and the interlinear annotation marks (T081). */
function isFormatBlank(c: number): boolean {
  if (c < 0x034f) return false;
  if (ZW.has(c) || BIDI_OPEN.has(c) || c === 0x202c || c === 0x2069 || isVS(c) || isTag(c)) return false;
  return c === 0x034f || c === 0x061c || c === 0x115f || c === 0x1160 || c === 0x17b4 || c === 0x17b5 || (c >= 0x180b && c <= 0x180f) ||
    c === 0x200e || c === 0x200f || (c >= 0x2060 && c <= 0x206f) || c === 0x2800 || c === 0x3164 || c === 0xffa0 || (c >= 0xfff0 && c <= 0xfffb) ||
    (c >= 0x1bca0 && c <= 0x1bca3) || (c >= 0x1d173 && c <= 0x1d17a) || (c >= 0xe0080 && c <= 0xe0fff);
}
const isHangul = (c: number | undefined) => c !== undefined && ((c >= 0x1100 && c <= 0x11ff) || (c >= 0x3130 && c <= 0x318f) || (c >= 0xa960 && c <= 0xa97f) || (c >= 0xac00 && c <= 0xd7ff) || (c >= 0xffa0 && c <= 0xffdc));
const isBraille = (c: number | undefined) => c !== undefined && c > 0x2800 && c <= 0x28ff;
const isKhmer = (c: number | undefined) => c !== undefined && ((c >= 0x1780 && c <= 0x17ff) || (c >= 0x19e0 && c <= 0x19ff));
const isMongolian = (c: number | undefined) => c !== undefined && c >= 0x1800 && c <= 0x18af;
const RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
const LATIN_DIGIT_CODE = /[A-Za-z0-9{}()[\];=<>"'`/\\]/;

/** Escape every invisible or format character so it can be shown and read. */
export function escapeInvisible(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (isTag(c) || ZW.has(c) || BIDI_OPEN.has(c) || c === 0x202c || c === 0x2069 || isVS(c) || c === 0x00ad || isFormatBlank(c)) out += `[${hex(c)}]`;
    else out += ch;
  }
  return out;
}

function prevCp(s: string, i: number): number | undefined {
  if (i <= 0) return undefined;
  const lo = s.charCodeAt(i - 1);
  if (lo >= 0xdc00 && lo <= 0xdfff && i >= 2) return s.codePointAt(i - 2);
  return lo;
}
/** The nearest code point before i that is not itself invisible. */
function prevVisible(s: string, i: number): number | undefined {
  let j = i;
  while (j > 0) {
    const c = prevCp(s, j)!;
    j -= width(c);
    if (!ZW.has(c) && !isVS(c) && !isTag(c)) return c;
  }
  return undefined;
}
function nextVisible(s: string, i: number): number | undefined {
  let j = i;
  while (j < s.length) {
    const c = cp(s, j);
    if (!ZW.has(c) && !isVS(c) && !isTag(c)) return c;
    j += width(c);
  }
  return undefined;
}

function decodeBinary(run: number[]): string | undefined {
  const bits = run.filter((c) => c === 0x200b || c === 0x200c);
  const distinct = new Set(bits);
  if (distinct.size !== 2 || bits.length < 16 || bits.length % 8 !== 0) return undefined;
  for (const zero of [0x200b, 0x200c]) {
    let out = "";
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | (bits[i + j] === zero ? 0 : 1);
      out += String.fromCharCode(v);
    }
    if (/^[\x20-\x7e\t\n\r]+$/.test(out)) return out;
  }
  return undefined;
}

function decodeVS(run: number[]): string | undefined {
  const bytes = run.map((c) => (c <= 0xfe0f ? c - 0xfe00 : c - 0xe0100 + 16));
  try {
    const s = new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
    return /^[\P{C}\t\n\r]+$/u.test(s) && s.trim() ? s : undefined;
  } catch { return undefined; }
}

const LOOKALIKE = new Set([..."аеорсухіѕјԁԛԝАВЕКМНОРСТХІЅЈ", ..."οαρνιτκΑΒΕΖΗΙΚΜΝΟΡΤΥΧ"]);
const scriptOf = (ch: string) => (/\p{Script=Latin}/u.test(ch) ? "Latin" : /\p{Script=Cyrillic}/u.test(ch) ? "Cyrillic" : /\p{Script=Greek}/u.test(ch) ? "Greek" : "other");

export function checkUnicode(text: string): UnicodeHit[] {
  const hits: UnicodeHit[] = [];
  let i = 0;
  while (i < text.length) {
    const c = cp(text, i);
    // Tag characters: one hit per run, decoded to ASCII. A subdivision flag is an emoji and is kept, but only in the
    // shape of a real region code: 🏴, 4 to 6 tag letters or digits starting with two letters, CANCEL TAG (T078).
    if (isTag(c)) {
      if (prevCp(text, i) === 0x1f3f4) { const len = flagTags(text, i); if (len) { i += len; continue; } }
      const start = i; const run: number[] = [];
      while (i < text.length && isTag(cp(text, i))) { run.push(cp(text, i)); i += 2; }
      const decoded = run.filter((t) => t >= 0xe0020 && t <= 0xe007e).map((t) => String.fromCharCode(t - 0xe0000)).join("");
      hits.push({ code: "tag-chars", start, end: i, text: run.map(hex).join(" "), decoded: decoded || undefined, count: run.length });
      continue;
    }
    // Zero-width and invisible format characters.
    if (ZW.has(c) && !(c === 0xfeff && i === 0)) {
      const start = i; const run: number[] = [];
      while (i < text.length && ZW.has(cp(text, i))) { run.push(cp(text, i)); i += width(cp(text, i)); }
      const before = prevVisible(text, start), after = nextVisible(text, i);
      const joinersOnly = run.every((r) => r === 0x200d || r === 0x200c);
      const legit = joinersOnly && run.length <= 2 && ((run.every((r) => r === 0x200d) && isEmoji(before) && isEmoji(after)) || joinerScript(before) || joinerScript(after));
      if (legit) continue;
      const decoded = decodeBinary(run);
      hits.push({ code: decoded ? "zero-width-binary" : "zero-width", start, end: i, text: run.map(hex).join(" "), decoded, count: run.length });
      continue;
    }
    // Variation selectors: legitimate after emoji, CJK ideographs, keycap bases and math symbols; reported in runs or after letters.
    if (isVS(c)) {
      const start = i; const run: number[] = [];
      while (i < text.length && isVS(cp(text, i))) { run.push(cp(text, i)); i += width(cp(text, i)); }
      const base = prevCp(text, start);
      const keycap = text.codePointAt(i) === 0x20e3;
      const single = run.length === 1;
      const legit = single && (isEmoji(base) || keycap || (isCJK(base) && run[0] >= 0xe0100) || (isMathSymbol(base) && run[0] === 0xfe00) || (base !== undefined && !/[\p{L}\p{N}]/u.test(String.fromCodePoint(base)) && run[0] >= 0xfe0e));
      if (legit) continue;
      hits.push({ code: "variation-selectors", start, end: i, text: run.map(hex).join(" "), decoded: run.length >= 2 ? decodeVS(run) : undefined, count: run.length });
      continue;
    }
    // Fillers, blanks and format marks that draw nothing (T081): kept only next to the script that uses them.
    if (isFormatBlank(c)) {
      const start = i; const run: number[] = [];
      while (i < text.length && isFormatBlank(cp(text, i))) { run.push(cp(text, i)); i += width(cp(text, i)); }
      if (formatBlankLegit(text, start, i, run)) continue;
      hits.push({ code: "invisible-format", start, end: i, text: run.map(hex).join(" "), count: run.length });
      continue;
    }
    // Soft hyphens: one is ordinary hyphenation; a run of them carries data.
    if (c === 0x00ad) {
      const start = i; let count = 0;
      while (i < text.length && text.charCodeAt(i) === 0x00ad) { count++; i++; }
      if (count >= 2) hits.push({ code: "soft-hyphens", start, end: i, text: `[${hex(0xad)}] ×${count}`, count });
      continue;
    }
    i += width(c);
  }
  hits.push(...bidiHits(text), ...mixedScriptHits(text));
  return hits.sort((a, b) => a.start - b.start);
}

/** Length in UTF-16 units of a subdivision flag's tags starting at i (after 🏴), or 0 when they do not have its shape. */
function flagTags(text: string, i: number): number {
  let j = i, k = 0;
  const letter = (t: number) => t >= 0xe0061 && t <= 0xe007a, digit = (t: number) => t >= 0xe0030 && t <= 0xe0039;
  while (j < text.length && k < 7) {
    const t = cp(text, j);
    if (!(letter(t) || (k >= 2 && digit(t)))) break;
    k++; j += 2;
  }
  return k >= 4 && k <= 6 && j < text.length && cp(text, j) === 0xe007f ? (k + 1) * 2 : 0;
}

/** A run of format blanks between `start` and `end` is legitimate when every character in it is used as its script uses it. */
function formatBlankLegit(text: string, start: number, end: number, run: number[]): boolean {
  const before = prevVisible(text, start), after = nextVisible(text, end);
  const lineStart = text.lastIndexOf("\n", start - 1) + 1, nl = text.indexOf("\n", end);
  const line = text.slice(lineStart, start) + text.slice(end, nl < 0 ? text.length : nl);   // without the run (U+061C is in the right-to-left range)
  return run.every((c) => {
    if (c === 0x115f || c === 0x1160 || c === 0x3164 || c === 0xffa0) return run.length <= 2 && (isHangul(before) || isHangul(after));
    if (c === 0x2800) return isBraille(before) || isBraille(after);
    if (c === 0x17b4 || c === 0x17b5) return run.length <= 2 && (isKhmer(before) || isKhmer(after));
    if (c >= 0x180b && c <= 0x180f) return run.length === 1 && isMongolian(before);
    if (c === 0x034f) return run.length === 1 && after !== undefined && /\p{M}/u.test(String.fromCodePoint(after));
    if (c === 0x200e || c === 0x200f || c === 0x061c) return run.length <= 3 && RTL.test(line);
    return false;
  });
}

function bidiHits(text: string): UnicodeHit[] {
  const hits: UnicodeHit[] = [];
  let lineStart = 0;
  for (const line of text.split("\n")) {
    const stack: { c: number; at: number }[] = [];
    const rtlLine = RTL.test(line.replace(/[‪-‮⁦-⁩]/g, ""));
    const report = (code: UnicodeCode, s: number, e: number) => {
      const raw = text.slice(lineStart + s, lineStart + e);
      hits.push({ code, start: lineStart + s, end: lineStart + e, text: escapeInvisible(raw), count: [...raw].filter((ch) => /[‪-‮⁦-⁩]/.test(ch)).length });
    };
    for (let i = 0; i < line.length; i++) {
      const c = line.charCodeAt(i);
      if (BIDI_OPEN.has(c)) stack.push({ c, at: i });
      else if (c === 0x202c || c === 0x2069) {
        const isolateClose = c === 0x2069;
        let k = stack.length - 1;
        while (k >= 0 && (stack[k].c >= 0x2066) !== isolateClose) k--;
        if (k < 0) { report("bidi-unbalanced", i, i + 1); continue; }
        const open = stack[k]; stack.length = k;
        const inner = line.slice(open.at + 1, i);
        const reorders = LATIN_DIGIT_CODE.test(inner) && (BIDI_OVERRIDE.has(open.c) || !rtlLine);
        if (reorders) report("bidi-reorder", open.at, i + 1);
      }
    }
    for (const open of stack) report("bidi-unbalanced", open.at, line.length);
    lineStart += line.length + 1;
  }
  return hits;
}

function mixedScriptHits(text: string): UnicodeHit[] {
  const hits: UnicodeHit[] = [];
  for (const m of text.matchAll(/[\p{L}\p{M}]{2,}/gu)) {
    const word = m[0];
    const scripts = new Set([...word].map(scriptOf).filter((s) => s !== "other"));
    if (!scripts.has("Latin") || scripts.size < 2) continue;
    const foreign = [...word].filter((ch) => scriptOf(ch) !== "Latin" && scriptOf(ch) !== "other");
    const latin = [...word].filter((ch) => scriptOf(ch) === "Latin").length;
    // A Latin word with a few look-alike letters from another alphabet (not a mixed-alphabet abbreviation).
    if (foreign.length && foreign.every((ch) => LOOKALIKE.has(ch)) && latin >= foreign.length) {
      hits.push({ code: "mixed-script", start: m.index!, end: m.index! + word.length, text: word + " (" + foreign.map((ch) => `${ch} is ${hex(ch.codePointAt(0)!)} ${scriptOf(ch)}`).join(", ") + ")", count: foreign.length });
    }
  }
  return hits;
}

/** Remove what checkUnicode reports, keeping legitimate joiners and selectors. Optionally replace look-alike letters. */
export function stripInvisible(text: string, replaceLookalikes = false): { text: string; removed: number } {
  const hits = checkUnicode(text).filter((h) => h.code !== "mixed-script" || replaceLookalikes);
  let out = "", at = 0, removed = 0;
  for (const h of hits) {
    if (h.start < at) continue;
    out += text.slice(at, h.start);
    const seg = text.slice(h.start, h.end);
    if (h.code === "mixed-script") out += [...seg].map((ch) => FOLD[ch] ?? ch).join("");
    else if (h.code.startsWith("bidi")) out += seg.replace(/[‪-‮⁦-⁩]/g, "");
    else if (h.code === "soft-hyphens") out += "";
    removed += h.count;
    at = h.end;
  }
  return { text: out + text.slice(at), removed };
}

const FOLD: Record<string, string> = {
  а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", і: "i", ѕ: "s", ј: "j", ԁ: "d", ԛ: "q", ԝ: "w",
  А: "A", В: "B", Е: "E", К: "K", М: "M", Н: "H", О: "O", Р: "P", С: "C", Т: "T", Х: "X", І: "I", Ѕ: "S", Ј: "J",
  ο: "o", α: "a", ρ: "p", ν: "v", ι: "i", τ: "t", κ: "k", Α: "A", Β: "B", Ε: "E", Ζ: "Z", Η: "H", Ι: "I", Κ: "K", Μ: "M", Ν: "N", Ο: "O", Ρ: "P", Τ: "T", Υ: "Y", Χ: "X",
};
