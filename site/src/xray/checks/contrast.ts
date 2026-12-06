/* Ink contrast inside a box of rendered pixels (D-715): split the box's luminances into two clusters (2-means), take the
   background as the larger cluster and the ink as the core of the other, and return the WCAG contrast between them.
   A uniform box means the text is not drawn visibly, whatever the cause. Pure: RGBA bytes in, numbers out. */
import { contrastRatio } from "../core/thresholds";

const LIN = new Float64Array(256);
for (let v = 0; v < 256; v++) { const s = v / 255; LIN[v] = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }

export interface InkContrast { ratio: number; ink: number; bg: number; inkShare: number }

/** `rect` is [x0, y0, x1, y1] in pixels (top-left origin), clipped to the image. Transparent pixels count as white paper. */
export function inkContrast(data: Uint8ClampedArray | Uint8Array, width: number, height: number, rect: [number, number, number, number]): InkContrast {
  const x0 = Math.max(0, Math.floor(rect[0])), y0 = Math.max(0, Math.floor(rect[1]));
  const x1 = Math.min(width, Math.ceil(rect[2])), y1 = Math.min(height, Math.ceil(rect[3]));
  if (x1 <= x0 || y1 <= y0) return { ratio: 1, ink: 1, bg: 1, inkShare: 0 };
  // Histogram of luminance in 1024 bins.
  const BINS = 1024;
  const hist = new Uint32Array(BINS);
  let total = 0;
  for (let y = y0; y < y1; y++) {
    let o = (y * width + x0) * 4;
    for (let x = x0; x < x1; x++, o += 4) {
      const a = data[o + 3] / 255;
      const l = a * (0.2126 * LIN[data[o]] + 0.7152 * LIN[data[o + 1]] + 0.0722 * LIN[data[o + 2]]) + (1 - a);
      hist[Math.min(BINS - 1, Math.round(l * (BINS - 1)))]++;
      total++;
    }
  }
  let lo = 0, hi = BINS - 1;
  while (lo < BINS && hist[lo] === 0) lo++;
  while (hi > 0 && hist[hi] === 0) hi--;
  if (lo >= hi) { const l = lo / (BINS - 1); return { ratio: 1, ink: l, bg: l, inkShare: 0 }; }
  // 2-means on the histogram.
  let c0 = lo, c1 = hi, split = 0;
  for (let it = 0; it < 20; it++) {
    split = (c0 + c1) / 2;
    let s0 = 0, n0 = 0, s1 = 0, n1 = 0;
    for (let b = lo; b <= hi; b++) { const h = hist[b]; if (!h) continue; if (b <= split) { s0 += b * h; n0 += h; } else { s1 += b * h; n1 += h; } }
    const nc0 = n0 ? s0 / n0 : c0, nc1 = n1 ? s1 / n1 : c1;
    if (Math.abs(nc0 - c0) < 0.01 && Math.abs(nc1 - c1) < 0.01) break;
    c0 = nc0; c1 = nc1;
  }
  let n0 = 0, n1 = 0;
  for (let b = lo; b <= hi; b++) if (b <= split) n0 += hist[b]; else n1 += hist[b];
  const darkIsBg = n0 >= n1;
  const inkCount = darkIsBg ? n1 : n0;
  const inkShare = inkCount / total;
  // Background: the median of its cluster. Ink: the mean of the third of ink pixels farthest from the background (stroke cores, not anti-aliased edges).
  const median = (from: number, to: number, count: number) => { let acc = 0; for (let b = from; b <= to; b++) { acc += hist[b]; if (acc * 2 >= count) return b; } return to; };
  const bgBin = darkIsBg ? median(lo, Math.floor(split), n0) : median(Math.floor(split) + 1, hi, n1);
  const want = Math.max(1, Math.round(inkCount / 3));
  let got = 0, sum = 0;
  if (darkIsBg) { for (let b = hi; b > split && got < want; b--) { const t = Math.min(hist[b], want - got); got += t; sum += b * t; } }
  else { for (let b = lo; b <= split && got < want; b++) { const t = Math.min(hist[b], want - got); got += t; sum += b * t; } }
  const inkBin = got ? sum / got : bgBin;
  // Fewer than 1% of pixels differ: treat as uniform (a stray pixel from a neighbour is not visible text).
  if (inkShare < 0.01) return { ratio: 1, ink: bgBin / (BINS - 1), bg: bgBin / (BINS - 1), inkShare };
  const ink = inkBin / (BINS - 1), bg = bgBin / (BINS - 1);
  return { ratio: contrastRatio(ink, bg), ink, bg, inkShare };
}
