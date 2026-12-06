/* The clean copy of pasted text (FR-017, research R17): invisible characters go, except the ones emoji sequences and
   Arabic and Indic scripts need (checkUnicode does not report those, so stripInvisible keeps them). Look-alike letters
   from another alphabet are replaced only when the visitor ticks that option. */
import { stripInvisible } from "../checks/unicode";
import type { Removed } from "./ooxml-clean";

export function cleanText(text: string, replaceLookalikes = false): { text: string; removed: Removed[] } {
  const a = stripInvisible(text, false);
  const removed: Removed[] = [];
  if (a.removed) removed.push({ kind: "invisible-chars", count: a.removed });
  if (!replaceLookalikes) return { text: a.text, removed };
  const b = stripInvisible(a.text, true);
  if (b.removed) removed.push({ kind: "lookalike", count: b.removed });
  return { text: b.text, removed };
}
