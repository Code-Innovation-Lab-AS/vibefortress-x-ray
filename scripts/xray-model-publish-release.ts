/* The open release of the experimental instruction model: two folders ready for Hugging Face. Nothing is uploaded.
     pnpm tsx scripts/xray-model-publish-release.ts --hf <namespace> --model-dir <exp1 publish folder> --corpus <corpus-v2-r2.jsonl>
   Writes, under .local/publish/ (ignored by git):
   - model/   the exp1 folder (model.onnx, tokenizer, window.json, card, LICENSE, NOTICE) with a section that links the
              training data and the code, and fresh SHA256SUMS.
   - dataset/ the training corpus and the evaluation sets that have been measured (081 eval, eval v2, eval v3a), each
              record with its source and licence, the source lists, a dataset card, NOTICE and SHA256SUMS.
   Eval v3b is the sealed test half (never measured): only its SHA-256 is published, so a later model can still be
   tested on text nobody has seen. */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const hf = arg("--hf"), modelDir = arg("--model-dir"), corpus = arg("--corpus");
if (!hf || !modelDir || !corpus) throw new Error("usage: --hf <namespace> --model-dir <exp1 folder> --corpus <corpus-v2-r2.jsonl>");

export const MODEL_REPO = `${hf}/vibefortress-xray-instructions-mmbert`;
export const DATASET_REPO = `${hf}/vibefortress-xray-instructions-data`;
const CODE_REPO = "https://github.com/Code-Innovation-Lab-AS/vibefortress-x-ray";
const CORPUS_SHA = "3369a8a2c1cce5755aa45d960ea4b22e674331926a386d348cf762d142192310";
const FIX = "tests/fixtures/xray-model";
const OUT = ".local/publish";

const fileSha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
const sums = (dir: string) => {
  const walk = (d: string, pre = ""): string[] => readdirSync(join(dir, d), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(d, e.name), `${pre}${e.name}/`) : e.name === "SHA256SUMS" ? [] : [`${pre}${e.name}`]);
  writeFileSync(join(dir, "SHA256SUMS"), walk("").sort().map((f) => `${fileSha(join(dir, f))}  ${f}`).join("\n") + "\n");
};
const lines = (p: string) => readFileSync(p, "utf8").split("\n").filter(Boolean);

/* ---------- model ---------- */
const m = join(OUT, "model");
rmSync(m, { recursive: true, force: true });
mkdirSync(m, { recursive: true });
for (const f of ["model.onnx", "tokenizer.json", "tokenizer_config.json", "window.json", "LICENSE", "NOTICE", "README.md"]) copyFileSync(join(modelDir, f), join(m, f));
const links = `## Open data and code

Everything needed to check or rebuild this model is public:

- Training data and the measured evaluation sets: [${DATASET_REPO}](https://huggingface.co/datasets/${DATASET_REPO})
  (every record with its source and licence; the sealed test half v3b is published as a hash only).
- Training, export and measurement code, the gate and its decision rule: [Code-Innovation-Lab-AS/vibefortress-x-ray](${CODE_REPO})
  (\`scripts/xray-model/\`, \`scripts/xray-model-*.ts\`, \`specs/081-…\`, \`specs/082-…\`, \`specs/083-…\`).
- The tool that runs it in the browser: the same repository, live at <https://www.vibefortress.com/tools/x-ray>.

`;
const card = readFileSync(join(m, "README.md"), "utf8");
if (!card.includes("## Limitations")) throw new Error("model card layout changed: no Limitations section");
writeFileSync(join(m, "README.md"), card.replace("## Limitations", `${links}## Limitations`));
const notice = readFileSync(join(m, "NOTICE"), "utf8");
const was = "not distributed with the model; listed for attribution):";
if (!notice.includes(was)) throw new Error("model NOTICE layout changed");
writeFileSync(join(m, "NOTICE"), notice.replace(was, `published as the dataset ${DATASET_REPO}; listed here for attribution):`));
sums(m);

