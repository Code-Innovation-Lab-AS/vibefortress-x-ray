/* The compare view (FR-004 to FR-007): what a person sees and what an AI reads, laid on top of each other in a
   before/after slider. Both sides are drawn at the same size so they line up: a PDF page is the same picture on both
   sides, faded on the AI side with the text a person can't see written out where it sits; a Word file is drawn twice,
   the AI side with hidden, white and tiny runs shown; text is set in the same type on both sides. Every finding is
   marked with a pattern and a label, never by colour alone; decoded messages are shown in plain letters. Selecting a
   finding scrolls to it and moves the divider so the AI side shows it. */
import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import { LIMITS } from "../core/limits";
import { S } from "../core/strings";
import type { Analysis, Finding, Part } from "../core/types";
import { escapeInvisible } from "../checks/unicode";
import { BeforeAfter, useSplit } from "./BeforeAfter";
import { differs } from "./compare";
import { markStyle, reasonText } from "./format";
import type { PageImage } from "./pdfDriver";
import { displayCopy } from "./docxDisplay";

export type Human = { kind: "pdf"; images: PageImage[] } | { kind: "docx"; bytes: ArrayBuffer } | { kind: "text"; text: string };

type Select = { selected: string | null; onSelect: (id: string) => void };
const NONE: Finding[] = [];

/** Cut a part's text at every span edge: each piece knows which findings cover it. */
function pieces(part: Part, a: Analysis): { start: number; end: number; ids: string[] }[] {
  const spans = a.spans.filter((s) => s.partId === part.id);
  const cuts = new Set([0, part.text.length]);
  for (const s of spans) { cuts.add(Math.max(0, s.start)); cuts.add(Math.min(part.text.length, s.end)); }
  const edges = [...cuts].sort((x, y) => x - y);
  const out: { start: number; end: number; ids: string[] }[] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const [s, e] = [edges[i], edges[i + 1]];
    const ids = spans.filter((sp) => sp.start <= s && sp.end >= e).flatMap((sp) => sp.findingIds);
    out.push({ start: s, end: e, ids });
  }
  return out;
}

/** A part's text as the AI reads it, findings marked. flow: set in the same type as the person's side, no heading. */
function AiPart({ part, a, byId, selected, onSelect, flow = false }: { part: Part; a: Analysis; byId: Map<string, Finding>; flow?: boolean } & Select) {
  const first = new Set<string>();
  const nodes: ReactNode[] = pieces(part, a).map((p, i) => {
    const raw = part.text.slice(p.start, p.end);
    if (!p.ids.length) return <span key={i}>{escapeInvisible(raw)}</span>;
    // The innermost (last added) finding decides the look; a decoded message replaces the invisible characters.
    const f = byId.get(p.ids[p.ids.length - 1])!;
    const style = markStyle(f);
    const isFirst = !first.has(f.id); first.add(f.id);
    const shown = f.kind === "invisible-chars" && f.decoded ? (isFirst ? `«${f.decoded}»` : "") : escapeInvisible(raw);
    return (
      <span key={i} id={isFirst ? `ai-${f.id}` : undefined} className={`${style.cls} ${selected === f.id ? "xr-selected" : ""}`} onClick={() => onSelect(f.id)} title={reasonText(f)}>
        {isFirst && <span className="xr-label">{style.label}</span>}{shown}
      </span>
    );
  });
  const body = part.text.trim()
    ? <div className={`whitespace-pre-wrap break-words ${flow ? "text-[15px] leading-relaxed" : "font-mono text-[13.5px] leading-relaxed"}`}>{nodes}</div>
    : <p className="text-[14px] text-muted">{S.aiViewEmpty}</p>;
  if (flow) return body;
  return (
    <section aria-label={part.label}>
      <h4 className="mb-1 text-[13px] uppercase tracking-wide text-muted">{part.label}{!part.visibleToPerson && " · not shown on the page"}</h4>
      {body}
    </section>
  );
}

/** Parts only the AI reads (comments, metadata, attachments ...), below the pages on the AI side. */
function AiOnlyParts({ parts, a, byId, ...sel }: { parts: Part[]; a: Analysis; byId: Map<string, Finding> } & Select) {
  if (!parts.length) return null;
  return (
    <div className="mt-4 grid gap-5 rounded-[6px] bg-bg p-4 ring-1 ring-line">
      <p className="text-[14px] font-medium">{S.aiOnlyParts}</p>
      {parts.map((p) => <AiPart key={p.id} part={p} a={a} byId={byId} {...sel} />)}
    </div>
  );
}

const clip = (s: string) => (s.length > LIMITS.previewChars ? s.slice(0, LIMITS.previewChars) + "…" : s);

