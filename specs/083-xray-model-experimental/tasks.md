# Tasks: X-ray instruction model, third attempt (083)

**Input**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`
**Tests**: included where the spec asks for checks (gate arithmetic, split, refusal, hashes, window parity, page merge rule).
Format: `[ID] [P?] [Story] Description`. One heavy process at a time; commit after each task group.

## Phase 1: Setup

- [x] T001 Link the 082 working files into `.local/xray-train/` (venv, downloads, base, `data/raw`, `data/corpus-v2-r2.jsonl`) and `.cache/xray-engines`; check corpus SHA-256 `3369a8a2…`
- [x] T002 Start the separate eval v3 author session with `083-eval-v3/BRIEF.md` in the shared notes folder (D-774)

## Phase 2: Foundational (before eval v3 exists)

- [x] T003 Gate v3, threshold, decision, split, refusal, near-copy index in `scripts/xray-model-lib.ts`; `poolSmoothmax` in `site/src/xray/checks/instructions-model.ts`
- [x] T004 Unit tests `tests/unit/xray-model-v3.test.ts` (gate a–f, threshold, decision, smoothmax, split, refusal, near-copies, development hashes)
- [x] T005 CLI `scripts/xray-model-v3.ts` (`--check-eval-v3 [--freeze]`, `--dev-rules`, `--parity`, `--dev`, `--gate --half v3a`, `--decide`); `reports/dev-rules.json`; commit before eval v3 (`daf3ed18`)

## Phase 3: User Story 1 — development set and sealed eval v3 (P1)

- [x] T006 [US1] When the author reports: `--check-eval-v3 <file> --corpus .local/xray-train/data/corpus-v2-r2.jsonl`; on a failed minimum send the author counts only and wait
- [x] T007 [US1] `--freeze --sources SOURCES-v3.md`: commit `eval-v3a.jsonl`, `eval-v3b.jsonl`, both hashes, `SOURCES-v3.md`, `reports/eval-v3-check.json`; verify in git that `daf3ed18` precedes it

## Phase 4: User Story 3 — smaller, faithfully compressed model (P1)

- [x] T008 [US3] `scripts/xray-model/v3/trim_vocab.py`: frequency trim to 40k + closure, `--layers 12`; `reports/trim.json`, `reports/trim-l12.json` (D-778)
- [x] T009 [US3] `scripts/xray-model/v3/train.py`: combined development set, half-epoch evaluation, early stop on gain, `--choose-layers`
- [x] T010 [US3] Train `l22` and `l12` (background, logs); `--choose-layers l22 l12` → `reports/layers.json` (D-775); record D-779
- [x] T011 [P] [US3] `scripts/xray-model/v3/score_dev.py`: PyTorch FP32 window probabilities at 254 and 510 → `export/<run>/dev-fp32-<w>.json`; `reports/windows-dev-v3.json` for the TS parity test
- [x] T012 [P] [US3] `scripts/xray-model/v3/export.py`: FP32 ONNX + V1, V2, V3 (research R4), head in float, `window.json`
- [x] T013 [US3] TS test: mmBERT window parity with `reports/windows-dev-v3.json` in `tests/unit/xray-model-v3.test.ts`
- [x] T014 [US3] `--parity` for V1–V3 at 254/max; D-776 choice → `reports/compression.json`; record D-780

## Phase 5: User Story 2 + 4 — threshold, one measurement, decision (P1)

- [x] T015 [US4] `--dev` on the chosen file: window × pooling (D-777), threshold; `--parity` again at the chosen window/pooling if not 254/max; commit `reports/dev-<cand>.json` (+ parity) before measuring
- [x] T016 [US4] Browser time: long example document (≥ 2,000 words, ≥ 100 passages) in the built page with the model → `reports/browser-time.json`; per-file cap (D-777)
- [x] T017 [US2] [US4] `--gate --half v3a` once; commit `gate-<cand>.{json,md}` and `eval-v3a-log.json`; confirm `--half v3b` is refused
- [x] T018 [US4] `--decide`; `reports/decision.md` with all conditions, size, flips, timing; record D-781

## Phase 6: User Story 5 — experimental, advisory page (P2)

- [x] T019 [US5] Merge rule (D-773): `withScore` sets `model.flagged`, never `likely`/headline; update `modelView`, types, tests in `tests/unit/xray/`
- [x] T020 [US5] Worker: windows + pooling from `window.json` (window, pool, threshold); model constants for the new model; per-file cap
- [x] T021 [US5] UI: "Experimental" label and disclaimer on the engine card, separate "Experimental model" chip in findings, strings in `core/strings.ts`, styles in `xray.css` (light and dark)
- [x] T022 [US5] Engine script `scripts/xray-engines.ts`: new model repository/revision/files with SHA-256 pins; default build offers it only if the decision is `experimental-default`, else `XRAY_MODEL=on`; NOTICE/SBOM/card text; local cache path until published
- [x] T023 [US5] Browser check (desktop, 375 px, dark): load by click, network counter, chip, headline unchanged, disclaimer; screenshots `docs/screenshots/083-xray-*.png`
- [x] T024 [P] [US5] Publish folder `.local/xray-train/publish/<cand>/` with `README.md` from `scripts/xray-model/v3/card.md` (disclaimer, numbers, non-VNNI note), LICENSE, NOTICE, SHA256SUMS; owner commands in the handoff

## Phase 7: Polish

- [x] T025 Tests the change touches (one worker), `tsc --noEmit`; update `docs/handoff.md` START HERE and the shared notes folder
- [x] T026 Commit; no push, no merge, no publish (FR-021)

## Dependencies

T003–T005 → T006–T007 (needs the author's file; runs in parallel with T008–T014). T008 → T009 → T010 → T011/T012 → T013/T014 → T015 → T016 → T017 (needs T007) → T018 → T019–T024 → T025–T026. T019–T021 can be written while training runs (code only; the browser check T023 waits for the model).

## Implementation strategy

MVP is the measurement and decision (US1–US4); the page (US5) follows the decision. Training runs in the background while eval v3 is written and the page code is prepared.
