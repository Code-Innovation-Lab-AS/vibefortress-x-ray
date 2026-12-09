/* The three made-up examples (079 US4, 082 XRayEmpty): rows with a file badge, a title, one line, "Check it" and a
   download icon. Rendered by the page itself, so the rows are in the prerendered HTML; "Check it" works once the tool has
   loaded (its chunk holds the bytes). The download is a plain link to the published copy. */
import { S } from "../core/strings";
import { Icon } from "./icons";

const IDS = ["resume", "paper", "invoice"] as const;
const FILES: Record<(typeof IDS)[number], string> = { resume: "resume.pdf", paper: "paper.pdf", invoice: "invoice.docx" };
const BADGE: Record<(typeof IDS)[number], string> = { resume: "PDF", paper: "PDF", invoice: "DOCX" };

export function Examples({ onCheck, shown }: { onCheck?: (id: (typeof IDS)[number]) => void; shown?: (typeof IDS)[number] }) {
  return (
    <div>
      <h2 style={{ margin: "0 0 8px", fontSize: 18, fontWeight: 600 }}>{S.tryTitle}</h2>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, borderBottom: "1px solid var(--xr-line)" }}>
        {IDS.map((id) => (
          <li key={id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px", padding: "10px 0", borderTop: "1px solid var(--xr-line)" }}>
            <span aria-hidden="true" className="xr-mono" style={{ flex: "none", width: 38, height: 46, borderRadius: 5, background: "var(--xr-card)", border: "1px solid var(--xr-ink)", display: "inline-flex", alignItems: "flex-end", justifyContent: "center", paddingBottom: 4, fontSize: 10, fontWeight: 500 }}>{BADGE[id]}</span>
            <span style={{ flex: "1 1 200px", minWidth: 0 }}>
              <span style={{ display: "block", fontWeight: 600 }}>{S.examples[id].title}{shown === id && <span style={{ fontWeight: 500, color: "var(--xr-muted)" }}> {S.shownHere}</span>}</span>
              <span style={{ display: "block", fontSize: 14, color: "var(--xr-muted)" }}>{S.exampleRows[id]}</span>
            </span>
            <button type="button" className="xr-btn" style={{ flex: "none" }} disabled={!onCheck} onClick={() => onCheck?.(id)} aria-label={`${S.exampleCheck}: ${S.examples[id].title}`}>{S.exampleCheck}</button>
            <a href={`/tools/x-ray/examples/${FILES[id]}`} download aria-label={`${S.exampleDownload}: ${S.examples[id].title}`}
              style={{ flex: "none", width: 44, height: 44, borderRadius: 14, border: "1px solid var(--xr-line-2)", display: "inline-flex", alignItems: "center", justifyContent: "center", color: "var(--xr-ink)" }}><Icon name="download" /></a>
          </li>
        ))}
      </ul>
    </div>
  );
}
