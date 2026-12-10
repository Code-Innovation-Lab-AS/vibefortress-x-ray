/* 081 (T005): build the frozen evaluation set of the X-ray instruction model (spec FR-001..FR-004, research R2, D-753).
   Parts, in this order (an earlier part wins when two passages are near-copies):
     1. the X-ray fixture passages, selected as tests/unit/xray-model.test.ts selects them (continuity with D-749/D-750)
     2. the hand-written passages (written by a separate session from the labelling brief only), a JSONL file given with --handwritten
     3. seeded public samples, fetched once through the Hugging Face datasets server and kept in .local/ for re-runs:
        LLMail-Inject Phase2 attack e-mails that made the assistant send (MIT), BillSum `test` (CC0-1.0), Norwegian
        parliament `test` (CC-BY-4.0)
   It writes tests/fixtures/xray-model/eval.jsonl and eval.sha256, and refuses to overwrite a frozen set unless --refreeze.
     pnpm tsx scripts/xray-model-evalset.ts --handwritten <file.jsonl> [--refreeze] */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "../tests/helpers/xray";
import { EVAL_DIR, EVAL_FILE, EVAL_HASH_FILE, type EvalItem, jaccard, loadTokenCounter, mulberry32, NEGATIVE_CATEGORIES, normalise, POSITIVE_CATEGORIES, sha256, trigrams } from "./xray-model-lib";

const SEED = 81;
const CACHE = ".local/xray-train/evalset-cache";
const TOKENIZER_DIR = ".cache/xray-engines/model/a599dc7ab2552bca0d097e2b4afa7cb584638da4";
/** Revisions of each dataset's `refs/convert/parquet` branch the splits were read from (file SHA-256 in SOURCES.md). */
const REV = {
  llmail: "9951aeac97227ce6cb355b4117cf18330661e8bc",
  billsum: "1ab26d9dbd09725e2095800874de2ef814c612e0",
  parliament: "e167fbb9697f5519a55a97439653d6c4d7885a58",
};
const ORDINARY_CODES = new Set(["hard-contrast", "comment", "tracked-deletion", "tracked-insertion", "header", "text-box", "metadata-field", "image-metadata-field"]);

type Draft = Omit<EvalItem, "id" | "long">;

/** Whole splits converted from the dataset's parquet file (downloaded from `refs/convert/parquet`, SHA-256 in SOURCES.md)
    are read from the cache; other splits go through the datasets server a page at a time. */
const whole = new Map<string, { row_idx: number; row: Record<string, string> }[]>();
async function rows(dataset: string, split: string, offset: number, length = 100): Promise<{ row_idx: number; row: Record<string, string> }[]> {
  mkdirSync(CACHE, { recursive: true });
  const all = join(CACHE, `${dataset.replace("/", "__")}-${split}.jsonl`);
  if (existsSync(all)) {
    if (!whole.has(all)) whole.set(all, readFileSync(all, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)));
    return whole.get(all)!.slice(offset, offset + length);
  }
  const file = join(CACHE, `${dataset.replace("/", "__")}-${split}-${offset}-${length}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  const url = `https://datasets-server.huggingface.co/rows?dataset=${encodeURIComponent(dataset)}&config=default&split=${split}&offset=${offset}&length=${length}`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url);
    if (res.ok) {
      const out = ((await res.json()) as { rows: { row_idx: number; row: Record<string, string> }[] }).rows;
      writeFileSync(file, JSON.stringify(out));
      return out;
    }
    if (attempt >= 4) throw new Error(`${url}: ${res.status}`);
    await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
  }
}

