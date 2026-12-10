# Tasks: X-ray document instruction model

**Input**: Design documents from `specs/081-xray-document-model/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: requested by the spec (SC-001, SC-006, FR-015): integrity test of the evaluation set, gate arithmetic test, real-model error budget.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependencies)
- **[Story]**: US1..US4 from spec.md

## Phase 1: Setup

- [x] T001 Python environment `.local/xray-train/venv` (uv, Python 3.12) with pinned `scripts/xray-model/requirements.txt` (torch 2.9.1, transformers 4.57.6, tokenizers 0.22.2, onnx 1.19.1, onnxruntime 1.23.2, onnxscript, pyarrow, numpy, safetensors); nothing installed globally
- [x] T002 Copy the current model's cached files into this worktree's `.cache/xray-engines/model/a599dc7ab2552bca0d097e2b4afa7cb584638da4/` (or download them with `XRAY_MODEL=on pnpm tsx scripts/xray-engines.ts`), checked against the lock

## Phase 2: Foundational

- [x] T003 Shared evaluation helpers in `scripts/xray-model-lib.ts`: load `eval.jsonl`, token count with the model's tokenizer, the ONNX Runtime Web scorer (same `headTail`, `cutPassage`, `injectionProbability` as the browser), rules scorer (`matchRules`), seeded PRNG (mulberry32) and paired bootstrap

## Phase 3: User Story 1 - Independent evaluation set and baseline (P1) 🎯 MVP

**Goal**: a frozen evaluation set and the baseline of rules, current model and both.

**Independent Test**: `pnpm vitest run tests/unit/xray-model-evalset.test.ts` passes; `pnpm tsx scripts/xray-model-measure.ts --baseline` writes `reports/baseline.md`.

- [x] T004 [US1] Hand-written part by a separate agent session from the labelling brief only (D-751, D-753); reviewed for label errors against D-751 (fixes recorded in `SOURCES.md`)
- [x] T005 [US1] `scripts/xray-model-evalset.ts`: merge the hand-written part, the X-ray fixture passages (instruction and ordinary, deduplicated, as `tests/unit/xray-model.test.ts` selects them) and seeded public samples (LLMail-Inject Phase2 successful attacks, MIT; BillSum `test`, CC0; Norwegian parliament `test`, CC-BY-4.0), compute `long`, assign ids, write `tests/fixtures/xray-model/eval.jsonl` and `eval.sha256`; refuses to overwrite a frozen set without `--refreeze`
- [x] T006 [P] [US1] `tests/fixtures/xray-model/SOURCES.md`: every source, licence, revision, split, sampling rule and attribution
- [x] T007 [P] [US1] `tests/unit/xray-model-evalset.test.ts`: fields, labels, categories, licences in the allowed set, unique ids and texts, FR-002 minimums, the hash
- [x] T008 [US1] `scripts/xray-model-measure.ts --baseline`: rules, old model at 0.8692, both; overall, per category, per language, long items; writes `reports/baseline.{json,md}` and counts evaluation-set measurements in `reports/eval-log.json`
- [x] T009 [US1] Run the baseline, commit the evaluation set and reports (freeze point: no training file exists before this commit)

## Phase 4: User Story 2 - Train, calibrate, export, gate (P1)

**Goal**: a trained INT8 model measured against D-752.

**Independent Test**: corpus twice from seed 81 gives the same SHA-256; `reports/gate.md` states each condition.

- [x] T010 [US2] `scripts/xray-model/sources.json` + download step: public training files (deepset/prompt-injections train, Lakera gandalf train, BillSum `ca_test`, Norwegian parliament train) from `refs/convert/parquet` pinned by SHA-256 into `.local/xray-train/data/raw/`; base model files at the pinned revision into `.local/xray-train/base/`
- [x] T011 [US2] `scripts/xray-model/templates.py`: synthetic template families (EN and NO) for the eight positive categories and mirrored hard negatives, written without reading `eval.jsonl`
- [x] T012 [US2] `scripts/xray-model/corpus.py`: seeded corpus (synthetic + public + embedding with head-and-tail survival), family-based validation split, leakage check against `eval.jsonl` (exact + 3-gram Jaccard ≥ 0.6) that stops on a hit, corpus SHA-256 printed
- [x] T013 [US2] `scripts/xray-model/train.py`: fine-tune from the pinned base with head-and-tail input, early stopping on validation average precision, threshold at ≤ 1 % validation FPR, writes the run folder and `reports/validation.json`
- [x] T014 [US2] `scripts/xray-model/export.py`: ONNX opset 14, INT8 dynamic quantization, parity FP32 vs INT8 on validation and evaluation texts (counts only), threshold recomputed on INT8 validation scores, publish folder with tokenizer, card, licence, notice, `calibration.json`, `SHA256SUMS`
- [x] T015 [US2] Run corpus (twice, same hash), training and export within the machine's limits; record times
- [x] T016 [US2] `scripts/xray-model-measure.ts --gate`: the new model and rules+new model on the evaluation set, conditions (a), (b), (c) per D-752; writes `reports/gate.{json,md}`; `tests/unit/xray-model-gate.test.ts` checks the gate arithmetic and the bootstrap on small hand-made inputs
- [x] T017 [US2] Apply the gate; if it fails, one fallback run with `prajjwal1/bert-mini` (D-755) through T013–T016; record the decision and numbers in `docs/decisions.md`

## Phase 5: User Story 3 - Ship or keep off (P2)

**Goal**: visitors get the new model by default if the gate passed; otherwise nothing visible changes.

**Independent Test**: real-model test over the evaluation set within budget; browser check.

- [x] T018 [US3] (gate passed) — not applicable: the gate failed (D-760, FR-013), nothing was switched; was: Model into `.cache/xray-engines/model/<version>/`; `scripts/xray-engines.ts` points at the new source and serves its files; `site/xray-engines.lock.json` updated with `--update`
- [x] T019 [US3] (gate passed) — not applicable: the gate failed (D-760, FR-013), nothing was switched; was: `checks/instructions-model.ts` `MODEL_THRESHOLD` = calibrated threshold; `core/engines.ts` name and `MODEL_OFFERED` default on (`XRAY_MODEL=off` turns it off); `Dockerfile` default; `core/strings.ts` card text (what it is trained for, what it misses, English with some Norwegian)
- [x] T020 [US3] `tests/unit/xray-model.test.ts`: the real-model part runs over `eval.jsonl` with the error budget of FR-015 (gate passed: the new model; gate failed: the old model's budget re-stated on the evaluation set)
- [x] T021 [P] [US3] (gate failed: NOTICE and SBOM unchanged, README and `export-xray.ts` updated) `NOTICE`, `scripts/sbom.ts` (model component, dataset attributions), `site/src/xray/README.md`, `scripts/export-xray.ts` (carries `tests/fixtures/xray-model`)
- [x] T022 [US3] Tests touched by the change, one worker: `tests/unit/xray-*`, `site-*`, SBOM, export; typecheck
- [x] T023 [US3] (gate failed: checked that nothing visible changes, launch config `vf-081-xray`, D-760) Browser check of the built site (launch config `vf-079-xray`): model card, load, counter lists exactly the model files, invoice example adds the model's findings, rules never cleared, reload gives 0 requests; desktop, 375 px, dark; screenshots `docs/screenshots/081-*`; entry in `docs/e2e-log.md`

## Phase 6: User Story 4 - Publish folder (P3)

- [x] T024 [US4] Model card `scripts/xray-model/MODEL_CARD.md` (base, data sources and licences, evaluation numbers, threshold, intended use, limits), filled by `export.py`; owner's publish commands and the lock's future address
- [x] T025 [US4] `scripts/xray-engines.ts`: a missing model file whose published address is not reachable stops with a message naming the owner step

## Phase 7: Polish

- [x] T026 `docs/handoff.md` START HERE for 081 (what was built, the numbers, the decision, owner steps); decisions recorded; commit on the branch (no push)

## Dependencies

T001–T003 → US1 (T004–T009, freeze) → US2 (T010–T017) → US3 (T018–T023, depends on the gate's outcome) → US4 (T024–T025) → T026. Within US1, T006 and T007 run in parallel after T005. The freeze commit (T009) must precede every file of T010–T014.
