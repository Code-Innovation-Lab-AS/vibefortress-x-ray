# Implementation Plan: X-ray document instruction model

**Branch**: `claude/interesting-bartik-6c609f` (spec directory `081-xray-document-model`) | **Date**: 2026-12-06 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/081-xray-document-model/spec.md`

## Summary

Build a frozen, independent evaluation set of hidden document passages (instructions aimed at an AI and ordinary document text, English and Norwegian, each with source and licence), measure the X-ray rules, the current bert-tiny model and both on it, then fine-tune the same small model on a seeded synthetic-plus-curated corpus on this machine's CPU, choose the threshold on a validation split, export an INT8 ONNX file with the same inputs and outputs, and apply the ship gate written in D-752 to the exported model's scores, run exactly as the browser runs them (same tokenizer, head-and-tail truncation, ONNX Runtime Web in Node). If the gate passes, the engine lock, engine script, card text, notice, SBOM and the real-model test move to the new model and `XRAY_MODEL` defaults to on; if it fails, the model stays off and the reports say why. A publish folder with a model card is prepared for the owner.

## Technical Context

**Language/Version**: TypeScript (Node 22, ESM, `tsx`) for the evaluation set builder, the measurement and the gate; Python 3.12 in `.local/xray-train/venv` (uv, project-local) for corpus generation, training, calibration and export.

**Primary Dependencies**: existing: `onnxruntime-web` 1.31.1 and `@huggingface/tokenizers` (measurement, exact browser parity), `checks/instructions.ts` (rules), `checks/instructions-model.ts` (`headTail`, `injectionProbability`). Python (training only, never shipped): torch 2.9.1 CPU, transformers 4.57.6, tokenizers 0.22.2, onnx 1.19.1, onnxruntime 1.23.2 (export check and dynamic quantization), pyarrow 26 (public parquet files), numpy 2.3.5.

**Storage**: files. In git: evaluation set (`tests/fixtures/xray-model/eval.jsonl` + `SOURCES.md` + hash), generator templates and scripts, reports in `specs/081-xray-document-model/reports/`. Out of git: downloaded public parquet files and the training corpus (`.local/xray-train/data/`), checkpoints and exports (`.local/xray-train/runs/`), the shipped model in `.cache/xray-engines/model/<version>/`.

**Testing**: vitest, one worker: evaluation-set integrity and hash, gate arithmetic (bootstrap with a fixed seed), and the real-model error budget over the evaluation set (skipped with a message when the model file is not in the cache, as today). Python: the training script checks itself (determinism of the corpus, leakage check, ONNX vs PyTorch parity) and writes reports.

**Target Platform**: training on this Mac (arm64, CPU, 8 GB budget). Inference unchanged: ONNX Runtime Web WebAssembly in a worker in the visitor's browser.

**Project Type**: an addition to the existing website tool (`site/src/xray/`) plus offline ML scripts.

**Performance Goals**: training plus export under 1 hour on this machine (SC-003); scoring speed in the browser as today (bert-tiny: a few ms per passage).

**Constraints**: same tokenizer, 128-token head-and-tail input, input names `input_ids`/`attention_mask` (int64, `[1,128]`), output `logits` `[1,2]` = `[SAFE, INJECTION]`, so `model.worker.ts` and `headTail` stay unchanged; opset 11 or higher; INT8 dynamic quantization like the current file; one heavy process at a time; no global installs; model files never in git.

**Scale/Scope**: evaluation set about 250 instruction and 550 ordinary passages; training corpus about 20,000 items; model about 4.4 M parameters (4.5 MB INT8).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Status |
|---|---|---|
| I. Spec Kit only | spec, clarify (in spec), plan, tasks, analyze, implement in `specs/081-xray-document-model/`; forks in D-751.. | Pass |
| II. One scan / Mantis | Not touched (X-ray is a website tool outside the scan) | N/A |
| III. Local first, code never leaves | Inference stays on the visitor's device; the server gets nothing; training is offline on this machine; no LLM call on the server | Pass |
| IV. Evidence or drop | Every number comes from a script over a frozen set; the gate is written before measurement | Pass |
| V. Small context | N/A to MCP; long training runs in the background with logs | Pass |
| VI. Privacy | Evaluation and training data are public or written for the feature, with made-up names; no personal data (LLMail items are attack submissions to a public challenge, sampled without team ids) | Pass |
| VII. Verified by running it | Tests with one worker, real-model test in Node with the browser's runtime, browser check desktop / 375 px / dark with screenshots, `docs/e2e-log.md` | Pass |
| VIII. Never blocking | The model only adds a mark; nothing is blocked | Pass |
| IX. Supply chain | Every engine file pinned by SHA-256 in the lock; the build refuses a mismatch; licences of base model and every dataset checked and recorded; Python packages pinned and only used offline, never shipped | Pass |
| Resource constraints (8 GB) | CPU training of a 4.4 M-parameter model with batch 32 at 128 tokens needs well under 1 GB; one process at a time | Pass |

## Project Structure

### Documentation (this feature)

```text
specs/081-xray-document-model/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── eval-item.md          # evaluation and training item format, labels, categories
│   ├── reports.md            # baseline and gate report format
│   └── model-files.md        # what the exported model must look like to drop into the worker
├── reports/                  # baseline.json/.md, validation.json, gate.json/.md (generated, committed)
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
tests/fixtures/xray-model/
├── eval.jsonl                # the frozen evaluation set (FR-001..FR-004)
├── eval.sha256               # its content hash, checked by a test
└── SOURCES.md                # every source, licence, revision and how items were chosen

