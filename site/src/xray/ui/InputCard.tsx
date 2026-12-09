/* The input card (082, XRayEmpty): three tabs, a file, pasted text, from GitHub, in one grey card. A file can also be
   dropped anywhere on the page (XRayApp listens on the window). The GitHub note says before the click that the browser
   asks GitHub directly (079, FR-023). */
import { forwardRef, useId, useImperativeHandle, useRef, useState } from "react";
import { S } from "../core/strings";
import { Icon } from "./icons";

export type InputTab = "file" | "paste" | "gh";
export interface InputHandle { choose: () => void; paste: () => void }
export const ACCEPT = ".pdf,.docx,.docm,.pptx,.pptm,.xlsx,.xlsm,.png,.jpg,.jpeg,.webp,.gif,.txt,.md,.markdown,.html,.htm,.csv,.json,text/plain,application/pdf,image/png,image/jpeg,image/webp,image/gif,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const InputCard = forwardRef<InputHandle, { onFiles: (f: File[]) => void; onText: (t: string) => void; onGithub: (u: string) => void; disabled?: boolean; dragging?: boolean }>(
  function InputCard({ onFiles, onText, onGithub, disabled, dragging }, ref) {
    const [tab, setTab] = useState<InputTab>("file");
    const [text, setText] = useState("");
    const [url, setUrl] = useState("");
    const input = useRef<HTMLInputElement>(null);
    const area = useRef<HTMLTextAreaElement>(null);
    const id = useId();
    useImperativeHandle(ref, () => ({
      choose: () => { setTab("file"); input.current?.click(); },
      paste: () => { setTab("paste"); requestAnimationFrame(() => area.current?.focus()); },
    }));
    const tabBtn = (k: InputTab, icon: "file" | "lines" | "link", label: string) => (
      <button type="button" role="tab" id={`${id}-t-${k}`} aria-selected={tab === k} aria-controls={`${id}-p-${k}`} tabIndex={tab === k ? 0 : -1} className="xr-seg" style={{ padding: "0 16px", gap: 8 }}
        onClick={() => setTab(k)} onKeyDown={(e) => {
          const order: InputTab[] = ["file", "paste", "gh"];
          const i = order.indexOf(k);
          const next = e.key === "ArrowRight" ? order[(i + 1) % 3] : e.key === "ArrowLeft" ? order[(i + 2) % 3] : null;
          if (next) { e.preventDefault(); setTab(next); document.getElementById(`${id}-t-${next}`)?.focus(); }
        }}><Icon name={icon} />{label}</button>
    );
    return (
      <section aria-label={S.inputLabel} style={{ background: "var(--xr-soft)", borderRadius: 20, padding: 10, display: "flex", flexDirection: "column", gap: 10 }}>
        <div role="tablist" aria-label={S.inputTabsLabel} style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {tabBtn("file", "file", S.tabFile)}{tabBtn("paste", "lines", S.tabPaste)}{tabBtn("gh", "link", S.tabGithub)}
        </div>
        <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-hidden="true" accept={ACCEPT}
          onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) onFiles(f); }} />
        {tab === "file" && (
          <div role="tabpanel" id={`${id}-p-file`} aria-labelledby={`${id}-t-file`} className={dragging ? "xr-dragging" : undefined}
            style={{ background: "var(--xr-card)", border: "1.5px dashed var(--xr-ink)", borderRadius: 14, padding: "clamp(18px, 3vw, 28px)", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <span aria-hidden="true" style={{ flex: "none", width: 52, height: 52, borderRadius: 14, background: "var(--xr-soft)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Icon name="upload" size={24} /></span>
              <div><div style={{ fontSize: 22, fontWeight: 600, letterSpacing: "-0.01em" }}>{dragging ? S.dropHere : S.fileTitle}</div><div style={{ fontSize: 15, color: "var(--xr-muted)" }}>{S.fileHint}</div></div>
            </div>
            <button type="button" className="xr-btn xr-btn-lime" disabled={disabled} onClick={() => input.current?.click()}><Icon name="file" />{S.fileButton}</button>
            <p style={{ margin: 0, fontSize: 14.5, color: "var(--xr-muted)" }}>{S.fileFormats}</p>
          </div>
        )}
        {tab === "paste" && (
          <form role="tabpanel" id={`${id}-p-paste`} aria-labelledby={`${id}-t-paste`} onSubmit={(e) => { e.preventDefault(); if (text.trim()) onText(text); }}
            style={{ background: "var(--xr-card)", borderRadius: 14, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
            <label htmlFor={`${id}-paste`} style={{ fontWeight: 600 }}>{S.pasteLabel}</label>
            <textarea ref={area} id={`${id}-paste`} rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={S.pastePlaceholder} disabled={disabled} className="xr-input xr-mono" style={{ resize: "vertical" }} />
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
              <button type="submit" className="xr-btn xr-btn-lime" disabled={disabled || !text.trim()}>{S.pasteButton}</button>
              <span style={{ fontSize: 14, color: "var(--xr-muted)" }}>{S.pasteHint}</span>
            </div>
          </form>
        )}
        {tab === "gh" && (
          <form role="tabpanel" id={`${id}-p-gh`} aria-labelledby={`${id}-t-gh`} onSubmit={(e) => { e.preventDefault(); if (url.trim()) onGithub(url.trim()); }}
            style={{ background: "var(--xr-card)", borderRadius: 14, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
            <label htmlFor={`${id}-gh`} style={{ fontWeight: 600 }}>{S.githubAddress}</label>
            <input id={`${id}-gh`} type="text" inputMode="url" autoComplete="off" spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} placeholder={S.githubPlaceholder} disabled={disabled}
              aria-describedby={`${id}-gh-note`} className="xr-input xr-mono" style={{ minHeight: 48 }} />
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
              <button type="submit" className="xr-btn xr-btn-lime" disabled={disabled || !url.trim()}>{S.githubFetch}</button>
            </div>
            <p id={`${id}-gh-note`} style={{ margin: 0, fontSize: 14, color: "var(--xr-muted)" }}>{S.githubOnce}</p>
          </form>
        )}
      </section>
    );
  });

/** The privacy pill and note under the input card. */
export function NetAside({ sourceUrl }: { sourceUrl?: string }) {
  return (
    <aside aria-label="Network" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 10, minHeight: 44, padding: "0 16px 0 10px", borderRadius: 999, background: "var(--xr-green)", fontWeight: 600, fontSize: 15 }}>
        <span aria-hidden="true" style={{ width: 26, height: 26, borderRadius: 999, background: "#0B0B0B", color: "#FFFFFF", display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Icon name="lock" size={15} width={2} /></span>{S.netPill}
      </span>
      <p style={{ margin: 0, fontSize: 14.5, color: "var(--xr-muted)" }}>{S.netNote}{sourceUrl && <> <a href={sourceUrl} style={{ textDecoration: "underline" }}>{S.readTheCode}</a>.</>}</p>
    </aside>
  );
}