/** A finding written out on the AI side of a page. */
function Chip({ f, style, selected, onSelect }: { f: Finding; style?: CSSProperties } & Select) {
  const m = markStyle(f);
  return (
    <button type="button" id={`ai-${f.id}`} title={reasonText(f)} onClick={() => onSelect(f.id)} style={style}
      className={`xr-chip ${style ? "absolute" : ""} ${selected === f.id ? "xr-selected" : ""}`}>
      <span className="xr-label">{m.label}</span><span className={m.cls}>{clip(f.decoded ?? f.text) || reasonText(f)}</span>
    </button>
  );
}

function PdfPages({ images, a, ai, ...sel }: { images: PageImage[]; a: Analysis; ai: boolean } & Select) {
  return (
    <div className="grid gap-4">
      {images.map((img) => {
        const [vx0, vy0, vx1, vy1] = img.view;
        const w = vx1 - vx0, h = vy1 - vy0;
        const onPage = ai ? a.findings.filter((f) => f.place.page === img.page && differs(f)) : [];
        const placed = onPage.filter((f) => f.place.rect), loose = onPage.filter((f) => !f.place.rect);
        return (
          <figure key={img.page} id={`${ai ? "ai" : "human"}-page-${img.page}`} className="relative m-0 overflow-hidden rounded-[6px] bg-white ring-1 ring-line">
            <img src={img.url} alt={ai ? "" : `${S.partLabelPage(img.page)} as a person sees it`} draggable={false} className="block h-auto w-full select-none" width={img.width} height={img.height} />
            {ai && <div className="xr-fade" aria-hidden="true" />}
            {placed.map((f) => {
              const [x0, y0, x1, y1] = f.place.rect!;
              const left = Math.min(98, Math.max(0, ((x0 - vx0) / w) * 100)), top = Math.min(98, Math.max(0, ((vy1 - y1) / h) * 100));
              const width = Math.max(1, Math.min(100 - left, ((x1 - x0) / w) * 100)), height = Math.max(0.8, ((y1 - y0) / h) * 100);
              // The note sits under the spot, or above it near the bottom of the page.
              const below = top + height < 80;
              const at: CSSProperties = below ? { left: `${Math.min(left, 55)}%`, top: `calc(${top + height}% + 4px)` } : { left: `${Math.min(left, 55)}%`, bottom: `calc(${100 - top}% + 4px)` };
              return (
                <span key={f.id}>
                  <span aria-hidden="true" className={`xr-box ${sel.selected === f.id ? "xr-box-selected" : ""}`} style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }} />
                  <Chip f={f} style={at} {...sel} />
                </span>
              );
            })}
            {loose.length > 0 && <div className="absolute left-2 right-2 top-2 grid justify-items-start gap-1">{loose.map((f) => <Chip key={f.id} f={f} {...sel} />)}</div>}
            <figcaption className="sr-only">{S.partLabelPage(img.page)}</figcaption>
          </figure>
        );
      })}
    </div>
  );
}

/* ---------- Word ---------- */

const lum = ([r, g, b]: number[]) => { const c = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b); };
const contrast = (x: number[], y: number[]) => { const [a, b] = [lum(x), lum(y)].sort((p, q) => q - p); return (a + 0.05) / (b + 0.05); };
const rgb = (s: string): number[] | null => { const m = s.match(/rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/); return m && (m[4] === undefined || Number(m[4]) > 0) ? [+m[1], +m[2], +m[3]] : null; };
function backdrop(el: Element, root: Element): number[] {
  for (let e: Element | null = el; e && e !== root; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c) return c; }
  return [255, 255, 255];
}
const ownText = (el: Element) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());

/** Show on the AI side what Word hides or makes hard to see: hidden runs, text that doesn't stand out, text below 4 pt.
    Each one is tied to the finding whose text it holds, so "Show in the views" can find it. */
function reveal(root: HTMLElement, findings: Finding[]) {
  const shown: HTMLElement[] = [];
  for (const el of root.querySelectorAll<HTMLElement>("span, a, p, td, li")) {
    let hit = false;
    if (el.tagName === "SPAN" && el.style.display === "none") { el.style.display = ""; hit = true; }
    if (!ownText(el)) { if (hit) shown.push(el); continue; }
    const cs = getComputedStyle(el);
    const fg = rgb(cs.color);
    if (fg && contrast(fg, backdrop(el, root)) < 3) { el.style.color = "#0c0a08"; hit = true; }
    if (parseFloat(cs.fontSize) < 5.33 || parseFloat(cs.opacity) < 0.1) { el.style.fontSize = "8pt"; el.style.opacity = "1"; hit = true; }
    if (hit) shown.push(el);
  }
  for (const el of shown) el.classList.add("xr-mark", "xr-mark-hidden", "xr-reveal");
  for (const f of findings) {
    const probe = (f.decoded ?? f.text).replace(/\s+/g, " ").trim().slice(0, 24);
    if (!probe) continue;
    const el = shown.find((e) => !e.dataset.xrId && (e.textContent ?? "").replace(/\s+/g, " ").includes(probe));
    if (el) { el.dataset.xrId = f.id; el.id = `ai-${f.id}`; el.title = reasonText(f); }
  }
}

