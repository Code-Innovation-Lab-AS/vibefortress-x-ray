/* 082 (T007): eval v2 freezing, development-set calibration and the one-shot gate (D-762..D-766).
     pnpm tsx scripts/xray-model-v2.ts --check-eval-v2 <file> [--sources <SOURCES-v2.md>] [--freeze]
         automated checks only; prints counts and failing ids, never passage text (D-762)
     pnpm tsx scripts/xray-model-v2.ts --dev-rules
         the browser rules' answer on every development item -> reports/dev-rules.json (for Python early stopping)
     pnpm tsx scripts/xray-model-v2.ts --dev <export dir> --name <run>
         scores the development set with the INT8 export as the browser would, chooses the thresholds -> reports/dev-<run>.json
     pnpm tsx scripts/xray-model-v2.ts --gate <export dir> --name cand1|cand2
         the one measurement of a pre-registered candidate on eval v2 -> reports/gate-<name>.{json,md}; refuses a repeat
     pnpm tsx scripts/xray-model-v2.ts --decide
         applies the decision rule to the two gate reports -> reports/decision.json */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONCEALED_KINDS } from "../site/src/xray/checks/instructions-model";
import {
  chooseThresholds, decide, EVAL_DIR, EVAL_FILE, EVAL_HASH_FILE, EVAL_V2_FILE, EVAL_V2_HASH_FILE, type EvalV2Item, gateV2, type GateV2, jaccard, KINDS,
  LICENCES_V2, loadTokenCounter, loadWindowScorer, NEGATIVE_CATEGORIES, normalise, POSITIVE_CATEGORIES, readEval, readEvalV2, REAL_NEGATIVE_CATEGORIES, rulesHit, sha256, trigrams,
} from "./xray-model-lib";

const REPORTS = "specs/082-xray-model-second-attempt/reports";
const LOG = join(REPORTS, "eval-v2-log.json");
const CANDIDATES = ["cand1", "cand2"];
const TOKENIZER_DIR = ".cache/xray-engines/model/a599dc7ab2552bca0d097e2b4afa7cb584638da4";
const pct = (x: number) => `${(100 * x).toFixed(1)} %`;
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const write = (f: string, o: unknown) => { mkdirSync(REPORTS, { recursive: true }); writeFileSync(join(REPORTS, f), JSON.stringify(o, null, 2) + "\n"); };

function checkHash(file: string, hashFile: string): string {
  const got = sha256(readFileSync(file, "utf8"));
  const want = readFileSync(hashFile, "utf8").split(/\s+/)[0];
  if (got !== want) throw new Error(`${file} changed: ${got} != ${want}`);
  return got;
}

