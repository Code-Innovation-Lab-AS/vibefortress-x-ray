/* A before/after slider (replaces the three-stop range): both views lie on top of each other in one frame, what a person
   sees on the left of a divider and what the AI reads on the right. Drag the divider, or anywhere in the frame, to move
   it; on a touch screen a vertical swipe still scrolls. The divider is a focusable slider for the keyboard (arrows,
   Page Up and Down, Home, End). Its position is remembered on this device only, wrapped in try/catch (FR-027). */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { S } from "../core/strings";
import { SPLIT_DEFAULT, SPLIT_KEY, readSplit, splitAt, splitForKey } from "./compare";

export function useSplit(): [number, (v: number) => void] {
  const [v, setV] = useState(SPLIT_DEFAULT);
  const loaded = useRef(false);
  useEffect(() => { try { setV(readSplit(localStorage.getItem(SPLIT_KEY))); } catch { /* storage blocked */ } loaded.current = true; }, []);
  useEffect(() => {
    if (!loaded.current) return;
    const t = window.setTimeout(() => { try { localStorage.setItem(SPLIT_KEY, String(v)); } catch { /* storage blocked */ } }, 250);
    return () => clearTimeout(t);
  }, [v]);
  return [v, setV];
}

// Clicks on these keep their own meaning and never move the divider.
const OWN_CLICK = "a, button, input, select, textarea, summary, label, .xr-mark, .xr-chip, [data-xr-id]";

export function BeforeAfter({ before, after, value, onChange, scrollRef }: {
  before: ReactNode; after: ReactNode; value: number; onChange: (v: number) => void; scrollRef?: RefObject<HTMLDivElement | null>;
}) {
  const own = useRef<HTMLDivElement>(null);
  const scroller = scrollRef ?? own;
  const [width, setWidth] = useState(0);
  const drag = useRef<{ id: number; x: number; y: number; moving: boolean; touch: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);

  // The layers are as wide as the scroller's content box (a scrollbar, where one shows, takes the rest).
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [scroller]);

  const moveTo = useCallback((clientX: number) => {
    const el = scroller.current;
    if (!el) return;
    onChange(splitAt(clientX, el.getBoundingClientRect().left + el.clientLeft, el.clientWidth));
  }, [onChange, scroller]);

  const down = (e: PointerEvent<HTMLElement>, fromHandle: boolean) => {
    const el = scroller.current;
    if (!el || (e.pointerType === "mouse" && e.button !== 0)) return;
    if (!fromHandle) {
      if ((e.target as Element).closest(OWN_CLICK)) return;
      const r = el.getBoundingClientRect();
      if (e.clientX > r.left + el.clientLeft + el.clientWidth) return;   // on the scrollbar
    }
    const touch = e.pointerType !== "mouse";
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moving: !touch || fromHandle, touch };
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!touch || fromHandle) { e.preventDefault(); setDragging(true); moveTo(e.clientX); }
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    // On a touch screen the divider follows only a sideways move; a vertical swipe is left to the browser to scroll.
    if (!d.moving) {
      if (Math.abs(e.clientX - d.x) < 6 || Math.abs(e.clientX - d.x) < Math.abs(e.clientY - d.y)) return;
      d.moving = true; setDragging(true);
    }
    moveTo(e.clientX);
  };
  const up = (e: PointerEvent<HTMLElement>, cancelled: boolean) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!cancelled && !d.moving && d.touch) moveTo(e.clientX);   // a tap moves the divider there
    drag.current = null; setDragging(false);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = splitForKey(e.key, value);
    if (next === null) return;
    e.preventDefault();
    onChange(next);
  };

  const px = width ? (value / 100) * width : null;
  // The line goes to the very edge; the round handle stays inside the frame.
  const shift = px === null ? 0 : Math.max(0, 22 - px) - Math.max(0, px - (width - 22));
  const handlers = (fromHandle: boolean) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => down(e, fromHandle),
    onPointerMove: move,
    onPointerUp: (e: PointerEvent<HTMLElement>) => up(e, false),
    onPointerCancel: (e: PointerEvent<HTMLElement>) => up(e, true),
  });

  return (
    <div className={`xr-ba relative overflow-hidden rounded-[10px] bg-bg-soft ring-1 ring-line ${dragging ? "xr-ba-dragging" : ""}`}>
      <div ref={scroller} className="xr-ba-scroll max-h-[75vh] overflow-auto" {...handlers(false)}>
        <div className="grid min-h-[10rem]">
          <section aria-label={S.humanViewTitle} className="xr-ba-layer pt-10" style={{ clipPath: `inset(0 ${100 - value}% 0 0)` }}>{before}</section>
          <section aria-label={S.aiViewTitle} className="xr-ba-layer pt-10" style={{ clipPath: `inset(0 0 0 ${value}%)` }}>{after}</section>
        </div>
      </div>
      <span aria-hidden="true" className={`xr-ba-tag left-3 ${value < 18 ? "opacity-0" : ""}`}>{S.humanEyes}</span>
      <span aria-hidden="true" className={`xr-ba-tag right-3 ${value > 82 ? "opacity-0" : ""}`}>{S.aiEyes}</span>
      <div className="xr-ba-divider" style={px === null ? { left: `${value}%` } : { left: 0, transform: `translateX(${px}px)` }} {...handlers(true)}>
        <span className="xr-ba-line" aria-hidden="true" />
        <div role="slider" tabIndex={0} aria-label={S.sliderLabel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}
          aria-valuetext={S.sliderValue(Math.round(value))} aria-orientation="horizontal" onKeyDown={key} className="xr-ba-handle" style={{ translate: `${shift}px 0` }}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 6l-6 6 6 6M15 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </div>
      </div>
    </div>
  );
}
