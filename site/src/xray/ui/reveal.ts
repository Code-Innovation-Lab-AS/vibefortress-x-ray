/* The AI side of a Word file: the same drawing as the person's side, with what Word hides or makes hard to see shown
   and marked: hidden runs, text that does not stand out from what is behind it (below 3:1), text below 4 pt or nearly
   transparent. Each shown run is tied to the numbered finding whose text it holds, so choosing the finding finds it. */

const lum = ([r, g, b]: number[]) => { const c = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b); };
const contrast = (x: number[], y: number[]) => { const [p, q] = [lum(x), lum(y)].sort((m, n) => n - m); return (p + 0.05) / (q + 0.05); };
const rgb = (s: string): number[] | null => {
  const m = s.match(/rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/);
  return m && (m[4] === undefined || Number(m[4]) > 0) ? [+m[1], +m[2], +m[3]] : null;
};
function backdrop(el: Element, root: Element): number[] {
  for (let e: Element | null = el; e && e !== root; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c) return c; }
  return [255, 255, 255];
}
const ownText = (el: Element) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Show and mark what Word hides in a docx-preview drawing; returns the numbers of the findings it placed. */
export function reveal(root: HTMLElement, items: { n: number; text: string; title: string }[]): Set<number> {
  const shown: HTMLElement[] = [];
  for (const el of root.querySelectorAll<HTMLElement>("span, a, p, td, li")) {
    let hit = false;
    if (el.tagName === "SPAN" && el.style.display === "none") { el.style.display = ""; hit = true; }
    if (!ownText(el)) { if (hit) shown.push(el); continue; }
    const cs = getComputedStyle(el);
    const fg = rgb(cs.color);
    if (fg && contrast(fg, backdrop(el, root)) < 3) { el.style.color = "#0B0B0B"; hit = true; }
    if (parseFloat(cs.fontSize) < 5.33 || parseFloat(cs.opacity) < 0.1) { el.style.fontSize = "8pt"; el.style.opacity = "1"; hit = true; }
    if (hit) shown.push(el);
  }
  for (const el of shown) el.classList.add("xr-reveal");
  const placed = new Set<number>();
  for (const it of items) {
    const probe = squash(it.text).slice(0, 24);
    if (!probe) continue;
    const el = shown.find((e) => !e.dataset.xrN && squash(e.textContent ?? "").includes(probe));
    if (!el) continue;
    el.dataset.xrN = String(it.n);
    el.title = `${it.n} · ${it.title}`;
    placed.add(it.n);
  }
  return placed;
}
