# Implementation Plan: X-ray instruction model, third attempt (experimental, advisory)

**Branch**: `claude/xray-model-083-5d0263` (spec directory `083-xray-model-experimental`) | **Date**: 2026-12-06 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/083-xray-model-experimental/spec.md`

## Summary

Gate v3 (one output, no weak tier, relative (d), threshold at 1 % on the combined development set) is code with tests before eval v3 exists (done: `daf3ed18`). A separate session writes eval v3; the checker drops near-copies of development and training items and seals it in two halves. Meanwhile the 082 corpus round 2 trains a smaller mmBERT: vocabulary trimmed by frequency to about 40k tokens, the full 22 layers and the bottom 12 layers trained on the same recipe (lower learning rate, 10 % warm-up, label smoothing, evaluation twice per epoch, early stopping on development gain), one picked by D-775. Three compression variants are scored in ONNX Runtime Web against PyTorch FP32 and one picked by D-776; window and pooling are picked by D-777; the threshold is fixed on the chosen file and committed; v3a is measured once; D-772 decides. The page gets an "Experimental model" mark kept apart from rule marks and out of the headline, with a disclaimer, behind a click (default build if the gate passes, `XRAY_MODEL=on` otherwise).

## Technical Context

**Language/Version**: TypeScript (Node 22, `tsx`) for everything that decides a number (rules, tokenizer, windows, runtime, gate) and for the page; Python 3.12 in the 081 venv (linked as `.local/xray-train/venv`) for trimming, training, export and quantisation.

**Primary Dependencies**: existing `onnxruntime-web` 1.31.1, `@huggingface/tokenizers`; Python torch 2.9.1, transformers 4.57.6 (ModernBERT), tokenizers, onnx, onnxruntime 1.23.2 (`quantize_dynamic`, `quantize_static`, `MatMulNBitsQuantizer`). No new package.

**Storage**: in git: `tests/fixtures/xray-model/eval-v3a.jsonl`, `eval-v3b.jsonl`, their `.sha256`, `SOURCES-v3.md`; scripts; reports in `specs/083-xray-model-experimental/reports/`. Out of git (`.local/xray-train/`): links to the 082 downloads, data and trimmed base; new trimmed base `mmbert-trim40`, runs, exports, publish folder.

**Testing**: vitest, one worker: `tests/unit/xray-model-v3.test.ts` (gate, threshold, split, refusal, near-copies, hashes, window parity with the Python side for the mmBERT tokenizer), the X-ray unit tests touched by the page change; Python scripts check their own determinism and parity. Browser check with the built-in browser.

**Target Platform**: training on this Mac (arm64, 8 GB), CPU, one heavy process at a time. Inference: ONNX Runtime Web WebAssembly, in Node for measurement and in the page's model worker.

**Project Type**: offline ML scripts plus the existing website tool (`site/src/xray/`).

**Performance Goals**: training ≤ 45 min per epoch (22 layers; 082 measured 0.93 s per batch of 16 → 41 min per epoch), about 25 min (12 layers); browser scoring of a long example document recorded, per-file cap by D-777.

**Constraints**: file ≤ 60 MB (target 40 MB); ≤ 2 development flips; model files never in git; eval v3 passages never printed by this session; v3b never measured.

**Scale/Scope**: development set 1,650 passages; corpus 41,121 passages (42,040 windows at 254 tokens); eval v3 about 1,000 → about 500 per half.

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I. Spec Kit only | specify, clarify (D-772..D-777), plan, tasks, analyze, implement in `specs/083-xray-model-experimental/` | Pass |
| II. One scan / Mantis | Not touched | N/A |
| III. Local first | Training offline; inference in the visitor's browser after a click; no server call | Pass |
| IV. Evidence or drop | Gate fixed before eval v3; one measurement; development numbers labelled optimistic | Pass |
| V. Small context | Long runs in the background with logs; eval v3 never printed | Pass |
| VI. Privacy | Public or written data with made-up names | Pass |
| VII. Verified by running it | Unit tests one worker; measurement in the browser runtime; browser check desktop/375 px/dark | Pass |
| VIII. Never blocking | The model only adds an advisory mark, never changes the headline | Pass |
| IX. Supply chain | Base model pinned (082 R1); model files SHA-256-pinned in the engine lock; nothing precached | Pass |
| 8 GB | 22-layer training at batch 16 measured in 082 (fits); 12-layer smaller; author session runs no heavy work | Pass |

## Project Structure

### Documentation (this feature)

```text
specs/083-xray-model-experimental/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md
├── contracts/ (gate-v3.md, eval-v3.md, compression.md, page-model.md)
├── checklists/requirements.md
└── reports/   # dev-rules.json, trim.json, train-*.json, layers.json, parity-*.json, compression.json, dev-<cand>.json,
               # browser-time.json, eval-v3-check.json, eval-v3a-log.json, gate-<cand>.{json,md}, decision.{json,md}
