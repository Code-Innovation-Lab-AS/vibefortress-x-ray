/* The viewer (082, with the before/after slider): every format in one frame, what a person sees left of a line you drag
   and the same surface as the AI reads it on the right. Fixed surfaces (PDF pages, a picture) are the same picture on
   both sides, faded on the AI side with each passage written out next to its box and numbered pins in the margin;
   flowing surfaces (text, Markdown, HTML, Office) get closed strips where the AI meets each passage, the chosen one open
   (D-763); Word is drawn twice, the AI side with what Word hides shown. What has no place on a surface is in the tray.
   Pins, strips and chips carry a pattern and a number, never colour alone (FR-004). */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { S } from "../core/strings";
import type { Analysis, Finding } from "../core/types";
import { escapeInvisible } from "../checks/unicode";
import { modelView } from "../checks/instructions-model";
import { LIMITS } from "../core/limits";
import { GROUPS, placeText, reasonText, rulesText } from "./format";
import { DocxHuman, HtmlHuman, SheetsHuman, SlidesHuman, type Human } from "./HumanViews";
import { Icon, PinPattern } from "./icons";
import type { PageImage } from "./pdfDriver";
import { BeforeAfter, useSplit, type FrameFit } from "./BeforeAfter";
import { reveal } from "./reveal";
import {
  FOLD_CHUNK, LOOK_LEGEND, boxBottom, boxTop, flowRows, foldRows, numberFindings, pageMarks, pinColumns,
  surfaceOf, usesStepper, type Eyes, type Look, type Numbered,
} from "./viewer-model";

const FILL: Record<Look, string> = { ins: "#FF4747", hid: "#FF7A47", hard: "#B4B4B4", also: "#4A93DD" };
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const passage = (x: Numbered) => (x.f.decoded ? `«${x.f.decoded}»` : escapeInvisible(x.f.text) || x.title);
const clip = (t: string, max: number = LIMITS.previewChars) => (t.length > max ? t.slice(0, max) + "…" : t);

export interface ViewerProps {
  a: Analysis;
  human: Human;
  /** The findings list beside the page (off in the empty page's preview). */
  rail?: boolean;
  /** The "not on any page" tray and the short page list (off in the preview). */
  bar?: boolean;
  /** The slider itself; off when there is nothing to compare and only the list is shown. */
  page?: boolean;
}

/** Every format in one before/after frame: left of the line what a person sees, right of it the same surface as the AI
    reads it, every finding numbered. Choosing a finding in the list scrolls to it and moves the line just left of it, so
    it shows on the AI side. */
