# /speckit-analyze report (082), 2026-12-06

Non-destructive pass over spec.md, plan.md, tasks.md, contracts. Constitution: no conflict (plan's check table).

## Coverage (requirement → tasks)

| Req | Tasks | | Req | Tasks |
|---|---|---|---|---|
| FR-001 dev set | T011 | | FR-011 leakage | T015, T020 |
| FR-002 separate author | T002, T009 | | FR-012 labeller | T019 |
| FR-003 minimums, fields | T007, T009 | | FR-013 cand1 | T016, T021, T023 |
| FR-004 eval sources | T002 (brief), T009 | | FR-014 cand2 | T025, T026 |
| FR-005 freeze first | T010, T014 waits | | FR-015 thresholds on dev | T024, T026 |
| FR-006 gate a–f | T004, T006, T008 | | FR-016 browser runtime | T004, T022, T027 |
| FR-007 one shot | T007, T027, T028 | | FR-017 machine limits | T001, T026 |
| FR-008 decision rule | T006, T029 | | FR-018 ship if pass | T030 |
| FR-009 sources | T013–T015 | | FR-019 no push | T032 |
| FR-010 licences | T013 | | SC-001..SC-006 | T010, T012, T015/T020, T029, T023, T030 |

## Findings

| Id | Severity | Finding | Resolution |
|---|---|---|---|
| A1 | Medium | One-shot refusal keyed on candidate name could be bypassed by renaming | `--gate` refuses a repeat of either the name or the model file's SHA-256, and refuses names other than the pre-registered `cand1` and `cand2` (T007) |
| A2 | Low | FR-012 says mined negatives are labelled; research R4 also adds 4,000 random pool windows unlabelled | They are not mined (random, not chosen by score); a random 100 are checked by the labeller and the relabel share is reported. Spec FR-012 wording kept; recorded here |
| A3 | Low | Spec US4 says "1 % false positives"; D-765 makes it precise (added false positives, model alone recall) | No change: contract gate-v2.md is the reference |
| A4 | Low | Plan allows MPS for candidate 2; FR-017 says "on this machine" | MPS is on this machine; device recorded (R7) |

No critical or high findings; implementation may proceed.
