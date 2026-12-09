/* Engine files of Vibefortress X-ray (079, T005, T051, T062, constitution IX). Copies every file the tool's workers load
   into site/public/tools/x-ray/engines/<engine>/<version>/ and checks each one against site/xray-engines.lock.json.
   A file whose SHA-256 or size differs from the lock stops the build.
     - pdfjs: pdf.js's WebAssembly decoders (with their licences), standard fonts, character maps and ICC profile, from the
       pinned npm package. QuickJS (PDF scripting) and the no-WASM fallbacks are never copied.
     - ocr (release phase 2, optional): the tesseract.js-core LSTM builds with and without SIMD and the English LSTM
       model (`4.0.0_best_int`, gzipped) from their pinned npm packages.
     - model (release phase 2, optional, only with XRAY_MODEL=on, D-750): the instruction classifier from a pinned Hugging Face revision (downloaded once
       into .cache/xray-engines/, refused unless its SHA-256 matches the lock) and the onnxruntime-web WASM files.
     pnpm tsx scripts/xray-engines.ts            copy and verify (build:site and dev:site run this)
     pnpm tsx scripts/xray-engines.ts --update   rewrite the lock after a deliberate version change */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const nm = (p: string) => join(root, "node_modules", p);
const LOCK = join(root, "site/xray-engines.lock.json");
const OUT = join(root, "site/public/tools/x-ray/engines");
const CACHE = join(root, ".cache/xray-engines");

export interface LockedFile { path: string; bytes: number; sha256: string; from?: string }
export interface LockSection { version: string; files: LockedFile[]; source?: string; licence?: string }
export interface LockFile { pdfjs: LockSection; ocr?: LockSection; model?: LockSection }

const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
const pkgVersion = (p: string) => JSON.parse(readFileSync(nm(`${p}/package.json`), "utf8")).version as string;
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
}

/** One engine: where each shipped file comes from (an absolute path on this machine) and the path it is served at. */
interface Plan { name: keyof LockFile; version: string; source?: string; licence?: string; files: { path: string; abs: string; from?: string }[] }

function pdfjsPlan(): Plan {
  const pkgDir = nm("pdfjs-dist");
  const wasm = ["openjpeg.wasm", "jbig2.wasm", "qcms_bg.wasm"].map((f) => `wasm/${f}`);
  const licences = readdirSync(join(pkgDir, "wasm")).filter((f) => f.startsWith("LICENSE_") && !/QUICKJS/.test(f)).map((f) => `wasm/${f}`);
  const rel = (d: string) => walk(join(pkgDir, d)).map((p) => relative(pkgDir, p));
  const paths = [...wasm, ...licences, ...rel("standard_fonts"), ...rel("cmaps"), ...rel("iccs"), "LICENSE"].sort();
  return { name: "pdfjs", version: pkgVersion("pdfjs-dist"), files: paths.map((path) => ({ path, abs: join(pkgDir, path) })) };
}

/** Text recognition (T051, D-744): only the LSTM builds, with and without SIMD; the worker picks one. */
function ocrPlan(): Plan | null {
  if (!existsSync(nm("tesseract.js-core/package.json"))) return null;
  const core = (f: string) => ({ path: f, abs: nm(`tesseract.js-core/${f}`), from: `npm:tesseract.js-core/${f}` });
  return {
    name: "ocr", version: pkgVersion("tesseract.js-core"), licence: "Apache-2.0",
    files: [
      core("tesseract-core-simd-lstm.js"), core("tesseract-core-simd-lstm.wasm"), core("tesseract-core-lstm.js"), core("tesseract-core-lstm.wasm"),
      { path: "LICENSE.txt", abs: nm("tesseract.js-core/LICENSE"), from: "npm:tesseract.js-core/LICENSE" },
      { path: "eng.traineddata.gz", abs: nm("@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"), from: "npm:@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz" },
    ],
  };
}

/** The optional instruction classifier (T062, D-714): the model and its tokenizer from a pinned Hugging Face revision,
    and the onnxruntime-web WASM build. Only planned once onnxruntime-web is installed. */
export const MODEL_REPO = "marklkelly/bert-tiny-injection-detector";
function modelPlan(lock: LockFile | null): Plan | null {
  if (!existsSync(nm("onnxruntime-web/package.json"))) return null;
  const revision = lock?.model?.source?.split("@")[1] ?? process.env.XRAY_MODEL_REVISION;
  if (!revision) throw new Error("the classifier's Hugging Face revision is not pinned: set XRAY_MODEL_REVISION and run with --update");
  const hf = (f: string, as = f.split("/").pop()!) => ({ path: as, abs: join(CACHE, "model", revision, as), from: `https://huggingface.co/${MODEL_REPO}/resolve/${revision}/${f}` });
  const ortVersion = pkgVersion("onnxruntime-web");
  const ort = (f: string) => ({ path: f, abs: nm(`onnxruntime-web/dist/${f}`), from: `npm:onnxruntime-web/dist/${f}` });
  return {
    name: "model", version: revision.slice(0, 12), source: `${MODEL_REPO}@${revision}`, licence: "Apache-2.0",
    files: [
      hf("onnx/opset11/model.int8.onnx", "model.int8.onnx"), hf("tokenizer.json"), hf("tokenizer_config.json"),
      hf("README.md", "MODEL_CARD.md"), hf("LICENSE", "MODEL_LICENSE.txt"), hf("NOTICE", "MODEL_NOTICE.txt"),
      ort("ort-wasm-simd-threaded.mjs"), ort("ort-wasm-simd-threaded.wasm"),
      // The npm package carries no licence file (its header says MIT, Microsoft): the MIT text is kept in this repository.
      { path: "LICENSE-onnxruntime.txt", abs: join(root, "scripts/xray-engine-licences/onnxruntime-LICENSE.txt"), from: `npm:onnxruntime-web@${ortVersion} (MIT, header of dist/ort.wasm.min.mjs)` },
    ],
  };
}

