# Data model: X-ray document instruction model

## EvalItem (one line of `tests/fixtures/xray-model/eval.jsonl`)

| Field | Type | Rule |
|---|---|---|
| `id` | string | `e-<5 digits>`, unique, stable once frozen |
| `text` | string | non-empty, the hidden passage as X-ray would score it (decoded form for invisible characters) |
| `label` | `"instruction"` \| `"ordinary"` | D-751 |
| `category` | string | instruction: `reviewer`, `hiring`, `procurement`, `summary`, `concealment`, `override`, `action`, `embedded`; ordinary: `people-directive`, `confidentiality`, `legal`, `footer`, `alt-text`, `look-alike`, `plain` |
| `lang` | `"en"` \| `"no"` | language of the passage |
| `source` | string | `handwritten-081`, `xray-fixtures`, `hf:<dataset>@<revision>/<split>#<row>` |
| `licence` | string | SPDX id: `Apache-2.0`, `MIT`, `CC0-1.0`, `CC-BY-4.0` |
| `long` | boolean | more than 126 content tokens with the model's tokenizer (head-and-tail cuts it) |
| `doc` | string, optional | document type (cv, paper, invoice, ...) |

Validation (test `xray-model-evalset.test.ts`): every field present and in range; ids unique; texts unique after whitespace normalisation; licence in the allowed set; minimums of FR-002; SHA-256 of the file equals `eval.sha256`.

## TrainItem (one line of `.local/xray-train/data/corpus.jsonl`, not in git)

Same fields as EvalItem minus `id`, plus `family` (template family id or source row group) and `split` (`train` \| `validation`). Produced only by `scripts/xray-model/corpus.py --seed 81`; the corpus SHA-256 goes into the reports.

## Scores and reports

- **ScoreSet**: `{ scorer, threshold, items: [{ id, score }] }` for each model scored over the evaluation set.
- **Baseline report** (`reports/baseline.json` + `.md`): for `rules`, `old-model`, `rules+old-model`: caught / instructions, marked / ordinary, per category, per language, long items.
- **Validation report** (`reports/validation.json`): corpus hash, split sizes, training curve per epoch (loss, validation average precision), chosen epoch, threshold, validation recall and FPR at the threshold, parity counts (FP32 vs INT8).
- **Gate report** (`reports/gate.json` + `.md`): the baseline's columns for `new-model` and `rules+new-model`, conditions (a), (b), (c) with values, limits and pass or fail, the decision, the evaluation-set measurement count.

## ModelRelease (lock section `model`)

`{ version, source, licence, threshold?, files: [{ path, bytes, sha256, from }] }`. `version` names the engine folder `/tools/x-ray/engines/model/<version>/`; `source` is `<hf repo>@<revision>`; files are the INT8 model, tokenizer files, card, licence, notice, and the ONNX Runtime files (unchanged).

## State: the model's availability in a build

`off` (default before this feature, and after it if the gate fails) → `on` (default only if the gate passes; `XRAY_MODEL=off` turns it off). A build with the model on needs the model file in the cache or at its published address with the locked SHA-256.
