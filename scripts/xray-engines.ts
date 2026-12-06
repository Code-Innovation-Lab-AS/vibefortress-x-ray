/* Engine files of Vibefortress X-ray (079, T005, constitution IX). Copies pdf.js's WebAssembly decoders (with their
   licences), standard fonts, character maps and ICC profile from the pinned npm package into
   site/public/tools/x-ray/engines/pdfjs/<version>/, and checks every file against site/xray-engines.lock.json.
   A file whose SHA-256 differs from the lock stops the build. QuickJS (PDF scripting) and the no-WASM fallbacks are never copied.
     pnpm tsx scripts/xray-engines.ts            copy and verify (build:site and dev:site run this)
     pnpm tsx scripts/xray-engines.ts --update   rewrite the lock after a deliberate version change */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkgDir = join(root, "node_modules/pdfjs-dist");
const LOCK = join(root, "site/xray-engines.lock.json");
const OUT = join(root, "site/public/tools/x-ray/engines");

interface LockFile { pdfjs: { version: string; files: { path: string; bytes: number; sha256: string }[] } }

const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
}

/** The files X-ray ships from pdfjs-dist, relative to the package. */
function wanted(): string[] {
  const wasm = ["openjpeg.wasm", "jbig2.wasm", "qcms_bg.wasm"].map((f) => `wasm/${f}`);
  const licences = readdirSync(join(pkgDir, "wasm")).filter((f) => f.startsWith("LICENSE_") && !/QUICKJS/.test(f)).map((f) => `wasm/${f}`);
  const rel = (d: string) => walk(join(pkgDir, d)).map((p) => relative(pkgDir, p));
  return [...wasm, ...licences, ...rel("standard_fonts"), ...rel("cmaps"), ...rel("iccs"), "LICENSE"].sort();
}

export function run(update: boolean): { version: string; files: number; bytes: number } {
  const version = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")).version as string;
  const lock: LockFile | null = existsSync(LOCK) ? JSON.parse(readFileSync(LOCK, "utf8")) : null;
  const files = wanted().map((path) => ({ path, bytes: statSync(join(pkgDir, path)).size, sha256: sha(join(pkgDir, path)) }));
  if (!update) {
    if (!lock) throw new Error("site/xray-engines.lock.json is missing: run with --update once and commit it");
    if (lock.pdfjs.version !== version) throw new Error(`pdfjs-dist is ${version} but the lock pins ${lock.pdfjs.version}: check the new files, then run with --update`);
    const pinned = new Map(lock.pdfjs.files.map((f) => [f.path, f]));
    for (const f of files) {
      const p = pinned.get(f.path);
      if (!p) throw new Error(`engine file not in the lock: ${f.path}`);
      if (p.sha256 !== f.sha256 || p.bytes !== f.bytes) throw new Error(`engine file differs from the lock: ${f.path}`);
    }
    for (const p of pinned.keys()) if (!files.some((f) => f.path === p)) throw new Error(`engine file in the lock is missing: ${p}`);
  }
  const dest = join(OUT, "pdfjs", version);
  rmSync(join(OUT, "pdfjs"), { recursive: true, force: true });
  for (const f of files) {
    // Licence files have no extension; the site serves extension-less paths as pages, so they ship as .txt.
    const to = join(dest, extname(f.path) ? f.path : f.path + ".txt");
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(join(pkgDir, f.path), to);
    if (sha(to) !== f.sha256) throw new Error(`copy of ${f.path} does not match`);
  }
  if (update) writeFileSync(LOCK, JSON.stringify({ pdfjs: { version, files } }, null, 2) + "\n");
  return { version, files: files.length, bytes: files.reduce((n, f) => n + f.bytes, 0) };
}

if (process.argv[1]?.endsWith("xray-engines.ts")) {
  const r = run(process.argv.includes("--update"));
  console.log(`x-ray engines: pdf.js ${r.version}, ${r.files} files, ${(r.bytes / 1024 / 1024).toFixed(2)} MB, verified against site/xray-engines.lock.json`);
}