/** Download a pinned remote file once into the cache; the lock's SHA-256 decides whether it is accepted. */
async function fetchOnce(url: string, to: string, want?: LockedFile) {
  if (existsSync(to) && (!want || sha(to) === want.sha256)) return;
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`could not download ${url}: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = createHash("sha256").update(buf).digest("hex");
  if (want && got !== want.sha256) throw new Error(`downloaded ${url} differs from the lock (${got} != ${want.sha256})`);
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, buf);
}

function verify(plan: Plan, locked: LockSection | undefined, files: LockedFile[]) {
  if (!locked) throw new Error(`${plan.name} is not in site/xray-engines.lock.json: run with --update once and commit it`);
  if (locked.version !== plan.version) throw new Error(`${plan.name} is ${plan.version} but the lock pins ${locked.version}: check the new files, then run with --update`);
  const pinned = new Map(locked.files.map((f) => [f.path, f]));
  for (const f of files) {
    const p = pinned.get(f.path);
    if (!p) throw new Error(`${plan.name} engine file not in the lock: ${f.path}`);
    if (p.sha256 !== f.sha256 || p.bytes !== f.bytes) throw new Error(`${plan.name} engine file differs from the lock: ${f.path}`);
  }
  for (const p of pinned.keys()) if (!files.some((f) => f.path === p)) throw new Error(`${plan.name} engine file in the lock is missing: ${p}`);
}

export async function run(update: boolean): Promise<{ engine: string; version: string; files: number; bytes: number }[]> {
  const lock: LockFile | null = existsSync(LOCK) ? JSON.parse(readFileSync(LOCK, "utf8")) : null;
  if (!update && !lock) throw new Error("site/xray-engines.lock.json is missing: run with --update once and commit it");
  // The instruction model is copied only for a build that offers it (XRAY_MODEL=on, D-750); its lock entry is kept either way.
  const withModel = process.env.XRAY_MODEL === "on";
  const plans = [pdfjsPlan(), ocrPlan(), withModel ? modelPlan(lock) : null].filter((p): p is Plan => !!p);
  const next: LockFile = { pdfjs: lock?.pdfjs ?? { version: "", files: [] }, ...(!withModel && lock?.model ? { model: lock.model } : {}) };
  if (!withModel) rmSync(join(OUT, "model"), { recursive: true, force: true });
  const out: { engine: string; version: string; files: number; bytes: number }[] = [];
  for (const plan of plans) {
    const locked = lock?.[plan.name];
    for (const f of plan.files) if (f.from?.startsWith("https://")) await fetchOnce(f.from, f.abs, update ? undefined : locked?.files.find((x) => x.path === f.path));
    const files: LockedFile[] = plan.files.map((f) => ({ path: f.path, bytes: statSync(f.abs).size, sha256: sha(f.abs), ...(f.from ? { from: f.from } : {}) }));
    if (!update) verify(plan, locked, files);
    const dest = join(OUT, plan.name, plan.version);
    rmSync(join(OUT, plan.name), { recursive: true, force: true });
    for (const [i, f] of files.entries()) {
      // Licence files have no extension; the site serves extension-less paths as pages, so they ship as .txt.
      const to = join(dest, extname(f.path) ? f.path : f.path + ".txt");
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(plan.files[i].abs, to);
      if (sha(to) !== f.sha256) throw new Error(`copy of ${f.path} does not match`);
    }
    next[plan.name] = { version: plan.version, ...(plan.source ? { source: plan.source } : {}), ...(plan.licence ? { licence: plan.licence } : {}), files };
    out.push({ engine: plan.name, version: plan.version, files: files.length, bytes: files.reduce((n, f) => n + f.bytes, 0) });
  }
  if (update) writeFileSync(LOCK, JSON.stringify(next, null, 2) + "\n");
  return out;
}

if (process.argv[1]?.endsWith("xray-engines.ts")) {
  for (const r of await run(process.argv.includes("--update"))) {
    console.log(`x-ray engines: ${r.engine} ${r.version}, ${r.files} files, ${(r.bytes / 1024 / 1024).toFixed(2)} MB, verified against site/xray-engines.lock.json`);
  }
}
