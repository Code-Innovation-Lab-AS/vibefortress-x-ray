/* Drop, choose or paste (FR-002). The drop area is also a button; several files dropped: the first is checked. */
import { useId, useRef, useState, type DragEvent } from "react";
import { S } from "../core/strings";

export function Dropzone({ onFiles, onText, disabled }: { onFiles: (files: File[]) => void; onText: (text: string) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [text, setText] = useState("");
  const pasteId = useId();
  const drop = (e: DragEvent) => {
    e.preventDefault(); setOver(false);
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length) onFiles(files);
    else { const t = e.dataTransfer?.getData("text/plain"); if (t) onText(t); }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
      <button type="button" disabled={disabled} onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}
        className={`flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-[12px] border-2 border-dashed p-6 text-center transition-colors ${over ? "border-ink bg-bg-soft" : "border-line-strong bg-bg hover:bg-bg-soft"} disabled:opacity-60`}>
        <span className="grid size-12 place-items-center rounded-[10px] bg-bg-soft ring-1 ring-inset ring-line" aria-hidden="true">
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M12 18v-6" /><path d="m9 15 3-3 3 3" /></svg>
        </span>
        <span className="text-lg">{over ? S.dropActive : S.dropTitle}</span>
        <span className="text-[15px] text-muted">{S.dropHint}</span>
        <span className="mt-1 inline-flex min-h-[44px] items-center rounded-[8px] bg-ink px-4 text-[15px] text-bg">{S.dropChoose}</span>
      </button>
      <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-hidden="true" accept=".pdf,.docx,.docm,.txt,.md,.markdown,.html,.htm,.csv,.json,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) onFiles(f); }} />
      <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onText(text); }}>
        <label htmlFor={pasteId} className="text-[15px]">{S.dropPasteLabel}</label>
        <textarea id={pasteId} value={text} onChange={(e) => setText(e.target.value)} placeholder={S.dropPastePlaceholder} disabled={disabled}
          className="min-h-[140px] flex-1 resize-y rounded-[10px] bg-bg p-3 font-mono text-[14px] ring-1 ring-inset ring-line-strong placeholder:text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ink" />
        <button type="submit" disabled={disabled || !text.trim()} className="min-h-[44px] self-start rounded-[8px] px-4 text-[15px] ring-1 ring-inset ring-line-strong hover:bg-bg-soft disabled:opacity-50">{S.dropPasteCheck}</button>
      </form>
    </div>
  );
}
