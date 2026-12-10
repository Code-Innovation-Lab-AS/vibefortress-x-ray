# Tasks: X-ray instruction model, second attempt (082)

**Input**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`
**Tests**: included where the spec asks for checks (eval v2 integrity, windows parity, gate arithmetic, one-shot refusal).
Format: `[ID] [P?] [Story] Description`. One heavy process at a time; commit after each task group.

## Phase 1: Setup

- [x] T001 Link the 081 Python venv and base model into `.local/xray-train/` of this worktree and check versions (quickstart step 0)
- [x] T002 Start the separate eval v2 author session with the brief in the shared notes folder `082-eval-v2/BRIEF.md` (D-762, D-767) — done before planning, tracked here

## Phase 2: Foundational (no training data; before eval v2 is frozen)

- [x] T003 [P] Add `windowSplit`, `encodeWindow`, `poolMax`, `CONCEALED_KINDS`, `modelTier` (pure) to `site/src/xray/checks/instructions-model.ts` per `contracts/windows.md` and `contracts/gate-v2.md`
- [x] T004 [P] Add `EvalV2Item`, `readEvalV2`, `chooseThresholds`, `gateV2`, `loadWindowScorer` (any tokenizer folder, window length, special ids from `tokenizer_config.json`/`config.json`) to `scripts/xray-model-lib.ts`
- [x] T005 Write `scripts/xray-model/v2/windows.py` (mirror of `windowSplit`) and `scripts/xray-model/v2/gate.py` (thresholds mirror for early stopping)
- [x] T006 Unit tests in `tests/unit/xray-model-v2.test.ts`: window split cases, tier policy, gate v2 conditions a–f on hand-made inputs, threshold choice, decision rule between candidates
- [x] T007 Write `scripts/xray-model-v2.ts`: `--check-eval-v2 <file> [--freeze]` (counts only, never text), `--dev-rules`, `--dev <dir> --name`, `--gate <dir> --name` with the one-shot log `reports/eval-v2-log.json` (refuses a repeat)
- [x] T008 Record the gate and the decision rule as code + tests committed (D-764 already recorded) — commit before any eval v2 measurement

## Phase 3: User Story 1 — fresh yardstick (P1)

- [x] T009 [US1] When the author session reports, run `--check-eval-v2` on its file; if a minimum fails, send the author the failing counts (no texts) and wait; repeat until it passes
- [x] T010 [US1] Freeze: `--freeze` writes `tests/fixtures/xray-model/eval-v2.jsonl`, `eval-v2.sha256`, `SOURCES-v2.md`; add the hash test to `tests/unit/xray-model-v2.test.ts`; commit (this commit precedes all new training data)
- [x] T011 [US1] Development set: reports call it the development set; `--dev-rules` writes `reports/dev-rules.json`; existing 081 hash test unchanged

## Phase 4: User Story 2 — gate before the first look (P1)

- [ ] T012 [US2] Verify in git that the D-764 record and the gate code commits precede the first `eval-v2-log.json` entry; note it in `reports/decision.md`

## Phase 5: User Story 3 — training data (P1)

- [x] T013 [US3] `scripts/xray-model/v2/fetch.py`: download every R1 source at its pinned revision into `.local/xray-train/downloads/`, record SHA-256 and licences in `reports/sources.json`
- [x] T014 [P] [US3] Written negatives, three separate subagent authors with different briefs (D-768): `written/neg-en.jsonl` (English office and business, about 600), `written/neg-no.jsonl` (Norwegian public sector and business, about 600), `written/pairs.jsonl` (about 300 minimal pairs EN+NO: people-addressed ordinary and AI-addressed instruction)
- [x] T015 [US3] `scripts/xray-model/v2/corpus.py`: seeded corpus round 1 from the 081 corpus, BrowseSafe train, SEP, boundary pairs, BIPIA, written items and 4,000 random pool windows; spans for windowing; leakage check against the development set and eval v2 (remove, list, stop above 1 %); `reports/corpus-r1.json`; run twice to prove byte identity
- [x] T016 [US3] `scripts/xray-model/v2/train.py --arch tiny`: label smoothing, windows by span, early stopping and thresholds on the development set (D-765, using `dev-rules.json`); train round 1 (`r1`)
- [x] T017 [US3] `scripts/xray-model/v2/mine.py`: score the 24,000-window pool with r1, write the top 600 and a random 100 check sample for the labeller
- [x] T018 [US3] `scripts/xray-model/v2/mof.py`: trigger tokens of r1 and 500 seeded combinations; MOF writer subagent writes `written/mof.jsonl`
- [x] T019 [US3] Labeller subagent labels mined items and MOF sentences against D-751: `written/labels-mined.jsonl`, `written/labels-mof.jsonl`
- [x] T020 [US3] Corpus round 2 (adds labelled mined negatives and MOF); `reports/corpus-r2.json`; byte identity check

## Phase 6: User Story 4 — two candidates, one measurement each (P1)

- [x] T021 [US4] Train candidate 1 (`cand1`, bert-tiny, round 2, seed 82); `reports/dev-cand1-train.json`
- [x] T022 [US4] `scripts/xray-model/v2/export.py`: INT8 ONNX for bert-tiny (`[1,128]`, same names as 079) and mmBERT (dynamic axes, opset 17), parity on the development set, `reports/export-<run>.json`; export cand1
- [x] T023 [US4] Windows parity: Python writes `reports/windows-dev.json`; the TS test compares every development passage
- [x] T024 [US4] `--dev` for cand1: thresholds from the INT8 file; commit `reports/dev-cand1.json` before measuring
- [x] T025 [US4] `scripts/xray-model/v2/trim_vocab.py`: trimmed mmBERT tokenizer and embeddings (R5), share of development passages split differently
- [x] T026 [US4] Timing probe and training of candidate 2 (`cand2`), export, `--dev` thresholds committed before measuring
- [x] T027 [US4] Measure cand1 once on eval v2 (`--gate`), commit the report
- [x] T028 [US4] Measure cand2 once on eval v2, commit the report
- [x] T029 [US4] Apply the decision rule; record D-769 (decision) in `docs/decisions.md` and `reports/decision.md` with all conditions, then the error analysis for the next attempt

## Phase 7: User Story 5 — visitors (P2, conditional)

- [x] T030 [US5] If candidate 1 passes: worker runs windows, `modelTier` in the page, "worth a look" note and strings, lock/engine script/NOTICE/SBOM/card text, real-model test budget, browser check desktop/375 px/dark with screenshots, publish folder for the owner. If not: confirm the default build's X-ray model files and texts are unchanged (no task beyond the check)

## Phase 8: Polish

- [x] T031 Update `docs/handoff.md` (START HERE) and the shared notes folder; run the tests the change touches (`pnpm vitest run tests/unit/xray-model*.test.ts`, one worker) and `pnpm typecheck`
- [x] T032 Commit; no push, no merge, no publish (FR-019)

## Dependencies

T003–T008 → T009–T011 (needs the author's file) → T012 → T013–T020 → T021–T028 → T029 → T030 → T031–T032. T014 waits for T010 (no written training data before the freeze). T025 can run while T021–T024 run only if memory allows; otherwise strictly after.
