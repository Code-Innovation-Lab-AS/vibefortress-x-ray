/* Human eyes / Both / AI eyes (FR-005, D-719): a native range input with three named stops, plus a plain three-button
   switch that does the same. The choice is remembered on this device only (FR-027), wrapped in try/catch. */
import { useEffect, useState } from "react";
import { S } from "../core/strings";

export type ViewMode = 0 | 1 | 2;   // 0 human, 1 both, 2 AI
const KEY = "vf-xray-view";
const NAMES = [S.humanEyes, S.bothViews, S.aiEyes];

export function useViewMode(): [ViewMode, (m: ViewMode) => void] {
  const [m, setM] = useState<ViewMode>(1);
  useEffect(() => { try { const v = Number(localStorage.getItem(KEY)); if (v === 0 || v === 1 || v === 2) setM(v); } catch { /* storage blocked */ } }, []);
  const set = (v: ViewMode) => { setM(v); try { localStorage.setItem(KEY, String(v)); } catch { /* storage blocked */ } };
  return [m, set];
}

export function ViewSlider({ mode, onChange }: { mode: ViewMode; onChange: (m: ViewMode) => void }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <label className="flex flex-1 items-center gap-3">
        <span className="shrink-0 text-[14px] text-muted" aria-hidden="true">{S.humanEyes}</span>
        <input type="range" min={0} max={2} step={1} value={mode} aria-label={S.sliderLabel} aria-valuetext={NAMES[mode]}
          onChange={(e) => onChange(Number(e.target.value) as ViewMode)} className="xr-range h-11 w-full min-w-0 flex-1 cursor-pointer" />
        <span className="shrink-0 text-[14px] text-muted" aria-hidden="true">{S.aiEyes}</span>
      </label>
      <div role="group" aria-label={S.viewSwitchLabel} className="inline-flex self-start rounded-[8px] p-1 ring-1 ring-inset ring-line">
        {NAMES.map((n, i) => (
          <button key={n} type="button" aria-pressed={mode === i} onClick={() => onChange(i as ViewMode)}
            className={`min-h-[44px] rounded-[6px] px-3 text-[14px] transition-colors ${mode === i ? "bg-ink text-bg" : "hover:bg-bg-soft"}`}>{n}</button>
        ))}
      </div>
    </div>
  );
}
