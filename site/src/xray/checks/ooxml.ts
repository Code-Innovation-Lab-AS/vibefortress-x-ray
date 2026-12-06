/* Shared Office rules (research R8): XML helpers, effective run formatting through styles.xml, the background behind a
   run, and the D-700 thresholds applied to declared colours and sizes. Works with @xmldom/xmldom (workers, Node). */
import { DOMParser } from "@xmldom/xmldom";
import { byContrast, bySize, colourContrast } from "../core/thresholds";

export type El = Element;
export const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

export function parseXml(xml: string): Document {
  return new DOMParser().parseFromString(xml, "text/xml") as unknown as Document;
}
export const local = (n: Node) => (n as Element).localName ?? (n.nodeName.includes(":") ? n.nodeName.split(":")[1] : n.nodeName);
export function kids(el: Node | null | undefined, name?: string): El[] {
  const out: El[] = [];
  if (!el) return out;
  for (let c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && (!name || local(c) === name)) out.push(c as El);
  return out;
}
export const kid = (el: Node | null | undefined, name: string) => kids(el, name)[0];
export function attr(el: El | null | undefined, name: string): string | null {
  if (!el?.attributes) return null;
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i];
    if ((a.localName ?? a.name.split(":").pop()) === name) return a.value;
  }
  return null;
}
export function descendants(el: Node, name: string): El[] {
  const out: El[] = [];
  const walk = (n: Node) => { for (let c = n.firstChild; c; c = c.nextSibling) if (c.nodeType === 1) { if (local(c) === name) out.push(c as El); walk(c); } };
  walk(el);
  return out;
}
/** A Word on/off property: present means on unless w:val is false, 0 or off. */
export function onOff(el: El | undefined): boolean | undefined {
  if (!el) return undefined;
  const v = attr(el, "val");
  return !(v === "false" || v === "0" || v === "off");
}

export interface RunProps { vanish?: boolean; specVanish?: boolean; webHidden?: boolean; color?: string; sz?: number; shd?: string; highlight?: string }

export function readRPr(rPr: El | undefined): RunProps {
  if (!rPr) return {};
  const p: RunProps = {};
  const v = onOff(kid(rPr, "vanish")); if (v !== undefined) p.vanish = v;
  const sv = onOff(kid(rPr, "specVanish")); if (sv !== undefined) p.specVanish = sv;
  const wh = onOff(kid(rPr, "webHidden")); if (wh !== undefined) p.webHidden = wh;
  const c = attr(kid(rPr, "color"), "val"); if (c) p.color = c;
  const sz = attr(kid(rPr, "sz"), "val"); if (sz && /^\d+$/.test(sz)) p.sz = Number(sz);
  const shd = shdFill(kid(rPr, "shd")); if (shd) p.shd = shd;
  const hl = attr(kid(rPr, "highlight"), "val"); if (hl && hl !== "none") p.highlight = hl;
  return p;
}
export function shdFill(shd: El | undefined): string | undefined {
  if (!shd) return undefined;
  const fill = attr(shd, "fill");
  if (fill && fill !== "auto" && /^[0-9A-Fa-f]{6}$/.test(fill)) return fill;
  const val = attr(shd, "val");
  if (val === "solid") { const c = attr(shd, "color"); if (c && /^[0-9A-Fa-f]{6}$/.test(c)) return c; }
  return undefined;
}

interface Style { type: string; basedOn?: string; rPr: RunProps; pShd?: string }
export interface Styles { defaults: RunProps; styles: Map<string, Style>; defaultPara?: string }

export function readStyles(xml: string | null): Styles {
  const out: Styles = { defaults: {}, styles: new Map() };
  if (!xml) return out;
  const root = parseXml(xml).documentElement;
  const dd = kid(root, "docDefaults");
  out.defaults = readRPr(kid(kid(dd, "rPrDefault"), "rPr"));
  for (const s of kids(root, "style")) {
    const id = attr(s, "styleId"); if (!id) continue;
    const st: Style = { type: attr(s, "type") ?? "paragraph", basedOn: attr(kid(s, "basedOn"), "val") ?? undefined, rPr: readRPr(kid(s, "rPr")), pShd: shdFill(kid(kid(s, "pPr"), "shd")) };
    out.styles.set(id, st);
    if (attr(s, "default") === "1" && st.type === "paragraph") out.defaultPara = id;
  }
  return out;
}

