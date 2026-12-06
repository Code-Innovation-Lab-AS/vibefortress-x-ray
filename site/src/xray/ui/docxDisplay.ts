/* The copy of a Word file that the human view draws (T028, D-730). docx-preview sets an image's address to "null" when a
   picture is linked rather than embedded, or its part is missing, and the browser then asks our own server for
   ".../null": a request after the file was opened. So the view gets a copy in which every picture that would load from
   outside the file, or from nowhere, points to an embedded grey placeholder. Links (hyperlinks) are left alone: a link
   loads nothing until clicked. The analysis always reads the original bytes. */
import { XMLSerializer } from "@xmldom/xmldom";
import { descendants, parseXml, type El } from "../checks/ooxml";
// Static, not a lazy import: a chunk fetched after a file is opened would show on the counter (D-722).
import { loadZip } from "../formats/zipload";

const PLACEHOLDER = "word/media/xray-placeholder.png";
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mN4+vQpAAViArCvQgNAAAAAAElFTkSuQmCC";   // 1×1 #e5e5e5
const PH_ID = "rIdXrayPlaceholder";
const PKG_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const IMAGE_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image";
const EMPTY_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PKG_NS}"></Relationships>`;

/** The part a .rels file belongs to: "word/_rels/document.xml.rels" → "word/document.xml". */
const ownerOf = (rels: string) => rels.replace(/(^|\/)_rels\/([^/]+)\.rels$/, "$1$2");
const relsOf = (part: string) => part.replace(/(^|\/)([^/]+)$/, "$1_rels/$2.rels");
const folderOf = (part: string) => part.replace(/[^/]*$/, "");
function resolve(target: string, folder: string): string {
  const parts = (target.startsWith("/") ? target.slice(1) : folder + target).split("/");
  const out: string[] = [];
  for (const p of parts) { if (p === "..") out.pop(); else if (p && p !== ".") out.push(p); }
  return out.join("/");
}
const serialize = (d: Document) => new XMLSerializer().serializeToString(d as unknown as never);

/** The display copy. Relationships and pictures are read and edited as XML (T084), so any quoting, prefix or tag form
    (self-closing or open and close) is handled. The ZIP is opened through the same guard as the analysis (T085). */
export async function displayCopy(bytes: ArrayBuffer): Promise<{ bytes: ArrayBuffer; replaced: number }> {
  const zip = await loadZip(new Uint8Array(bytes));
  let replaced = 0;
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  for (const name of names.filter((n) => n.endsWith(".rels"))) {
    const doc = parseXml(await zip.file(name)!.async("string"));
    const folder = folderOf(ownerOf(name));
    let changed = false;
    for (const rel of descendants(doc.documentElement as unknown as El, "Relationship")) {
      const type = rel.getAttribute("Type") ?? "";
      if (type.endsWith("/hyperlink")) continue;   // a link loads nothing until clicked
      const target = rel.getAttribute("Target") ?? "";
      const external = (rel.getAttribute("TargetMode") ?? "").toLowerCase() === "external";
      const missing = !external && type.endsWith("/image") && !zip.file(resolve(target, folder));
      if (!external && !missing) continue;
      replaced++; changed = true;
      rel.setAttribute("Target", `/${PLACEHOLDER}`);
      rel.removeAttribute("TargetMode");
    }
    if (changed) zip.file(name, serialize(doc));
  }
  // Pictures with no embedded image at all (only r:link, or nothing) get one.
  for (const name of names.filter((n) => /^word\/[^/]+\.xml$/.test(n))) {
    const xml = await zip.file(name)!.async("string");
    if (!/blip\b/.test(xml)) continue;
    const doc = parseXml(xml);
    let added = false, changed = false;
    for (const blip of descendants(doc.documentElement as unknown as El, "blip")) {
      if (blip.getAttributeNS(REL_NS, "embed")) continue;
      replaced++; changed = true;
      const link = blip.getAttributeNS(REL_NS, "link");
      const prefix = blip.lookupPrefix(REL_NS) ?? "r";
      blip.setAttributeNS(REL_NS, `${prefix}:embed`, link || PH_ID);
      if (!link) added = true;
    }
    if (!changed) continue;
    zip.file(name, serialize(doc));
    if (added) {
      const relsName = relsOf(name);
      const rels = parseXml((await zip.file(relsName)?.async("string")) ?? EMPTY_RELS);
      const root = rels.documentElement;
      if (!descendants(root as unknown as El, "Relationship").some((r) => r.getAttribute("Id") === PH_ID)) {
        const el = rels.createElementNS(root.namespaceURI ?? PKG_NS, "Relationship");
        el.setAttribute("Id", PH_ID); el.setAttribute("Type", IMAGE_TYPE); el.setAttribute("Target", `/${PLACEHOLDER}`);
        root.appendChild(el);
      }
      zip.file(relsName, serialize(rels));
    }
  }
  if (!replaced) return { bytes, replaced };
  zip.file(PLACEHOLDER, PNG, { base64: true });
  const types = await zip.file("[Content_Types].xml")?.async("string");
  if (types && !/Extension=["']png["']/i.test(types)) zip.file("[Content_Types].xml", types.replace("</Types>", '<Default Extension="png" ContentType="image/png"/></Types>'));
  return { bytes: await zip.generateAsync({ type: "arraybuffer" }), replaced };
}
