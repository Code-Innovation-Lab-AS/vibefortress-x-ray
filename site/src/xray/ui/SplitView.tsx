/* The split view (FR-004 to FR-007): what a person sees next to what an AI reads, side by side above 900 px and stacked
   below. Every finding is marked in the AI view with a pattern and a label, never by colour alone; decoded messages are
   shown in plain letters. Selecting a finding scrolls both views to it. */
import { useEffect, useRef, type ReactNode } from "react";
import { S } from "../core/strings";
import type { Analysis, Finding, Part } from "../core/types";
import { escapeInvisible } from "../checks/unicode";
import { groupOf, markStyle, reasonText } from "./format";
import type { PageImage } from "./pdfDriver";
import type { ViewMode } from "./ViewSlider";
import { displayCopy } from "./docxDisplay";

export type Human = { kind: "pdf"; images: PageImage[] } | { kind: "docx"; bytes: ArrayBuffer } | { kind: "text"; text: string };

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

function AiPart({ part, a, byId, selected, onSelect }: { part: Part; a: Analysis; byId: Map<string, Finding>; selected: string | null; onSelect: (id: string) => void }) {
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
  return (
    <section aria-label={part.label}>
      <h4 className="mb-1 text-[13px] uppercase tracking-wide text-muted">{part.label}{!part.visibleToPerson && " · not shown on the page"}</h4>
      {part.text.trim() ? <div className="whitespace-pre-wrap break-words font-mono text-[13.5px] leading-relaxed">{nodes}</div> : <p className="text-[14px] text-muted">{S.aiViewEmpty}</p>}
    </section>
  );
}

function PdfHuman({ images, a, selected }: { images: PageImage[]; a: Analysis; selected: string | null }) {
  return (
    <div className="grid gap-4">
      {images.map((img) => {
        const [vx0, vy0, vx1, vy1] = img.view;
        const w = vx1 - vx0, h = vy1 - vy0;
        const marks = a.findings.filter((f) => f.place.page === img.page && f.place.rect && (groupOf(f) !== "active" && groupOf(f) !== "metadata"));
        return (
          <figure key={img.page} id={`human-page-${img.page}`} className="relative overflow-hidden rounded-[6px] bg-white ring-1 ring-line">
            <img src={img.url} alt={`${S.partLabelPage(img.page)} as a person sees it`} className="block h-auto w-full" width={img.width} height={img.height} />
            {marks.map((f) => {
              const [x0, y0, x1, y1] = f.place.rect!;
              const left = Math.max(0, ((x0 - vx0) / w) * 100), top = Math.max(0, ((vy1 - y1) / h) * 100);
              const width = Math.min(100 - left, ((x1 - x0) / w) * 100), height = Math.max(0.8, ((y1 - y0) / h) * 100);
              return <span key={f.id} id={`human-${f.id}`} aria-hidden="true" className={`xr-box ${selected === f.id ? "xr-box-selected" : ""}`} style={{ left: `${left}%`, top: `${Math.min(99, top)}%`, width: `${Math.max(1, width)}%`, height: `${height}%` }} />;
            })}
            <figcaption className="sr-only">{S.partLabelPage(img.page)}</figcaption>
          </figure>
        );
      })}
    </div>
  );
}

function DocxHuman({ bytes }: { bytes: ArrayBuffer }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    const el = host.current;
    if (!el) return;
    el.textContent = "";
    Promise.all([import("docx-preview"), displayCopy(bytes.slice(0))]).then(([{ renderAsync }, copy]) => {
      if (!live) return;
      // docx-preview hides w:vanish runs itself (display:none, checked in its source); comments and changes are off, so the
      // page shows what Word shows by default. It reads images and fonts from the file only, as blob URLs; pictures that
      // would load from elsewhere show as a grey placeholder (displayCopy, D-730).
      return renderAsync(copy.bytes, el, undefined, { inWrapper: false, ignoreLastRenderedPageBreak: true, renderComments: false, renderChanges: false, renderAltChunks: false, useBase64URL: false, experimental: false, breakPages: true });
    }).catch(() => { if (live && el) el.textContent = S.failedRead; });
    return () => { live = false; };
  }, [bytes]);
  return (
    <div>
      <p className="mb-2 text-[13px] text-muted">{S.docxViewNote}</p>
      <div ref={host} className="xr-docx overflow-x-auto rounded-[6px] bg-white text-black ring-1 ring-line" />
    </div>
  );
}

function TextHuman({ text }: { text: string }) {
  return (
    <div>
      <p className="mb-2 text-[13px] text-muted">{S.humanViewApprox}</p>
      <div className="whitespace-pre-wrap break-words rounded-[6px] bg-bg p-4 text-[15px] leading-relaxed ring-1 ring-line">
        {text.split("\n").map((l, i) => <div key={i} id={`human-line-${i + 1}`}>{l || " "}</div>)}
      </div>
    </div>
  );
}

export function SplitView({ a, human, mode, selected, onSelect }: { a: Analysis; human: Human; mode: ViewMode; selected: string | null; onSelect: (id: string) => void }) {
  const byId = new Map(a.findings.map((f) => [f.id, f]));
  const showHuman = mode !== 2, showAi = mode !== 0;
  useEffect(() => {
    if (!selected) return;
    const f = byId.get(selected);
    const ai = document.getElementById(`ai-${selected}`);
    ai?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    const hum = document.getElementById(`human-${selected}`) ?? (f?.place.page ? document.getElementById(`human-page-${f.place.page}`) : null) ?? (f?.place.line ? document.getElementById(`human-line-${f.place.line}`) : null);
    hum?.scrollIntoView({ block: "center", behavior: "auto" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);
  return (
    <div className={`grid gap-4 ${showHuman && showAi ? "min-[900px]:grid-cols-2" : ""}`}>
      {showHuman && (
        <div className="min-w-0">
          <h3 className="mb-2 text-[15px] font-medium">{S.humanViewTitle}</h3>
          <div className="xr-pane max-h-[75vh] overflow-auto rounded-[10px] bg-bg-soft p-3">
            {human.kind === "pdf" ? <PdfHuman images={human.images} a={a} selected={selected} /> : human.kind === "docx" ? <DocxHuman bytes={human.bytes} /> : <TextHuman text={human.text} />}
          </div>
        </div>
      )}
      {showAi && (
        <div className="min-w-0">
          <h3 className="mb-2 text-[15px] font-medium">{S.aiViewTitle}</h3>
          <div className="xr-pane grid max-h-[75vh] gap-5 overflow-auto rounded-[10px] bg-bg-soft p-4">
            {a.document.parts.map((p) => <AiPart key={p.id} part={p} a={a} byId={byId} selected={selected} onSelect={onSelect} />)}
          </div>
        </div>
      )}
    </div>
  );
}
