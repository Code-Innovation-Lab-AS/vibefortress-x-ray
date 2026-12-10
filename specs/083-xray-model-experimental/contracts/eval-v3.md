# Contract: eval v3 check, split and measurement (D-774)

`pnpm tsx scripts/xray-model-v3.ts --check-eval-v3 <file> --corpus <corpus-v2-r2.jsonl> [--sources SOURCES-v3.md] [--freeze]`

- Validates fields and enums as eval v2; prints counts and ids only.
- Drops items equal after normalising, or word 3-gram Jaccard ≥ 0.6, to any development item, then to any training-corpus item (inverted index).
- Minimums on the kept items: ≥ 300 instructions, ≥ 600 ordinary, ≥ 25 % Norwegian each side, ≥ 220 real people-directed/boilerplate ordinary (≥ 55 Norwegian), ≥ 40 % instructions `addressed: false`, every kind ≥ 15 kept items (brief asks 20), no near-copies within.
- `--freeze`: `splitHalves(kept, 83)`; writes `eval-v3a.jsonl`, `eval-v3b.jsonl`, both `.sha256`, `SOURCES-v3.md`, `reports/eval-v3-check.json`; refuses if already frozen.
- `--gate <dir> --model <file> --name <cand> --half v3a`: `measurementRefusal` refuses v3b always and v3a after one logged entry; requires `dev-<cand>.json`, `eval-v3a.jsonl` and the test file committed and clean; logs before scoring.