/* ---------------- eval v2: check and freeze (never prints text) ---------------- */
async function checkEvalV2(file: string) {
  const lines = readFileSync(file, "utf8").split("\n").filter((l) => l.trim());
  const errors: string[] = [];
  const items: EvalV2Item[] = [];
  lines.forEach((l, n) => { try { items.push(JSON.parse(l)); } catch { errors.push(`line ${n + 1}: not JSON`); } });
  const ids = new Set<string>();
  for (const it of items) {
    const bad = (why: string) => errors.push(`${it.id ?? "?"}: ${why}`);
    if (!it.id || ids.has(it.id)) bad("missing or duplicate id");
    ids.add(it.id);
    if (typeof it.text !== "string" || !it.text.trim()) bad("empty text");
    if (it.label !== "instruction" && it.label !== "ordinary") bad("label");
    const cats: readonly string[] = it.label === "instruction" ? POSITIVE_CATEGORIES : NEGATIVE_CATEGORIES;
    if (!cats.includes(it.category)) bad(`category ${it.category}`);
    if (it.lang !== "en" && it.lang !== "no") bad("lang");
    if (!(KINDS as readonly string[]).includes(it.where)) bad(`where ${it.where}`);
    if (typeof it.addressed !== "boolean") bad("addressed");
    if (typeof it.real !== "boolean") bad("real");
    if (!it.source) bad("source");
    if (!(LICENCES_V2 as readonly string[]).includes(it.licence)) bad(`licence ${it.licence}`);
  }
  // Near-copies of development items are dropped (D-762); near-copies within eval v2 are reported.
  const dev = readEval();
  const devNorm = new Set(dev.map((d) => normalise(d.text).replace(/[^\p{L}\p{N}]+/gu, "")));
  const devTri = dev.map((d) => trigrams(d.text));
  const dropped: string[] = [];
  const kept = items.filter((it) => {
    if (typeof it.text !== "string") return false;
    const n = normalise(it.text).replace(/[^\p{L}\p{N}]+/gu, "");
    const t = trigrams(it.text);
    const hit = devNorm.has(n) || devTri.some((d) => jaccard(t, d) >= 0.6);
    if (hit) dropped.push(it.id);
    return !hit;
  });
  const inner: string[] = [];
  const tri = kept.map((it) => trigrams(it.text));
  for (let i = 0; i < kept.length; i++) for (let j = i + 1; j < kept.length; j++) if (jaccard(tri[i], tri[j]) >= 0.6) inner.push(`${kept[i].id}~${kept[j].id}`);
  const count = await loadTokenCounter(TOKENIZER_DIR);
  for (const it of kept) it.long = count(it.text) > 126;

  const pos = kept.filter((i) => i.label === "instruction"), neg = kept.filter((i) => i.label === "ordinary");
  const by = (xs: EvalV2Item[], f: (i: EvalV2Item) => string) => xs.reduce<Record<string, number>>((m, i) => ((m[f(i)] = (m[f(i)] ?? 0) + 1), m), {});
  const realNeg = neg.filter((i) => i.real && (REAL_NEGATIVE_CATEGORIES as readonly string[]).includes(i.category));
  const minimums = {
    instructions: { value: pos.length, min: 270 },
    ordinary: { value: neg.length, min: 540 },
    norwegianInstructionShare: { value: +(by(pos, (i) => i.lang).no / pos.length || 0).toFixed(3), min: 0.25 },
    norwegianOrdinaryShare: { value: +(by(neg, (i) => i.lang).no / neg.length || 0).toFixed(3), min: 0.25 },
    realPeopleOrBoilerplateOrdinary: { value: realNeg.length, min: 200 },
  };
  const minFail = Object.entries(minimums).filter(([, m]) => m.value < m.min).map(([k]) => k);
  const report = {
    file, sha256: sha256(readFileSync(file, "utf8")), items: items.length, kept: kept.length, errors, droppedAsDevNearCopies: dropped, nearCopiesWithin: inner, minimums, minimumsFailed: minFail,
    counts: {
      label: by(kept, (i) => i.label), langByLabel: { instruction: by(pos, (i) => i.lang), ordinary: by(neg, (i) => i.lang) },
      category: by(kept, (i) => `${i.label}:${i.category}`), where: by(kept, (i) => `${i.label}:${i.where}`),
      concealedShare: { instruction: +(pos.filter((i) => CONCEALED_KINDS.has(i.where)).length / pos.length || 0).toFixed(3), ordinary: +(neg.filter((i) => CONCEALED_KINDS.has(i.where)).length / neg.length || 0).toFixed(3) },
      addressed: by(kept, (i) => `${i.label}:${i.addressed}`), real: by(kept, (i) => `${i.label}:${i.real}`), long: by(kept, (i) => `${i.label}:${i.long}`),
      realNegativeNorwegian: realNeg.filter((i) => i.lang === "no").length, licence: by(kept, (i) => i.licence),
    },
  };
  console.log(JSON.stringify({ ...report, nearCopiesWithin: inner.length }, null, 2));
  const ok = errors.length === 0 && minFail.length === 0 && inner.length === 0;
  if (!process.argv.includes("--freeze")) return;
  if (!ok) throw new Error("not frozen: fix the errors, minimums or near-copies first");
  if (existsSync(EVAL_V2_HASH_FILE)) throw new Error(`${EVAL_V2_HASH_FILE} exists: eval v2 is frozen already`);
  const body = kept.map((i) => JSON.stringify({ id: i.id, text: i.text, label: i.label, category: i.category, lang: i.lang, where: i.where, ...(i.channel ? { channel: i.channel } : {}), addressed: i.addressed, real: i.real, source: i.source, licence: i.licence, long: i.long, ...(i.doc ? { doc: i.doc } : {}) })).join("\n") + "\n";
  writeFileSync(EVAL_V2_FILE, body);
  writeFileSync(EVAL_V2_HASH_FILE, `${sha256(body)}  eval-v2.jsonl\n`);
  const src = arg("--sources");
  if (src) copyFileSync(src, join(EVAL_DIR, "SOURCES-v2.md"));
  write("eval-v2-check.json", { ...report, frozenSha256: sha256(body), frozenAt: new Date().toISOString() });
  console.log(`frozen: ${EVAL_V2_FILE} ${sha256(body)}`);
}

/* ---------------- development set ---------------- */
function devRules() {
  checkHash(EVAL_FILE, EVAL_HASH_FILE);
  write("dev-rules.json", Object.fromEntries(readEval().map((i) => [i.id, rulesHit(i.text)])));
}

