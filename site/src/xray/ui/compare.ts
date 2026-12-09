/* The before/after view's rules, kept apart from React so they can be tested: where the divider may go, how keys move
   it, and when a comparison is worth showing at all. */
import type { Finding } from "../core/types";
import { groupOf } from "./format";

export const SPLIT_KEY = "vf-xray-split";
export const SPLIT_DEFAULT = 50;

/** The divider's position: the share of the frame, from the left, that shows what a person sees (0 to 100). */
export function clampSplit(v: number): number {
  if (!Number.isFinite(v)) return SPLIT_DEFAULT;
  return Math.min(100, Math.max(0, Math.round(v * 10) / 10));
}

/** The divider's position for a pointer at clientX over a frame that starts at left and is width wide. */
export function splitAt(clientX: number, left: number, width: number): number {
  return width > 0 ? clampSplit(((clientX - left) / width) * 100) : SPLIT_DEFAULT;
}

/** Keyboard on the divider: arrows move 5, Page Up and Down 20, Home and End go to an edge. Null for any other key. */
export function splitForKey(key: string, v: number): number | null {
  switch (key) {
    case "ArrowLeft": case "ArrowDown": return clampSplit(v - 5);
    case "ArrowRight": case "ArrowUp": return clampSplit(v + 5);
    case "PageDown": return clampSplit(v - 20);
    case "PageUp": return clampSplit(v + 20);
    case "Home": return 0;
    case "End": return 100;
    default: return null;
  }
}

/** Read the remembered position; storage may be blocked or hold anything. */
export function readSplit(raw: string | null): number {
  if (raw === null || raw.trim() === "") return SPLIT_DEFAULT;
  const v = Number(raw);
  return Number.isFinite(v) && v >= 0 && v <= 100 ? clampSplit(v) : SPLIT_DEFAULT;
}

/** Findings that change what the AI reads compared with what a person sees, so the two sides differ. Scripts, outside
    loads and metadata are listed, but they are not text on the page, so they alone do not make a comparison. */
export const differs = (f: Finding) => { const g = groupOf(f); return g !== "active" && g !== "metadata"; };

/** Show the before/after view only when the AI reads something a person does not see. */
export const showsComparison = (findings: Finding[]) => findings.some(differs);