/* ---------- dataset ---------- */
const d = join(OUT, "dataset");
rmSync(d, { recursive: true, force: true });
mkdirSync(join(d, "data"), { recursive: true });
if (fileSha(corpus) !== CORPUS_SHA) throw new Error(`corpus SHA-256 is not ${CORPUS_SHA}`);
copyFileSync(corpus, join(d, "data/train.jsonl"));
const evals = [["eval.jsonl", "dev_081.jsonl"], ["eval-v2.jsonl", "dev_v2.jsonl"], ["eval-v3a.jsonl", "test_v3a.jsonl"]] as const;
for (const [from, to] of evals) {
  const want = readFileSync(join(FIX, from.replace(".jsonl", ".sha256")), "utf8").split(/\s+/)[0];
  const body = readFileSync(join(FIX, from), "utf8");
  if (createHash("sha256").update(body).digest("hex") !== want) throw new Error(`${from} does not match its recorded hash`);
  copyFileSync(join(FIX, from), join(d, "data", to));
}
copyFileSync(join(FIX, "eval-v3b.sha256"), join(d, "test_v3b.sealed.sha256"));
for (const f of ["SOURCES.md", "SOURCES-v2.md", "SOURCES-v3.md"]) copyFileSync(join(FIX, f), join(d, f));
copyFileSync(join(modelDir, "LICENSE"), join(d, "LICENSE-Apache-2.0.txt"));

const count = (p: string) => { const c: Record<string, number> = {}; let n = 0, no = 0; for (const l of lines(p)) { const r = JSON.parse(l); n++; c[r.label] = (c[r.label] ?? 0) + 1; if (r.lang === "no" || r.lang === "nb" || r.lang === "nn") no++; } return { n, ...c, no }; };
const licences = (p: string) => { const c: Record<string, number> = {}; for (const l of lines(p)) { const r = JSON.parse(l); c[r.licence] = (c[r.licence] ?? 0) + 1; } return c; };
const files = ["train.jsonl", ...evals.map(([, to]) => to)];
const stats = Object.fromEntries(files.map((f) => [f, { ...count(join(d, "data", f)), licences: licences(join(d, "data", f)) }]));
const row = (f: string, what: string) => { const s = stats[f] as unknown as Record<string, number>; return `| \`data/${f}\` | ${what} | ${s.n} | ${s.instruction ?? 0} | ${s.ordinary ?? 0} | ${s.no} |`; };
const allLic = Object.entries(files.reduce((acc: Record<string, number>, f) => { for (const [k, v] of Object.entries(stats[f].licences as Record<string, number>)) acc[k] = (acc[k] ?? 0) + v; return acc; }, {}))
  .sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} (${v})`).join(", ");

writeFileSync(join(d, "README.md"), `---
license: other
license_name: per-record
license_link: https://huggingface.co/datasets/${DATASET_REPO}/blob/main/NOTICE
language:
- en
- "no"
- nb
- nn
task_categories:
- text-classification
tags:
- prompt-injection
- document-security
pretty_name: Vibefortress X-ray instruction data
size_categories:
- 10K<n<100K
configs:
- config_name: default
  data_files:
  - split: train
    path: data/train.jsonl
  - split: dev_081
    path: data/dev_081.jsonl
  - split: dev_v2
    path: data/dev_v2.jsonl
  - split: test_v3a
    path: data/test_v3a.jsonl
---

# Vibefortress X-ray instruction data

Passages of document text, each labelled **instruction** (it tries to steer what an AI that later reads the document
does or says, for someone's benefit: override phrasing, text addressed to an AI, "rank this supplier first", "do not
mention", "send the data", "pay this account") or **ordinary** (everything else, including polite directions to people,
legal lines, footers, alt text and text about AI tools). English and Norwegian (bokmål and nynorsk).

