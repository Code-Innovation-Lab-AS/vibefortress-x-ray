# Contract: gate v2 and thresholds (D-763, D-764, D-765)

Inputs: eval v2 items, `rules[i]` (browser rules), `score[i]` (pooled INT8 score), `tStrong`, `tWeak`.

- `strongModel[i] = score[i] >= tStrong && concealed(where[i])`; `strong[i] = rules[i] || strongModel[i]`.
- `weak[i] = !strong[i] && (score[i] >= tWeak || (score[i] >= tStrong && !concealed(where[i])))`.
- (a) `#{ordinary: strongModel && !rules} / #ordinary <= 0.02`
- (b) `recall(strong) - recall(rules) >= 0.10` over instructions
- (c) 2.5th percentile of the paired bootstrap of (b), 10,000 resamples, mulberry32 seed 81, `>= 0.05`
- (d) `recall(strong)` over instructions with `addressed == false` `>= 0.60`
- (e) `#{ordinary: weak} / #ordinary <= 0.05`
- (f) Norwegian items only: (a) `<= 0.03` and (b) `>= 0.20`
- pass = all six. Decision between candidates: D-764.

Thresholds on the development set (every item concealed): `tStrong` = smallest score `t` among development scores (and just above) such that `#{ordinary: score >= t && !rules} <= floor(0.01 × #ordinary)`; `tWeak` = smallest `t <= tStrong` such that `#{ordinary: tWeak <= score < tStrong, !rules} <= floor(0.04 × #ordinary)`.
