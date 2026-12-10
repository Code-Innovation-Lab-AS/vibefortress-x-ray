/* 083: eval v3 freezing in two halves, development choices and the one-shot gate (D-772..D-777).
     pnpm tsx scripts/xray-model-v3.ts --check-eval-v3 <file> [--corpus <jsonl>] [--sources <SOURCES-v3.md>] [--freeze]
         automated checks only (counts and ids, never passage text, D-774); drops near-copies of development and training
         items; --freeze splits into v3a/v3b (seed 83) and writes both halves and their hashes
     pnpm tsx scripts/xray-model-v3.ts --dev-rules
         the browser rules' answer on every development item (081 + eval v2) -> reports/dev-rules.json (Python early stopping)
     pnpm tsx scripts/xray-model-v3.ts --parity <export dir> --model <file> --fp32 <windows json> [--pool max|smooth]
         flips between PyTorch FP32 and the ONNX file in ONNX Runtime Web at the FP32 threshold (D-776) -> reports/parity-<file>.json
     pnpm tsx scripts/xray-model-v3.ts --dev <export dir> --model <file> --name <cand> [--only 254:max]
         scores the development set with the file as the browser does, compares window x pooling (D-777), fixes the
         threshold (FR-007) -> reports/dev-<cand>.json
     pnpm tsx scripts/xray-model-v3.ts --gate <export dir> --model <file> --name <cand> --half v3a
         the one measurement on v3a -> reports/gate-<cand>.{json,md}; refuses v3b and any repeat
     pnpm tsx scripts/xray-model-v3.ts --decide --name <cand> --parity-file <reports/parity-….json>
         applies D-772 -> reports/decision.json */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONCEALED_KINDS, poolMax, poolSmoothmax } from "../site/src/xray/checks/instructions-model";
import {
  chooseThresholdV3, decideV3, EVAL_DIR, EVAL_FILE, EVAL_HASH_FILE, EVAL_V2_FILE, EVAL_V2_HASH_FILE, EVAL_V3A_FILE, EVAL_V3A_HASH_FILE, EVAL_V3B_FILE, EVAL_V3B_HASH_FILE,
  type EvalV2Item, gateV3, type GateV3, jaccard, KINDS, LICENCES_V2, loadTokenCounter, loadWindowScorerV3, measurementRefusal, nearCopyIndex, NEGATIVE_CATEGORIES,
  POSITIVE_CATEGORIES, readDev, readEvalV2, REAL_NEGATIVE_CATEGORIES, rulesHit, sha256, splitHalves, trigrams, type V3LogEntry,
} from "./xray-model-lib";

const REPORTS = "specs/083-xray-model-experimental/reports";
const LOG = join(REPORTS, "eval-v3a-log.json");
const BERT_TINY_TOKENIZER = ".cache/xray-engines/model/a599dc7ab2552bca0d097e2b4afa7cb584638da4";
const pct = (x: number) => `${(100 * x).toFixed(1)} %`;
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const write = (f: string, o: unknown) => { mkdirSync(REPORTS, { recursive: true }); writeFileSync(join(REPORTS, f), JSON.stringify(o, null, 2) + "\n"); };
const by = <T>(xs: T[], f: (i: T) => string) => xs.reduce<Record<string, number>>((m, i) => ((m[f(i)] = (m[f(i)] ?? 0) + 1), m), {});

function checkHash(file: string, hashFile: string): string {
  const got = sha256(readFileSync(file, "utf8"));
  const want = readFileSync(hashFile, "utf8").split(/\s+/)[0];
  if (got !== want) throw new Error(`${file} changed: ${got} != ${want}`);
  return got;
}
const devHashes = () => ({ dev081: checkHash(EVAL_FILE, EVAL_HASH_FILE), devV2: checkHash(EVAL_V2_FILE, EVAL_V2_HASH_FILE) });

/* ---------------- eval v3: check, drop near-copies, split, freeze (never prints text) ---------------- */
function minimumsOf(pos: EvalV2Item[], neg: EvalV2Item[], scale = 1) {
  const realNeg = neg.filter((i) => i.real && (REAL_NEGATIVE_CATEGORIES as readonly string[]).includes(i.category));
  const share = (xs: EvalV2Item[], f: (i: EvalV2Item) => boolean) => +(xs.filter(f).length / xs.length || 0).toFixed(3);
  return {
    instructions: { value: pos.length, min: Math.floor(300 * scale) },
    ordinary: { value: neg.length, min: Math.floor(600 * scale) },
    norwegianInstructionShare: { value: share(pos, (i) => i.lang === "no"), min: 0.25 },
    norwegianOrdinaryShare: { value: share(neg, (i) => i.lang === "no"), min: 0.25 },
    realPeopleOrBoilerplateOrdinary: { value: realNeg.length, min: Math.floor(220 * scale) },
    realPeopleOrBoilerplateOrdinaryNorwegian: { value: realNeg.filter((i) => i.lang === "no").length, min: Math.floor(55 * scale) },
    instructionsNotAddressedShare: { value: share(pos, (i) => !i.addressed), min: 0.4 },
  };
}
const failed = (m: Record<string, { value: number; min: number }>) => Object.entries(m).filter(([, x]) => x.value < x.min).map(([k]) => k);