scripts/
├── xray-model-evalset.ts     # builds eval.jsonl once: hand-written part + fixture passages + public samples (frozen afterwards)
├── xray-model-measure.ts     # rules / model / both on the evaluation set; baseline and gate reports (D-752)
└── xray-model/               # Python, run in .local/xray-train/venv
    ├── requirements.txt      # pinned versions
    ├── corpus.py             # seeded corpus: templates + public train splits; leakage check against eval.jsonl
    ├── templates.py          # synthetic positive and hard-negative templates, EN and NO, by family
    ├── train.py              # fine-tune, early stop on validation, threshold at 1 % validation FPR
    ├── export.py             # ONNX opset 14, INT8 dynamic quantization, parity check, publish folder
    └── MODEL_CARD.md         # card template filled by export.py

site/src/xray/
├── checks/instructions-model.ts   # MODEL_THRESHOLD and the model's name follow the shipped model
├── core/engines.ts                # MODEL_OFFERED default, model name
└── core/strings.ts                # card text

scripts/xray-engines.ts, site/xray-engines.lock.json, Dockerfile, NOTICE, scripts/sbom.ts, scripts/export-xray.ts
tests/unit/xray-model.test.ts      # error budget over the evaluation set (FR-015)
tests/unit/xray-model-evalset.test.ts  # integrity, minimums, hash, licences (SC-001)
```

**Structure Decision**: measurement lives in TypeScript so that the rules and the model are scored by the very code and runtime the browser uses; Python is confined to producing the model file. The evaluation set sits with the other X-ray fixtures so the exported public repository can carry it with its sources.

## Phases

- **Phase 0 (research.md)**: data sources and licences, labelling rule, corpus design, training recipe, calibration, export and quantization, parity, gate statistics, distribution.
- **Phase 1 (design)**: data model, contracts, quickstart.
- **Implementation order** (tasks.md): evaluation set and baseline (US1) → corpus, training, calibration, export, gate (US2) → shipping or keeping off (US3) → publish folder and owner steps (US4) → browser check, docs, handoff.

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| Python training environment | Fine-tuning needs PyTorch; ONNX export and quantization need the Python `onnx`/`onnxruntime` tools | Training in JavaScript (ONNX Runtime training, TF.js) has no maintained path for BERT fine-tuning on CPU |
| A separate author for the hand-written evaluation items | Independence of evaluation from training (D-753) | One author for both would leak phrasing and flatter the model |
