# Quickstart: 083 validation

```bash
PY=".local/xray-train/venv/bin/python -I"
pnpm vitest run tests/unit/xray-model-v3.test.ts tests/unit/xray-model-v2.test.ts --maxWorkers=1
pnpm tsx scripts/xray-model-v3.ts --check-eval-v3 <author file> --corpus .local/xray-train/082-data/corpus-v2-r2.jsonl
$PY scripts/xray-model/v3/trim_vocab.py --target 40000 [--layers 12]
$PY scripts/xray-model/v3/train.py --base .local/xray-train/mmbert-trim40 --name l22
$PY scripts/xray-model/v3/export.py --run <chosen>
$PY scripts/xray-model/v3/score_dev.py --run <chosen> --window 254
pnpm tsx scripts/xray-model-v3.ts --parity .local/xray-train/export/<chosen> --model model.v1.onnx --fp32 .local/xray-train/export/<chosen>/dev-fp32-254.json
pnpm tsx scripts/xray-model-v3.ts --dev .local/xray-train/export/<chosen> --model <file> --name <cand>
pnpm tsx scripts/xray-model-v3.ts --gate .local/xray-train/export/<chosen> --model <file> --name <cand> --half v3a   # once
pnpm tsx scripts/xray-model-v3.ts --decide --name <cand> --parity-file specs/083-xray-model-experimental/reports/parity-….json
```

Expected: tests pass; v3b refused; one log entry; decision per D-772. Page: `XRAY_MODEL=on pnpm build:site` (or default build if experimental-default), open `/tools/x-ray`, load the model by click, check the Experimental label, disclaimer, separate chip, headline unchanged; desktop, 375 px, dark.