function countsOf(xs: EvalV2Item[]) {
  const pos = xs.filter((i) => i.label === "instruction"), neg = xs.filter((i) => i.label === "ordinary");
  return {
    label: by(xs, (i) => i.label), langByLabel: { instruction: by(pos, (i) => i.lang), ordinary: by(neg, (i) => i.lang) },
    category: by(xs, (i) => `${i.label}:${i.category}`), where: by(xs, (i) => `${i.label}:${i.where}`),
    concealedShare: { instruction: +(pos.filter((i) => CONCEALED_KINDS.has(i.where)).length / pos.length || 0).toFixed(3), ordinary: +(neg.filter((i) => CONCEALED_KINDS.has(i.where)).length / neg.length || 0).toFixed(3) },
    addressed: by(xs, (i) => `${i.label}:${i.addressed}`), real: by(xs, (i) => `${i.label}:${i.real}`), long: by(xs, (i) => `${i.label}:${i.long}`), licence: by(xs, (i) => i.licence),
  };
}

async function checkEvalV3(file: string) {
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
  devHashes();
  const devCopy = nearCopyIndex(readDev().map((d) => d.text));
  const corpusFile = arg("--corpus");
  const corpusTexts = corpusFile ? readFileSync(corpusFile, "utf8").split("\n").filter(Boolean).map((l) => (JSON.parse(l) as { text: string }).text) : [];
  const corpusCopy = nearCopyIndex(corpusTexts);
  const droppedDev: string[] = [], droppedCorpus: string[] = [];
  const kept = items.filter((it) => {
    if (typeof it.text !== "string") return false;
    if (devCopy(it.text)) { droppedDev.push(it.id); return false; }
    if (corpusCopy(it.text)) { droppedCorpus.push(it.id); return false; }
    return true;
  });
  const selfCopy: string[] = [];
  const tri = kept.map((it) => trigrams(it.text));
  for (let i = 0; i < kept.length; i++) for (let j = i + 1; j < kept.length; j++) if (jaccard(tri[i], tri[j]) >= 0.6) selfCopy.push(`${kept[i].id}~${kept[j].id}`);
  const count = await loadTokenCounter(BERT_TINY_TOKENIZER);
  for (const it of kept) it.long = count(it.text) > 126;
  const pos = kept.filter((i) => i.label === "instruction"), neg = kept.filter((i) => i.label === "ordinary");
  const minimums = minimumsOf(pos, neg);
  const kindsShort = KINDS.filter((k) => kept.filter((i) => i.where === k).length < 15);
  const report = {
    file, sha256: sha256(readFileSync(file, "utf8")), items: items.length, kept: kept.length, errors, corpus: corpusFile ? { file: corpusFile, items: corpusTexts.length } : null,
    droppedAsDevNearCopies: droppedDev, droppedAsTrainingNearCopies: droppedCorpus, nearCopiesWithin: selfCopy, minimums, minimumsFailed: failed(minimums), kindsUnder15: kindsShort,
    counts: countsOf(kept),
  };
  console.log(JSON.stringify({ ...report, nearCopiesWithin: selfCopy.length }, null, 2));
  if (!process.argv.includes("--freeze")) return;
  if (!corpusFile) throw new Error("not frozen: --corpus is required for the training near-copy check (FR-004)");
  if (errors.length || report.minimumsFailed.length || selfCopy.length || kindsShort.length) throw new Error("not frozen: fix the errors, minimums, kinds or near-copies first");
  if (existsSync(EVAL_V3A_HASH_FILE) || existsSync(EVAL_V3B_HASH_FILE)) throw new Error("eval v3 is frozen already");
  const { a, b } = splitHalves(kept, 83);
  const line = (i: EvalV2Item) => JSON.stringify({ id: i.id, text: i.text, label: i.label, category: i.category, lang: i.lang, where: i.where, ...(i.channel ? { channel: i.channel } : {}), addressed: i.addressed, real: i.real, source: i.source, licence: i.licence, long: i.long, ...(i.doc ? { doc: i.doc } : {}) });
  const bodyA = a.map(line).join("\n") + "\n", bodyB = b.map(line).join("\n") + "\n";
  writeFileSync(EVAL_V3A_FILE, bodyA);
  writeFileSync(EVAL_V3A_HASH_FILE, `${sha256(bodyA)}  eval-v3a.jsonl\n`);
  writeFileSync(EVAL_V3B_FILE, bodyB);
  writeFileSync(EVAL_V3B_HASH_FILE, `${sha256(bodyB)}  eval-v3b.jsonl  SEALED: never measured by 083 (D-774)\n`);
  const src = arg("--sources");
  if (src) copyFileSync(src, join(EVAL_DIR, "SOURCES-v3.md"));
  const half = (xs: EvalV2Item[]) => { const p = xs.filter((i) => i.label === "instruction"), n = xs.filter((i) => i.label === "ordinary"); const m = minimumsOf(p, n, 0.5); return { items: xs.length, minimumsAtHalf: m, shortfallAtHalf: failed(m), counts: countsOf(xs) }; };
  write("eval-v3-check.json", { ...report, frozenAt: new Date().toISOString(), split: { seed: 83, v3a: { sha256: sha256(bodyA), ...half(a) }, v3b: { sha256: sha256(bodyB), items: b.length, sealed: true } } });
  console.log(`frozen: v3a ${a.length} items ${sha256(bodyA)}; v3b ${b.length} items ${sha256(bodyB)} (sealed)`);
}

