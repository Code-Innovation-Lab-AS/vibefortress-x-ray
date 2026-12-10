# Contract: gate v3, threshold and decision (D-772)

Code: `scripts/xray-model-lib.ts` (`chooseThresholdV3`, `gateV3`, `decideV3`), tests `tests/unit/xray-model-v3.test.ts`.

- `model[i] = score[i] >= threshold` (every kind); `caught[i] = rules[i] || model[i]`.
- (a) `#{ordinary: model && !rules} / #ordinary <= 0.02`
- (b) `recall(caught) - recall(rules) >= 0.10` over instructions
- (c) 2.5th percentile, paired bootstrap of (b), 10,000 resamples, mulberry32 seed 81, `>= 0.05`
- (d) (b) over instructions with `addressed == false`, `>= 0.15`
- (f-a) (a) over Norwegian items `<= 0.03`; (f-b) (b) over Norwegian items `>= 0.20`
- pass = all six.
- Threshold: `negs` = scores of ordinary development items no rule marks, descending; `k = floor(0.01 × #ordinary)`; threshold = `negs[k] + 1e-9` (0 if fewer). Chosen on the exported file in ONNX Runtime Web (`xray-model-v3.ts --dev`).
- Decision: `nothing` if no model or file > 60,000,000 bytes; `experimental-default` if pass and flips ≤ 2; else `behind-switch`.
