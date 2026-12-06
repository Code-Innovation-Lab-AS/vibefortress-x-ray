/* The three made-up examples (US4, T047): a title, one line, "Check it" and "Download". Rendered by the page itself, so
   the cards are in the prerendered HTML; "Check it" works once the tool has loaded (its chunk holds the bytes).
   "Download" is a plain link to the published copy. */
import { S } from "../core/strings";

const IDS = ["resume", "paper", "invoice"] as const;
const FILES: Record<(typeof IDS)[number], string> = { resume: "resume.pdf", paper: "paper.pdf", invoice: "invoice.docx" };

export function Examples({ onCheck }: { onCheck?: (id: (typeof IDS)[number]) => void }) {
  return (
    <ul className="mt-5 grid gap-3 md:grid-cols-3">
      {IDS.map((id) => (
        <li key={id} className="flex flex-col rounded-[12px] bg-bg-soft p-5">
          <p className="text-lg">{S.examples[id].title}</p>
          <p className="mt-1 flex-1 text-[15px] text-muted">{S.examples[id].line}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" disabled={!onCheck} onClick={() => onCheck?.(id)} aria-label={`${S.exampleCheck}: ${S.examples[id].title}`}
              className="min-h-[44px] rounded-[8px] bg-ink px-4 text-[15px] text-bg disabled:opacity-50">{S.exampleCheck}</button>
            <a href={`/tools/x-ray/examples/${FILES[id]}`} download aria-label={`${S.exampleDownload}: ${S.examples[id].title}`}
              className="inline-flex min-h-[44px] items-center rounded-[8px] px-4 text-[15px] ring-1 ring-inset ring-line-strong hover:bg-bg">{S.exampleDownload}</a>
          </div>
        </li>
      ))}
    </ul>
  );
}
