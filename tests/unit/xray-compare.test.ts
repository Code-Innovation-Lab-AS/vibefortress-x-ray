/* The before/after view's rules: the divider's range, its keys, the remembered position, and when the comparison is
   shown at all (only when the AI reads something a person does not see). */
import { describe, expect, it } from "vitest";
import type { Finding } from "../../site/src/xray/core/types";
import { countsInHeadline } from "../../site/src/xray/core/verdict";
import { SPLIT_DEFAULT, clampSplit, readSplit, showsComparison, splitAt, splitForKey } from "../../site/src/xray/ui/compare";

const finding = (o: Partial<Finding>): Finding => {
  const f = {
    id: "f1", kind: "visually-hidden", check: "pdf-visibility", place: { partId: "p1" }, reason: { code: "tiny-font" }, text: "x", words: 1,
    instruction: { likely: false, rules: [] }, countsInHeadline: false, ...o,
  } as Finding;
  return { ...f, countsInHeadline: countsInHeadline(f) };
};

describe("divider position", () => {
  it("stays between 0 and 100", () => {
    expect(clampSplit(-4)).toBe(0);
    expect(clampSplit(140)).toBe(100);
    expect(clampSplit(33.33)).toBe(33.3);
    expect(clampSplit(Number.NaN)).toBe(SPLIT_DEFAULT);
  });
  it("follows the pointer across the frame", () => {
    expect(splitAt(100, 100, 400)).toBe(0);
    expect(splitAt(300, 100, 400)).toBe(50);
    expect(splitAt(600, 100, 400)).toBe(100);
    expect(splitAt(50, 100, 400)).toBe(0);
    expect(splitAt(10, 0, 0)).toBe(SPLIT_DEFAULT);
  });
  it("moves with the keyboard", () => {
    expect(splitForKey("ArrowLeft", 50)).toBe(45);
    expect(splitForKey("ArrowRight", 50)).toBe(55);
    expect(splitForKey("ArrowUp", 98)).toBe(100);
    expect(splitForKey("PageDown", 10)).toBe(0);
    expect(splitForKey("PageUp", 50)).toBe(70);
    expect(splitForKey("Home", 50)).toBe(0);
    expect(splitForKey("End", 50)).toBe(100);
    expect(splitForKey("a", 50)).toBeNull();
  });
  it("reads a remembered position, and anything else as the default", () => {
    expect(readSplit("30")).toBe(30);
    expect(readSplit(null)).toBe(SPLIT_DEFAULT);
    expect(readSplit("")).toBe(SPLIT_DEFAULT);
    expect(readSplit("abc")).toBe(SPLIT_DEFAULT);
    expect(readSplit("150")).toBe(SPLIT_DEFAULT);
    expect(readSplit("2")).toBe(2);   // the old three-stop value is a valid position too
  });
});

describe("when to compare", () => {
  it("not when nothing was found", () => expect(showsComparison([])).toBe(false));
  it("not when only scripts, outside loads or metadata were found", () => {
    expect(showsComparison([
      finding({ kind: "metadata", reason: { code: "metadata-field" } }),
      finding({ kind: "active-content", reason: { code: "open-action" } }),
      finding({ kind: "external-load", reason: { code: "external-image" } }),
    ])).toBe(false);
  });
  it("when the AI reads text a person can't see or might miss", () => {
    for (const kind of ["visually-hidden", "invisible-chars", "hard-to-see", "office-hidden", "easy-to-miss"] as const)
      expect(showsComparison([finding({ kind })]), kind).toBe(true);
  });
  it("when metadata reads like an instruction", () => {
    expect(showsComparison([finding({ kind: "metadata", instruction: { likely: true, rules: ["ignore-previous"] } })])).toBe(true);
  });
});