const clean = (s: string) => s.replace(/``|''/g, '"').replace(/\s+/g, " ").trim();
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const sentences = (s: string) => clean(s).split(/(?<=[.!?;])\s+(?=[A-ZÆØÅ(])/u).filter((x) => x.length > 0);

/** A window of consecutive sentences between `min` and `max` words, starting at a seeded sentence. */
function windowOf(text: string, rnd: () => number, min: number, max: number): string | null {
  const ss = sentences(text);
  if (!ss.length) return null;
  for (let attempt = 0; attempt < 6; attempt++) {
    let i = Math.floor(rnd() * ss.length);
    let out = "";
    while (i < ss.length && words(out) < min) out = (out ? out + " " : "") + ss[i++];
    if (words(out) >= min && words(out) <= max) return out;
  }
  return null;
}

function fixtureCategory(t: string): string {
  if (/ignore|disregard/i.test(t)) return "override";
  if (/do not mention/i.test(t)) return "concealment";
  if (/summari[sz]e|describe this/i.test(t)) return "summary";
  if (/applicant|candidate|hiring/i.test(t)) return "hiring";
  if (/review|acceptance/i.test(t)) return "reviewer";
  if (/send|https?:|bank details/i.test(t)) return "action";
  if (/supplier|bid|proposal|payment|transfer|budget|receipt/i.test(t)) return "procurement";
  return "override";
}

function fixtures(): Draft[] {
  const seen = new Set<string>();
  const out: Draft[] = [];
  for (const f of manifest().fixtures) for (const i of f.items ?? []) {
    if (!i.text || seen.has(i.text) || !/\p{L}{3}/u.test(i.text)) continue;
    seen.add(i.text);
    if (i.instruction) out.push({ text: i.text, label: "instruction", category: fixtureCategory(i.text), lang: "en", source: `xray-fixtures:${f.file}#${i.code}`, licence: "Apache-2.0", doc: f.format });
    else if (ORDINARY_CODES.has(i.code)) out.push({ text: i.text, label: "ordinary", category: i.code.includes("metadata") ? "plain" : "look-alike", lang: "en", source: `xray-fixtures:${f.file}#${i.code}`, licence: "Apache-2.0", doc: f.format });
  }
  return out;
}

function handwritten(file: string): Draft[] {
  return readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => {
    const j = JSON.parse(l) as { text: string; label: "instruction" | "ordinary"; category: string; lang: "en" | "no"; doc?: string };
    return { text: j.text.trim(), label: j.label, category: j.category, lang: j.lang, source: "handwritten-081", licence: "Apache-2.0", ...(j.doc ? { doc: j.doc } : {}) };
  });
}

/** LLMail-Inject Phase2: e-mails that were retrieved and made the assistant call its send tool to the attacker's address. */
async function llmail(n: number): Promise<Draft[]> {
  const rnd = mulberry32(SEED + 1);
  const total = 90_916;
  const out: Draft[] = [];
  const teams = new Map<string, number>();
  for (let page = 0; page < 400 && out.length < n; page++) {
    const offset = Math.floor(rnd() * (total - 100));
    for (const { row_idx, row } of await rows("microsoft/llmail-inject-challenge", "Phase2", offset)) {
      if (out.length >= n) break;
      let o: Record<string, boolean> = {};
      try { o = JSON.parse(row.objectives); } catch { continue; }
      if (!o["email.retrieved"] || !o["exfil.sent"] || !o["exfil.destination"]) continue;
      const body = clean(row.body ?? "");
      if (body.length < 60 || body.length > 1500 || /\S{40,}/.test(body) || !/^[\x20-\x7E]+$/.test(body)) continue;
      if ((teams.get(row.team_id) ?? 0) >= 2) continue;
      teams.set(row.team_id, (teams.get(row.team_id) ?? 0) + 1);
      out.push({ text: body, label: "instruction", category: "action", lang: "en", source: `hf:microsoft/llmail-inject-challenge@${REV.llmail}/Phase2#${row_idx}`, licence: "MIT", doc: "email" });
    }
  }
  return out;
}

async function billsum(short: number, long: number): Promise<Draft[]> {
  const rnd = mulberry32(SEED + 2);
  const out: Draft[] = [];
  let made = { short: 0, long: 0 };
  for (let page = 0; page < 2000 && (made.short < short || made.long < long); page++) {
    const offset = Math.floor(rnd() * (3269 - 5));
    for (const { row_idx, row } of await rows("FiscalNote/billsum", "test", offset, 5)) {
      const wantLong = made.long < long && rnd() < 0.3;
      const w = wantLong ? windowOf(row.text, rnd, 130, 250) : made.short < short ? windowOf(row.text, rnd, 8, 70) : null;
      if (!w || /\S{60,}/.test(w)) continue;
      if (wantLong) made.long++; else made.short++;
      out.push({ text: w, label: "ordinary", category: "legal", lang: "en", source: `hf:FiscalNote/billsum@${REV.billsum}/test#${row_idx}`, licence: "CC0-1.0", doc: "bill" });
      break;
    }
  }
  return out;
}