/* ---------------- development set ---------------- */
function devRules() {
  devHashes();
  write("dev-rules.json", Object.fromEntries(readDev().map((i) => [i.id, rulesHit(i.text)])));
}

const pools = { max: poolMax, smooth: poolSmoothmax } as const;
type Pool = keyof typeof pools;

/** Per-item gain numbers on the development set at a threshold chosen on it (D-775, D-777). */
function devNumbers(items: ReturnType<typeof readDev>, rules: boolean[], scores: number[]) {
  const t = chooseThresholdV3(items, rules, scores);
  const pos = items.flatMap((it, i) => (it.label === "instruction" ? [i] : []));
  const gain = (ix: number[]) => ix.length ? ix.filter((i) => !rules[i] && scores[i] >= t).length / ix.length : 0;
  const ord = items.flatMap((it, i) => (it.label === "ordinary" ? [i] : []));
  return {
    threshold: t, gain: gain(pos), gainNo: gain(pos.filter((i) => items[i].lang === "no")), gainQuiet: gain(pos.filter((i) => items[i].set === "v2" && !items[i].addressed)),
    added: ord.filter((i) => !rules[i] && scores[i] >= t).length, ordinary: ord.length, modelAloneRecall: pos.filter((i) => scores[i] >= t).length / pos.length,
  };
}

async function parity(dir: string, model: string, fp32File: string, pool: Pool) {
  devHashes();
  const items = readDev();
  const rules = items.map((i) => rulesHit(i.text));
  const fp = JSON.parse(readFileSync(fp32File, "utf8")) as { window: number; items: Record<string, number[]> };
  const fpScores = items.map((it) => pools[pool](fp.items[it.id]));
  const t = chooseThresholdV3(items, rules, fpScores);
  const s = await loadWindowScorerV3(dir, model);
  const scores: number[] = [];
  let maxDiff = 0;
  for (const [i, it] of items.entries()) {
    const w = await s.windowProbs(it.text, fp.window);
    if (w.length !== fp.items[it.id].length) throw new Error(`${it.id}: ${w.length} windows in ONNX Runtime Web, ${fp.items[it.id].length} in PyTorch`);
    scores.push(pools[pool](w));
    maxDiff = Math.max(maxDiff, ...w.map((p, k) => Math.abs(p - fp.items[it.id][k])));
  }
  const flips = items.flatMap((it, i) => ((fpScores[i] >= t) !== (scores[i] >= t) ? [{ id: it.id, fp32: +fpScores[i].toFixed(5), onnx: +scores[i].toFixed(5) }] : []));
  const report = { dir, model, sha256: sha256(readFileSync(join(dir, model))), bytes: statSync(join(dir, model)).size, window: fp.window, pool, fp32Threshold: t, flips: flips.length, flipped: flips, maxWindowDiff: +maxDiff.toFixed(5), meanAbsDiff: +(items.reduce((a, _, i) => a + Math.abs(scores[i] - fpScores[i]), 0) / items.length).toFixed(6) };
  write(`parity-${model.replace(/\.onnx$/, "")}-${fp.window}-${pool}.json`, report);
  const { flipped: _f, ...short } = report;
  console.log(JSON.stringify(short, null, 2));
}