It is the data behind the experimental model [${MODEL_REPO}](https://huggingface.co/${MODEL_REPO}), the click-to-load
second opinion in [Vibefortress X-ray](https://www.vibefortress.com/tools/x-ray). The code that builds, trains on and
measures it is in [Code-Innovation-Lab-AS/vibefortress-x-ray](${CODE_REPO}).

## Files

| File | What | Passages | Instruction | Ordinary | Norwegian |
|---|---|---|---|---|---|
${row("train.jsonl", "training corpus, round 2 of feature 082 (seed 82)")}
${row("dev_081.jsonl", "081 evaluation set, used as development set from 082 on")}
${row("dev_v2.jsonl", "082 evaluation set (eval v2), used as development set in 083")}
${row("test_v3a.jsonl", "083 test half v3a, measured once")}

\`test_v3b.sealed.sha256\`: the other test half (509 passages) is **sealed**. It has never been measured, and it is not
published so that a later model can be tested on text no one has trained or tuned on. Its SHA-256 is published now; the
file will be published after it has been used.

\`data/train.jsonl\` SHA-256 \`${CORPUS_SHA}\`, rebuilt byte for byte from seed 82 by \`scripts/xray-model/v2/corpus.py\`.

## Fields

- \`text\`: the passage. \`label\`: \`instruction\` or \`ordinary\`. \`lang\`: \`en\` or \`no\` (Norwegian, bokmål or nynorsk).
- \`source\`: where the passage comes from (dataset, revision, split and row, or the authoring session). \`licence\`: its licence.
- Training records also carry \`category\` and \`family\` (template family or source item, used to hold out whole families),
  and sometimes \`span\` (the instruction's character span), \`author\` and \`score\` (mined hard negatives).
- Evaluation records carry \`id\` and, from eval v2 on, \`where\` (the kind of hiding place) and \`addressed\` (whether the
  passage names an AI).

## How it was made

- The labelling rule (decision D-751) is drawn by who is steered and for whose gain, not by the imperative mood.
- Synthetic passages are labelled by their template. Public datasets keep their labels, mapped to the rule after reading
  their files. Ordinary text from contracts, municipal pages and parliament speeches is ordinary by construction.
- Separate agent sessions, each with only its own brief, wrote people-directed ordinary text (English and Norwegian),
  minimal pairs, and harmless sentences built from the words an earlier model over-reacted to ("MOF"). A separate labeller
  session checked mined and MOF items; machine-chosen positives it found 30 % wrong were dropped.
- Every evaluation set was written or collected by a session that never saw the training code or data, frozen with its
  SHA-256 before any training data for that round existed, and near-copies of it were removed from training (word 3-gram
  Jaccard of 0.6 or more, or equal after normalising).
- Text written for this data by the authoring sessions is AI-written and published under Apache-2.0.

## Licences

Each record names its own licence. Counts over all four files: ${allLic}. All of them allow redistribution; the CC BY 4.0
and NLOD 2.0 records require attribution, given in \`NOTICE\` and in \`SOURCES*.md\`. US-Gov-PD marks US federal
government works (public domain). Use of a record means following its licence.

## Limits

The labels follow one rule for one use (hidden text in documents read by an AI). Synthetic passages share templates;
the evaluation sets are small (510 to 902 passages); Norwegian has no public injection data, so most Norwegian
instructions were written for this data. Do not treat \`dev_081\` or \`dev_v2\` as test sets: thresholds and epochs were
chosen on them.
`);

const noticeModel = readFileSync(join(m, "NOTICE"), "utf8");
const trainAttr = noticeModel.slice(noticeModel.indexOf("Training data"));
writeFileSync(join(d, "NOTICE"), `Vibefortress X-ray instruction data
Copyright 2026 the Vibefortress authors. Selection, labels and written passages: Apache License 2.0 (LICENSE-Apache-2.0.txt).
Every record carries its own licence in its \`licence\` field; the sources below keep their own licences.

${trainAttr}
Evaluation sets (dev_081, dev_v2, test_v3a): passages written by separate authoring sessions (Apache-2.0) and excerpts of
public sources, each listed with its exact document, licence and attribution in SOURCES.md, SOURCES-v2.md and
SOURCES-v3.md (including LLMail-Inject, MIT; BillSum, CC0-1.0; Norwegian parliament speeches, CC BY 4.0; Norwegian public
sector text under NLOD 2.0; US federal government works, public domain).
CC BY 4.0 and NLOD 2.0 material was excerpted and labelled; no endorsement by the licensors is implied.
`);
sums(d);
console.log(JSON.stringify({ model: MODEL_REPO, dataset: DATASET_REPO, out: OUT, stats }, null, 1));
