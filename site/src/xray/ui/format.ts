/* Words for findings, places and checks, all from strings.ts. */
import { ruleLabel } from "../checks/instructions";
import { S } from "../core/strings";
import type { Analysis, Finding } from "../core/types";

export const reasonText = (f: Finding) => (S.reason[f.reason.code] ?? (() => f.reason.code))(f.reason.measured ?? {});
export const kindText = (f: Finding) => S.kind[f.kind] ?? f.kind;
export function placeText(f: Finding, a: Analysis): string {
  const part = a.document.parts.find((p) => p.id === f.place.partId);
  const bits: string[] = [];
  if (f.place.page) bits.push(S.partLabelPage(f.place.page));
  else if (part) bits.push(part.label);
  if (f.place.line) bits.push(`line ${f.place.line}`);
  if (f.place.path && !f.place.page) bits.push(f.place.path);
  return bits.join(", ");
}
export const rulesText = (f: Finding) => f.instruction.rules.map(ruleLabel).join("; ");

export type Group = "instruction" | "hidden" | "hard" | "also" | "active" | "metadata";
export const GROUPS: { id: Group; title: string }[] = [
  { id: "instruction", title: S.groupInstruction }, { id: "hidden", title: S.groupHidden }, { id: "hard", title: S.groupHard },
  { id: "also", title: S.groupAlso }, { id: "active", title: S.groupActive }, { id: "metadata", title: S.groupMetadata },
];
export function groupOf(f: Finding): Group {
  if (f.instruction.likely) return "instruction";
  if (f.kind === "active-content" || f.kind === "external-load") return "active";
  if (f.kind === "metadata") return "metadata";
  if (f.kind === "hard-to-see") return "hard";
  if (f.countsInHeadline) return "hidden";
  return "also";
}
/** The pattern and short label of a highlight: never colour alone (FR-006, D-719). */
export function markStyle(f: Finding): { cls: string; label: string } {
  const g = groupOf(f);
  if (g === "instruction") return { cls: "xr-mark xr-mark-instruction", label: S.groupInstruction };
  if (g === "hidden") return { cls: "xr-mark xr-mark-hidden", label: kindText(f) };
  if (g === "hard") return { cls: "xr-mark xr-mark-hard", label: S.groupHard };
  return { cls: "xr-mark xr-mark-also", label: kindText(f) };
}