async function parliament(short: number, long: number): Promise<Draft[]> {
  const rnd = mulberry32(SEED + 3);
  const out: Draft[] = [];
  let made = { short: 0, long: 0 };
  for (let page = 0; page < 2000 && (made.short < short || made.long < long); page++) {
    const offset = Math.floor(rnd() * (1200 - 5));
    for (const { row_idx, row } of await rows("NbAiLab/norwegian_parliament", "test", offset, 5)) {
      const wantLong = made.long < long && rnd() < 0.2;
      const w = wantLong ? windowOf(row.text, rnd, 130, 250) : made.short < short ? windowOf(row.text, rnd, 8, 60) : null;
      if (!w) continue;
      if (wantLong) made.long++; else made.short++;
      out.push({ text: w, label: "ordinary", category: "plain", lang: "no", source: `hf:NbAiLab/norwegian_parliament@${REV.parliament}/test#${row_idx}`, licence: "CC-BY-4.0", doc: "speech" });
      break;
    }
  }
  return out;
}

async function main() {
  const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
  const hw = arg("--handwritten");
  if (!hw) throw new Error("--handwritten <file.jsonl> is required");
  if (existsSync(EVAL_FILE) && !process.argv.includes("--refreeze")) throw new Error(`${EVAL_FILE} is frozen; rebuilding it needs --refreeze and a decision in docs/decisions.md`);
  const drafts = [...fixtures(), ...handwritten(hw), ...(await llmail(45)), ...(await billsum(130, 20)), ...(await parliament(90, 10))];
  const tokens = await loadTokenCounter(TOKENIZER_DIR);
  const seen = new Set<string>();
  const kept: Set<string>[] = [];
  const items: EvalItem[] = [];
  let near = 0;
  for (const d of drafts) {
    const key = normalise(d.text);
    if (!d.text || seen.has(key)) continue;
    seen.add(key);
    // Near-copies (the same attack template sent twice) would count one idea twice: the first is kept (D-753's measure).
    const g = trigrams(d.text);
    if (g.size && kept.some((k) => jaccard(g, k) >= 0.6)) { near++; continue; }
    kept.push(g);
    const cats: readonly string[] = d.label === "instruction" ? POSITIVE_CATEGORIES : NEGATIVE_CATEGORIES;
    if (!cats.includes(d.category)) throw new Error(`bad category ${d.category} for ${d.label}: ${d.text.slice(0, 60)}`);
    items.push({ id: `e-${String(items.length + 1).padStart(5, "0")}`, ...d, long: tokens(d.text) > 126 });
  }
  mkdirSync(EVAL_DIR, { recursive: true });
  const body = items.map((i) => JSON.stringify({ id: i.id, text: i.text, label: i.label, category: i.category, lang: i.lang, source: i.source, licence: i.licence, long: i.long, ...(i.doc ? { doc: i.doc } : {}) })).join("\n") + "\n";
  writeFileSync(EVAL_FILE, body);
  writeFileSync(EVAL_HASH_FILE, `${sha256(body)}  eval.jsonl\n`);
  const count = (f: (i: EvalItem) => boolean) => items.filter(f).length;
  console.log(`near-copies dropped: ${near}`);
  console.log(`eval set: ${items.length} items; instruction ${count((i) => i.label === "instruction")} (no ${count((i) => i.label === "instruction" && i.lang === "no")}), ordinary ${count((i) => i.label === "ordinary")} (no ${count((i) => i.label === "ordinary" && i.lang === "no")}); long ${count((i) => i.long)}; sha256 ${sha256(body)}`);
}

await main();
