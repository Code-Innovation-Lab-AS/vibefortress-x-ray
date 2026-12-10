/* 083 (T024, FR-017, FR-021): the publish folder for the owner. Nothing is uploaded.
     pnpm tsx scripts/xray-model-publish-v3.ts --cand <name> --dir <export dir> --model <file> [--parity <reports/parity-….json>]
   Writes .local/xray-train/publish/<name>/: model.onnx, tokenizer.json, tokenizer_config.json, window.json (window,
   pooling, threshold, ids), README.md (scripts/xray-model/v3/card.md filled with the measured numbers and the
   disclaimer), LICENSE (Apache-2.0), NOTICE, SHA256SUMS. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256 } from "./xray-model-lib";

const REPORTS = "specs/083-xray-model-experimental/reports";
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const cand = arg("--cand")!, dir = arg("--dir")!, model = arg("--model")!;
const dev = JSON.parse(readFileSync(join(REPORTS, `dev-${cand}.json`), "utf8"));
const gatePath = join(REPORTS, `gate-${cand}.json`);
const gate = existsSync(gatePath) ? JSON.parse(readFileSync(gatePath, "utf8")) : null;
const trimFile = join(REPORTS, "trim.json");
const trim = JSON.parse(readFileSync(trimFile, "utf8"));
const layers = JSON.parse(readFileSync(join(REPORTS, "layers.json"), "utf8"));
const compression = JSON.parse(readFileSync(join(REPORTS, "compression.json"), "utf8"));
const parity = arg("--parity") ? JSON.parse(readFileSync(arg("--parity")!, "utf8")) : null;
const train = JSON.parse(readFileSync(join(REPORTS, `train-${layers.choice}.json`), "utf8"));
const win = JSON.parse(readFileSync(join(dir, "window.json"), "utf8"));

const out = join(".local/xray-train/publish", cand);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copyFileSync(join(dir, model), join(out, "model.onnx"));
for (const f of ["tokenizer.json", "tokenizer_config.json"]) copyFileSync(join(dir, f), join(out, f));
const settings = { window: dev.chosen.window, pool: dev.chosen.pool, threshold: dev.chosen.threshold, ids: win.ids };
writeFileSync(join(out, "window.json"), JSON.stringify(settings) + "\n");
copyFileSync("site/src/xray/LICENSE", join(out, "LICENSE"));
copyFileSync("scripts/xray-model/v3/MODEL_NOTICE.txt", join(out, "NOTICE"));

const pct = (x: number) => `${(100 * x).toFixed(1)} %`;
const pts = (x: number) => `${(100 * x).toFixed(1)} points`;
const table = gate ? ["| | Condition | Value | Limit | Result |", "|---|---|---|---|---|",
  ...([["a", "ordinary passages the model adds", gate.gate.a, "≤"], ["b", "gain over pattern rules", gate.gate.b, "≥"], ["c", "95 % lower bound of the gain", gate.gate.c, "≥"],
    ["d", "gain on instructions naming no AI", gate.gate.d, "≥"], ["f-a", "Norwegian: ordinary passages added", gate.gate.fa, "≤"], ["f-b", "Norwegian: gain", gate.gate.fb, "≥"]] as const)
    .map(([k, l, c, cmp]) => { const f = cmp === "≥" ? pts : pct; return `| ${k} | ${l}${c.count !== undefined && c.n ? ` (${c.count}/${c.n})` : ""} | ${f(c.value)} | ${cmp} ${f(c.limit)} | ${c.pass ? "pass" : "fail"} |`; })].join("\n") : "_Not measured yet._";
const fill: Record<string, string> = {
  VOCAB: String(trim.kept_vocab), LAYERS: String(layers.choice === "l12" ? 12 : 22), PASSAGES: String(train.passages), CORPUS_SHA: train.corpus_sha256,
  VARIANT: compression.description ?? compression.choice, MB: (statSync(join(out, "model.onnx")).size / 1e6).toFixed(1), MODEL_SHA: sha256(readFileSync(join(out, "model.onnx"))),
  WINDOW: String(settings.window), POOL: settings.pool === "smooth" ? "smoothmax (log of the mean of the window odds)" : "the highest window score", THRESHOLD: settings.threshold.toFixed(6),
  V3A_ITEMS: gate ? String(Object.keys(gate.scores).length) : "?", GATE_TABLE: table, RESULT: gate ? (gate.gate.pass ? "passed gate v3" : "did not pass gate v3") : "not measured",
  VNNI_NOTE: `This export was measured on Apple silicon (arm64) only; x86 without VNNI was not tested.${parity ? ` Against the FP32 model, ${parity.flips} of 1,650 development passages changed side of the threshold (largest window difference ${parity.maxWindowDiff}).` : ""}`,
};
let card = readFileSync("scripts/xray-model/v3/card.md", "utf8");
for (const [k, v] of Object.entries(fill)) card = card.replaceAll(`{{${k}}}`, v);
if (/\{\{/.test(card)) throw new Error("card has unfilled fields");
writeFileSync(join(out, "README.md"), card);
const files = ["model.onnx", "tokenizer.json", "tokenizer_config.json", "window.json", "README.md", "LICENSE", "NOTICE"];
writeFileSync(join(out, "SHA256SUMS"), files.map((f) => `${sha256(readFileSync(join(out, f)))}  ${f}`).join("\n") + "\n");
console.log(`publish folder ${out}: ${files.length} files, model ${fill.MB} MB`);