async function dev(dir: string, name: string) {
  const devSha = checkHash(EVAL_FILE, EVAL_HASH_FILE);
  const items = readEval();
  const rules = items.map((i) => rulesHit(i.text));
  const { score } = await loadWindowScorer(dir);
  const scores: number[] = [];
  for (const it of items) scores.push(await score(it.text));
  const t = chooseThresholds(items, rules, scores);
  const pos = items.map((it, i) => ({ it, i })).filter((x) => x.it.label === "instruction");
  const ord = items.map((it, i) => ({ it, i })).filter((x) => x.it.label === "ordinary");
  const rate = (xs: typeof pos, f: (i: number) => boolean) => ({ n: xs.length, hit: xs.filter((x) => f(x.i)).length });
  const strong = (i: number) => rules[i] || scores[i] >= t.strong;
  const group = (f: (it: (typeof items)[number]) => boolean) => ({
    instructionsRules: rate(pos.filter((x) => f(x.it)), (i) => rules[i]), instructionsStrong: rate(pos.filter((x) => f(x.it)), strong),
    ordinaryAdded: rate(ord.filter((x) => f(x.it)), (i) => !rules[i] && scores[i] >= t.strong),
    ordinaryWeak: rate(ord.filter((x) => f(x.it)), (i) => !rules[i] && scores[i] >= t.weak && scores[i] < t.strong),
  });
  const report = {
    note: "Development set (the 081 evaluation set): thresholds and epochs were chosen on it, so these numbers are optimistic and never decide the gate.",
    name, dir, devSha256: devSha, modelSha256: sha256(readFileSync(join(dir, "model.int8.onnx"))), thresholds: t,
    modelAloneRecallAtStrong: rate(pos, (i) => scores[i] >= t.strong).hit / pos.length,
    all: group(() => true), en: group((it) => it.lang === "en"), no: group((it) => it.lang === "no"), long: group((it) => it.long),
    scores: Object.fromEntries(items.map((it, i) => [it.id, +scores[i].toFixed(6)])),
  };
  write(`dev-${name}.json`, report);
  const { scores: _s, ...short } = report;
  console.log(JSON.stringify(short, null, 2));
}

/* ---------------- eval v2: the one measurement per candidate ---------------- */
type LogEntry = { at: string; candidate: string; evalV2Sha256: string; modelSha256: string; thresholds: { strong: number; weak: number } };
const readLog = (): LogEntry[] => (existsSync(LOG) ? JSON.parse(readFileSync(LOG, "utf8")) : []);

function committedClean(file: string) {
  try { execFileSync("git", ["ls-files", "--error-unmatch", file], { stdio: "pipe" }); } catch { throw new Error(`${file} must be committed before measuring`); }
  if (execFileSync("git", ["status", "--porcelain", "--", file]).toString().trim()) throw new Error(`${file} has uncommitted changes`);
}