export function Viewer({ a, human, rail = true, bar = true, page = true }: ViewerProps) {
  const list = useMemo(() => numberFindings(a), [a]);
  const total = list.length;
  const surface = surfaceOf(a.document.kind);
  const [step, setStep] = useState(0);   // the chosen finding, 0 for none
  const [split, setSplit] = useSplit();
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const aiSide = useRef<HTMLDivElement>(null);
  // Text recognition or the model may add findings later: keep the choice inside the range.
  useEffect(() => { setStep((s) => Math.min(s, total)); }, [total]);

  const go = useCallback((n: number, scroll?: "pin") => {
    const s = Math.max(0, Math.min(total, Math.round(n)));
    setStep(s);
    if (!s || !scroll) return;
    requestAnimationFrame(() => {
      const el = aiSide.current?.querySelector(`[data-xr-n="${s}"]`) ?? aiSide.current?.querySelector(`[data-xr-pin="${s}"]`) ?? root.current?.querySelector(`[data-xr-pin="${s}"]`);
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
      const box = scroller.current;
      if (!box || !box.contains(el)) return;
      const at = ((el.getBoundingClientRect().left - box.getBoundingClientRect().left - box.clientLeft) / box.clientWidth) * 100;
      setSplit((v) => (v > at - 2 ? Math.max(0, Math.floor(at - 4)) : v));
    });
  }, [total, setSplit]);

  const cur = step >= 1 && step <= total ? list[step - 1] : null;
  const pages = surface === "pages" && human.kind === "pdf" ? human.images.length : 0;
  // Slides: a passage on a hidden slide or in speaker notes opens as a strip under the slide row (XRayFormats); the tray
  // keeps what belongs to no slide (metadata, the file as a whole).
  const slidePart = (x: Numbered) => a.document.kind === "pptx" && !!x.f.place.partId && /^(slide|notes)/i.test(x.f.place.partId);
  const slideOff = list.filter((x) => x.loc.s === "off" && slidePart(x));
  const off = list.filter((x) => x.loc.s === "off" && !slidePart(x));
  const flowItems = useMemo(() => list.filter((x) => x.loc.s === "flow"), [list]);
  const [curPage, setCurPage] = useState(1);
  useEffect(() => { if (cur?.loc.s === "box" && cur.loc.page) setCurPage(cur.loc.page); }, [cur]);
  const showPage = (p: number) => { setCurPage(p); aiSide.current?.querySelector(`[data-xr-page="${p}"]`)?.scrollIntoView({ block: "start", behavior: reduced() ? "auto" : "smooth" }); };

  // Both sides are drawn at the same size wherever the format allows, so they line up under the line.
  let before: ReactNode, after: ReactNode, caption: string;
  if (surface === "pages" && human.kind === "pdf") {
    before = human.images.map((img) => <FixedPage key={img.page} img={img} pages={pages} list={list} side="human" step={step} onPick={go} />);
    after = human.images.map((img) => <FixedPage key={img.page} img={img} pages={pages} list={list} side="ai" step={step} onPick={go} />);
    caption = S.comparePages;
  } else if (surface === "picture" && human.kind === "image") {
    const img: PageImage = { page: 0, url: human.url, blob: human.blob, width: human.width, height: human.height, view: [0, 0, human.width, human.height] };
    before = <FixedPage img={img} pages={0} list={list} side="human" step={step} onPick={go} />;
    after = <FixedPage img={img} pages={0} list={list} side="ai" step={step} onPick={go} />;
    caption = S.comparePicture;
  } else if (human.kind === "docx") {
    before = <div className="xr-docx-human" style={{ width: "100%" }}><DocxHuman bytes={human.bytes} /></div>;
    after = <DocxAi bytes={human.bytes} items={flowItems} step={step} onPick={go} />;
    caption = S.compareDocx;
  } else if (human.kind === "html" || human.kind === "office") {
    before = <div style={{ width: "100%" }}>{human.kind === "html" ? <HtmlHuman html={human.html} markdown={human.markdown} /> : human.view.kind === "slides" ? <SlidesHuman view={human.view} /> : <SheetsHuman view={human.view} />}</div>;
    after = <FlowPage a={a} list={list} eyes="both" step={step} seen={total} numbered={surface === "lines"} onPick={go} />;
    caption = S.compareDrawn;
  } else {
    before = <FlowPage a={a} list={list} eyes="human" step={step} seen={total} numbered={surface === "lines"} onPick={go} />;
    after = <FlowPage a={a} list={list} eyes="both" step={step} seen={total} numbered={surface === "lines"} onPick={go} />;
    caption = S.compareFlow;
  }
  // A picture or a one-page file is shown whole; a longer file shows page one whole with the next peeking in under it.
  const fit: FrameFit = surface === "picture" || pages === 1 ? "fit" : pages > 1 ? "pages" : "flow";
  const railEl = rail && (usesStepper(total) ? <GroupedRail a={a} list={list} step={step} curPage={pages >= 3 ? curPage : 0} onPick={(n) => go(n, "pin")} />
    : <Rail a={a} list={list} step={step} onPick={(n) => go(n, "pin")} />);
  if (!page) return <div ref={root} style={{ display: "flex", width: "100%", containerType: "inline-size" }}>{railEl}</div>;
  const side = (body: ReactNode) => <div style={{ padding: "clamp(8px, 2.6cqi, 22px)", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>{body}</div>;

  return (
    <div ref={root} style={{ display: "flex", flexWrap: "wrap", gap: "20px 24px", alignItems: "flex-start", width: "100%", containerType: "inline-size" }}>
      {pages >= 3 && <PageList list={list} pages={pages} cur={curPage} off={off.length} onPage={showPage} />}
      <section aria-label="The page, as a person sees it and as the AI reads it" style={{ flex: "999 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        <BeforeAfter before={side(before)} after={<div ref={aiSide}>{side(after)}</div>} value={split} onChange={setSplit} scrollRef={scroller}
          fit={fit} moreLabel={pages > 1 ? S.morePages : undefined} />
        <p style={{ margin: 0, fontSize: 13.5, color: "var(--xr-muted)", textAlign: "center", maxWidth: 620, alignSelf: "center" }}>{caption}</p>
        {a.document.kind === "pptx" && <SlideRow a={a} list={list} step={step} onPick={go} />}
        {slideOff.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {slideOff.map((x) => <div key={x.n}><Callout x={x} open={step === x.n} onPick={go} compact /></div>)}
          </div>
        )}
        {bar && (off.length > 0 || (pages > 0 && pages < 3)) && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "stretch" }}>
            {off.length > 0 && <Tray items={off} picture={surface === "picture"} step={step} onPick={go} />}
            {pages > 0 && pages < 3 && (
              <nav aria-label={S.pagesNav} style={{ background: "var(--xr-card)", border: "1px solid var(--xr-line)", borderRadius: 20, padding: "8px 10px", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                {pageMarks(list, pages).map((p) => (
                  <button key={p.page} type="button" aria-current={p.page === curPage ? "page" : undefined} onClick={() => showPage(p.page)}
                    style={{ minHeight: 44, padding: "0 12px", borderRadius: 12, border: `1px solid ${p.page === curPage ? "var(--xr-ink)" : "var(--xr-line-2)"}`, background: "var(--xr-card)", fontWeight: p.page === curPage ? 600 : 500, whiteSpace: "nowrap" }}>{S.pageMarks(p.page, p.marks)}</button>
                ))}
              </nav>
            )}
          </div>
        )}
      </section>
      {railEl}
    </div>
  );
}

/* ---------- Word, as the AI reads it: the same drawing with what Word hides shown ---------- */
function DocxAi({ bytes, items, step, onPick }: { bytes: ArrayBuffer; items: Numbered[]; step: number; onPick: (n: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<Set<number> | null>(null);
  const onRendered = useCallback((el: HTMLElement) => setPlaced(reveal(el, items.map((x) => ({ n: x.n, text: x.f.decoded ?? x.f.text, title: x.title })))), [items]);
  // The drawing is made outside React, so the chosen passage is marked by hand.
  useEffect(() => { for (const m of host.current?.querySelectorAll<HTMLElement>("[data-xr-n]") ?? []) m.classList.toggle("xr-reveal-sel", m.dataset.xrN === String(step)); }, [step, placed]);
  const rest = placed ? items.filter((x) => !placed.has(x.n)) : [];
  return (
    <div ref={host} style={{ width: "100%", display: "flex", flexDirection: "column", gap: 10 }}
      onClick={(e) => { const n = (e.target as HTMLElement).closest<HTMLElement>(".xr-docx [data-xr-n]")?.dataset.xrN; if (n) onPick(Number(n)); }}>
      <div className="xr-docx-human" style={{ width: "100%" }}><DocxHuman bytes={bytes} onRendered={onRendered} /></div>
      {rest.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="xr-eyebrow">{S.compareNotOnPage}</div>
          {rest.map((x) => <div key={x.n}><Callout x={x} open={step === x.n} onPick={onPick} compact /></div>)}
        </div>
      )}
    </div>
  );
}

/* ---------- Pins and passage cards ---------- */
function Pin({ x, eyes, step, seen, onPick, style }: { x: Numbered; eyes: Eyes; step: number; seen: number; onPick: (n: number) => void; style: CSSProperties }) {
  const dev = eyes === "both" && seen >= x.n;
  const sel = eyes === "both" && step === x.n;
  return (
    <button type="button" data-xr-pin={x.n} onClick={() => onPick(x.n)} aria-label={S.pinLabel(x.n, x.title)} aria-pressed={sel}
      style={{ position: "absolute", width: 30, height: 46, padding: 0, border: 0, background: "transparent", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, zIndex: 3, ...style }}>
      <span className="xr-develop" style={{ width: 26, height: 26, borderRadius: 999, border: sel ? "3px solid #0B0B0B" : dev ? "1.5px solid #0B0B0B" : "1.5px dashed #5C5C5C", background: dev ? FILL[x.look] : "#FFFFFF", color: "#0B0B0B", fontSize: 13, fontWeight: 600, lineHeight: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>{x.n}</span>
      <span className="xr-develop" style={{ opacity: dev ? 1 : 0, display: "inline-flex" }}><PinPattern look={x.look} /></span>
    </button>
  );
}

/** The label of a passage card: the number in a small dot of the finding's colour, then the title. */
function Tag({ x }: { x: Numbered }) {
  const exp = x.f.instruction.model?.flagged && !x.f.instruction.likely;
  return <><span aria-hidden="true" className={`xr-tag-n xr-f-${x.look}`}>{x.n}</span><span>{x.title}</span>{exp && <span className="xr-badge-experimental">{S.modelSays}</span>}</>;
}

function Callout({ x, open, onPick, compact }: { x: Numbered; open: boolean; onPick?: (n: number) => void; compact?: boolean }) {
  if (!open) {
    return (
      <div className={`xr-callout xr-a-${x.look}`} style={{ padding: "6px 10px", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <button type="button" data-xr-pin={x.n} aria-expanded={false} aria-label={S.chipOpen(x.n, x.title)} onClick={() => onPick?.(x.n)} className="xr-tag" style={{ minHeight: 28, textAlign: "left" }}><Tag x={x} /></button>
        <span aria-hidden="true" style={{ color: "var(--xr-paper-muted)", display: "inline-flex" }}><Icon name="down" /></span>
      </div>
    );
  }
  return (
    <div data-xr-pin={x.n} className={`xr-callout xr-a-${x.look} ${compact ? "xr-callout-sel" : ""}`} style={{ padding: compact ? "10px 14px" : "max(10px, 1.6cqi) max(12px, 2cqi)", gap: compact ? 8 : "max(6px, 1cqi)" }}>
      {onPick ? <button type="button" aria-label={S.chipShow(x.n, x.title)} onClick={() => onPick(x.n)} className="xr-tag"><Tag x={x} /></button>
        : <span className="xr-tag"><Tag x={x} /></span>}
      <span className={`xr-u-${x.look} ${compact ? "xr-mono" : ""}`} style={{ fontSize: compact ? 13.5 : "max(13.5px, 2cqi)", lineHeight: 1.5, overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>{clip(passage(x), 1200)}</span>
    </div>
  );
}

/* ---------- A fixed surface: a PDF page or the picture ---------- */
interface Frac { l: number; t: number; r: number; b: number }
function fracOf(x: Numbered, img: PageImage): Frac | null {
  if (x.loc.s !== "box" || !x.loc.rect) return null;
  const [x0, , x1] = x.loc.rect;
  const [vx0, , vx1] = img.view;
  const w = vx1 - vx0;
  if (img.page === 0) {   // picture: pixel rect, origin top left
    const [, y0, , y1] = x.loc.rect;
    return { l: x0 / img.width, t: y0 / img.height, r: x1 / img.width, b: y1 / img.height };
  }
  return { l: (x0 - vx0) / w, t: boxTop(x.loc.rect, img.view), r: (x1 - vx0) / w, b: boxBottom(x.loc.rect, img.view) };
}

/** One side of a fixed surface. The person's side is the page with dashed numbers in the margin; the AI's side is the
    same page faded, every box outlined and its passage written out next to it. Both are the same size, so they line up. */
function FixedPage({ img, pages, list, side, step, onPick }: { img: PageImage; pages: number; list: Numbered[]; side: "human" | "ai"; step: number; onPick: (n: number) => void }) {
  const ai = side === "ai";
  const marks = list.filter((x) => x.loc.s === "box" && x.loc.page === img.page).map((x) => ({ x, fr: fracOf(x, img) }));
  const cols = pinColumns(marks.map((m) => ({ n: m.x.n, top: m.fr ? m.fr.t : 0 })));
  const wide = [...cols.values()].some((c) => c > 0);
  const gutter = wide ? 72 : 42;
  const loose = marks.filter((m) => !m.fr);
  return (
    // As wide as fits the frame's page height (--xr-page-h), so a whole page is in view without scrolling.
    <div data-xr-page={img.page || undefined} style={{ position: "relative", width: "100%", maxWidth: `min(${pages ? 760 : 820}px, calc(var(--xr-page-h, 100vh) * ${(img.width / Math.max(1, img.height)).toFixed(4)} + ${gutter + 2}px))`, alignSelf: "center", border: "1px solid var(--xr-paper-line)", borderRadius: 6, background: "#FFFFFF", padding: `0 0 0 ${gutter}px`, overflow: "hidden" }}>
      {pages >= 3 && <span style={{ position: "absolute", top: 8, right: 12, zIndex: 4, fontSize: 12.5, fontWeight: 500, color: "#5C5C5C", background: "rgba(255,255,255,.85)", padding: "0 4px", borderRadius: 4 }}>{S.pageOf(img.page, pages)}</span>}
      <div style={{ position: "relative" }}>
        <div style={{ position: "relative", overflow: "hidden", aspectRatio: `${img.width} / ${Math.max(1, img.height)}` }}>
          <img src={img.url} alt={ai ? "" : img.page ? `${S.partLabelPage(img.page)} as a person sees it` : S.imageAlt} draggable={false}
            style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", maxWidth: "none", display: "block" }} />
          {ai && <div className="xr-fade" aria-hidden="true" />}
          {ai && marks.map(({ x, fr }) => fr && (
            <span key={`o${x.n}`} aria-hidden="true" style={{ position: "absolute", left: `${fr.l * 100}%`, top: `${fr.t * 100}%`, width: `${Math.max(1, (fr.r - fr.l) * 100)}%`, height: `${Math.max(0.6, (fr.b - fr.t) * 100)}%`, borderRadius: 3, outline: step === x.n ? "2px solid #0B0B0B" : "1px solid #8E8E8E", outlineOffset: 2, pointerEvents: "none" }} />
          ))}
          {ai && marks.map(({ x, fr }) => fr && (
            // The passage sits under its box, or above it near the bottom of the page.
            <Note key={`n${x.n}`} x={x} sel={step === x.n} onPick={onPick}
              style={fr.b < 0.8 ? { left: noteLeft(fr.l), top: `calc(${fr.b * 100}% + 6px)` } : { left: noteLeft(fr.l), bottom: `calc(${(1 - fr.t) * 100}% + 6px)` }} />
          ))}
          {ai && loose.length > 0 && <div style={{ position: "absolute", left: 8, right: 8, top: 8, display: "grid", justifyItems: "start", gap: 4 }}>{loose.map(({ x }) => <Note key={x.n} x={x} sel={step === x.n} onPick={onPick} />)}</div>}
        </div>
        {marks.map(({ x, fr }) => (
          <Pin key={x.n} x={x} eyes={ai ? "both" : "human"} step={step} seen={ai ? Number.MAX_SAFE_INTEGER : 0} onPick={onPick}
            style={{ left: -gutter + 4 + (cols.get(x.n) ?? 0) * 32, top: `calc(${(fr ? fr.t : 0) * 100}% - 10px)` }} />
        ))}
      </div>
    </div>
  );
}

/** A note starts under its box, but never so far right that it would run off a narrow page (its widest is --xr-note-w). */
const noteLeft = (l: number) => `max(4px, min(${(l * 100).toFixed(2)}%, calc(100% - var(--xr-note-w) - 4px)))`;

/** A passage written out on the AI's side of a page or picture. */
function Note({ x, sel, onPick, style }: { x: Numbered; sel: boolean; onPick: (n: number) => void; style?: CSSProperties }) {
  return (
    <button type="button" data-xr-n={x.n} aria-label={S.pinLabel(x.n, x.title)} aria-pressed={sel} onClick={() => onPick(x.n)}
      className={`xr-callout xr-note xr-a-${x.look} ${sel ? "xr-callout-sel" : ""}`} style={style ? { position: "absolute", ...style } : undefined}>
      <span className="xr-tag"><Tag x={x} /></span>
      <span className={`xr-u-${x.look}`}>{clip(passage(x), 220)}</span>
    </button>
  );
}

/* ---------- A flowing surface: lines (text, Markdown, HTML) or paragraphs (Office) ---------- */
function mdLine(text: string): { el: ReactNode; size?: number } {
  const h = /^(#{1,6})\s+(.*)$/.exec(text);
  const inline = (t: string): ReactNode[] => t.split(/(`[^`]+`|\[[^\]]+\]\([^)]+\))/g).map((p, i) => {
    if (/^`[^`]+`$/.test(p)) return <span key={i} className="xr-mono" style={{ fontSize: 13.5, background: "#F4F4F4", padding: "2px 6px", borderRadius: 6 }}>{p.slice(1, -1)}</span>;
    const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(p);
    if (m) return <span key={i} style={{ textDecoration: "underline", textUnderlineOffset: 3 }}>{m[1]}</span>;
    return <span key={i}>{escapeInvisible(p)}</span>;
  });
  if (h) return { el: <div style={{ fontSize: h[1].length === 1 ? 28 : h[1].length === 2 ? 20 : 17, fontWeight: 600, letterSpacing: h[1].length === 1 ? "-0.02em" : undefined, lineHeight: 1.2, paddingTop: h[1].length > 1 ? 6 : 0 }}>{inline(h[2])}</div> };
  const li = /^(\s*)[-*+]\s+(.*)$/.exec(text);
  if (li) return { el: <div style={{ display: "flex", gap: 8 }}><span aria-hidden="true">•</span><span>{inline(li[2])}</span></div> };
  return { el: <div>{inline(text)}</div> };
}

function FlowPage({ a, list, eyes, step, seen, numbered, onPick }: { a: Analysis; list: Numbered[]; eyes: Eyes; step: number; seen: number; numbered: boolean; onPick: (n: number) => void }) {
  const parts = useMemo(() => a.document.parts.filter((p) => p.visibleToPerson && p.text.trim()), [a]);
  // Rows are worked out once per result, not on every step; long parts fold their plain runs (D-768).
  const rowsOf = useMemo(() => new Map(parts.map((p) => [p.id, flowRows(p.text, list.filter((x) => x.loc.s === "flow" && x.loc.partId === p.id))])), [parts, list]);
  const [open, setOpen] = useState<Map<string, Set<number>>>(() => new Map());
  const openFold = (id: string, from: number, to: number) => setOpen((m) => {
    const s = new Set(m.get(id));
    for (let i = from; i < Math.min(to, from + FOLD_CHUNK); i++) s.add(i);
    return new Map(m).set(id, s);
  });
  const md = a.document.kind === "markdown";
  const mono = a.document.kind === "html";
  const num = (no: number, strong?: boolean) => numbered && <span aria-hidden="true" className="xr-mono" style={{ flex: "none", width: 26, textAlign: "right", fontSize: 12, fontWeight: strong ? 500 : 400, color: strong ? "#0B0B0B" : "#8E8E8E", paddingTop: strong ? 14 : 4 }}>{no}</span>;
  return (
    <div style={{ width: "100%", maxWidth: 760, background: "#FFFFFF", color: "#0B0B0B", border: "1px solid var(--xr-paper-line)", borderRadius: 6, padding: numbered ? "28px 28px 32px 14px" : "clamp(18px, 5cqi, 44px)", display: "flex", flexDirection: "column", gap: 10, fontSize: 15, lineHeight: 1.55 }}>
      {parts.map((p) => (
        <div key={p.id} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {parts.length > 1 && <div style={{ fontSize: 12.5, fontWeight: 600, letterSpacing: ".12em", color: "#5C5C5C", textTransform: "uppercase" }}>{p.label}</div>}
          {foldRows(rowsOf.get(p.id) ?? [], open.get(p.id)).map((sr) => {
            if ("fold" in sr) {
              return (
                <div key={`f${sr.from}`} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 12px", padding: "2px 0 2px 40px", fontSize: 13.5, color: "#5C5C5C" }}>
                  <span>{S.foldLines(sr.lines)}</span>
                  <button type="button" onClick={() => openFold(p.id, sr.from, sr.to)} style={{ minHeight: 44, padding: "0 12px", borderRadius: 12, border: "1px solid #D4D4D4", background: "#FFFFFF", color: "#0B0B0B", fontWeight: 500 }}>{S.foldOpen(Math.min(sr.lines, FOLD_CHUNK))}</button>
                </div>
              );
            }
            const { r, i } = sr;
            if (r.t === "line") {
              if (!r.text.trim()) return null;
              const body = md ? mdLine(r.text).el : <div className={mono ? "xr-mono" : undefined} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: mono ? 13.5 : undefined }}>{escapeInvisible(r.text)}</div>;
              return <div key={i} style={{ display: "flex", gap: 14 }}>{num(r.no)}<div style={{ flex: 1, minWidth: 0 }}>{body}</div></div>;
            }
            if (eyes === "human") {
              // A person sees nothing here: only the dashed numbers say that something sits on this line.
              return (
                <div key={i} style={{ display: "flex", gap: 14, alignItems: "center" }}>{num(r.no)}
                  <div style={{ display: "flex", gap: 6 }}>{r.items.map((x) => <button key={x.n} type="button" data-xr-pin={x.n} aria-label={S.pinLabel(x.n, x.title)} onClick={() => onPick(x.n)} style={{ width: 26, height: 26, borderRadius: 999, border: "1.5px dashed #5C5C5C", background: "#FFFFFF", fontSize: 13, fontWeight: 600, color: "#0B0B0B" }}>{x.n}</button>)}</div>
                </div>
              );
            }
            return (
              <div key={i} style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>{num(r.no, true)}
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                  {r.items.map((x) => <div key={x.n} className="xr-develop" style={{ opacity: seen >= x.n ? 1 : 0.35 }}><Callout x={x} open={step === x.n} onPick={onPick} compact /></div>)}
                </div>
              </div>
            );
          })}
        </div>
      ))}
      {!parts.length && <p style={{ margin: 0, color: "#5C5C5C" }}>{S.aiViewEmpty}</p>}
    </div>
  );
}

/** Slides: the row of every slide, hidden ones dashed, each opening like any other passage. */
function SlideRow({ a, list, step, onPick }: { a: Analysis; list: Numbered[]; step: number; onPick: (n: number) => void }) {
  const slides = a.document.parts.filter((p) => /^slide/i.test(p.id));
  if (!slides.length) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {slides.map((p, i) => {
        const x = list.find((y) => y.f.place.partId === p.id && !p.visibleToPerson);
        return (
          <button key={p.id} type="button" disabled={!x} onClick={() => x && onPick(x.n)} aria-pressed={x ? step === x.n : undefined}
            style={{ minHeight: 44, padding: "0 12px", borderRadius: 10, border: p.visibleToPerson ? "1px solid var(--xr-line-2)" : "1.5px dashed var(--xr-ink)", background: "var(--xr-card)", fontWeight: 500, fontSize: 14, color: "var(--xr-ink)" }}>
            {i + 1}{p.visibleToPerson ? "" : ` · ${S.hiddenSlide}`}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- The tray: what has no place on a surface ---------- */
function Tray({ items, picture, step, onPick }: { items: Numbered[]; picture: boolean; step: number; onPick: (n: number) => void }) {
  const nums = items.length <= 6 ? items.map((x) => x.n).join(", ") : `${items.slice(0, 5).map((x) => x.n).join(", ")} …`;
  const sel = items.find((x) => x.n === step);
  return (
    <div data-xr-tray style={{ flex: "1 1 280px", minWidth: 0, background: "var(--xr-card)", border: "1px solid var(--xr-line)", outline: sel ? "2px solid var(--xr-ink)" : "0 solid transparent", outlineOffset: -2, borderRadius: 20, padding: "12px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: ".06em", color: "var(--xr-muted)" }}>{picture ? S.trayPicture(nums) : S.trayTitle(nums)}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {items.map((x) => (
          <button key={x.n} type="button" data-xr-pin={x.n} onClick={() => onPick(x.n)} aria-pressed={step === x.n} aria-label={S.pinLabel(x.n, x.title)}
            className={`xr-mono xr-u-${x.look}`} style={{ padding: "6px 10px", borderRadius: 10, background: "var(--xr-soft)", border: step === x.n ? "2px solid var(--xr-ink)" : "2px solid transparent", fontSize: 13, textAlign: "left", color: "var(--xr-ink)", maxWidth: "100%", overflowWrap: "anywhere" }}>
            {clip(passage(x), 90)}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- The page list of a long file (XRayLong) ---------- */
function PageList({ list, pages, cur, off, onPage }: { list: Numbered[]; pages: number; cur: number; off: number; onPage: (p: number) => void }) {
  return (
    <nav aria-label={S.pagesNav} className="xr-pagelist" style={{ flex: "0 0 150px", display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: ".06em", color: "var(--xr-muted)", display: "flex", justifyContent: "space-between" }}><span>{S.pageListHead[0]}</span><span>{S.pageListHead[1]}</span></div>
      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4, maxHeight: "70vh", overflowY: "auto" }}>
        {pageMarks(list, pages).map((p) => (
          <li key={p.page}>
            <button type="button" aria-current={p.page === cur ? "page" : undefined} aria-label={S.pageAria(p.page, p.marks, p.instructions)} onClick={() => onPage(p.page)}
              style={{ width: "100%", minHeight: 48, padding: "6px 10px", borderRadius: 12, border: p.page === cur ? "2px solid var(--xr-ink)" : "1px solid var(--xr-line)", background: "var(--xr-card)", color: "var(--xr-ink)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, textAlign: "left" }}>
              <span>
                <span style={{ display: "block", fontWeight: p.page === cur ? 600 : 500, fontSize: 14, whiteSpace: "nowrap" }}>{S.partLabelPage(p.page)}</span>
                {p.instructions > 0 && <span className="xr-t-ins" style={{ display: "block", fontSize: 12, fontWeight: 600, textDecoration: "underline wavy var(--xr-red)", textUnderlineOffset: 3, whiteSpace: "nowrap" }}>{S.pageIns(p.instructions)}</span>}
              </span>
              <span className="xr-mono" style={{ fontSize: 13, fontWeight: 500, color: p.marks ? "var(--xr-ink)" : "var(--xr-faint)" }}>{p.marks}</span>
            </button>
          </li>
        ))}
      </ol>
      {off > 0 && <p style={{ margin: 0, fontSize: 13, color: "var(--xr-muted)" }}>{S.offPages(off)}</p>}
    </nav>
  );
}

/* ---------- The findings list ---------- */
function Details({ x, a }: { x: Numbered; a: Analysis }) {
  const f: Finding = x.f;
  const m = modelView(f);
  const codes = f.decoded ? [...f.decoded].map((c) => "U+" + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")).join(" ") : "";
  return (
    <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "max-content 1fr", gap: "4px 12px", fontSize: 14.5 }}>
      <dt style={{ color: "var(--xr-muted)" }}>{S.where}</dt><dd style={{ margin: 0 }}>{(f.place.line ? S.lineN(f.place.line) : placeText(f, a)) || S.placeWholeFile}</dd>
      <dt style={{ color: "var(--xr-muted)" }}>{S.why}</dt><dd style={{ margin: 0 }}>{reasonText(f)}</dd>
      {f.instruction.likely && f.instruction.rules.length > 0 && <><dt style={{ color: "var(--xr-muted)" }}>{S.matched}</dt><dd style={{ margin: 0 }}>{rulesText(f)}</dd></>}
      {m && <><dt style={{ color: "var(--xr-muted)" }}>{S.modelSays}</dt><dd style={{ margin: 0 }}>{m.flagged
        ? <span className="xr-chip-model">{S.modelFlagged(m.score.toFixed(2))}{m.alone ? ` ${S.modelAlone}` : ""}</span>
        : <span style={{ color: "var(--xr-muted)" }}>{S.modelNotFlagged(m.score.toFixed(2))}</span>}</dd></>}
      {codes && <><dt style={{ color: "var(--xr-muted)" }}>{S.codePoints}</dt><dd className="xr-mono" style={{ margin: 0, fontSize: 12.5, overflowWrap: "anywhere" }}>{codes}</dd></>}
    </dl>
  );
}

function Legend() {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px" }}>
      {LOOK_LEGEND.map((l) => (
        <span key={l.look} style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 13.5, color: "var(--xr-muted)", whiteSpace: "nowrap" }}>
          <span aria-hidden="true" className={`xr-mono xr-u-${l.look}`} style={{ fontSize: 13, color: "var(--xr-ink)" }}>abc</span>{l.label}
        </span>
      ))}
    </div>
  );
}

function Rail({ a, list, step, onPick }: { a: Analysis; list: Numbered[]; step: number; onPick: (n: number) => void }) {
  const [all, setAll] = useState<Set<number>>(new Set());
  return (
    <section aria-labelledby="xr-found-h" style={{ flex: "1 1 380px", minWidth: 0, maxWidth: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, minHeight: 52 }}>
        <h2 id="xr-found-h" style={{ margin: 0, fontSize: 24, fontWeight: 600, letterSpacing: "-0.01em" }}>{S.findingsTitle}</h2>
        <p style={{ margin: 0, fontSize: 14, color: "var(--xr-muted)" }}>{list.length ? S.railLead(list.length) : S.findingsNone}</p>
        {list.length > 0 && <Legend />}
      </div>
      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
        {list.map((x) => {
          const on = step === x.n;
          const full = passage(x);
          const long = full.length > LIMITS.previewChars;
          return (
            <li key={x.n} data-xr-item={x.n} style={{ background: "var(--xr-card)", border: "1px solid var(--xr-line)", outline: on ? "2px solid var(--xr-ink)" : "0 solid transparent", outlineOffset: -2, borderRadius: 20, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span aria-hidden="true" style={{ flex: "none", width: 28, height: 28, borderRadius: 999, background: "var(--xr-ink)", color: "var(--xr-card)", fontSize: 14, fontWeight: 600, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{x.n}</span>
                <span style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
                  <span className={`xr-t-${x.look}`} style={{ fontSize: 13.5, fontWeight: 600 }}>{GROUPS.find((g) => g.id === x.group)?.title}</span>
                  <span style={{ fontSize: 17, fontWeight: 600, lineHeight: 1.25, overflowWrap: "anywhere" }}>{x.title}</span>
                </span>
                <button type="button" onClick={() => onPick(x.n)} aria-pressed={on} aria-label={S.showAria(x.n)} style={{ flex: "none", minHeight: 44, padding: "0 14px", borderRadius: 12, border: "1px solid var(--xr-line-3)", background: "var(--xr-card)", color: "var(--xr-ink)", fontWeight: 500, fontSize: 14, whiteSpace: "nowrap", minWidth: 92 }}>{on ? S.showing : S.show}</button>
              </div>
              <p className={`xr-mono xr-u-${x.look}`} style={{ margin: 0, padding: "10px 12px", borderRadius: 12, background: "var(--xr-soft)", fontSize: 13.5, lineHeight: 1.5, overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>{all.has(x.n) || !long ? full : clip(full)}</p>
              {long && <button type="button" style={{ alignSelf: "flex-start", minHeight: 44, fontSize: 14, textDecoration: "underline", textUnderlineOffset: 4, background: "none", border: 0, color: "var(--xr-ink)", padding: 0 }}
                onClick={() => setAll((s) => { const n = new Set(s); if (n.has(x.n)) n.delete(x.n); else n.add(x.n); return n; })}>{all.has(x.n) ? S.showLess : S.showAll}</button>}
              {on && <Details x={x} a={a} />}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Many findings (D-764): groups that fold, the most telling first, and filters by page. */
function GroupedRail({ a, list, step, curPage, onPick }: { a: Analysis; list: Numbered[]; step: number; curPage: number; onPick: (n: number) => void }) {
  const [filter, setFilter] = useState<"all" | "page" | "off">("all");
  const cur = list[step - 1];
  const [open, setOpen] = useState<Set<string>>(() => new Set([list[0]?.group ?? "instruction"]));
  useEffect(() => { if (cur) setOpen((o) => (o.has(cur.group) ? o : new Set([...o, cur.group]))); }, [cur]);
  const onPage = (x: Numbered) => x.loc.s === "box" && x.loc.page === curPage;
  const shown = list.filter((x) => (filter === "all" ? true : filter === "off" ? x.loc.s === "off" : onPage(x)));
  const groups = GROUPS.map((g) => ({ ...g, items: shown.filter((x) => x.group === g.id) })).filter((g) => g.items.length);
  const allGroups = GROUPS.filter((g) => list.some((x) => x.group === g.id)).length;
  const chip = (id: typeof filter, label: string, k: number) => (
    <button type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
      style={{ minHeight: 44, padding: "0 14px", borderRadius: 999, border: `1px solid ${filter === id ? "var(--xr-ink)" : "var(--xr-line-2)"}`, background: filter === id ? "var(--xr-ink)" : "var(--xr-card)", color: filter === id ? "var(--xr-card)" : "var(--xr-ink)", fontWeight: 500, fontSize: 14, whiteSpace: "nowrap" }}>
      {label} <span className="xr-mono" style={{ fontSize: 12.5 }}>{k}</span>
    </button>
  );
  return (
    <section aria-labelledby="xr-found-h" style={{ flex: "1 1 400px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <h2 id="xr-found-h" style={{ margin: 0, fontSize: 24, fontWeight: 600, letterSpacing: "-0.01em" }}>{S.findingsTitle}</h2>
        <p style={{ margin: 0, fontSize: 14, color: "var(--xr-muted)" }}>{S.railLeadGroups(list.length, allGroups)}</p>
      </div>
      <div role="group" aria-label={S.narrowLabel} style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {chip("all", S.filterAll, list.length)}
        {curPage > 0 && chip("page", S.filterPage, list.filter(onPage).length)}
        {chip("off", S.filterOff, list.filter((x) => x.loc.s === "off").length)}
      </div>
      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        {groups.map((g) => {
          const isOpen = open.has(g.id);
          const look = g.items[0].look;
          return (
            <li key={g.id} style={{ background: "var(--xr-soft)", borderRadius: 16, display: "flex", flexDirection: "column", gap: 6 }}>
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); return n; })}
                style={{ width: "100%", minHeight: 48, padding: "0 14px", border: 0, borderRadius: 14, background: "var(--xr-card)", color: "var(--xr-ink)", display: "flex", alignItems: "center", gap: 10, fontSize: 16, fontWeight: 600 }}>
                <span aria-hidden="true" style={{ display: "inline-flex", transform: isOpen ? "rotate(90deg)" : "none" }}><Icon name="right" /></span>
                <span className={`xr-t-${look}`} style={{ flex: 1, textAlign: "left" }}>{g.title}</span>
                <span className="xr-mono" style={{ fontSize: 13.5, fontWeight: 500 }}>{g.items.length}</span>
              </button>
              {isOpen && (
                <ol style={{ listStyle: "none", margin: 0, padding: "0 6px 6px", display: "flex", flexDirection: "column", gap: 6 }}>
                  {g.items.map((x) => {
                    const on = step === x.n;
                    const where = x.loc.s === "box" && x.loc.page ? S.partLabelPage(x.loc.page) : x.f.place.line ? S.lineN(x.f.place.line) : x.loc.s === "off" ? S.notOnPage : placeText(x.f, a);
                    return (
                      <li key={x.n} data-xr-item={x.n}>
                        <button type="button" aria-pressed={on} onClick={() => onPick(x.n)}
                          style={{ width: "100%", textAlign: "left", padding: "10px 12px", borderRadius: 14, border: on ? "2px solid var(--xr-ink)" : "1px solid var(--xr-line)", background: "var(--xr-card)", color: "var(--xr-ink)", display: "flex", gap: 10, alignItems: "flex-start" }}>
                          <span aria-hidden="true" style={{ flex: "none", width: 26, height: 26, borderRadius: 999, background: "var(--xr-ink)", color: "var(--xr-card)", fontSize: 13, fontWeight: 600, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{x.n}</span>
                          <span style={{ minWidth: 0, flex: 1 }}>
                            <span style={{ display: "flex", justifyContent: "space-between", gap: 8, fontWeight: 600, fontSize: 15 }}><span style={{ overflowWrap: "anywhere" }}>{x.title}</span><span style={{ fontWeight: 500, fontSize: 13.5, color: "var(--xr-muted)", whiteSpace: "nowrap" }}>{where}</span></span>
                            <span className="xr-mono" style={{ display: "block", fontSize: 13, color: "var(--xr-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{clip(passage(x), 200)}</span>
                          </span>
                        </button>
                        {on && <div style={{ padding: "10px 12px 4px" }}><Details x={x} a={a} /></div>}
                      </li>
                    );
                  })}
                </ol>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