```

### Source Code (repository root)

```text
tests/fixtures/xray-model/eval-v3a.jsonl, eval-v3b.jsonl, *.sha256, SOURCES-v3.md
site/src/xray/checks/instructions-model.ts   # + poolSmoothmax; v3 model constants (window, pool, threshold, cap); merge rule: separate mark
site/src/xray/core/types.ts, verdict.ts       # model mark kept out of `likely` and the headline (D-773)
site/src/xray/workers/model.worker.ts         # windows + pooling for the mmBERT export
site/src/xray/ui/EngineCard.tsx, Findings.tsx, core/strings.ts, xray.css   # Experimental label, disclaimer, separate mark
scripts/xray-engines.ts                        # model repo/revision/files of the new model, SHA-256 pins
scripts/xray-model-lib.ts, scripts/xray-model-v3.ts   # (done) gate v3, split, dev choices, one-shot measurement
scripts/xray-model/v3/
├── trim_vocab.py   # frequency trim to ~40k + merge closure; optional --layers 12
├── train.py        # combined development set, half-epoch evaluation, early stop on gain (D-775 input)
├── score_dev.py    # PyTorch FP32 window probabilities on the development set (parity input)
├── export.py       # FP32 ONNX + variants V1–V3 (D-776)
└── card.md         # Hugging Face model card template with the disclaimer
tests/unit/xray-model-v3.test.ts
```

**Structure Decision**: as in 081/082: numbers that decide come from TypeScript with the browser's code; Python produces model files.

## Order of work

1. (done) Gate v3 code + tests; `dev-rules.json` for the combined set.
2. Eval v3 author session (running) → `--check-eval-v3 --corpus corpus-v2-r2.jsonl --freeze` → commit halves (after step 1's commit).
3. Trim (D-777's training window 254): `trim_vocab.py --target 40000` → `mmbert-trim40`; same with `--layers 12` → `mmbert-trim40-l12`.
4. Train `l22` then `l12` (sequential, background, logs). D-775 picks one → `reports/layers.json`.
5. `export.py` writes FP32 ONNX and V1–V3; `score_dev.py` writes FP32 window probabilities at 254 and 510; `--parity` for each variant at 254/max; D-776 picks → `reports/compression.json`.
6. `--dev` on the chosen file compares window × pooling (D-777) and fixes the threshold; `--parity` re-run at the chosen window/pooling; commit `dev-<cand>.json`.
7. Browser time on the long example (built page) → per-file cap (D-777).
8. `--gate --half v3a` once; `--decide`; `reports/decision.md`; D-778+.
9. Page: separate Experimental mark, disclaimer, worker windows/pooling, engine lock entries for the new model behind the switch or opt-in per the decision; browser check; publish folder with card; handoff.

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| Two layer counts trained | The size target (≤ 40 MB) likely needs 12 layers; whether quality holds is unknown | Guessing one would either miss the size target or give up quality untested |
| Three compression variants | 082's dynamic INT8 flipped 10 items | Trying one blindly repeats 082 |
| Eval v3 in two halves | Keeps an unseen half after the last planned attempt | One whole set would be used up in one measurement |
