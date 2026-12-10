# Data model: 083

## Development set (FR-001)
`tests/fixtures/xray-model/eval.jsonl` (081, 748, no `where`/`addressed`) + `eval-v2.jsonl` (082, 902), unchanged, hashes checked. `readDev()` returns both with `set: "081" | "v2"`. `reports/dev-rules.json`: `{ id: rulesHit }` for all 1,650 (TS rules, for Python early stopping).

## Eval v3 item and halves (FR-003..FR-005)
Same fields as an eval v2 item (`id` `v3-NNNNN`, text, label, category, lang, where, channel?, addressed, real, source, licence, doc?, long). Stratum = label × lang × concealed/human. `eval-v3a.jsonl` + `eval-v3a.sha256`; `eval-v3b.jsonl` + `eval-v3b.sha256` (SEALED). `reports/eval-v3-check.json`: counts, dropped ids, minimums, split counts. `reports/eval-v3a-log.json`: `[{at, candidate, half: "v3a", evalSha256, modelSha256, threshold}]`, at most one entry.

## Trimmed base (R1, R2)
`.local/xray-train/mmbert-trim40/` (22 layers) and `mmbert-trim40-l12/` (12 layers): `config.json`, `model.safetensors`, tokenizer files. `reports/trim.json`.

## Run (R3)
`.local/xray-train/runs/<name>/` + `reports/train-<name>.json`: recipe, corpus SHA-256, history (per half epoch: loss, development threshold, gain, Norwegian gain, quiet gain, model-alone recall), best step. `reports/layers.json`: D-775 inputs and choice.

## Export and variants (R4)
`.local/xray-train/export/<cand>/`: `model.fp32.onnx`, `model.v1.onnx`, `model.v2.onnx`, `model.v3.onnx`, tokenizer files, `window.json` `{ window, pool, ids: {pad, cls, sep}, fixed: false }`. `dev-fp32-<window>.json` `{ window, items: { id: number[] } }` (PyTorch window probabilities). `reports/parity-<variant>-<window>-<pool>.json`, `reports/compression.json` (D-776 choice).

## Candidate record (FR-007)
`reports/dev-<cand>.json`: model file and SHA-256, bytes, development hashes, `chosen: {window, pool, threshold}`, the four combinations' numbers, per-id scores. Committed before the measurement.

## Gate report and decision
`reports/gate-<cand>.{json,md}` (conditions a, b, c, d, f-a, f-b; breakdowns by lang, where, addressed, category, long; added and missed ids), `reports/decision.json` + `decision.md` (D-772 outcome).

## Page model (FR-016)
`Finding.instruction.model = { score, name, flagged }` (flagged = score ≥ the shipped threshold); `likely` and `countsInHeadline` from rules only.
