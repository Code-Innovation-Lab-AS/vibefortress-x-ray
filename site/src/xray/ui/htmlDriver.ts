/* The page's side of HTML and Markdown (release phase 3, US8, research R10, D-757). The analysis worker read the
   source; here the copy is drawn and measured:
   - DOMPurify cleans the copy (no scripts, no event handlers, no javascript: addresses), and every address is
     rewritten: addresses on this site and relative ones are removed (they would reach our own server), while addresses
     on other sites stay in the measured copy, where the page's policy (img-src, font-src, style-src) blocks them and
     the blocked attempts go to the counter.
   - The copy is drawn in a srcdoc frame with sandbox="allow-same-origin" and no allow-scripts: nothing in it can run,
     and it inherits the page's policy. The frame is 1024 by 768 pixels, off screen.
   - styleFindings measures it, then the frame is removed.
   The human view is a second copy without any outside address, shown in a fully sandboxed frame. */
import DOMPurify from "dompurify";
import { extendAnalysis } from "../checks/ocr-findings";
import { S } from "../core/strings";
import type { Analysis, CheckRun } from "../core/types";
import { styleFindings, locator, isRemote } from "../formats/html";

/** "keep" only removes what runs; "measure" and "view" also rewrite addresses (see the top of this file). */
type Mode = "keep" | "measure" | "view";
const URL_ATTRS = new Set(["src", "srcset", "poster", "background", "data", "xlink:href", "imagesrcset", "action", "formaction", "ping", "longdesc", "lowsrc", "dynsrc", "manifest", "cite"]);
/** A grey box for pictures in the human view: they would load from elsewhere. */
const PLACEHOLDER = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#e5e7eb"/></svg>');

const keep = (url: string, mode: Mode): string | null => {
  const u = url.trim();
  if (mode === "keep" || /^data:/i.test(u)) return u;
  if (mode === "view") return null;
  if (!isRemote(u)) return null;
  const abs = u.startsWith("//") ? "https:" + u : u;
  try { if (new URL(abs).origin === location.origin) return null; } catch { return null; }
  return abs;
};
const cssRewrite = (css: string, mode: Mode) => css
  .replace(/url\(\s*(['"]?)([^'")]*?)\1\s*\)/gi, (_m, _q, u: string) => { const k = keep(u, mode); return k ? `url("${k.replace(/"/g, "%22")}")` : "none"; })
  .replace(/@import\s+(['"])([^'"]+)\1\s*;?/gi, (_m, _q, u: string) => { const k = keep(u, mode); return k ? `@import url("${k.replace(/"/g, "%22")}");` : ""; });

function purify(html: string, mode: Mode): string {
  const p = DOMPurify(window);
  p.addHook("uponSanitizeAttribute", (node, data) => {
    const name = data.attrName;
    const tag = node.nodeName.toLowerCase();
    if (name === "style") { data.attrValue = cssRewrite(data.attrValue, mode); return; }
    // href on a link a person clicks is not a load; on SVG pictures it is.
    const loads = URL_ATTRS.has(name) || (name === "href" && /^(image|use|feimage)$/.test(tag));
    if (!loads) return;
    if (name === "srcset" || name === "imagesrcset") {
      const parts = data.attrValue.split(",").map((x) => { const [u, ...d] = x.trim().split(/\s+/); const k = u ? keep(u, mode) : null; return k ? [k, ...d].join(" ") : ""; }).filter(Boolean);
      if (parts.length) data.attrValue = parts.join(", "); else data.keepAttr = false;
      return;
    }
    const k = keep(data.attrValue, mode);
    if (k) data.attrValue = k;
    else if (mode === "view" && tag === "img" && name === "src") data.attrValue = PLACEHOLDER;
    else data.keepAttr = false;
  });
  p.addHook("uponSanitizeElement", (node, data) => {
    if (data.tagName === "style" && node.textContent) node.textContent = cssRewrite(node.textContent, mode);
  });
  return p.sanitize(html, {
    WHOLE_DOCUMENT: true,
    // Nothing that runs, navigates, submits, embeds or changes addresses; <style> stays (styling is what is measured).
    FORBID_TAGS: ["script", "noscript", "template", "iframe", "frame", "frameset", "object", "embed", "applet", "portal", "base", "meta", "link"],
    FORBID_ATTR: ["srcdoc", "formaction", "action", "ping", "target"],
    ADD_TAGS: ["style"],
    ALLOW_DATA_ATTR: true,
  }) as unknown as string;
}

// A frame off screen may get no animation frames: never wait more than 100 ms for one.
const nextFrame = (w: Window) => new Promise<void>((r) => { w.requestAnimationFrame(() => r()); setTimeout(r, 100); });
const settle = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Draw the measured copy, run the style pass, and return the result with its findings and the copy for the human view. */
export async function measureMarkup(a: Analysis, onBlocked: (url: string) => void): Promise<{ analysis: Analysis; view: string }> {
  const m = a.markup;
  if (!m) return { analysis: a, view: "" };
  // Parse the visitor's markup once: the page's policy reports every event handler in it as a blocked script while
  // it is parsed, so the two copies are made from a first pass that has none, and the counter shows each one once.
  const base = purify(m.html, "keep");
  const view = "<!doctype html>" + purify(base, "view");
  const source = a.document.parts[0]?.text ?? "";
  const frame = document.createElement("iframe");
  try {
    const measured = purify(base, "measure");
    frame.setAttribute("sandbox", "allow-same-origin");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:fixed;left:-20000px;top:0;width:1024px;height:768px;border:0;pointer-events:none";
    frame.srcdoc = "<!doctype html><html><head></head><body></body></html>";
    const loaded = new Promise<void>((resolve, reject) => { frame.onload = () => resolve(); setTimeout(() => reject(new Error("frame timeout")), 8000); });
    document.body.appendChild(frame);
    await loaded;
    const d = frame.contentDocument, w = frame.contentWindow;
    if (!d || !w) throw new Error("no frame document");
    // Listen first, then put the copy in: every load the page's policy blocks is seen.
    d.addEventListener("securitypolicyviolation", (e) => onBlocked((e as SecurityPolicyViolationEvent).blockedURI), true);
    const parsed = new DOMParser().parseFromString(measured, "text/html");
    d.replaceChild(d.importNode(parsed.documentElement, true), d.documentElement);
    await Promise.race([d.fonts?.ready ?? Promise.resolve(), settle(1500)]);
    await nextFrame(w); await nextFrame(w);
    const analysis = extendAnalysis(a, (set) => {
      const r = styleFindings(set, d, { partId: a.document.parts[0]?.id ?? "source", locs: m.locs, locate: m.locs ? undefined : locator(source), lineSource: source });
      const check: CheckRun = r.truncated ? { check: "html-hidden", status: "failed-partly", note: S.noteStyleLimit(r.textNodes) } : { check: "html-hidden", status: "ran" };
      return { parts: [], checks: [check] };
    });
    return { analysis, view };
  } catch {
    const analysis = extendAnalysis(a, () => ({ parts: [], checks: [{ check: "html-hidden", status: "failed-partly", note: S.noteStyleFailed }] }));
    return { analysis, view };
  } finally {
    frame.remove();
  }
}