function DocxPages({ bytes, ai, findings, selected, onSelect }: { bytes: ArrayBuffer; ai: boolean; findings: Finding[] } & Select) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    const el = host.current;
    if (!el) return;
    el.textContent = "";
    Promise.all([import("docx-preview"), displayCopy(bytes.slice(0))]).then(async ([{ renderAsync }, copy]) => {
      if (!live) return;
      // docx-preview hides w:vanish runs itself (display:none, checked in its source); comments and changes are off, so the
      // page shows what Word shows by default. It reads images and fonts from the file only, as blob URLs; pictures that
      // would load from elsewhere show as a grey placeholder (displayCopy, D-730).
      await renderAsync(copy.bytes, el, undefined, { inWrapper: false, ignoreLastRenderedPageBreak: true, renderComments: false, renderChanges: false, renderAltChunks: false, useBase64URL: false, experimental: false, breakPages: true });
      if (live && ai) reveal(el, findings);
    }).catch(() => { if (live && el) el.textContent = S.failedRead; });
    return () => { live = false; };
  }, [bytes, ai, findings]);
  // The Word side is drawn outside React, so its selection and clicks are wired by hand.
  useEffect(() => {
    const el = host.current;
    if (!el || !ai) return;
    for (const m of el.querySelectorAll<HTMLElement>("[data-xr-id]")) m.classList.toggle("xr-selected", m.dataset.xrId === selected);
  }, [selected, ai]);
  return (
    <div ref={host} className="xr-docx overflow-hidden rounded-[6px] bg-white text-black ring-1 ring-line"
      onClick={ai ? (e) => { const id = (e.target as HTMLElement).closest<HTMLElement>("[data-xr-id]")?.dataset.xrId; if (id) onSelect(id); } : undefined} />
  );
}

/* ---------- Text ---------- */

function TextLines({ text }: { text: string }) {
  return <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{text.split("\n").map((l, i) => <div key={i} id={`human-line-${i + 1}`}>{l || " "}</div>)}</div>;
}

export function SplitView({ a, human, selected, onSelect }: { a: Analysis; human: Human } & Select) {
  const byId = new Map(a.findings.map((f) => [f.id, f]));
  const [split, setSplit] = useSplit();
  const scroller = useRef<HTMLDivElement>(null);
  const sel = { selected, onSelect };
  const docFindings = useMemo(() => a.findings.filter((f) => differs(f) && a.document.parts.find((p) => p.id === f.place.partId)?.visibleToPerson !== false), [a]);

  useEffect(() => {
    if (!selected) return;
    const f = byId.get(selected);
    const el = document.getElementById(`ai-${selected}`) ?? (f?.place.page ? document.getElementById(`ai-page-${f.place.page}`) : null);
    const box = scroller.current;
    if (!el || !box) return;
    el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    // Move the divider just left of the finding, so it shows on the AI side.
    const at = ((el.getBoundingClientRect().left - box.getBoundingClientRect().left) / box.clientWidth) * 100;
    if (split > at - 2) setSplit(Math.max(0, Math.floor(at - 4)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const pad = "p-3";
  let before: ReactNode, after: ReactNode, note: string;
  if (human.kind === "pdf") {
    const loose = a.document.parts.filter((p) => !p.id.startsWith("page"));
    before = <div className={pad}><PdfPages images={human.images} a={a} ai={false} {...sel} /></div>;
    after = <div className={pad}><PdfPages images={human.images} a={a} ai {...sel} /><AiOnlyParts parts={loose} a={a} byId={byId} {...sel} /></div>;
    note = S.aiPdfNote;
  } else if (human.kind === "docx") {
    const unseen = a.document.parts.filter((p) => !p.visibleToPerson);
    before = <div className={pad}><DocxPages bytes={human.bytes} ai={false} findings={NONE} {...sel} /></div>;
    after = <div className={pad}><DocxPages bytes={human.bytes} ai findings={docFindings} {...sel} /><AiOnlyParts parts={unseen} a={a} byId={byId} {...sel} /></div>;
    note = S.docxViewNote;
  } else {
    const [main, ...rest] = a.document.parts;
    before = <div className="p-4"><TextLines text={human.text} /></div>;
    after = <div className="p-4">{main && <AiPart part={main} a={a} byId={byId} flow {...sel} />}<AiOnlyParts parts={rest} a={a} byId={byId} {...sel} /></div>;
    note = S.humanViewApprox;
  }
  return (
    <div className="grid gap-2">
      <p className="text-[14px] text-muted">{S.sliderHint} {note}</p>
      <BeforeAfter before={before} after={after} value={split} onChange={setSplit} scrollRef={scroller} />
    </div>
  );
}
