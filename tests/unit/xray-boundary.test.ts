/* 079 T004: the tool is one folder (FR-026, D-720). No file under site/src/xray/ imports from outside it except React
   and the libraries it lists, so scripts/export-xray.ts can publish the folder on its own. */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../site/src/xray");
const ALLOWED = ["react", "react-dom", "pdfjs-dist", "pdf-lib", "jszip", "@xmldom/xmldom", "docx-preview", "tesseract.js", "exifr", "onnxruntime-web", "@huggingface/tokenizers",
  "parse5", "micromark", "micromark-extension-gfm", "dompurify"];
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });

describe("X-ray folder boundary", () => {
  const files = walk(ROOT).filter((f) => /\.(ts|tsx|css)$/.test(f));
  it("has its licence and README", () => {
    expect(readFileSync(join(ROOT, "LICENSE"), "utf8")).toMatch(/Apache License\s+Version 2\.0/);
    expect(readFileSync(join(ROOT, "README.md"), "utf8")).toMatch(/never leave/i);
  });
  it("imports only from itself and its listed libraries", () => {
    expect(files.length).toBeGreaterThan(20);
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const specs = [
        ...src.matchAll(/^\s*(?:import|export)\b[^;"'`]*?\bfrom\s*["']([^"']+)["']/gm),
        ...src.matchAll(/^\s*import\s*["']([^"']+)["']/gm),
        ...src.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g),
        ...src.matchAll(/new URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url/g),
        ...src.matchAll(/@import\s+["']([^"']+)["']/g),
      ].map((m) => m[1]);
      for (const s of specs) {
        if (s.startsWith(".")) {
          const target = resolve(dirname(f), s);
          // The examples' bytes are inlined from their published copies, which the export carries too (T047).
          if (/\?inline$/.test(s) && relative(ROOT, target.replace(/\?inline$/, "")).startsWith("../../public/tools/x-ray/examples/")) continue;
          // The engine lock (versions, sizes, licences of the optional engines) is exported with the folder (phase 2).
          if (relative(ROOT, target) === "../../xray-engines.lock.json") continue;
          expect(relative(ROOT, target).startsWith(".."), `${relative(ROOT, f)} imports ${s}`).toBe(false);
        } else {
          const pkg = s.startsWith("@") ? s.split("/").slice(0, 2).join("/") : s.split("/")[0];
          expect(ALLOWED, `${relative(ROOT, f)} imports ${s}`).toContain(pkg);
        }
      }
    }
  });
});
