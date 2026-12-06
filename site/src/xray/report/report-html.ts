/* The report as one HTML file (contracts/report.md): inline CSS, no script, no remote reference, so it opens offline
   and shows the same in any browser. Sections: verdict, the document, findings in the screen's groups, checks, the
   clean copy's removals, a footer. Light and dark follow the reader's setting; it prints on A4. */
import { S } from "../core/strings";
import type { Analysis, Report } from "../core/types";
import { computeVerdict } from "../core/verdict";
import { GROUPS, groupOf, kindText, placeText, reasonText, rulesText } from "../ui/format";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const codePoints = (s: string) => [...s].map((c) => "U+" + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")).join(" ");
const size = (b: number) => (b < 1024 ? `${b} bytes` : b < 1024 * 1024 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

const CSS = `
:root{color-scheme:light dark;--bg:#fff;--soft:#f4f2f0;--ink:#0c0a08;--muted:#5c5954;--line:#e7e4e1}
@media (prefers-color-scheme:dark){:root{--bg:#0f0e0d;--soft:#1c1b1a;--ink:#f4f2f0;--muted:#a8a49f;--line:#2a2826}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 ui-sans-serif,-apple-system,system-ui,"Segoe UI",sans-serif}
main{max-width:52rem;margin:0 auto;padding:2rem 1.25rem}h1{font-size:1.6rem;line-height:1.25;margin:0 0 .5rem}h2{font-size:1.15rem;margin:2rem 0 .5rem}
h3{font-size:1rem;margin:1.25rem 0 .5rem}.muted{color:var(--muted)}ul,ol{padding-left:1.25rem}li{margin:.25rem 0}
dl{display:grid;grid-template-columns:max-content 1fr;gap:.25rem 1rem;margin:0}dt{color:var(--muted)}dd{margin:0;overflow-wrap:anywhere}
.f{border:1px solid var(--line);border-radius:10px;padding:.75rem 1rem;margin:.5rem 0;list-style:none;break-inside:avoid}
.t{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--soft);border-radius:6px;padding:.5rem;margin:.5rem 0 0}
.cp{font-family:ui-monospace,Menlo,monospace;font-size:12.5px;overflow-wrap:anywhere}
footer{margin-top:3rem;padding-top:1rem;border-top:1px solid var(--line);color:var(--muted);font-size:13.5px}
@page{size:A4;margin:16mm}@media print{body{background:#fff;color:#000}main{padding:0;max-width:none}.t{background:#f4f2f0}}
`;

export function reportHtml(r: Report, a: Analysis): string {
  const v = computeVerdict(a.document, a.findings, a.checks);
  const d = r.document;
  const findings = r.findings;
  const groups = GROUPS.map((g) => ({ ...g, items: findings.filter((f) => groupOf(f) === g.id) })).filter((g) => g.items.length);
  const finding = (f: Report["findings"][number]) => {
    const rules = f.instruction.likely ? `<p class="muted">${esc(rulesText(f))}</p>` : "";
    const decoded = f.decoded ? `<p class="muted">${esc(S.decodedMessage)}</p><p class="t">${esc(f.decoded)}</p><p class="cp">${esc(codePoints(f.decoded))}</p>` : "";
    const text = f.text ? `<p class="t">${esc(f.text)}</p>` : "";
    return `<li class="f"><strong>${esc(kindText(f))}</strong>: ${esc(reasonText(f))}<br><span class="muted">${esc(placeText(f, a) || S.placeWholeFile)}</span>${rules}${text}${decoded}</li>`;
  };
  const facts: [string, string][] = [
    [S.reportName, d.name], [S.reportKind, d.kind.toUpperCase()], [S.reportSize, size(d.bytes)], [S.reportFingerprint, d.sha256],
    [S.reportCheckedAt, r.checkedAt.replace("T", " ").replace(/\.\d+Z$/, " UTC")], [S.reportOpened, S.openedState[d.opened] ?? d.opened],
    ...(d.pages !== undefined ? [[S.reportPages, String(d.pages)] as [string, string]] : []),
  ];
  const removed = r.cleanCopy?.removed.filter((x) => x.count > 0) ?? [];
  const clean = r.cleanCopy
    ? `<h2>${esc(S.reportClean)}</h2><p>${esc(removed.length ? S.removedSummary(removed.map((x) => `${S.removedKind[x.kind] ?? x.kind} (${x.count})`).join(", ")) : S.removedNothing)}</p>`
    : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">
<title>${esc(S.reportTitle(d.name))}</title><style>${CSS}</style></head>
<body><main>
<h1>${esc(v.headline)}</h1>
${v.lines.length ? `<ul>${v.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}
<h2>${esc(S.reportDocument)}</h2>
<dl>${facts.map(([k, val]) => `<dt>${esc(k)}</dt><dd>${esc(val)}</dd>`).join("")}</dl>
<h2>${esc(S.reportFindings)}</h2>
${groups.length ? groups.map((g) => `<h3>${esc(g.title)} (${g.items.length})</h3><ol>${g.items.map(finding).join("")}</ol>`).join("\n") : `<p>${esc(S.findingsNone)}</p>`}
<h2>${esc(S.reportChecks)}</h2>
<ul>${r.checks.map((c) => `<li>${esc(S.checkName[c.check] ?? c.check)}: ${esc(S.checkStatus[c.status] ?? c.status)}${c.note ? ` <span class="muted">(${esc(c.note)})</span>` : ""}</li>`).join("")}</ul>
${clean}
<footer>${esc(S.reportFooter(r.tool.version))}${r.tool.source ? `<br>${esc(r.tool.source)}` : ""}</footer>
</main></body></html>
`;
}