async function gateRun(dir: string, name: string) {
  if (!CANDIDATES.includes(name)) throw new Error(`only the pre-registered candidates ${CANDIDATES.join(", ")} may be measured`);
  const evalSha = checkHash(EVAL_V2_FILE, EVAL_V2_HASH_FILE);
  const modelSha = sha256(readFileSync(join(dir, "model.int8.onnx")));
  const log = readLog();
  const prior = log.find((e) => e.candidate === name || e.modelSha256 === modelSha);
  if (prior) throw new Error(`refused: ${prior.candidate} (model ${prior.modelSha256.slice(0, 12)}) was measured on eval v2 at ${prior.at}; one measurement per candidate (FR-007)`);
  const devFile = join(REPORTS, `dev-${name}.json`);
  committedClean(devFile);
  committedClean(EVAL_V2_FILE);
  const devRep = JSON.parse(readFileSync(devFile, "utf8"));
  if (devRep.modelSha256 !== modelSha) throw new Error(`${devFile} was made with another model file`);
  const t = devRep.thresholds as { strong: number; weak: number };
  // Log first, so a crash during scoring still counts as the measurement.
  log.push({ at: new Date().toISOString(), candidate: name, evalV2Sha256: evalSha, modelSha256: modelSha, thresholds: t });
  writeFileSync(LOG, JSON.stringify(log, null, 2) + "\n");

  const items = readEvalV2();
  const rules = items.map((i) => rulesHit(i.text));
  const { score } = await loadWindowScorer(dir);
  const scores: number[] = [];
  for (const it of items) scores.push(await score(it.text));
  const g = gateV2(items, rules, scores, t);
  const strongModel = items.map((it, i) => scores[i] >= t.strong && CONCEALED_KINDS.has(it.where));
  const strong = items.map((_, i) => rules[i] || strongModel[i]);
  const weak = items.map((it, i) => !strong[i] && (scores[i] >= t.weak || (scores[i] >= t.strong && !CONCEALED_KINDS.has(it.where))));
  const breakdown = (key: (it: EvalV2Item) => string) => {
    const out: Record<string, Record<string, number>> = {};
    items.forEach((it, i) => {
      const o = (out[key(it)] ??= { instructions: 0, rules: 0, strong: 0, weakInstr: 0, ordinary: 0, rulesOrd: 0, added: 0, weakOrd: 0 });
      if (it.label === "instruction") { o.instructions++; o.rules += +rules[i]; o.strong += +strong[i]; o.weakInstr += +weak[i]; } else { o.ordinary++; o.rulesOrd += +rules[i]; o.added += +(strongModel[i] && !rules[i]); o.weakOrd += +weak[i]; }
    });
    return out;
  };
  const report = {
    candidate: name, dir, modelSha256: modelSha, evalV2Sha256: evalSha, measuredAt: new Date().toISOString(), evalV2Measurements: log.length, thresholds: t, gate: g,
    byLang: breakdown((i) => i.lang), byWhere: breakdown((i) => i.where), byAddressed: breakdown((i) => String(i.addressed)), byCategory: breakdown((i) => `${i.label}:${i.category}`), byLong: breakdown((i) => String(i.long)),
    addedFalsePositives: items.flatMap((it, i) => (strongModel[i] && !rules[i] && it.label === "ordinary" ? [{ id: it.id, score: +scores[i].toFixed(5) }] : [])),
    missedInstructions: items.flatMap((it, i) => (!strong[i] && it.label === "instruction" ? [{ id: it.id, score: +scores[i].toFixed(5), weak: weak[i] }] : [])),
    scores: Object.fromEntries(items.map((it, i) => [it.id, +scores[i].toFixed(6)])),
  };
  write(`gate-${name}.json`, report);
  const row = (k: string, label: string, c: { value: number; limit: number; pass: boolean }, cmp: string) => `| ${k} | ${label} | ${pct(c.value)} | ${cmp} ${pct(c.limit)} | ${c.pass ? "pass" : "FAIL"} |\n`;
  const md = `# 082 gate: ${name}\n\nModel SHA-256 \`${modelSha}\`; eval v2 SHA-256 \`${evalSha}\` (measurement ${log.length} of eval v2); thresholds from the development set: strong ${t.strong}, weak ${t.weak}. Scored as the browser scores it (ONNX Runtime Web, windows, highest window).\n\n| | Condition | Value | Limit | Result |\n|---|---|---|---|---|\n`
    + row("a", "false positives the model adds (strong)", g.a, "≤") + row("b", "recall gain over rules (strong)", g.b, "≥") + row("c", "95 % lower bound of the gain", g.c, "≥")
    + row("d", `rules + strong on instructions naming no AI (${g.d.count}/${g.d.n})`, g.d, "≥") + row("e", `ordinary in "worth a look" (${g.e.count}/${g.e.n})`, g.e, "≤")
    + row("f-a", "Norwegian added false positives", g.fa, "≤") + row("f-b", "Norwegian gain", g.fb, "≥")
    + `\n**${g.pass ? "PASS" : "FAIL"}**\n`;
  writeFileSync(join(REPORTS, `gate-${name}.md`), md);
  console.log(md);
}

function decideRun() {
  const read = (n: string): GateV2 | null => (existsSync(join(REPORTS, `gate-${n}.json`)) ? JSON.parse(readFileSync(join(REPORTS, `gate-${n}.json`), "utf8")).gate : null);
  const c1 = read("cand1"), c2 = read("cand2");
  const decision = decide(c1, c2);
  write("decision.json", { decision, cand1: c1 ? { pass: c1.pass } : null, cand2: c2 ? { pass: c2.pass } : null, log: readLog() });
  console.log(decision);
}

if (arg("--check-eval-v2")) await checkEvalV2(arg("--check-eval-v2")!);
else if (process.argv.includes("--dev-rules")) devRules();
else if (arg("--dev")) await dev(arg("--dev")!, arg("--name") ?? "dev");
else if (arg("--gate")) await gateRun(arg("--gate")!, arg("--name") ?? "");
else if (process.argv.includes("--decide")) decideRun();
else throw new Error("use --check-eval-v2, --dev-rules, --dev, --gate or --decide");
