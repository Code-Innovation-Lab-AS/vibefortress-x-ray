# Quickstart: 082

```bash
# 0. environment (once)
mkdir -p .local/xray-train && python3 -m venv .local/xray-train/venv && .local/xray-train/venv/bin/pip install -r scripts/xray-model/requirements.txt
PY=".local/xray-train/venv/bin/python -I"
# 1. freeze eval v2 (author's file from the separate session)
pnpm tsx scripts/xray-model-v2.ts --check-eval-v2 <path>/eval-v2.jsonl --freeze
pnpm tsx scripts/xray-model-v2.ts --dev-rules
# 2. data
$PY scripts/xray-model/v2/fetch.py
$PY scripts/xray-model/v2/corpus.py --round 1 --seed 82
$PY scripts/xray-model/v2/train.py --arch tiny --round 1 --name r1
$PY scripts/xray-model/v2/mine.py --model .local/xray-train/runs/r1 ; $PY scripts/xray-model/v2/mof.py --model .local/xray-train/runs/r1
#    (labeller and MOF writer subagents fill scripts/xray-model/v2/written/)
$PY scripts/xray-model/v2/corpus.py --round 2 --seed 82
# 3. candidates
$PY scripts/xray-model/v2/train.py --arch tiny --round 2 --name cand1
$PY scripts/xray-model/v2/trim_vocab.py && $PY scripts/xray-model/v2/train.py --arch mmbert --round 2 --name cand2
$PY scripts/xray-model/v2/export.py --run cand1 ; $PY scripts/xray-model/v2/export.py --run cand2
pnpm tsx scripts/xray-model-v2.ts --dev .local/xray-train/export/cand1 --name cand1   # thresholds from the INT8 file
# 4. one measurement each (refuses a second)
pnpm tsx scripts/xray-model-v2.ts --gate .local/xray-train/export/cand1 --name cand1
pnpm tsx scripts/xray-model-v2.ts --gate .local/xray-train/export/cand2 --name cand2
```