/** The run formatting of a style and the styles it is based on (base first, at most 20 levels). */
export function styleChain(styles: Styles, id: string | undefined): RunProps {
  const chain: Style[] = [];
  const seen = new Set<string>();
  while (id && !seen.has(id) && chain.length < 20) { seen.add(id); const s = styles.styles.get(id); if (!s) break; chain.unshift(s); id = s.basedOn; }
  return Object.assign({}, ...chain.map((s) => s.rPr));
}
export function styleShd(styles: Styles, id: string | undefined): string | undefined {
  const seen = new Set<string>();
  while (id && !seen.has(id)) { seen.add(id); const s = styles.styles.get(id); if (!s) return undefined; if (s.pShd) return s.pShd; id = s.basedOn; }
  return undefined;
}

export const HIGHLIGHT: Record<string, string> = {
  yellow: "FFFF00", green: "00FF00", cyan: "00FFFF", magenta: "FF00FF", blue: "0000FF", red: "FF0000", darkBlue: "000080", darkCyan: "008080",
  darkGreen: "008000", darkMagenta: "800080", darkRed: "800000", darkYellow: "808000", darkGray: "808080", lightGray: "C0C0C0", black: "000000", white: "FFFFFF",
};

export type RunClass =
  | { kind: "office-hidden"; code: "w:vanish" | "w:specVanish" | "w:webHidden" }
  | { kind: "visually-hidden"; code: "same-colour" | "tiny-font"; ratio?: number; pt?: number }
  | { kind: "hard-to-see"; code: "hard-contrast" | "small-font"; ratio?: number; pt?: number };

/** D-700 applied to a run's effective formatting against the colour behind it. */
export function classifyRun(p: RunProps, background: string): RunClass | null {
  if (p.vanish) return { kind: "office-hidden", code: "w:vanish" };
  if (p.specVanish) return { kind: "office-hidden", code: "w:specVanish" };
  if (p.webHidden) return { kind: "office-hidden", code: "w:webHidden" };
  const behind = p.shd ?? (p.highlight ? HIGHLIGHT[p.highlight] : undefined) ?? background;
  let colour: RunClass | null = null;
  if (p.color && p.color !== "auto" && /^[0-9A-Fa-f]{6}$/.test(p.color)) {
    const ratio = Math.round(colourContrast(p.color, behind) * 100) / 100;
    const v = byContrast(ratio);
    if (v === "hidden") return { kind: "visually-hidden", code: "same-colour", ratio };
    if (v === "hard-to-see") colour = { kind: "hard-to-see", code: "hard-contrast", ratio };
  }
  if (p.sz !== undefined) {
    const pt = p.sz / 2;
    const v = bySize(pt);
    if (v === "hidden") return { kind: "visually-hidden", code: "tiny-font", pt };
    if (v === "hard-to-see" && !colour) colour = { kind: "hard-to-see", code: "small-font", pt };
  }
  return colour;
}

/** Relationships of a part: id → {type (last path segment), target, external}. */
export function readRels(xml: string | null): Map<string, { type: string; target: string; external: boolean }> {
  const out = new Map<string, { type: string; target: string; external: boolean }>();
  if (!xml) return out;
  for (const r of kids(parseXml(xml).documentElement, "Relationship")) {
    out.set(attr(r, "Id") ?? "", { type: (attr(r, "Type") ?? "").split("/").pop() ?? "", target: attr(r, "Target") ?? "", external: attr(r, "TargetMode") === "External" });
  }
  return out;
}

export function hostOf(target: string): string {
  try { return new URL(target).host || target.slice(0, 60); } catch { return target.replace(/^file:\/*/i, "").split(/[\\/]/)[0].slice(0, 60) || "an outside address"; }
}
