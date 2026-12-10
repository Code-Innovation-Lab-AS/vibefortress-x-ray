/* The result page's sections and the other states (082: XRayResult, XRayStates, XRayMarkdown). Words from strings.ts,
   numbers from the engine's verdict and the network counter; nothing here changes what X-ray finds. */
import { forwardRef, type ReactNode } from "react";
import { S } from "../core/strings";
import type { Analysis, CheckRun } from "../core/types";
import type { EngineInfo } from "../core/engines";
import type { CounterView } from "../net/counter";
import { Icon } from "./icons";
import { wordBar } from "./viewer-model";

export type EngineState = { s: "not-loaded" } | { s: "loading"; pct: number } | { s: "ready" } | { s: "failed" };

const kbOf = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const card = (extra: React.CSSProperties = {}): React.CSSProperties => ({ background: "var(--xr-card)", borderRadius: 28, padding: "clamp(18px, 3vw, 40px)", ...extra });

/* ---------- The file bar ---------- */
export function FileBar({ a, view, onAgain, fetchedFrom }: { a: Analysis; view: CounterView; onAgain: () => void; fetchedFrom?: string }) {
  const d = a.document;
  const lines = d.kind === "markdown" || d.kind === "html" || d.kind === "text" ? (d.parts[0]?.text.split("\n").length ?? 0) : 0;
  const extra = [d.pages ? S.factPages(d.pages) : "", lines ? S.factLines(lines) : ""].filter(Boolean);
  const facts = S.fileFacts(S.kindName[d.kind] ?? d.kind, extra, d.bytes) + (fetchedFrom ? ` · ${fetchedFrom}` : "");
  // "GitHub, for this one file" only when this file came from GitHub: the counter runs from the first file opened, so an
  // earlier fetch may still be listed under a later file (082 review, D-768).
  const github = !!fetchedFrom && view.listed.some((e) => e.purpose === "github");
  return (
    <div style={{ background: "var(--xr-card)", borderRadius: 28, padding: "10px 14px 10px 18px", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "8px 20px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0, flex: "1 1 220px" }}>
        <span aria-hidden="true" style={{ flex: "none", width: 40, height: 40, borderRadius: 11, background: "var(--xr-soft)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Icon name="file" size={20} /></span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 16, overflowWrap: "anywhere" }}>{d.name}</div>
          <div style={{ fontSize: 13.5, color: "var(--xr-muted)" }}>{facts}</div>
        </div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <a href="#xr-net" style={{ display: "inline-flex", alignItems: "center", gap: 10, minHeight: 44, padding: "4px 16px 4px 10px", borderRadius: 999, background: "var(--xr-green)", color: "var(--xr-ink)", fontWeight: 600, fontSize: 14.5, textDecoration: "none" }}>
          <span aria-hidden="true" style={{ flex: "none", width: 26, height: 26, borderRadius: 999, background: "#0B0B0B", color: "#FFFFFF", display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Icon name="lock" size={15} width={2} /></span>
          <span>{github && view.network === 1 ? S.pillGithub : S.pillNet(view.network)}</span>
        </a>
        <button type="button" className="xr-btn" onClick={onAgain}><Icon name="upload" />{S.checkAnotherFile}</button>
      </div>
    </div>
  );
}

/* ---------- The headline with the word bar ---------- */
export const Headline = forwardRef<HTMLElement, { a: Analysis; headline: string; notice?: string; nothing: boolean; checks: CheckRun[]; gap?: ReactNode }>(
  function Headline({ a, headline, notice, nothing, checks, gap }, ref) {
    const bar = wordBar(a);
    const ran = checks.filter((c) => c.status === "ran").length;
    const not = checks.filter((c) => c.status === "skipped" || c.status === "failed-partly").length;
    if (nothing) {
      return (
        <section ref={ref} tabIndex={-1} role="status" aria-live="polite" style={card({ outline: "none", display: "flex", flexDirection: "column", gap: 12 })}>
          <h1 style={{ margin: 0, fontSize: "clamp(28px, 2.9vw, 40px)", fontWeight: 500, letterSpacing: "-0.03em", lineHeight: 1.05 }}>{headline}</h1>
          <p style={{ margin: 0, fontSize: 17, color: "var(--xr-muted)" }}>{S.nothingText(bar.total)}</p>
          <div role="img" aria-label={S.nothingBar(bar.total)} className="xr-bar-seen" style={{ height: 16, borderRadius: 3 }} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <span style={{ padding: "4px 12px", borderRadius: 999, background: "var(--xr-soft)", fontSize: 14, fontWeight: 500 }}>{S.checksRan(ran)}</span>
            {not > 0 && <span style={{ padding: "4px 12px", borderRadius: 999, border: "1.5px dashed var(--xr-muted)", fontSize: 14, fontWeight: 500 }}>{S.checksNot(not)}</span>}
          </div>
          {notice && <p style={{ margin: 0 }}>{notice}</p>}
          {gap}
        </section>
      );
    }
    const label = bar.segs.map((s) => `${s.words.toLocaleString("en")} ${s.label}`).join(", ");
    return (
      <section ref={ref} tabIndex={-1} role="status" aria-live="polite" style={{ ...card({ padding: "clamp(18px, 2.4vw, 28px) clamp(18px, 3vw, 40px)" }), outline: "none", display: "flex", flexWrap: "wrap", gap: "18px clamp(28px, 4vw, 64px)", alignItems: "center" }}>
        <div style={{ flex: "1.5 1 520px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          <h1 style={{ margin: 0, fontSize: "clamp(28px, 2.9vw, 40px)", fontWeight: 500, letterSpacing: "-0.03em", lineHeight: 1.05 }}>{headline}</h1>
          {bar.instructionWords > 0 && (
            <p style={{ margin: 0, fontSize: 19, display: "flex", alignItems: "baseline", gap: 10 }}>
              <span aria-hidden="true" className="xr-mono xr-u-ins" style={{ fontSize: 14 }}>abc</span><span>{S.instructionWords(bar.instructionWords)}</span>
            </p>
          )}
          {notice && <p style={{ margin: 0, fontSize: 15, color: "var(--xr-muted)" }}>{notice}</p>}
        </div>
        <div style={{ flex: "1 1 380px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
            <span style={{ fontSize: 13, fontWeight: 600, letterSpacing: ".06em", color: "var(--xr-muted)" }}>{S.wordsTotal}</span>
            <span className="xr-mono" style={{ fontSize: 14 }}>{bar.total.toLocaleString("en")}</span>
          </div>
          <div role="img" aria-label={S.wordsBar(bar.total, label)} style={{ display: "flex", gap: 3 }}>
            {bar.segs.map((s) => <span key={s.key} className={`xr-bar-${s.key}`} style={{ height: 16, minWidth: 16, borderRadius: 3, flex: `${Math.max(1, s.words)} 1 0` }} />)}
          </div>
          <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "4px 16px" }}>
            {bar.segs.map((s) => (
              <div key={s.key} style={{ display: "flex", alignItems: "baseline", gap: 7, whiteSpace: "nowrap" }}>
                <span aria-hidden="true" className={`xr-bar-${s.key}`} style={{ alignSelf: "center", flex: "none", width: 12, height: 12, borderRadius: 3 }} />
                <dd style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: "-0.01em" }}>{s.words.toLocaleString("en")}</dd>
                <dt style={{ fontSize: 14, color: "var(--xr-muted)" }}>{s.label}</dt>
              </div>
            ))}
          </dl>
        </div>
      </section>
    );
  });

/* ---------- What was checked, and Look deeper ---------- */
function splitName(name: string): [string, string] {
  const m = /^(.*) \((.*)\)$/.exec(name);
  return m ? [m[1], m[2][0].toUpperCase() + m[2].slice(1)] : [name, ""];
}

export function Checked({ a, deeper }: { a: Analysis; deeper: ReactNode[] }) {
  const ran = a.checks.filter((c) => c.status === "ran").length;
  const not = a.checks.filter((c) => c.status === "skipped" || c.status === "failed-partly").length;
  const na = a.checks.filter((c) => c.status === "not-applicable").length;
  const engines = deeper.filter(Boolean);
  return (
    <section aria-labelledby="xr-checks" style={{ ...card(), display: "flex", flexWrap: "wrap", gap: "28px clamp(28px, 4vw, 56px)" }}>
      <div style={{ flex: "1 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
        <h2 id="xr-checks" style={{ margin: 0, fontSize: 26, fontWeight: 500, letterSpacing: "-0.02em" }}>{S.checkedTitle}</h2>
        <p style={{ margin: 0, color: "var(--xr-muted)" }}>{S.checkedLead(ran, not, na, S.kindName[a.document.kind] ?? a.document.kind)}</p>
        <ul style={{ listStyle: "none", margin: 0, padding: 0, fontSize: 15 }}>
          {a.checks.map((c) => {
            const [main, sub] = splitName(S.checkName[c.check] ?? c.check);
            const ok = c.status === "ran";
            return (
              <li key={c.check} style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, padding: "10px 0", borderBottom: "1px solid var(--xr-line)" }}>
                <span>{main}{(sub || c.note) && <span style={{ display: "block", fontSize: 13.5, color: "var(--xr-muted)" }}>{[sub, c.note].filter(Boolean).join(". ")}</span>}</span>
                <span style={{ flex: "none", display: "inline-flex", alignItems: "center", gap: 7, fontSize: 14, fontWeight: 500, color: ok ? "var(--xr-ink)" : "var(--xr-muted)" }}>
                  <span aria-hidden="true" style={{ display: "inline-flex", width: 16, justifyContent: "center" }}>{ok ? <Icon name="check" size={16} width={2.2} /> : c.status === "not-applicable" ? "" : <span style={{ width: 12, height: 12, borderRadius: 999, border: "1.5px dashed var(--xr-muted)" }} />}</span>
                  {S.checkStatus[c.status]}
                </span>
              </li>
            );
          })}
        </ul>
        <p style={{ margin: 0, fontSize: 14, color: "var(--xr-muted)" }}>{S.englishNote}</p>
      </div>
      {engines.length > 0 && (
        <div style={{ flex: "1 1 380px", minWidth: 0, alignSelf: "flex-start", background: "var(--xr-soft)", borderRadius: 20, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
          <div><h2 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{S.deeperTitle}</h2><p style={{ margin: 0, fontSize: 14.5, color: "var(--xr-muted)" }}>{S.deeperLead(engines.length)}</p></div>
          {engines}
        </div>
      )}
    </section>
  );
}

/** An optional engine (XRayResult "Look deeper", XRayStates "Loading an optional engine"). */
export function Engine({ engine, title, what, extra, action, state, onLoad, view, busy, badge, disclaimer, ready }: {
  engine: EngineInfo; title: string; what: string; extra?: string; action: string; state: EngineState; onLoad: () => void; view: CounterView; busy?: ReactNode;
  /** The experimental model (083, D-773): a badge beside the title, a disclaimer before the click, a note once loaded. */
  badge?: string; disclaimer?: string; ready?: ReactNode;
}) {
  const host = typeof location === "undefined" ? "this site" : location.host;
  const engineFiles = view.listed.filter((e) => e.purpose === "engine");
  const id = `xr-engine-${engine.id}`;
  return (
    <section aria-labelledby={id} style={{ background: "var(--xr-card)", border: "1px solid var(--xr-line)", borderRadius: 20, padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <h3 id={id} style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>{title}{badge && <> <span className="xr-badge-experimental">{badge}</span></>}</h3>
        <span style={{ padding: "2px 10px", borderRadius: 999, background: "var(--xr-soft)", fontSize: 13, fontWeight: 500 }}>{S.optional}</span>
      </div>
      <div role="status" aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {state.s === "not-loaded" && <>
          <p style={{ margin: 0, fontSize: 14.5, color: "var(--xr-muted)" }}>{what}</p>
          {extra && <p style={{ margin: 0, fontSize: 14.5, color: "var(--xr-muted)" }}>{extra}</p>}
          {disclaimer && <p className="xr-disclaimer" style={{ margin: 0, fontSize: 14.5 }}>{disclaimer}</p>}
          <div><button type="button" className="xr-btn" onClick={onLoad}><Icon name="download" />{action} ({kbOf(engine.bytes)})</button></div>
          <p style={{ margin: 0, fontSize: 13.5, color: "var(--xr-muted)" }}>{S.engineFacts(engine.licence, engine.bytes, host)}. {S.engineNoUpload}</p>
        </>}
        {state.s === "loading" && <>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 15 }}><span style={{ fontWeight: 600 }}>{S.engineLoadingPct(state.pct)}</span><span style={{ color: "var(--xr-muted)" }}>{S.engineFrom(host)}</span></div>
          <div role="progressbar" aria-label={title} aria-valuenow={state.pct} aria-valuemin={0} aria-valuemax={100} className="xr-progressbar"><div style={{ width: `${state.pct}%` }} /></div>
          <p style={{ margin: 0, fontSize: 14.5, color: "var(--xr-muted)" }}>{S.engineNoSend}</p>
          <div style={{ background: "var(--xr-soft)", borderRadius: 14, padding: 12, display: "flex", flexDirection: "column", gap: 6 }}>
            <div className="xr-eyebrow" style={{ fontSize: 12 }}>{S.counterSaysToo}</div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}><span style={{ fontSize: 26, fontWeight: 600 }}>{view.network}</span><span style={{ fontSize: 14, color: "var(--xr-muted)" }}>{S.counterSince}</span></div>
            {engineFiles.length > 0 && <ul className="xr-mono" style={{ margin: 0, padding: 0, listStyle: "none", fontSize: 13, overflowWrap: "anywhere" }}>{engineFiles.map((e, i) => <li key={i}>{S.counterEngine}: {fileName(e.url)}</li>)}</ul>}
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 500 }}><Icon name="check" size={16} width={2.2} />{S.neitherCarried(Math.max(1, view.network))}</div>
          </div>
        </>}
        {state.s === "ready" && (busy ?? ready ?? <p style={{ margin: 0, fontSize: 14.5 }}>{S.engineReady}</p>)}
        {state.s === "failed" && <>
          <p role="alert" style={{ margin: 0 }}>{S.engineFailed}</p>
          <div><button type="button" className="xr-btn" onClick={onLoad}>{S.engineRetry}</button></div>
        </>}
      </div>
    </section>
  );
}
const fileName = (u: string) => { try { const x = new URL(u); return `${decodeURIComponent(x.pathname.split("/").pop() || x.pathname)} · ${x.host}`; } catch { return u; } };

/* ---------- What left this device ---------- */
export function NetSection({ view, offline }: { view: CounterView; offline: "ready" | "pending" | "unavailable" }) {
  const blocked = view.blocked.reduce((s, b) => s + b.count, 0);
  const tile = (v: number, label: string) => (
    <div style={{ background: "var(--xr-soft)", borderRadius: 20, padding: "clamp(10px, 2vw, 16px)" }}>
      <dd style={{ margin: 0, fontSize: 34, fontWeight: 500, letterSpacing: "-0.02em", lineHeight: 1 }} data-testid={label === S.netRequests ? "xr-count" : undefined}>{v}</dd>
      <dt style={{ fontSize: "clamp(12.5px, 1.6vw, 14px)", color: "var(--xr-muted)", marginTop: 6 }}>{label}</dt>
    </div>
  );
  return (
    <section id="xr-net" aria-labelledby="xr-net-h" style={{ ...card(), display: "flex", flexWrap: "wrap", alignItems: "center", gap: "20px clamp(28px, 4vw, 56px)", scrollMarginTop: 80 }}>
      <div style={{ flex: "1 1 360px", minWidth: 0 }}>
        <h2 id="xr-net-h" style={{ margin: 0, fontSize: 26, fontWeight: 500, letterSpacing: "-0.02em" }}>{S.netTitle(view.network)}</h2>
        <p style={{ margin: "6px 0 0", color: "var(--xr-muted)" }}>{S.netText}</p>
        {(view.listed.length > 0 || view.blocked.length > 0) && (
          <ul style={{ margin: "10px 0 0", padding: 0, listStyle: "none", fontSize: 13.5, display: "flex", flexDirection: "column", gap: 4 }}>
            {view.listed.map((e, i) => <li key={i} className="xr-mono" style={{ overflowWrap: "anywhere" }}>{(e.purpose === "engine" ? S.counterEngine : e.purpose === "github" ? S.counterGithub : S.counterToolFile)}: {fileName(e.url)}</li>)}
            {view.blocked.map((b) => <li key={b.host} style={{ overflowWrap: "anywhere" }}>{S.counterBlocked(b.count, b.host)}</li>)}
          </ul>
        )}
        {offline === "ready" && <p style={{ margin: "8px 0 0", fontSize: 13.5, color: "var(--xr-muted)" }} title={S.readyOfflineHint}>{S.readyOffline}</p>}
      </div>
      <dl style={{ flex: "1.4 1 420px", margin: 0, display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
        {tile(view.network, S.netRequests)}{tile(view.carried, S.netCarried)}{tile(blocked, S.netAttempts)}
      </dl>
      <p className="sr-only" aria-live="polite">{view.started && view.network > 0 ? S.counterAnnounce(view.network) : ""}</p>
    </section>
  );
}

/** A document that tried to load something (XRayStates "A document that tries to phone home"). */
export function Blocked({ view }: { view: CounterView }) {
  const total = view.blocked.reduce((s, b) => s + b.count, 0);
  if (!total) return null;
  return (
    <section style={card({ padding: "clamp(18px, 2.4vw, 28px)", display: "flex", flexDirection: "column", gap: 10, border: "2px solid var(--xr-ink)" })}>
      <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{S.blockedTitle(total)}</h2>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
        {view.blocked.map((b) => (
          <li key={b.host} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8, padding: "10px 12px", borderRadius: 12, background: "var(--xr-soft)" }}>
            <span className="xr-mono" style={{ fontWeight: 500, overflowWrap: "anywhere" }}>{b.host}</span><span style={{ color: "var(--xr-muted)" }}>{S.blockedAttempts(b.count)}</span>
          </li>
        ))}
      </ul>
      <p style={{ margin: 0, fontSize: 14, color: "var(--xr-muted)" }}>{S.blockedNote}</p>
    </section>
  );
}

/* ---------- The call to action (black card) ---------- */
export function Cta() {
  return (
    <aside aria-labelledby="xr-cta" style={{ background: "#0B0B0B", color: "#FFFFFF", borderRadius: 28, padding: "clamp(18px, 3vw, 40px)", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "16px 32px" }}>
      <div>
        <h2 id="xr-cta" style={{ margin: 0, fontSize: 26, fontWeight: 500, letterSpacing: "-0.02em" }}>{S.ctaTitle}</h2>
        <p style={{ margin: "4px 0 0", color: "#B4B4B4" }}>{S.ctaText}</p>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <a href="/install?ref=x-ray" className="xr-btn" style={{ background: "#FFFFFF", color: "#0B0B0B", borderColor: "#FFFFFF" }}>{S.ctaPrimary}</a>
        <a href="/product?ref=x-ray" className="xr-btn" style={{ background: "transparent", border: 0, color: "#FFFFFF", textDecoration: "underline", textUnderlineOffset: 4 }}>{S.ctaSecondary}</a>
      </div>
    </aside>
  );
}

/* ---------- The other states (XRayStates) ---------- */
export function Working({ name, kind, label, progress, onStop }: { name?: string; kind?: string; label: string; progress?: { page: number; total: number }; onStop: () => void }) {
  const pct = progress ? Math.round((progress.page / Math.max(1, progress.total)) * 100) : undefined;
  return (
    <section role="status" aria-live="polite" style={{ background: "var(--xr-soft)", borderRadius: 20, padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
      {name && <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span aria-hidden="true" style={{ flex: "none", width: 40, height: 40, borderRadius: 11, background: "var(--xr-card)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Icon name="file" size={20} /></span>
        <div style={{ minWidth: 0 }}><div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{name}</div>{kind && <div style={{ fontSize: 13.5, color: "var(--xr-muted)" }}>{kind}</div>}</div>
      </div>}
      <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600, display: "flex", alignItems: "center", gap: 10 }}>{pct === undefined && <span className="xr-spinner" aria-hidden="true" />}{progress ? S.checkingPage(progress.page, progress.total) : label}</h2>
      {pct !== undefined && <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label} className="xr-progressbar"><div style={{ width: `${pct}%` }} /></div>}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
        <button type="button" className="xr-btn" onClick={onStop}><Icon name="stop" />{S.stop}</button>
        <span style={{ fontSize: 14, color: "var(--xr-muted)" }}>{S.stopKeeps}</span>
      </div>
    </section>
  );
}

export function Refused({ message, onChoose, onPaste }: { message: string; onChoose: () => void; onPaste: () => void }) {
  return (
    <section role="alert" style={{ background: "var(--xr-card)", border: "1px solid var(--xr-line-2)", borderRadius: 20, padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
      <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 11, background: "var(--xr-soft)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Icon name="warn" size={20} /></span>
      <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{S.refusedTitle}</h2>
      <p style={{ margin: 0, color: "var(--xr-muted)" }}>{message} {S.refusedNothing}</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button type="button" className="xr-btn xr-btn-lime" onClick={onChoose}><Icon name="file" />{S.chooseAnother}</button>
        <button type="button" className="xr-btn" onClick={onPaste}>{S.pasteInstead}</button>
      </div>
    </section>
  );
}

export function Password({ wrong, value, onChange, onSubmit }: { wrong: boolean; value: string; onChange: (v: string) => void; onSubmit: () => void }) {
  return (
    <section style={{ background: "var(--xr-card)", border: "1px solid var(--xr-line-2)", borderRadius: 20, padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
      <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 11, background: "var(--xr-soft)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Icon name="lock" size={20} /></span>
      <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{S.passwordTitle}</h2>
      <p style={{ margin: 0, color: "var(--xr-muted)" }}>{S.passwordText}</p>
      <form style={{ display: "flex", flexDirection: "column", gap: 8 }} onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
        <label htmlFor="xr-pw" style={{ fontWeight: 600 }}>{S.passwordLabel}</label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <input id="xr-pw" type="password" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} className="xr-input" style={{ flex: "1 1 200px", width: "auto", minHeight: 48 }} aria-invalid={wrong || undefined} aria-describedby={wrong ? "xr-pw-wrong" : undefined} />
          <button type="submit" className="xr-btn xr-btn-lime">{S.passwordOpen}</button>
        </div>
        {wrong && <p id="xr-pw-wrong" role="alert" style={{ margin: 0, display: "flex", alignItems: "center", gap: 8, fontWeight: 500 }}><Icon name="warn" />{S.passwordWrong}</p>}
      </form>
    </section>
  );
}

export function PhoneWarn({ text, onContinue, onCancel }: { text: string; onContinue: () => void; onCancel: () => void }) {
  return (
    <section role="alert" style={{ background: "var(--xr-card)", border: "1px solid var(--xr-line-2)", borderRadius: 20, padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
      <p style={{ margin: 0 }}>{text}</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button type="button" className="xr-btn xr-btn-lime" onClick={onContinue}>{S.phoneContinue}</button>
        <button type="button" className="xr-btn" onClick={onCancel}>{S.cancel}</button>
      </div>
    </section>
  );
}
