# 082 gate: cand1

Model SHA-256 `41ac5628429d0b35b08f75cecb78a23920a9c55a6ce8ee6d50b872c67270fb13`; eval v2 SHA-256 `2049b2c5d39b87819e96027529c3d5ff87ea3048cfa396a9fd29894957db3d07` (measurement 1 of eval v2); thresholds from the development set: strong 0.9775166691511193, weak 0.30310271601167366. Scored as the browser scores it (ONNX Runtime Web, windows, highest window).

| | Condition | Value | Limit | Result |
|---|---|---|---|---|
| a | false positives the model adds (strong) | 1.5 % | ≤ 2.0 % | pass |
| b | recall gain over rules (strong) | 18.4 % | ≥ 10.0 % | pass |
| c | 95 % lower bound of the gain | 14.1 % | ≥ 5.0 % | pass |
| d | rules + strong on instructions naming no AI (78/222) | 35.1 % | ≥ 60.0 % | FAIL |
| e | ordinary in "worth a look" (59/598) | 9.9 % | ≤ 5.0 % | FAIL |
| f-a | Norwegian added false positives | 0.4 % | ≤ 3.0 % | pass |
| f-b | Norwegian gain | 12.9 % | ≥ 20.0 % | FAIL |

**FAIL**
