/* The true drawn copies of Office files, web pages and Markdown (079), shown under "Human eyes" in the 082 viewer:
   docx-preview for Word, the 079 drawings of slides and sheets, the sandboxed frame for HTML and Markdown. */
import { useEffect, useRef } from "react";
import { S } from "../core/strings";
import type { OfficeView } from "../core/types";
import type { PageImage } from "./pdfDriver";
import { displayCopy } from "./docxDisplay";

export type Human =
  | { kind: "pdf"; images: PageImage[] } | { kind: "docx"; bytes: ArrayBuffer } | { kind: "text"; text: string }
  | { kind: "image"; url: string; blob: Blob; width: number; height: number }
  | { kind: "office"; view: OfficeView }
  | { kind: "html"; html: string; markdown: boolean };

/** onRendered: called with the drawing once it is done (the AI side of the slider marks what Word hides in it). */
export function DocxHuman({ bytes, onRendered }: { bytes: ArrayBuffer; onRendered?: (el: HTMLElement) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const done = useRef(onRendered);
  done.current = onRendered;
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
      return renderAsync(copy.bytes, el, undefined, { inWrapper: false, ignoreLastRenderedPageBreak: true, renderComments: false, renderChanges: false, renderAltChunks: false, useBase64URL: false, experimental: false, breakPages: true })
        .then(() => { if (live) done.current?.(el); });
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

/** PowerPoint: each visible slide as a box with the slide's proportions, each shape's visible text where the shape sits.
    Shapes that hold something a person cannot see get a dashed outline. Approximate, and says so. */
export function SlidesHuman({ view }: { view: Extract<OfficeView, { kind: "slides" }> }) {
  return (
    <div>
      <p className="mb-2 text-[13px] text-muted">{S.slidesViewNote}</p>
      <div className="grid gap-4">
        {view.slides.map((sl) => (
          <figure key={sl.n} id={`human-${sl.partId}`} className="relative overflow-hidden rounded-[6px] bg-white text-black ring-1 ring-line" style={{ aspectRatio: `${view.width} / ${view.height}`, containerType: "inline-size" }}>
            {sl.shapes.map((s, i) => (
              <div key={i} className={`absolute overflow-hidden leading-tight ${s.marked ? "xr-box" : ""}`} style={{ left: `${(s.rect[0] / view.width) * 100}%`, top: `${(s.rect[1] / view.height) * 100}%`, width: `${(s.rect[2] / view.width) * 100}%`, height: `${(s.rect[3] / view.height) * 100}%`, fontSize: "max(7px, 2.2cqi)" }}>
                {s.lines.map((l, j) => <div key={j} className="truncate">{l || " "}</div>)}
              </div>
            ))}
            <figcaption className="absolute bottom-1 right-2 text-[11px] text-neutral-500">{S.slideLabel(sl.n)}</figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}

/** Excel: each visible sheet as a grid of its visible rows and columns. */
export function SheetsHuman({ view }: { view: Extract<OfficeView, { kind: "sheets" }> }) {
  return (
    <div>
      <p className="mb-2 text-[13px] text-muted">{S.sheetsViewNote}</p>
      <div className="grid gap-4">
        {view.sheets.map((sh) => {
          const cols = Array.from({ length: Math.max(1, sh.cols) }, (_, i) => i + 1);
          return (
            <figure key={sh.partId} id={`human-${sh.partId}`} className="overflow-x-auto rounded-[6px] bg-white text-black ring-1 ring-line">
              <figcaption className="px-2 py-1 text-[13px] font-medium">{sh.name}</figcaption>
              <table className="border-collapse text-[12.5px]">
                <tbody>
                  {sh.rows.map((row) => {
                    const by = new Map(row.cells.map((c) => [c.c, c.text]));
                    return (
                      <tr key={row.r}>
                        <th scope="row" className="border border-neutral-200 bg-neutral-50 px-1 text-right font-normal text-neutral-500">{row.r}</th>
                        {cols.map((c) => <td key={c} className="max-w-[16ch] truncate border border-neutral-200 px-1">{by.get(c) ?? ""}</td>)}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {sh.more && <p className="px-2 py-1 text-[12px] text-neutral-500">{S.sheetsMore}</p>}
            </figure>
          );
        })}
      </div>
    </div>
  );
}

/** HTML and Markdown (US8): the sanitised copy without any outside address, in a frame that may run nothing and is
    its own origin (sandbox with no permissions). It inherits the page's policy, so nothing it holds can load. */
export function HtmlHuman({ html, markdown }: { html: string; markdown: boolean }) {
  return (
    <div>
      <p className="mb-2 text-[13px] text-muted">{markdown ? S.markdownViewNote : S.htmlViewNote}</p>
      <iframe sandbox="" srcDoc={html} title={S.htmlFrameTitle} className="block h-[65vh] w-full rounded-[6px] bg-white ring-1 ring-line" />
    </div>
  );
}

