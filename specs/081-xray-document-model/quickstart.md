# Quickstart: X-ray document instruction model

Prerequisites: `pnpm install`; Python environment (once): `uv venv --python 3.12 .local/xray-train/venv && uv pip install --python .local/xray-train/venv/bin/python -r scripts/xray-model/requirements.txt`.

1. **Evaluation set integrity** — `pnpm vitest run tests/unit/xray-model-evalset.test.ts` → passes: minimums, licences, hash.
2. **Baseline** — with the old model in `.cache/xray-engines/model/a599dc7ab2552bca0d097e2b4afa7cb584638da4/`: `pnpm tsx scripts/xray-model-measure.ts --baseline` → `reports/baseline.md` with rules, old model, both.
3. **Corpus** — `.local/xray-train/venv/bin/python scripts/xray-model/corpus.py --seed 81` → `.local/xray-train/data/corpus.jsonl`; run twice, same SHA-256; leakage check prints 0 hits.
4. **Train and calibrate** — `.local/xray-train/venv/bin/python scripts/xray-model/train.py --seed 81` → `.local/xray-train/runs/<name>/` and `reports/validation.json` with the threshold.
5. **Export** — `.local/xray-train/venv/bin/python scripts/xray-model/export.py --run <name>` → INT8 ONNX, parity counts, publish folder `.local/xray-train/publish/`.
6. **Gate** — `pnpm tsx scripts/xray-model-measure.ts --gate .local/xray-train/publish --threshold <t>` → `reports/gate.md` with the decision.
7. **Ship (gate passed)** — copy the publish folder into `.cache/xray-engines/model/<version>/`, `pnpm tsx scripts/xray-engines.ts --update`, `pnpm vitest run tests/unit/xray-model.test.ts` → real-model test passes its budget; build the site and check it in the browser (desktop, 375 px, dark).
8. **Kept off (gate failed)** — `pnpm vitest run tests/unit/xray-*` passes unchanged; reports explain the numbers.
