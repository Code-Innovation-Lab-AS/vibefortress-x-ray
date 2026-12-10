# Implementation Plan: X-ray instruction model, second attempt

**Branch**: `claude/frosty-swartz-10ecb1` (spec directory `082-xray-model-second-attempt`) | **Date**: 2026-12-06 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/082-xray-model-second-attempt/spec.md`

## Summary

Freeze a fresh eval v2 written by a separate session (D-762), keep the 081 set as the development set, and write the six-condition gate and the decision rule (D-764) into code and tests before eval v2 is first read by any scorer. Then build a seeded training corpus aimed at the 081 failure (many-author people-directed negatives, BrowseSafe, SEP, boundary pairs, BIPIA, mined contract and Norwegian municipal text, one MOF round, the 081 corpus), train candidate 1 (bert-tiny, label smoothing, windowed input, early stopping and thresholds on the development set) and candidate 2 (mmBERT-small with an English-Norwegian trimmed vocabulary), export both to INT8 ONNX, and measure each exactly once on eval v2 with the browser's runtime, tokenizer and windowing. The decision follows the rule; only a passing candidate 1 changes what visitors get.

## Technical Context

**Language/Version**: TypeScript (Node 22, `tsx`) for windowing used by the browser, eval v2 checks, development-set calibration, the gate and the measurement; Python 3.12 (the 081 project-local venv, linked into `.local/xray-train/venv`) for data download, corpus, training, mining, MOF, vocabulary trimming and export.

**Primary Dependencies**: existing `onnxruntime-web` 1.31.1, `@huggingface/tokenizers`, `checks/instructions.ts` (rules), `checks/instructions-model.ts`; Python torch 2.9.1, transformers 4.57.6 (has ModernBERT, mmBERT's architecture), tokenizers 0.22.2, onnx 1.19.1, onnxruntime 1.23.2, pyarrow, numpy. No new package.

**Storage**: in git: `tests/fixtures/xray-model/eval-v2.jsonl` + `eval-v2.sha256` + `SOURCES-v2.md`; written training negatives (`scripts/xray-model/v2/written/*.jsonl`, they are our own text, Apache-2.0); scripts; reports in `specs/082-xray-model-second-attempt/reports/`. Out of git (`.local/xray-train/`): downloads, corpus, mining pools, runs, exports.

**Testing**: vitest, one worker: window split (TS) and its agreement with the Python split on every development passage (from a file the Python side writes), tier policy, gate v2 arithmetic with hand-made cases, eval v2 integrity and hash, refusal of a second measurement. Python scripts check corpus determinism, leakage and ONNX-vs-PyTorch parity themselves.

**Target Platform**: training on this Mac (arm64, 8 GB): CPU; the Apple GPU (MPS) only for candidate 2 if a timing probe shows CPU would take more than 6 hours, recorded in the run report. Inference: ONNX Runtime Web WebAssembly, in Node for measurement and in the browser worker if shipped.

**Project Type**: offline ML scripts plus pure functions in the existing website tool (`site/src/xray/`).

**Performance Goals**: candidate 1 training under 30 minutes; candidate 2 under 8 hours (subsampled with a fixed seed if needed, spec edge case); browser cost of windowing at most 8 windows per passage.

**Constraints**: candidate 1 keeps bert-tiny's inputs (`input_ids`, `attention_mask`, int64 `[1,128]`) and output `logits [SAFE, INJECTION]`, so the worker only changes in how many windows it runs; one heavy process at a time; model files never in git; eval v2 passages never printed by this session.

**Scale/Scope**: eval v2 about 900 passages; corpus about 45,000 items; candidate 1 4.4 M parameters (4.5 MB INT8); candidate 2 about 55–65 M parameters after trimming (about 60 MB INT8).

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I. Spec Kit only | specify, clarify (D-762..D-768), plan, tasks, analyze, implement in `specs/082-xray-model-second-attempt/` | Pass |
| II. One scan / Mantis | Not touched | N/A |
| III. Local first | Training offline; inference in the visitor's browser; no server call | Pass |
| IV. Evidence or drop | Gate fixed before measurement; one measurement per candidate; development numbers labelled optimistic | Pass |
| V. Small context | Long runs in the background with logs; eval v2 never printed | Pass |
| VI. Privacy | Public or written data with made-up names; no personal data | Pass |
| VII. Verified by running it | Tests with one worker; measurement in the browser's runtime; browser check only if a candidate ships | Pass |
| VIII. Never blocking | The model only adds a mark or a note | Pass |
| IX. Supply chain | Every dataset pinned by revision and file SHA-256, licences checked; base models pinned by revision | Pass |
| 8 GB | bert-tiny < 1 GB; mmBERT-small trimmed at batch 16, 256 tokens, measured before the run (expected 2–3 GB) | Pass |

## Project Structure

### Documentation (this feature)

```text
specs/082-xray-model-second-attempt/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md
├── contracts/ (eval-v2-item.md, gate-v2.md, windows.md)
├── checklists/requirements.md
└── reports/   # eval-v2-check.json, corpus.json, dev-<run>.json, export-<run>.json, gate-<cand>.json/.md, eval-v2-log.json, decision.md
```

### Source Code (repository root)

```text
tests/fixtures/xray-model/eval-v2.jsonl, eval-v2.sha256, SOURCES-v2.md
site/src/xray/checks/instructions-model.ts   # + windowSplit, encodeWindow, poolMax, modelTier (pure)
scripts/xray-model-lib.ts                     # + EvalV2Item, readEvalV2, gateV2, loadWindowScorer
scripts/xray-model-v2.ts                      # check-and-freeze eval v2, dev rules file, dev calibration, one-shot gate
scripts/xray-model/v2/
├── fetch.py        # pinned downloads with SHA-256
├── windows.py      # Python mirror of windowSplit
├── corpus.py       # seeded corpus v2 + leakage check against dev and eval v2
├── train.py        # bert-tiny and mmBERT: label smoothing, windows, early stop on dev
├── mine.py         # score the unlabelled pool, write top candidates for the labeller
├── mof.py          # trigger tokens of a trained model, token combinations for the MOF writer
├── trim_vocab.py   # mmBERT vocabulary trim (tokenizer.json + embedding rows)
├── export.py       # INT8 ONNX for both, parity on dev, publish folder
└── written/        # people-directed negatives and minimal pairs by separate authors, MOF sentences, labels
tests/unit/xray-model-v2.test.ts
```

**Structure Decision**: as in 081, everything that decides a number in the gate (rules, tokenizer, windows, runtime) runs in TypeScript with the browser's code; Python only produces model files and corpora.

## Phases

- **Phase 0** (`research.md`): source formats and licences, windowing, mmBERT trimming and export, compute, MOF and mining procedure.
- **Phase 1** (`data-model.md`, `contracts/`, `quickstart.md`).
- **Implementation order**: gate code and tests + window functions (no data) → freeze eval v2 (separate session) → downloads, written negatives, corpus round 1 → train round 1 → mining + MOF + labelling → corpus round 2 → candidate 1 → candidate 2 → one measurement each → decision → (ship only if candidate 1 passes) → handoff.

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| Two training rounds for candidate 1 | Mining and MOF need a trained model's own errors | Mining with the 081 model would find 081's blind spots, not this corpus's |
| Vocabulary trimming for candidate 2 | mmBERT-small's 256k-token embedding is most of its 140 M parameters | Untrimmed it is about 140 MB INT8, too large to offer |
| A second eval set | The 081 set is used up | Re-using it would tune on the test (D-761) |