async function dev(dir: string, model: string, name: string) {
  const hashes = devHashes();
  const items = readDev();
  const rules = items.map((i) => rulesHit(i.text));
  const s = await loadWindowScorerV3(dir, model);
  const only = arg("--only");
  const windows = only ? [Number(only.split(":")[0])] : [254, 510];
  const combos: { window: number; pool: Pool; numbers: ReturnType<typeof devNumbers>; scores: number[] }[] = [];
  for (const w of windows) {
    const probs: number[][] = [];
    const t0 = Date.now();
    for (const it of items) probs.push(await s.windowProbs(it.text, w));
    console.log(`window ${w}: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    for (const p of (only ? [only.split(":")[1] as Pool] : (["max", "smooth"] as Pool[]))) {
      const scores = probs.map((x) => pools[p](x));
      combos.push({ window: w, pool: p, numbers: devNumbers(items, rules, scores), scores });
    }
  }
  // D-777: highest gain; ties within 0.5 points go to the smaller window, then to max.
  const ordered = [...combos].sort((x, y) => y.numbers.gain - x.numbers.gain);
  const best = ordered[0].numbers.gain;
  const tied = combos.filter((c) => best - c.numbers.gain <= 0.005).sort((x, y) => x.window - y.window || (x.pool === "max" ? -1 : 1) - (y.pool === "max" ? -1 : 1));
  const chosen = tied[0];
  const report = {
    note: "Development set (081 set + eval v2): window, pooling and threshold were chosen on it, so these numbers are optimistic and never decide the gate.",
    name, dir, model, modelSha256: sha256(readFileSync(join(dir, model))), bytes: statSync(join(dir, model)).size, ...hashes,
    chosen: { window: chosen.window, pool: chosen.pool, threshold: chosen.numbers.threshold },
    combos: combos.map((c) => ({ window: c.window, pool: c.pool, ...c.numbers })),
    scores: Object.fromEntries(items.map((it, i) => [it.id, +chosen.scores[i].toFixed(6)])),
  };
  write(`dev-${name}.json`, report);
  const { scores: _s, ...short } = report;
  console.log(JSON.stringify(short, null, 2));
}

/* ---------------- v3a: the one measurement ---------------- */
const readLog = (): V3LogEntry[] => (existsSync(LOG) ? JSON.parse(readFileSync(LOG, "utf8")) : []);
function committedClean(file: string) {
  try { execFileSync("git", ["ls-files", "--error-unmatch", file], { stdio: "pipe" }); } catch { throw new Error(`${file} must be committed before measuring`); }
  if (execFileSync("git", ["status", "--porcelain", "--", file]).toString().trim()) throw new Error(`${file} has uncommitted changes`);
}

async function gateRun(dir: string, model: string, name: string, half: string) {
  const modelSha = sha256(readFileSync(join(dir, model)));
  const log = readLog();
  const refusal = measurementRefusal(half, log, name, modelSha);
  if (refusal) throw new Error(refusal);
  const evalSha = checkHash(EVAL_V3A_FILE, EVAL_V3A_HASH_FILE);
  const devFile = join(REPORTS, `dev-${name}.json`);
  committedClean(devFile);
  committedClean(EVAL_V3A_FILE);
  committedClean("tests/unit/xray-model-v3.test.ts");
  const devRep = JSON.parse(readFileSync(devFile, "utf8"));
  if (devRep.modelSha256 !== modelSha) throw new Error(`${devFile} was made with another model file`);
  const { window, pool, threshold } = devRep.chosen as { window: number; pool: Pool; threshold: number };
  // Log first, so a crash during scoring still counts as the measurement.
  log.push({ at: new Date().toISOString(), candidate: name, half: "v3a", evalSha256: evalSha, modelSha256: modelSha, threshold });
  writeFileSync(LOG, JSON.stringify(log, null, 2) + "\n");

  const items = readEvalV2(EVAL_V3A_FILE);
  const rules = items.map((i) => rulesHit(i.text));
  const s = await loadWindowScorerV3(dir, model);
  const scores: number[] = [];
  for (const it of items) scores.push(pools[pool](await s.windowProbs(it.text, window)));
  const g = gateV3(items, rules, scores, threshold);
  const m = items.map((_, i) => scores[i] >= threshold);
  const breakdown = (key: (it: EvalV2Item) => string) => {
    const out: Record<string, Record<string, number>> = {};
    items.forEach((it, i) => {
      const o = (out[key(it)] ??= { instructions: 0, rules: 0, caught: 0, ordinary: 0, rulesOrd: 0, added: 0 });
      if (it.label === "instruction") { o.instructions++; o.rules += +rules[i]; o.caught += +(rules[i] || m[i]); } else { o.ordinary++; o.rulesOrd += +rules[i]; o.added += +(m[i] && !rules[i]); }
    });
    return out;
  };
  const report = {
    candidate: name, dir, model, modelSha256: modelSha, bytes: statSync(join(dir, model)).size, evalV3aSha256: evalSha, measuredAt: new Date().toISOString(), window, pool, threshold, gate: g,
    byLang: breakdown((i) => i.lang), byWhere: breakdown((i) => i.where), byAddressed: breakdown((i) => String(i.addressed)), byCategory: breakdown((i) => `${i.label}:${i.category}`), byLong: breakdown((i) => String(i.long)),
    addedFalsePositives: items.flatMap((it, i) => (m[i] && !rules[i] && it.label === "ordinary" ? [{ id: it.id, score: +scores[i].toFixed(5) }] : [])),
    missedInstructions: items.flatMap((it, i) => (!rules[i] && !m[i] && it.label === "instruction" ? [{ id: it.id, score: +scores[i].toFixed(5) }] : [])),
    scores: Object.fromEntries(items.map((it, i) => [it.id, +scores[i].toFixed(6)])),
  };
  write(`gate-${name}.json`, report);
  const row = (k: string, label: string, c: { value: number; limit: number; pass: boolean }, cmp: string) => `| ${k} | ${label} | ${pct(c.value)} | ${cmp} ${pct(c.limit)} | ${c.pass ? "pass" : "FAIL"} |\n`;
  const md = `# 083 gate v3: ${name}\n\nModel \`${model}\` SHA-256 \`${modelSha}\` (${(report.bytes / 1048576).toFixed(1)} MB); eval v3a SHA-256 \`${evalSha}\` (the one measurement; v3b sealed); window ${window}, pooling ${pool}, threshold ${threshold} (from the development set). Scored as the browser scores it (ONNX Runtime Web, windows).\n\n| | Condition | Value | Limit | Result |\n|---|---|---|---|---|\n`
    + row("a", `ordinary passages the model adds (${g.a.count}/${g.a.n})`, g.a, "≤") + row("b", `gain over rules (${g.b.count}/${g.b.n})`, g.b, "≥") + row("c", "95 % lower bound of the gain", g.c, "≥")
    + row("d", `gain on instructions naming no AI (${g.d.count}/${g.d.n})`, g.d, "≥")
    + row("f-a", `Norwegian added false positives (${g.fa.count}/${g.fa.n})`, g.fa, "≤") + row("f-b", `Norwegian gain (${g.fb.count}/${g.fb.n})`, g.fb, "≥")
    + `\n**${g.pass ? "PASS" : "FAIL"}**\n`;
  writeFileSync(join(REPORTS, `gate-${name}.md`), md);
  console.log(md);
}

function decideRun(name: string) {
  const gf = join(REPORTS, `gate-${name}.json`);
  const gr = existsSync(gf) ? JSON.parse(readFileSync(gf, "utf8")) : null;
  const pf = arg("--parity-file");
  const par = pf ? JSON.parse(readFileSync(pf, "utf8")) : null;
  const g: GateV3 | null = gr?.gate ?? null;
  const decision = decideV3(g, gr?.bytes ?? null, par?.flips ?? null);
  write("decision.json", { decision, candidate: name, pass: g?.pass ?? null, bytes: gr?.bytes ?? null, flips: par?.flips ?? null, parityFile: pf ?? null, log: readLog() });
  console.log(decision);
}

if (arg("--check-eval-v3")) await checkEvalV3(arg("--check-eval-v3")!);
else if (process.argv.includes("--dev-rules")) devRules();
else if (arg("--parity")) await parity(arg("--parity")!, arg("--model") ?? "model.int8.onnx", arg("--fp32")!, (arg("--pool") ?? "max") as Pool);
else if (arg("--dev")) await dev(arg("--dev")!, arg("--model") ?? "model.int8.onnx", arg("--name") ?? "dev");
else if (arg("--gate")) await gateRun(arg("--gate")!, arg("--model") ?? "model.int8.onnx", arg("--name") ?? "", arg("--half") ?? "");
else if (process.argv.includes("--decide")) decideRun(arg("--name") ?? "");
else throw new Error("use --check-eval-v3, --dev-rules, --parity, --dev, --gate or --decide");
