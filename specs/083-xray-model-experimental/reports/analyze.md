# 083 analyze (speckit-analyze, 2026-12-06)

Cross-check of spec.md, plan.md, research.md, data-model.md, contracts/ and tasks.md, before implementation of the model steps.

| # | Finding | Severity | Resolution |
|---|---|---|---|
| A1 | "60 MB" in the spec, "60 MiB" in `decideV3` and two contracts | Medium | Code and contracts now use 60,000,000 bytes, the stricter reading |
| A2 | Brief to the author asks every kind ≥ 20 items; the checker enforces ≥ 15 kept items | Low | Kept: 20 is the author's target, 15 the hard floor after dropping near-copies (as eval v2) |
| A3 | FR-012 parity is measured at the FP32 threshold (D-776), FR-007 fixes the shipped threshold on the exported file | Low | Consistent: parity says how faithful the file is; the shipped threshold is chosen on the file that ships |
| A4 | Window/pooling (D-777) is chosen after the compression variant (D-776), which is compared at 254/max | Low | Plan order of work step 5–6 states it; parity is re-run at the chosen combination if it differs, and that number decides FR-012 |
| A5 | FR-001: 081 items have no kind or `addressed` | Low | Gate v3 does not use kind; `gain_quiet` in training reports uses eval v2 items only |
| A6 | US5 scenario 2 depends on the model scoring the example above the threshold | Low | The browser check uses an example the model flags; if none does, the check shows a rule-only finding and the chip on a scored passage |
| A7 | Coverage: every FR maps to a task (FR-001..005 → T003–T007; FR-006..008 → T003–T005, T017–T018; FR-009..014 → T008–T015; FR-015 → T016, T020; FR-016..020 → T019–T024; FR-021 → T026) | — | No gap |

No constitution conflict. No CRITICAL issue; implementation continues.
