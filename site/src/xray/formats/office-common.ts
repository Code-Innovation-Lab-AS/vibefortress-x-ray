/* What every Office file shares (Word, PowerPoint, Excel; research R8): outside addresses in any part's relationships,
   macros, and the document properties. One implementation, so the three formats report them the same way. */
import type JSZip from "jszip";
import type { FindingSet } from "../core/findings";
import type { Part } from "../core/types";
import { attr, hostOf, kids, local, parseXml, readRels } from "../checks/ooxml";

export const readPart = async (zip: JSZip, path: string) => (await zip.file(path)?.async("string")) ?? null;

/** Remote templates, remote images and other outside links in every part's relationships, and macro projects.
    `partId` is the part the findings are placed on. */
export async function officeActive(zip: JSZip, set: FindingSet, partId: string) {
  for (const rf of Object.keys(zip.files).filter((p) => p.endsWith(".rels"))) {
    for (const [, r] of readRels(await readPart(zip, rf))) {
      if (!r.external || r.type === "hyperlink") continue;
      const host = hostOf(r.target);
      const code = r.type === "attachedTemplate" ? "remote-template" : r.type === "image" ? "remote-image" : "external-link";
      set.add({ kind: code === "remote-image" ? "external-load" : "active-content", check: "active-content", place: { partId, path: rf }, reason: { code, measured: { host } }, text: r.target, words: 0 });
    }
  }
  for (const p of Object.keys(zip.files)) {
    if (/(^|\/)vbaProject\.bin$/i.test(p)) set.add({ kind: "active-content", check: "active-content", place: { partId, path: p }, reason: { code: "macros" }, text: p, words: 0 });
  }
}

const META_FREE_TEXT = new Set(["title", "subject", "description", "keywords", "category", "contentStatus", "Company", "Manager", "creator", "lastModifiedBy", "HyperlinkBase"]);

/** docProps core, app and custom properties: one finding per field, and the part "Document properties". Free-text fields
    count their words; dates, counts and application names count none. */
export async function officeMetadata(zip: JSZip, set: FindingSet, parts: Part[]) {
  const found: { field: string; value: string; path: string }[] = [];
  for (const path of ["docProps/core.xml", "docProps/app.xml"]) {
    const xml = await readPart(zip, path); if (!xml) continue;
    for (const el of kids(parseXml(xml).documentElement)) {
      const v = (el.textContent ?? "").trim();
      if (!v || kids(el).length) continue;
      found.push({ field: local(el), value: v, path });
    }
  }
  const custom = await readPart(zip, "docProps/custom.xml");
  if (custom) for (const p of kids(parseXml(custom).documentElement, "property")) {
    const v = (p.textContent ?? "").trim();
    if (v) found.push({ field: attr(p, "name") ?? "custom", value: v, path: "docProps/custom.xml" });
  }
  if (!found.length) return;
  let text = "";
  for (const m of found) {
    const line = `${m.field}: ${m.value}`;
    const start = text.length;
    text += line + "\n";
    set.add({ kind: "metadata", check: "metadata", place: { partId: "meta", path: m.path }, reason: { code: "metadata-field", measured: { field: m.field } }, text: m.value, words: META_FREE_TEXT.has(m.field) || m.path.endsWith("custom.xml") ? undefined : 0, span: { start: start + m.field.length + 2, end: start + line.length } });
  }
  parts.push({ id: "meta", label: "Document properties", visibleToPerson: false, text });
}

/** Resolve a relationship target against the part that holds the relationship. */
export function resolveTarget(fromPart: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const out = fromPart.split("/").slice(0, -1);
  for (const seg of target.split("/")) { if (seg === "..") out.pop(); else if (seg && seg !== ".") out.push(seg); }
  return out.join("/");
}
export const relsOf = (part: string) => { const i = part.lastIndexOf("/"); return `${part.slice(0, i + 1)}_rels/${part.slice(i + 1)}.rels`; };

/** Theme colours of a DrawingML theme part: name (dk1, lt1, accent1 ...) to RRGGBB. */
export function themeColours(xml: string | null): Record<string, string> {
  const out: Record<string, string> = { dk1: "000000", lt1: "FFFFFF", dk2: "44546A", lt2: "E7E6E6" };
  if (!xml) return out;
  const scheme = parseXml(xml).getElementsByTagNameNS("*", "clrScheme")[0];
  for (const c of kids(scheme)) {
    const v = kids(c)[0];
    const rgb = v && (local(v) === "srgbClr" ? attr(v, "val") : local(v) === "sysClr" ? attr(v, "lastClr") : null);
    if (rgb && /^[0-9A-Fa-f]{6}$/.test(rgb)) out[local(c)] = rgb.toUpperCase();
  }
  return out;
}

/** Excel's and DrawingML's tint and lumMod/lumOff, approximated on RGB: positive lightens towards white, negative darkens. */
export function tinted(rgb: string, tint: number): string {
  if (!tint) return rgb;
  const ch = [0, 2, 4].map((i) => parseInt(rgb.slice(i, i + 2), 16));
  const out = ch.map((c) => Math.round(tint > 0 ? c + (255 - c) * tint : c * (1 + tint)));
  return out.map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, "0")).join("").toUpperCase();
}
