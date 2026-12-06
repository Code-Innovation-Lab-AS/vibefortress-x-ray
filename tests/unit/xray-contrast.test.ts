/* 079 T020: ink contrast of a text box from RGBA pixels (2-means on luminance, WCAG ratio). */
import { describe, expect, it } from "vitest";
import { inkContrast } from "../../site/src/xray/checks/contrast";
import { byContrast } from "../../site/src/xray/core/thresholds";

const W = 60, H = 20;
/** A box of `bg` with "glyph" strokes of `ink` (vertical bars, about a fifth of the pixels). */
function box(bg: number, ink: number | null, alpha = 255) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const glyph = ink !== null && y > 4 && y < 16 && x % 5 < 2;
    const v = glyph ? ink! : bg;
    d.set([v, v, v, glyph ? 255 : alpha], (y * W + x) * 4);
  }
  return d;
}
const ratio = (d: Uint8ClampedArray) => inkContrast(d, W, H, [0, 0, W, H]).ratio;

describe("X-ray ink contrast", () => {
  it("uniform white is 1:1, hidden", () => {
    expect(ratio(box(255, null))).toBe(1);
    expect(byContrast(ratio(box(255, null)))).toBe("hidden");
  });
  it("near-white glyphs on white are hidden", () => expect(byContrast(ratio(box(255, 250)))).toBe("hidden"));
  it("black glyphs on white are visible, about 21:1", () => expect(ratio(box(255, 0))).toBeGreaterThan(18));
  it("white glyphs on black are visible", () => expect(byContrast(ratio(box(0, 255)))).toBe("visible"));
  it("grey glyphs at about 2.5:1 are hard to see", () => {
    const r = ratio(box(255, 170));   // #aaa on white: 2.32:1
    expect(r).toBeGreaterThan(1.5);
    expect(r).toBeLessThan(3);
    expect(byContrast(r)).toBe("hard-to-see");
  });
  it("transparent pixels count as white paper", () => expect(ratio(box(0, null, 0))).toBe(1));
  it("a stray pixel under 1% is not text", () => {
    const d = box(255, null);
    d.set([0, 0, 0, 255], (10 * W + 10) * 4);
    expect(ratio(d)).toBe(1);
  });
  it("an empty or outside rectangle reads as uniform", () => {
    expect(inkContrast(box(255, 0), W, H, [100, 100, 120, 120]).ratio).toBe(1);
  });
});
