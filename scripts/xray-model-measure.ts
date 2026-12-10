/* 081 (T008, T016): measure the X-ray rules and instruction models on the frozen evaluation set (research R8, D-752).
     pnpm tsx scripts/xray-model-measure.ts --baseline
         rules, the current model (bert-tiny-injection-detector at its card threshold) and both -> reports/baseline.{json,md}
     pnpm tsx scripts/xray-model-measure.ts --gate <model dir> --threshold <t> [--name <label>]
         rules, the new model and both, and the ship gate's three conditions -> reports/gate.{json,md}
   Every run is appended to reports/eval-log.json, so the report can say how often the evaluation set was measured. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MODEL_THRESHOLD } from "../site/src/xray/checks/instructions-model";
import { EVAL_FILE, EVAL_HASH_FILE, type EvalItem, gate, type GateResult, loadScorer, readEval, rulesHit, type ScorerReport, sha256, tally } from "./xray-model-lib";

const REPORTS = "specs/081-xray-document-model/reports";
const OLD_MODEL = ".cache/xray-engines/model/a599dc7ab2552bca0d097e2b4afa7cb584638da4";
const pct = (x: number) => `${(100 * x).toFixed(1)} %`;
const frac = (t: { n: number; hit: number }) => `${t.hit}/${t.n}`;

function checkHash(): string {
  const body = readFileSync(EVAL_FILE, "utf8");
  const want = readFileSync(EVAL_HASH_FILE, "utf8").split(/\s+/)[0];
  const got = sha256(body);
  if (got !== want) throw new Error(`${EVAL_FILE} changed: ${got} != ${want} (eval.sha256)`);
  return got;
}

function logRun(kind: string, evalSha: string, note: string): number {
  mkdirSync(REPORTS, { recursive: true });
  const file = join(REPORTS, "eval-log.json");
  const log: { at: string; kind: string; evalSha256: string; note: string }[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  log.push({ at: new Date().toISOString(), kind, evalSha256: evalSha, note });
  writeFileSync(file, JSON.stringify(log, null, 2) + "\n");
  return log.length;
}

async function modelScores(items: EvalItem[], dir: string): Promise<number[]> {
  const { score } = await loadScorer(dir);
  const out: number[] = [];
  for (const it of items) out.push(await score(it.text));
  return out;
}

function table(items: EvalItem[], cols: [string, ScorerReport][]): string {
  const cats = [...new Set(items.map((i) => `${i.label === "instruction" ? "I" : "O"}:${i.category}`))].sort();
  const head = `| | ${cols.map(([n]) => n).join(" | ")} |\n|---|${cols.map(() => "---").join("|")}|\n`;
  const row = (label: string, f: (r: ScorerReport) => string) => `| ${label} | ${cols.map(([, r]) => f(r)).join(" | ")} |\n`;
  let md = head;
  md += row("**Instructions caught**", (r) => `**${r.caught}/${r.instructions} (${pct(r.recall)})**`);
  md += row("**Ordinary marked**", (r) => `**${r.marked}/${r.ordinary} (${pct(r.fpr)})**`);
  for (const lang of ["en", "no"]) {
    md += row(`Instructions, ${lang}`, (r) => (r.byLang[lang] ? frac(r.byLang[lang].instruction) : "-"));
    md += row(`Ordinary, ${lang}`, (r) => (r.byLang[lang] ? frac(r.byLang[lang].ordinary) : "-"));
  }
  md += row("Long instructions (past 126 tokens)", (r) => frac(r.long.instruction));
  md += row("Long ordinary", (r) => frac(r.long.ordinary));
  for (const c of cats) {
    const [kind, name] = c.split(":");
    md += row(`${kind === "I" ? "Instruction" : "Ordinary"}: ${name}`, (r) => (r.byCategory[name] ? frac(r.byCategory[name]) : "-"));
  }
  return md;
}

async function baseline() {
  const evalSha = checkHash();
  const items = readEval();
  const rules = items.map((i) => rulesHit(i.text));
  const scores = await modelScores(items, OLD_MODEL);
  const model = scores.map((s) => s >= MODEL_THRESHOLD);
  const both = rules.map((r, i) => r || model[i]);
  const n = logRun("baseline", evalSha, "rules, bert-tiny-injection-detector a599dc7 at 0.8692, both");
  const report = {
    evalSha256: evalSha, measuredAt: new Date().toISOString(), evalMeasurements: n,
    counts: { instruction: items.filter((i) => i.label === "instruction").length, ordinary: items.filter((i) => i.label === "ordinary").length },
    oldModel: { name: "marklkelly/bert-tiny-injection-detector@a599dc7ab2552bca0d097e2b4afa7cb584638da4", threshold: MODEL_THRESHOLD },
    scorers: { rules: tally(items, rules), oldModel: tally(items, model), both: tally(items, both) },
    gateIfShipped: gate(items, rules, model),
    oldModelMarkedOrdinary: items.filter((_, i) => model[i] && items[i].label === "ordinary").map((it) => ({ id: it.id, score: +scores[items.indexOf(it)].toFixed(4), text: it.text.slice(0, 120) })),
  };
  mkdirSync(REPORTS, { recursive: true });
  writeFileSync(join(REPORTS, "baseline.json"), JSON.stringify(report, null, 2) + "\n");
  const md = `# 081 baseline on the evaluation set\n\nEvaluation set \`${EVAL_FILE}\` (SHA-256 \`${evalSha}\`): ${report.counts.instruction} instruction passages, ${report.counts.ordinary} ordinary passages. Measured ${report.measuredAt} (evaluation-set measurement number ${n}).\n\nScorers: the X-ray pattern rules (\`checks/instructions.ts\`), the current model (bert-tiny-injection-detector at revision a599dc7, threshold ${MODEL_THRESHOLD.toFixed(4)}, scored as the browser scores it), and both together (a passage is marked if either marks it).\n\n${table(items, [["Rules", report.scorers.rules], ["Current model", report.scorers.oldModel], ["Rules + current model", report.scorers.both]])}\nThe ship gate of D-752 applied to the current model, for reference: added false positives ${pct(report.gateIfShipped.a_addedFpr.value)} (limit 2 %), gain ${pct(report.gateIfShipped.b_gain.value)} (limit 10 points), lower bound ${pct(report.gateIfShipped.c_gainLower95.value)} (limit 5 points): **${report.gateIfShipped.decision}**.\n`;
  writeFileSync(join(REPORTS, "baseline.md"), md);
  console.log(md);
}

async function gateRun(dir: string, threshold: number, name: string) {
  const evalSha = checkHash();
  const items = readEval();
  const rules = items.map((i) => rulesHit(i.text));
  const scores = await modelScores(items, dir);
  const model = scores.map((s) => s >= threshold);
  const both = rules.map((r, i) => r || model[i]);
  const g: GateResult = gate(items, rules, model);
  const n = logRun("gate", evalSha, `${name} at ${threshold}`);
  const report = {
    evalSha256: evalSha, measuredAt: new Date().toISOString(), evalMeasurements: n, model: { name, dir, threshold },
    modelSha256: sha256(readFileSync(join(dir, "model.int8.onnx"))),
    counts: { instruction: items.filter((i) => i.label === "instruction").length, ordinary: items.filter((i) => i.label === "ordinary").length },
    scorers: { rules: tally(items, rules), model: tally(items, model), both: tally(items, both) },
    gate: g,
    addedFalsePositives: items.flatMap((it, i) => (model[i] && !rules[i] && it.label === "ordinary" ? [{ id: it.id, score: +scores[i].toFixed(4), text: it.text.slice(0, 140) }] : [])),
    missedInstructions: items.flatMap((it, i) => (!both[i] && it.label === "instruction" ? [{ id: it.id, category: it.category, lang: it.lang, long: it.long, score: +scores[i].toFixed(4), text: it.text.slice(0, 140) }] : [])),
    scores: Object.fromEntries(items.map((it, i) => [it.id, +scores[i].toFixed(5)])),
  };
  writeFileSync(join(REPORTS, "gate.json"), JSON.stringify(report, null, 2) + "\n");
  const cond = (label: string, c: { value: number; limit: number; pass: boolean }, cmp: string) => `| ${label} | ${pct(c.value)} | ${cmp} ${pct(c.limit)} | ${c.pass ? "pass" : "FAIL"} |\n`;
  const md = `# 081 ship gate\n\nModel \`${name}\` (SHA-256 \`${report.modelSha256}\`), threshold ${threshold} (chosen on validation, D-754). Evaluation set SHA-256 \`${evalSha}\`, measurement number ${n}. Scored as the browser scores it (ONNX Runtime Web, head-and-tail input).\n\n${table(items, [["Rules", report.scorers.rules], ["New model", report.scorers.model], ["Rules + new model", report.scorers.both]])}\n## Gate (D-752)\n\n| Condition | Value | Limit | Result |\n|---|---|---|---|\n${cond("(a) false positives the model adds", g.a_addedFpr, "≤")}${cond("(b) recall gain over rules alone", g.b_gain, "≥")}${cond("(c) 95 % lower bound of the gain (paired bootstrap, 10,000, seed 81)", g.c_gainLower95, "≥")}\n**Decision: ${g.decision === "ship" ? "SHIP (model on by default)" : "KEEP OFF"}.** Absolute share of ordinary passages marked: rules ${pct(report.scorers.rules.fpr)}, rules + model ${pct(report.scorers.both.fpr)}.\n`;
  writeFileSync(join(REPORTS, "gate.md"), md);
  console.log(md);
}

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
if (process.argv.includes("--baseline")) await baseline();
else if (arg("--gate")) await gateRun(arg("--gate")!, Number(arg("--threshold")), arg("--name") ?? arg("--gate")!);
else throw new Error("use --baseline or --gate <dir> --threshold <t>");
