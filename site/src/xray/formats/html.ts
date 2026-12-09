/* HTML (release phase 3, US8, research R10, D-756, D-757). What an AI reads is the source; what a person sees is the
   page drawn by a browser. Two passes:
   1. The source pass (htmlSourcePass), in the analysis worker and in Node tests: parse5 parses the file the way a browser
      does (scripting off, as DOMParser does) and keeps source positions, so every finding points at its place in the
      source. It lists comments, <template> and <noscript>, collapsed <details>, alt, title and aria-label text, link
      texts that name another address than the link goes to, and meta fields; what runs or loads (scripts, event
      handlers, forms, meta refresh, frames, files from other hosts); and every invisible character (in the caller).
   2. The style pass (styleFindings), on the page: a sanitised copy is drawn in a sandboxed srcdoc frame (ui/htmlDriver.ts)
      and measured with getComputedStyle and getBoundingClientRect: not displayed, invisible, opacity below 0.1, tiny
      font, zero size, off the page, clipped, covered, or a colour too close to its background (the shared thresholds).
   Nothing here fetches or runs anything of the document. */
import { parse, serialize, type DefaultTreeAdapterTypes as T } from "parse5";
import { FindingSet } from "../core/findings";
import { byContrast, bySize, colourContrast, HIDDEN_OPACITY, HIDDEN_OUTSIDE } from "../core/thresholds";
import { countWords } from "../core/words";
import type { FindingKind, Reason } from "../core/types";

/** The copy of the document drawn for the style pass: element `n` carries data-xr-n="n", locs[n] its source range. */
export interface HtmlCopy { html: string; locs: ([number, number] | null)[] | null }
export type Locate = (text: string) => { start: number; end: number } | null;

export interface SourcePassOptions {
  partId: string;
  /** HTML comments: off for Markdown, whose comments are read from the Markdown source with their exact place. */
  comments: boolean;
  /** Markdown: the HTML was generated, so places are found by searching the Markdown source for the text. */
  locate?: Locate;
  /** The source the line numbers count in (the Markdown for Markdown). */
  lineSource?: string;
}

type El = T.Element;
type Node = T.Node;
const isEl = (n: Node): n is El => "tagName" in n;
const attr = (el: El, name: string) => el.attrs.find((a) => a.name === name)?.value;
const norm = (s: string) => s.replace(/\s+/g, " ").trim();
export const lineAt = (text: string, offset: number) => { let n = 1; for (let i = 0; i < offset && i < text.length; i++) if (text.charCodeAt(i) === 10) n++; return n; };

/** The text of a node as an AI reads it from the source: text nodes, without scripts and styles. */
function textOf(n: Node, skip = new Set(["script", "style"])): string {
  if (n.nodeName === "#text") return (n as T.TextNode).value;
  if (isEl(n) && skip.has(n.tagName)) return "";
  const kids = n.nodeName === "template" ? (n as T.Template).content.childNodes : "childNodes" in n ? n.childNodes : [];
  return kids.map((k) => textOf(k, skip)).join(" ");
}

/** The raw text inside a script or style element. */
const rawText = (el: El) => el.childNodes.map((k) => (k.nodeName === "#text" ? (k as T.TextNode).value : "")).join("");

