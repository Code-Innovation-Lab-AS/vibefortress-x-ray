/* D-700: when text counts as hidden or hard to see. Shared by every format (PDF pixels, Office and HTML declared values). */
export const HIDDEN_CONTRAST = 1.5;   // below this ratio between ink and background: hidden
export const HARD_CONTRAST = 3;       // from 1.5 to below 3: hard to see
export const HIDDEN_PT = 2;           // font below 2 points: hidden
export const HARD_PT = 4;             // from 2 to below 4 points: hard to see
export const HIDDEN_OUTSIDE = 0.5;    // more than half of the text outside the visible page: hidden
export const HIDDEN_OPACITY = 0.1;    // opacity below 0.1: hidden

export type Visibility = "hidden" | "hard-to-see" | "visible";

export function byContrast(ratio: number): Visibility {
  if (ratio < HIDDEN_CONTRAST) return "hidden";
  if (ratio < HARD_CONTRAST) return "hard-to-see";
  return "visible";
}
export function bySize(pt: number): Visibility {
  if (pt < HIDDEN_PT) return "hidden";
  if (pt < HARD_PT) return "hard-to-see";
  return "visible";
}
export const byOutside = (fraction: number): Visibility => (fraction > HIDDEN_OUTSIDE ? "hidden" : "visible");
export const byOpacity = (alpha: number): Visibility => (alpha < HIDDEN_OPACITY ? "hidden" : "visible");

/** The stronger of two outcomes: hidden beats hard to see beats visible. */
export function worst(a: Visibility, b: Visibility): Visibility {
  const rank = { visible: 0, "hard-to-see": 1, hidden: 2 } as const;
  return rank[a] >= rank[b] ? a : b;
}

/** WCAG relative luminance of an sRGB colour with channels 0..255. */
export function luminance(r: number, g: number, b: number): number {
  const ch = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}
/** WCAG contrast ratio between two luminances (1 to 21). */
export function contrastRatio(l1: number, l2: number): number {
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}
/** Contrast between two colours given as "RRGGBB" (Office), "#rrggbb" (pdf.js) or [r, g, b]. */
export function colourContrast(a: string | number[], b: string | number[]): number {
  const rgb = (c: string | number[]) => (typeof c === "string" ? [0, 2, 4].map((i) => parseInt(c.replace(/^#/, "").slice(i, i + 2), 16)) : c);
  const [x, y] = [rgb(a), rgb(b)];
  return contrastRatio(luminance(x[0], x[1], x[2]), luminance(y[0], y[1], y[2]));
}
