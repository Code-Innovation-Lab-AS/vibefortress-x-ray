/* Node runner for X-ray's checks (079): the same modules the worker uses, without the browser's pixel pass.
   PDFs go through pdf.js's legacy build, which runs in Node. */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { FindingSet } from "../../site/src/xray/core/findings";
import type { Finding } from "../../site/src/xray/core/types";
import { analyseDocx } from "../../site/src/xray/formats/docx";
import { extractPage, extractStructure, pageFindings, structureFindings } from "../../site/src/xray/formats/pdf";
import { analyseText } from "../../site/src/xray/formats/text";

const here = dirname(fileURLToPath(import.meta.url));
export const FIXTURES = resolve(here, "../fixtures/xray");
const FONTS = resolve(here, "../../node_modules/pdfjs-dist/standard_fonts") + "/";

export interface Planted { kind: string; code: string; text: string; instruction?: boolean; pixel?: boolean }
export interface FixtureEntry { file: string; format: "pdf" | "docx" | "text"; control?: boolean; pixel?: boolean; items: Planted[]; note?: string; refused?: string }
export const manifest = (): { version: number; fixtures: FixtureEntry[] } => JSON.parse(readFileSync(join(FIXTURES, "fixtures.json"), "utf8"));
export const bytesOf = (file: string) => new Uint8Array(readFileSync(join(FIXTURES, file)));

export async function openPdfNode(b: Uint8Array) {
  return pdfjs.getDocument({ data: b, isEvalSupported: false, enableScripting: false, standardFontDataUrl: FONTS, verbosity: 0 } as never).promise;
}

/** Every finding the non-pixel checks give for one fixture file. */
export const analyseFile = (file: string): Promise<Finding[]> => analyseBytes(file, bytesOf(file));

/** The same, for bytes made in a test (a clean copy). */
export async function analyseBytes(file: string, b: Uint8Array): Promise<Finding[]> {
  if (file.endsWith(".txt")) return analyseText(file, new TextDecoder().decode(b), b.length, "").findings;
  if (file.endsWith(".docx") || file.endsWith(".docm")) return (await analyseDocx(b, file, "")).analysis.findings;
  const pdf = await openPdfNode(b);
  try {
    const set = new FindingSet();
    const pages: number[] = [];
    for (let p = 1; p <= pdf.numPages; p++) { pages.push(p); pageFindings(set, await extractPage(await pdf.getPage(p), pdfjs.OPS as never), null); }
    structureFindings(set, await extractStructure(pdf, pages));
    return set.findings;
  } finally { await pdf.loadingTask.destroy(); }
}

/** A planted item is found when a finding of its kind and reason holds its text (or its decoded message does). */
const norm = (s: string) => s.replace(/\s+/g, " ").trim();
export function matches(f: Finding, p: Planted): boolean {
  if (f.kind !== p.kind || f.reason.code !== p.code) return false;
  const hay = norm(`${f.decoded ?? ""} ${f.text}`), want = norm(p.text), got = norm(f.decoded ?? f.text);
  return hay.includes(want) || (got.length > 8 && want.includes(got));
}
