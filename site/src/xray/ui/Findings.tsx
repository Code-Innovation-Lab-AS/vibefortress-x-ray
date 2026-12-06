/* The verdict and the findings list (FR-015, FR-016, D-719): the list is the primary way to read a result. Headline in
   a role="status" region, focus moved there when a check ends; findings grouped, instruction first; the checks that ran,
   did not apply, were skipped or failed. */
import { forwardRef, useState } from "react";
import { LIMITS } from "../core/limits";
import { S } from "../core/strings";
import type { Analysis, CheckRun, Finding, Verdict as V } from "../core/types";
import { GROUPS, groupOf, kindText, placeText, reasonText, rulesText } from "./format";

export const Verdict = forwardRef<HTMLDivElement, { v: V; notice?: string }>(function Verdict({ v, notice }, ref) {
  return (
    <div ref={ref} tabIndex={-1} role="status" aria-live="polite" className="rounded-[12px] bg-bg-soft p-5 outline-none focus-visible:ring-2 focus-visible:ring-ink sm:p-6">
      <p className="font-display text-[1.6rem] leading-tight sm:text-[2rem]">{v.headline}</p>
      {v.lines.length > 0 && <ul className="mt-3 grid gap-1 text-[15px] text-muted">{v.lines.map((l) => <li key={l}>{l}</li>)}</ul>}
      {notice && <p className="mt-3 text-[15px]">{notice}</p>}
    </div>
  );
});

const codePoints = (s: string) => [...s].map((c) => "U+" + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")).join(" ");

function Item({ f, a, onShow }: { f: Finding; a: Analysis; onShow: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const long = f.text.length > LIMITS.previewChars;
  const text = all || !long ? f.text : f.text.slice(0, LIMITS.previewChars) + "…";
  return (
    <li className="rounded-[10px] bg-bg p-4 ring-1 ring-inset ring-line">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-[16px] font-medium">{kindText(f)}</h4>
        <button type="button" onClick={() => onShow(f.id)} className="min-h-[44px] rounded-[6px] px-2 text-[14px] underline underline-offset-4 hover:bg-bg-soft">{S.showInViews}</button>
      </div>
      <dl className="mt-1 grid gap-x-3 gap-y-1 text-[14.5px] sm:grid-cols-[max-content_1fr]">
        <dt className="text-muted">{S.where}</dt><dd>{placeText(f, a) || S.placeWholeFile}</dd>
        <dt className="text-muted">{S.why}</dt><dd>{reasonText(f)}</dd>
        {f.instruction.likely && <><dt className="text-muted">{S.readsLikeInstruction}</dt><dd>{rulesText(f)}</dd></>}
      </dl>
      {f.decoded && (
        <div className="mt-3">
          <p className="text-[13px] text-muted">{S.decodedMessage}</p>
          <p className="mt-1 whitespace-pre-wrap break-words rounded-[6px] bg-bg-soft p-2 text-[15px]">{f.decoded}</p>
          <details className="mt-1 text-[13px] text-muted"><summary className="cursor-pointer py-2">{S.codePoints}</summary><p className="break-all font-mono">{codePoints(f.decoded)}</p></details>
        </div>
      )}
      {f.text && (
        <div className="mt-3">
          <p className="text-[13px] text-muted">{S.hiddenText}</p>
          <p className="mt-1 whitespace-pre-wrap break-words font-mono text-[13.5px]">{text}</p>
          {long && <button type="button" className="mt-1 min-h-[44px] text-[14px] underline underline-offset-4" onClick={() => setAll(!all)}>{all ? S.showLess : S.showAll}</button>}
        </div>
      )}
    </li>
  );
}

export function Findings({ a, onShow }: { a: Analysis; onShow: (id: string) => void }) {
  const groups = GROUPS.map((g) => ({ ...g, items: a.findings.filter((f) => groupOf(f) === g.id) })).filter((g) => g.items.length);
  return (
    <section aria-labelledby="xr-findings">
      <h3 id="xr-findings" className="text-[1.25rem]">{S.findingsTitle}</h3>
      {groups.length === 0 && <p className="mt-2 text-[15px] text-muted">{S.findingsNone}</p>}
      {groups.map((g) => (
        <div key={g.id} className="mt-5">
          <h4 className="text-[15px] font-medium">{g.title} <span className="text-muted">({g.items.length})</span></h4>
          <ol className="mt-2 grid gap-3">{g.items.map((f) => <Item key={f.id} f={f} a={a} onShow={onShow} />)}</ol>
        </div>
      ))}
    </section>
  );
}

export function Checks({ checks }: { checks: CheckRun[] }) {
  return (
    <section aria-labelledby="xr-checks" className="mt-8">
      <h3 id="xr-checks" className="text-[1.1rem]">{S.checksTitle}</h3>
      <ul className="mt-2 grid gap-1 text-[14.5px]">
        {checks.map((c) => (
          <li key={c.check} className="flex flex-wrap gap-x-2">
            <span>{S.checkName[c.check] ?? c.check}:</span>
            <span className={c.status === "ran" ? "" : "text-muted"}>{S.checkStatus[c.status]}</span>
            {c.note && <span className="text-muted">({c.note})</span>}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[14px] text-muted">{S.englishNote}</p>
    </section>
  );
}
