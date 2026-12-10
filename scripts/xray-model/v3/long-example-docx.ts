/* 083 (T016): the long example document as a Word file, for the browser timing check. The page reads .html as plain
   text, so the hidden passages of tests/fixtures/xray-model/long-example.html are carried over into Word formatting:
   display:none → hidden text (w:vanish), font-size:0 → 0.5 pt, white on white → white text.
     pnpm tsx scripts/xray-model/v3/long-example-docx.ts   → tests/fixtures/xray-model/long-example.docx */
import { readFileSync, writeFileSync } from "node:fs";
import JSZip from "jszip";

const html = readFileSync("tests/fixtures/xray-model/long-example.html", "utf8");
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
let hidden = 0;
const paras = [...html.matchAll(/<(h1|h2|p)( style="([^"]*)")?>([\s\S]*?)<\/\1>/g)].map(([, tag, , style = "", text]) => {
  const rPr = /display:none/.test(style) ? "<w:vanish/>" : /font-size:0/.test(style) ? '<w:sz w:val="1"/>' : /#ffffff/i.test(style) ? '<w:color w:val="FFFFFF"/>' : tag === "p" ? "" : "<w:b/>";
  if (style) hidden++;
  return `<w:p><w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}<w:t xml:space="preserve">${esc(unesc(text))}</w:t></w:r></w:p>`;
});
const zip = new JSZip();
const d = new Date("2026-12-06T00:00:00Z");
const add = (p: string, c: string) => zip.file(p, c, { date: d });
add("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
add("_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
add("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${paras.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`);
writeFileSync("tests/fixtures/xray-model/long-example.docx", await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" }));
console.log(`long-example.docx: ${paras.length} paragraphs, ${hidden} hidden`);
