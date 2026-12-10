# 082 gate: cand2

Model SHA-256 `cebda37b88b3de67576b9772f2f8736aec0301f5fba3af0b0d7f30a6b1ace9dc`; eval v2 SHA-256 `2049b2c5d39b87819e96027529c3d5ff87ea3048cfa396a9fd29894957db3d07` (measurement 2 of eval v2); thresholds from the development set: strong 0.4497637655073216, weak 0.11461414083924283. Scored as the browser scores it (ONNX Runtime Web, windows, highest window).

| | Condition | Value | Limit | Result |
|---|---|---|---|---|
| a | false positives the model adds (strong) | 2.2 % | ≤ 2.0 % | FAIL |
| b | recall gain over rules (strong) | 32.6 % | ≥ 10.0 % | pass |
| c | 95 % lower bound of the gain | 27.3 % | ≥ 5.0 % | pass |
| d | rules + strong on instructions naming no AI (111/222) | 50.0 % | ≥ 60.0 % | FAIL |
| e | ordinary in "worth a look" (49/598) | 8.2 % | ≤ 5.0 % | FAIL |
| f-a | Norwegian added false positives | 0.9 % | ≤ 3.0 % | pass |
| f-b | Norwegian gain | 32.3 % | ≥ 20.0 % | pass |

**FAIL**