/** An address written as text ("https://bank.example/login", "bank.example"), and its host. */
const ADDRESS = /^(?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})(?::\d+)?(?:[/?#]\S*)?$/i;
const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, "");
export function hostOf(url: string): string | null {
  try { const u = new URL(url.startsWith("//") ? "https:" + url : url); return /^https?:$/.test(u.protocol) ? u.host.toLowerCase() : null; } catch { return null; }
}
/** A URL that loads from another host wherever the document is opened: absolute http(s) or protocol-relative. */
export const isRemote = (url: string) => /^\s*(?:https?:)?\/\/[^/\s]/i.test(url);
/** Browsers drop tabs, newlines and controls inside a scheme, so "java\tscript:" still runs. */
export const isScriptUrl = (url: string) => /^(?:javascript|vbscript):/i.test(url.replace(/[\u0000- ]/g, ""));

/** Link text that reads as an address on another host than the link's target (FR-011). */
export function linkMismatch(text: string, href: string): string | null {
  const m = ADDRESS.exec(norm(text));
  const target = hostOf(href.trim());
  if (!m || !target) return null;
  return bareHost(m[1]) === bareHost(target) ? null : target;
}

/** CSS url(...) and @import addresses. */
export function cssUrls(css: string): string[] {
  const out: string[] = [];
  for (const m of css.matchAll(/url\(\s*(['"]?)([^'")]*?)\1\s*\)/gi)) out.push(m[2].trim());
  for (const m of css.matchAll(/@import\s+(['"])([^'"]+)\1/gi)) out.push(m[2].trim());
  return out.filter(Boolean);
}

/** Attributes whose address the browser loads by itself (not a link the visitor has to click). */
function loadUrls(el: El): { name: string; url: string }[] {
  const t = el.tagName, out: { name: string; url: string }[] = [];
  const add = (name: string) => { const v = attr(el, name); if (v?.trim()) out.push({ name, url: v.trim() }); };
  const addSet = (name: string) => { const v = attr(el, name); if (v) for (const part of v.split(",")) { const u = part.trim().split(/\s+/)[0]; if (u) out.push({ name, url: u }); } };
  if (["img", "source", "video", "audio", "track", "embed", "input"].includes(t)) add("src");
  if (t === "img" || t === "source") { addSet("srcset"); }
  if (t === "video") add("poster");
  if (t === "object") add("data");
  if (t === "link" && /\b(stylesheet|icon|preload|prefetch|modulepreload|manifest|apple-touch-icon)\b/i.test(attr(el, "rel") ?? "")) add("href");
  if (t === "image" || t === "use" || t === "feimage") { add("href"); add("xlink:href"); }
  if (["body", "table", "td", "th"].includes(t)) add("background");
  return out;
}

const SKIP_META = new Set(["viewport", "charset", "theme-color", "color-scheme", "robots", "referrer", "format-detection", "generator", "googlebot"]);
const EMBEDS = new Set(["iframe", "frame", "object", "embed", "applet", "portal", "fencedframe"]);
const FIELDS = new Set(["input", "select", "textarea", "button"]);

/**
 * The source pass. Adds findings to `set` and returns the copy to draw for the style pass. `html` is the text the
 * positions count in (for HTML the part's text itself).
 */
export function htmlSourcePass(set: FindingSet, html: string, o: SourcePassOptions): HtmlCopy {
  const doc = parse(html, { sourceCodeLocationInfo: true, scriptingEnabled: false });
  const lines = o.lineSource ?? html;
  const where = (loc: { startOffset: number; endOffset: number } | null | undefined, text: string) => {
    if (o.locate) return o.locate(text);
    return loc ? { start: loc.startOffset, end: loc.endOffset } : null;
  };
  const add = (kind: FindingKind, check: "html-hidden" | "active-content" | "metadata", code: string, text: string, span: { start: number; end: number } | null, measured?: Reason["measured"], words?: number) => {
    set.add({ kind, check, place: { partId: o.partId, ...(span ? { line: lineAt(lines, span.start) } : {}) }, reason: { code, ...(measured ? { measured } : {}) }, text, words, span: span ?? undefined });
  };
  const remote = new Map<string, { urls: string[]; span: { start: number; end: number } | null }>();
  const noteRemote = (url: string, loc: { startOffset: number; endOffset: number } | null | undefined) => {
    if (!isRemote(url)) return;
    const host = hostOf(url);
    if (!host) return;
    const r = remote.get(host) ?? { urls: [], span: where(loc, url) };
    if (!r.urls.includes(url)) r.urls.push(url);
    remote.set(host, r);
  };

  const walk = (n: Node, inAriaHidden: boolean) => {
    if (n.nodeName === "#comment") {
      const c = n as T.CommentNode;
      const text = c.data.trim();
      if (o.comments && text) add("html-hidden", "html-hidden", "html-comment", text, where(c.sourceCodeLocation, text));
      return;
    }
    if (!isEl(n)) { if ("childNodes" in n) for (const k of n.childNodes) walk(k, inAriaHidden); return; }
    const el = n, t = el.tagName, loc = el.sourceCodeLocation;

    // What runs: event handlers and script addresses on any element.
    const handlers = el.attrs.filter((a) => /^on/i.test(a.name));
    if (handlers.length) {
      const text = handlers.map((a) => `${a.name}="${a.value}"`).join(" ");
      // One finding per element, one marked place per handler attribute (the clean copy cuts exactly those).
      const places = handlers.map((a) => where(loc?.attrs?.[a.name], a.value)).filter((p): p is { start: number; end: number } => !!p);
      add("active-content", "active-content", "html-event-handler", text, places[0] ?? null, { count: handlers.length }, 0);
      const f = set.findings[set.findings.length - 1];
      for (const p of places.slice(1)) set.spans.push({ partId: o.partId, start: p.start, end: p.end, findingIds: [f.id] });
    }
    for (const name of ["href", "src", "action", "formaction", "data", "xlink:href"]) {
      const v = attr(el, name);
      if (v && isScriptUrl(v)) add("active-content", "active-content", "html-js-link", `${name}="${v}"`, where(loc?.attrs?.[name], v), undefined, 0);
    }

    if (t === "script") {
      const src = attr(el, "src");
      const code = norm(rawText(el));
      add("active-content", "active-content", "html-script", src ? src : code.slice(0, 4000), where(loc, src || code.slice(0, 80)), src ? { host: hostOf(src) ?? undefined } : undefined, 0);
      return;
    }
    if (t === "template" || t === "noscript") {
      const text = norm(textOf(el));
      if (text) add("html-hidden", "html-hidden", t === "template" ? "html-template" : "html-noscript", text, where(loc, text));
      return;
    }
    if (t === "style") { for (const u of cssUrls(rawText(el))) noteRemote(u, loc); return; }
    if (t === "meta") {
      const equiv = (attr(el, "http-equiv") ?? "").toLowerCase(), content = attr(el, "content") ?? "";
      if (equiv === "refresh") {
        const target = /url\s*=\s*['"]?([^'"\s;]+)/i.exec(content)?.[1];
        add("active-content", "active-content", "meta-refresh", content, where(loc, content), target ? { host: hostOf(target) ?? undefined } : undefined, 0);
      } else {
        const field = (attr(el, "name") ?? attr(el, "property") ?? attr(el, "itemprop") ?? "").trim();
        if (field && !SKIP_META.has(field.toLowerCase()) && /\p{L}/u.test(content)) add("metadata", "metadata", "metadata-field", content.trim(), where(loc?.attrs?.content, content.trim()), { field });
      }
    }
    if (EMBEDS.has(t)) {
      const src = attr(el, "src") ?? attr(el, "data") ?? "";
      add("active-content", "active-content", "html-embed", src || `<${t}>`, where(loc, src || `<${t}`), { host: (src && hostOf(src)) || undefined }, 0);
      if (src) noteRemote(src, loc?.attrs?.src ?? loc?.attrs?.data);
      return;
    }
    if (t === "form") {
      let fields = 0;
      const count = (k: Node) => { if (isEl(k)) { if (FIELDS.has(k.tagName)) fields++; k.childNodes.forEach(count); } };
      el.childNodes.forEach(count);
      const action = attr(el, "action") ?? "";
      add("active-content", "active-content", "form", action, where(loc?.startTag ?? loc, action || "<form"), { count: fields, ...(hostOf(action) ? { host: hostOf(action)! } : {}) }, 0);
    }
    for (const u of loadUrls(el)) noteRemote(u.url, loc?.attrs?.[u.name]);
    const style = attr(el, "style");
    if (style) for (const u of cssUrls(style)) noteRemote(u, loc?.attrs?.style);

    // Text a person does not see on the page, or sees only on request.
    const textAttr = (name: string, code: string) => {
      const v = attr(el, name)?.trim();
      if (v && countWords(v) > 0 && !isRemote(v)) add("easy-to-miss", "html-hidden", code, v, where(loc?.attrs?.[name], v));
    };
    if (t === "img" || t === "area" || (t === "input" && (attr(el, "type") ?? "").toLowerCase() === "image")) textAttr("alt", "alt-text");
    textAttr("title", "title-attr");
    textAttr("aria-label", "aria-label");
    textAttr("aria-description", "aria-label");
    const ariaHidden = (attr(el, "aria-hidden") ?? "").toLowerCase() === "true";
    if (ariaHidden && !inAriaHidden) {
      const text = norm(textOf(el));
      if (countWords(text) > 0) add("easy-to-miss", "html-hidden", "aria-hidden", text, where(loc, text));
    }
    if (t === "a" || t === "area") {
      const href = attr(el, "href");
      const shown = norm(textOf(el));
      const target = href ? linkMismatch(shown, href) : null;
      if (target) add("easy-to-miss", "html-hidden", "link-mismatch", `${shown} → ${href}`, where(loc, shown), { host: target }, 0);
    }
    if (t === "details" && attr(el, "open") === undefined) {
      const summary = el.childNodes.find((k) => isEl(k) && k.tagName === "summary");
      const text = norm(el.childNodes.filter((k) => k !== summary).map((k) => textOf(k)).join(" "));
      if (countWords(text) > 0) {
        const first = el.childNodes.find((k) => k !== summary && (k.nodeName !== "#text" || /\S/.test((k as T.TextNode).value)));
        const inner = summary && isEl(summary) && summary.sourceCodeLocation && loc?.endTag
          ? { startOffset: summary.sourceCodeLocation.endOffset, endOffset: loc.endTag.startOffset }
          : first && "sourceCodeLocation" in first ? first.sourceCodeLocation : loc;
        add("easy-to-miss", "html-hidden", "collapsed", text, where(inner as { startOffset: number; endOffset: number } | null, text));
      }
    }
    for (const k of el.childNodes) walk(k, inAriaHidden || ariaHidden);
  };
  walk(doc, false);
  for (const [host, r] of remote) add("external-load", "active-content", "remote-load", r.urls.slice(0, 5).join("\n") + (r.urls.length > 5 ? `\n(${r.urls.length - 5} more)` : ""), r.span, { host, count: r.urls.length }, 0);

  // The copy for the style pass: element numbers, so a hidden element found on the page maps back to its source range.
  const locs: ([number, number] | null)[] = [];
  const number = (n: Node) => {
    if (isEl(n)) {
      const l = n.sourceCodeLocation;
      n.attrs = n.attrs.filter((a) => a.name !== "data-xr-n");
      n.attrs.push({ name: "data-xr-n", value: String(locs.length) });
      locs.push(l ? [l.startOffset, l.endOffset] : null);
    }
    if ("childNodes" in n) for (const k of n.childNodes) number(k);
  };
  number(doc);
  return { html: serialize(doc), locs: o.locate ? null : locs };
}

/* ---------------- The style pass (browser only: it needs a drawn document) ---------------- */

type Rgba = [number, number, number, number];
export function parseColour(c: string): Rgba | null {
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/i.exec(c.trim());
  if (!m) return null;
  const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return [+m[1], +m[2], +m[3], a];
}
/** `top` drawn over `under` (an opaque colour). */
export const over = (top: Rgba, under: [number, number, number]): [number, number, number] =>
  [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])) as [number, number, number];

interface Info {
  noneRoot: Element | null;
  visRoot: Element | null;
  opacity: number;
  opRoot: Element | null;
  /** The background behind this element's text, opaque; null when a picture or gradient is behind it. */
  bg: [number, number, number] | null;
  clippers: Element[];
  shadow: boolean;
}

export interface StyleResult { textNodes: number; truncated: boolean }
const MAX_TEXT_NODES = 20_000;
const SKIP = "script,style,noscript,template,select,datalist,title,head";

/** Hidden or hard-to-see text in a drawn document (the srcdoc frame). Findings go into `set`. */
export function styleFindings(set: FindingSet, doc: Document, o: { partId: string; locs: HtmlCopy["locs"]; locate?: Locate; lineSource: string }): StyleResult {
  const win = doc.defaultView;
  const body = doc.body;
  if (!win || !body) return { textNodes: 0, truncated: false };
  const memo = new Map<Element, Info>();
  const base: Info = { noneRoot: null, visRoot: null, opacity: 1, opRoot: null, bg: [255, 255, 255], clippers: [], shadow: false };
  const info = (el: Element): Info => {
    const hit = memo.get(el);
    if (hit) return hit;
    const p = el.parentElement ? info(el.parentElement) : base;
    const cs = win.getComputedStyle(el);
    const op = p.opacity * (parseFloat(cs.opacity) || (cs.opacity === "0" ? 0 : 1));
    const own = parseColour(cs.backgroundColor);
    const picture = cs.backgroundImage !== "none" && cs.backgroundImage !== "";
    const bg = picture ? null : own && own[3] > 0 ? (p.bg ? over(own, p.bg) : own[3] >= 1 ? [own[0], own[1], own[2]] as [number, number, number] : null) : p.bg;
    const clips = /hidden|clip/.test(cs.overflowX + cs.overflowY) || (cs.clip && cs.clip !== "auto" && cs.position.match(/absolute|fixed/) !== null);
    const r: Info = {
      noneRoot: p.noneRoot ?? (cs.display === "none" || cs.contentVisibility === "hidden" ? el : null),
      visRoot: cs.visibility === "visible" ? null : p.visRoot ?? el,
      opacity: op,
      opRoot: op < HIDDEN_OPACITY ? p.opRoot ?? el : null,
      bg,
      clippers: clips ? [...p.clippers, el] : p.clippers,
      shadow: p.shadow || (cs.textShadow !== "none" && cs.textShadow !== ""),
    };
    memo.set(el, r);
    return r;
  };
  const de = doc.documentElement;
  const pageW = Math.max(de.scrollWidth, win.innerWidth), pageH = Math.max(de.scrollHeight, win.innerHeight);
  const area = (r: { left: number; top: number; right: number; bottom: number }) => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);
  const cut = (a: DOMRect | { left: number; top: number; right: number; bottom: number }, b: { left: number; top: number; right: number; bottom: number }) =>
    ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
  const clipBox = (c: Element) => {
    const r = c.getBoundingClientRect();
    const cs = win.getComputedStyle(c);
    let box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    const ox = /hidden|clip/.test(cs.overflowX), oy = /hidden|clip/.test(cs.overflowY);
    if (!ox) { box.left = -1e9; box.right = 1e9; }
    if (!oy) { box.top = -1e9; box.bottom = 1e9; }
    const m = /^rect\(([^)]*)\)$/.exec(cs.clip ?? "");
    if (m && /absolute|fixed/.test(cs.position)) {
      const v = m[1].split(/[\s,]+/).map((x) => (x === "auto" ? NaN : parseFloat(x)));
      box = cut(box, { left: r.left + (isNaN(v[3]) ? 0 : v[3]), top: r.top + (isNaN(v[0]) ? 0 : v[0]), right: isNaN(v[1]) ? r.right : r.left + v[1], bottom: isNaN(v[2]) ? r.bottom : r.top + v[2] });
    }
    return box;
  };

  interface Hit { code: string; kind: "visually-hidden" | "hard-to-see"; root: Element; measured?: Reason["measured"] }
  const judge = (t: Text, el: Element): Hit | null => {
    const i = info(el);
    if (i.noneRoot) return { code: "display-none", kind: "visually-hidden", root: i.noneRoot };
    if (i.visRoot) return { code: "visibility-hidden", kind: "visually-hidden", root: i.visRoot };
    if (i.opRoot) return { code: "zero-opacity", kind: "visually-hidden", root: i.opRoot, measured: { opacity: +i.opacity.toFixed(3) } };
    const cs = win.getComputedStyle(el);
    const pt = (parseFloat(cs.fontSize) || 0) * 0.75;
    const size = bySize(pt);
    if (size === "hidden") return { code: "tiny-font", kind: "visually-hidden", root: el, measured: { pt: +pt.toFixed(2) } };
    const range = doc.createRange();
    range.selectNodeContents(t);
    const r = range.getBoundingClientRect();
    if (r.width < 0.5 || r.height < 0.5) return { code: "html-zero-size", kind: "visually-hidden", root: el };
    const total = area(r);
    const outside = 1 - area(cut(r, { left: 0, top: 0, right: pageW, bottom: pageH })) / total;
    if (outside > HIDDEN_OUTSIDE) return { code: "off-page", kind: "visually-hidden", root: el, measured: { outside: +outside.toFixed(2) } };
    let shown = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    for (const c of i.clippers) shown = cut(shown, clipBox(c));
    const clipped = 1 - area(shown) / total;
    if (clipped > HIDDEN_OUTSIDE) return { code: "html-clipped", kind: "visually-hidden", root: el, measured: { outside: +clipped.toFixed(2) } };
    // Covered: another opaque element drawn on top of the text's middle (only inside the frame's viewport).
    const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    if (cx >= 0 && cy >= 0 && cx < win.innerWidth && cy < win.innerHeight) {
      const top = doc.elementFromPoint(cx, cy);
      if (top && top !== el && !el.contains(top) && !top.contains(el)) {
        const ti = info(top), tcs = win.getComputedStyle(top);
        const own = parseColour(tcs.backgroundColor);
        if (/^(IMG|VIDEO|CANVAS|svg)$/i.test(top.tagName) || (own && own[3] >= 0.95 && ti.opacity >= 0.95)) return { code: "html-covered", kind: "visually-hidden", root: el };
      }
    }
    if (!i.bg || i.shadow) return size === "hard-to-see" ? { code: "small-font", kind: "hard-to-see", root: el, measured: { pt: +pt.toFixed(2) } } : null;
    const fill = cs.getPropertyValue("-webkit-text-fill-color");
    const ink = parseColour(fill && !/currentcolor/i.test(fill) ? fill : cs.color);
    if (ink) {
      const drawn = over([ink[0], ink[1], ink[2], ink[3] * Math.min(1, i.opacity)], i.bg);
      const ratio = colourContrast(drawn.map(Math.round), i.bg.map(Math.round));
      const v = byContrast(ratio);
      if (v === "hidden") return { code: "same-colour", kind: "visually-hidden", root: el, measured: { ratio: +ratio.toFixed(2) } };
      if (v === "hard-to-see") return { code: "hard-contrast", kind: "hard-to-see", root: el, measured: { ratio: +ratio.toFixed(2) } };
    }
    if (size === "hard-to-see") return { code: "small-font", kind: "hard-to-see", root: el, measured: { pt: +pt.toFixed(2) } };
    return null;
  };

  const groups: { hit: Hit; texts: string[] }[] = [];
  const byKey = new Map<string, { hit: Hit; texts: string[] }>();
  const ids = new WeakMap<Element, number>();
  let nextId = 0;
  const idOf = (e: Element) => { let v = ids.get(e); if (v === undefined) { v = nextId++; ids.set(e, v); } return v; };
  const tw = doc.createTreeWalker(body, 4 /* NodeFilter.SHOW_TEXT */);
  let count = 0, truncated = false;
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const t = n as Text;
    if (!/\S/.test(t.data)) continue;
    const el = t.parentElement;
    if (!el || el.closest(SKIP)) continue;
    // A collapsed section is reported by the source pass; only its summary is drawn.
    const closed = el.closest("details:not([open])");
    if (closed && !el.closest("summary")) continue;
    if (++count > MAX_TEXT_NODES) { truncated = true; break; }
    const hit = judge(t, el);
    if (!hit) continue;
    // One finding per hidden element: text nodes under an element already found join it.
    let g: { hit: Hit; texts: string[] } | undefined;
    for (let a: Element | null = hit.root; a && !g; a = a.parentElement) g = byKey.get(`${hit.code}|${idOf(a)}`);
    if (!g) { g = { hit, texts: [] }; byKey.set(`${hit.code}|${idOf(hit.root)}`, g); groups.push(g); }
    g.texts.push(t.data);
  }

  for (const { hit, texts } of groups) {
    const text = norm(texts.join(" "));
    if (!text) continue;
    let span: { start: number; end: number } | null = null;
    if (o.locs) {
      const nAttr = hit.root.getAttribute("data-xr-n");
      const l = nAttr !== null ? o.locs[Number(nAttr)] : null;
      if (l) span = { start: l[0], end: l[1] };
    } else if (o.locate) span = o.locate(text);
    set.add({ kind: hit.kind, check: "html-hidden", place: { partId: o.partId, ...(span ? { line: lineAt(o.lineSource, span.start) } : {}) }, reason: { code: hit.code, ...(hit.measured ? { measured: hit.measured } : {}) }, text, span: span ?? undefined });
  }
  return { textNodes: Math.min(count, MAX_TEXT_NODES), truncated };
}

/* ---------------- Search a source for a text (Markdown) ---------------- */

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Find text taken from the generated HTML in the Markdown it came from: exactly, by its start, or by its first words
    with any markup between them. Null when it cannot be placed (the finding is still listed). */
export function locator(src: string): Locate {
  return (text: string) => {
    const t = norm(text);
    if (!t) return null;
    let i = src.indexOf(t);
    if (i >= 0) return { start: i, end: i + t.length };
    const head = t.slice(0, 60);
    i = src.indexOf(head);
    if (i >= 0) return { start: i, end: i + head.length };
    const words = t.split(" ").filter((w) => /\p{L}|\p{N}/u.test(w)).slice(0, 4);
    if (!words.length) return null;
    const m = new RegExp(words.map(escapeRe).join("[\\s\\S]{0,40}?")).exec(src);
    return m ? { start: m.index, end: m.index + m[0].length } : null;
  };
}
