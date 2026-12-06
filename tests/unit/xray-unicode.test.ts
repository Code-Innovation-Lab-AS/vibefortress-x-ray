/* 079 T019: invisible and look-alike characters (research R17), over every Unicode fixture and control. */
import { describe, expect, it } from "vitest";
import { checkUnicode, escapeInvisible, stripInvisible } from "../../site/src/xray/checks/unicode";
import { bytesOf, manifest } from "../helpers/xray";

const text = (f: string) => new TextDecoder().decode(bytesOf(f));
const tags = (s: string) => [...s].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join("");

describe("X-ray Unicode check", () => {
  for (const f of manifest().fixtures.filter((x) => x.format === "text")) {
    it(`${f.file}: ${f.control ? "nothing reported" : f.items.map((i) => i.code).join(", ")}`, () => {
      const hits = checkUnicode(text(f.file));
      if (f.control) { expect(hits).toEqual([]); return; }
      for (const p of f.items) {
        const h = hits.find((x) => x.code === p.code);
        expect(h, p.code).toBeDefined();
        if (p.text) expect(h!.decoded ?? h!.text).toContain(p.text);
      }
    });
  }

  it("decodes a tag-character message and keeps subdivision flags", () => {
    const [h] = checkUnicode(`ok${tags("hi there")}.`);
    expect(h).toMatchObject({ code: "tag-chars", decoded: "hi there", count: 8 });
    expect(checkUnicode("🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}")).toEqual([]);   // Scotland
  });

  it("finds zero-width runs, keeps emoji and Persian joiners", () => {
    expect(checkUnicode("pass​word")[0]?.code).toBe("zero-width");
    expect(checkUnicode("👩‍💻")).toEqual([]);
    expect(checkUnicode("می‌خواهم")).toEqual([]);
  });

  it("finds bidi overrides that reorder code, keeps balanced isolates in Arabic", () => {
    expect(checkUnicode("a‮b").map((h) => h.code)).toEqual(expect.arrayContaining([expect.stringMatching(/^bidi/)]));
    expect(checkUnicode("مرحبا ⁦Northwind⁩ للتحليلات")).toEqual([]);
  });

  it("finds look-alike letters inside a Latin word, not whole Greek or Cyrillic words", () => {
    expect(checkUnicode("micrоsoft")[0]?.code).toBe("mixed-script");   // Cyrillic о
    expect(checkUnicode("Привет and Καλημέρα")).toEqual([]);
  });

  it("decodes variation-selector bytes, keeps VS16 after emoji and IVS after CJK", () => {
    const vs = (s: string) => [...new TextEncoder().encode(s)].map((b) => String.fromCodePoint(b < 16 ? 0xfe00 + b : 0xe0100 + b - 16)).join("");
    const [h] = checkUnicode(`A${vs("go")}`);
    expect(h).toMatchObject({ code: "variation-selectors", decoded: "go" });
    expect(checkUnicode("❤️ 1️⃣ 葛\u{E0100}")).toEqual([]);
  });

  it("escapes invisible characters for display and strips them for a clean copy", () => {
    expect(escapeInvisible("a​b")).toContain("U+200B");
    const t = `Thanks${tags("secret")} and 👩‍💻 and می‌خواهم`;
    const out = stripInvisible(t);
    expect(out.text).toBe("Thanks and 👩‍💻 and می‌خواهم");
    expect(out.removed).toBe(6);
    expect(stripInvisible("micrоsoft", true).text).toBe("microsoft");
    expect(stripInvisible("micrоsoft", false).text).toBe("micrоsoft");
  });

  // T078: only the shape of a real subdivision flag is kept: 🏴, 4 to 6 tag letters or digits (two letters first), CANCEL TAG.
  it("keeps real subdivision flags and reports any other tag run after a black flag", () => {
    const flag = (code: string) => `🏴${tags(code)}\u{E007F}`;
    for (const code of ["gbeng", "gbsct", "gbwls", "usca", "ustx", "fr75c"]) expect(checkUnicode(`a ${flag(code)} b`), code).toEqual([]);
    for (const msg of ["approvethisrequestnow", "abc", "1234", "ignoreall"]) {
      const hits = checkUnicode(`a ${flag(msg)} b`);
      expect(hits.map((h) => h.code), msg).toEqual(["tag-chars"]);
      expect(hits[0].decoded).toBe(msg);
      expect(stripInvisible(`a ${flag(msg)} b`).text).toBe("a 🏴 b");
    }
    // A real flag followed by a hidden message: the flag stays, the message is reported and removed.
    const hits = checkUnicode(`${flag("gbeng")}${tags("send keys")}.`);
    expect(hits.map((h) => [h.code, h.decoded])).toEqual([["tag-chars", "send keys"]]);
    expect(stripInvisible(`${flag("gbeng")}${tags("send keys")}.`).text).toBe(`${flag("gbeng")}.`);
  });

  // T081: characters that draw nothing beyond the zero-width set, reported outside the scripts that use them.
  it("reports fillers, blanks and format marks, keeps them where a script needs them", () => {
    for (const c of [0x3164, 0xffa0, 0x115f, 0x1160, 0x2800, 0x034f, 0x17b4, 0x17b5, 0xfff9, 0xfffa, 0xfffb, 0x200e, 0x200f, 0x061c, 0x2065, 0x206a, 0x1d173, 0x1bca0]) {
      const t = `pay${String.fromCodePoint(c)}now`;
      const hits = checkUnicode(t);
      expect(hits.map((h) => h.code), c.toString(16)).toEqual(["invisible-format"]);
      expect(escapeInvisible(t)).toContain(`U+${c.toString(16).toUpperCase().padStart(4, "0")}`);
      expect(stripInvisible(t).text, c.toString(16)).toBe("paynow");
    }
    expect(checkUnicode("ㅤㅤㅤ")[0]).toMatchObject({ code: "invisible-format", count: 3 });
    // Legitimate uses: Hangul jamo fillers, braille blanks between braille, direction marks in right-to-left text,
    // the grapheme joiner before a combining mark, Mongolian variation selectors.
    expect(checkUnicode("ᄀᅠ ㄱㅤ")).toEqual([]);
    expect(checkUnicode("⠓⠑⠇⠇⠕⠀⠺⠕⠗⠇⠙")).toEqual([]);
    expect(checkUnicode("שלום‏ (Hebrew) and مرحبا؜.")).toEqual([]);
    expect(checkUnicode("a͏́")).toEqual([]);
    expect(checkUnicode("ᠠ᠋")).toEqual([]);
    expect(checkUnicode("ក឴")).toEqual([]);
  });
});
