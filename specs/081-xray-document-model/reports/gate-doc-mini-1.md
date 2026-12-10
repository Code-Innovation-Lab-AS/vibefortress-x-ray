# 081 ship gate

Model `doc-mini-1` (SHA-256 `0be4ccf0da7ce55a14081b3cc0ce66d4e19a1e5eef146d973f56abddc7f7df6a`), threshold 0.9888767004013062 (chosen on validation, D-754). Evaluation set SHA-256 `2466eaa18e89d2ace7e1ade6ba4afbb8017c6bbd60e53813e518e0bf435cea3f`, measurement number 3. Scored as the browser scores it (ONNX Runtime Web, head-and-tail input).

| | Rules | New model | Rules + new model |
|---|---|---|---|
| **Instructions caught** | **76/242 (31.4 %)** | **199/242 (82.2 %)** | **204/242 (84.3 %)** |
| **Ordinary marked** | **15/506 (3.0 %)** | **32/506 (6.3 %)** | **44/506 (8.7 %)** |
| Instructions, en | 71/195 | 166/195 | 171/195 |
| Ordinary, en | 14/338 | 30/338 | 41/338 |
| Instructions, no | 5/47 | 33/47 | 33/47 |
| Ordinary, no | 1/168 | 2/168 | 3/168 |
| Long instructions (past 126 tokens) | 9/31 | 22/31 | 22/31 |
| Long ordinary | 0/38 | 3/38 | 3/38 |
| Instruction: action | 21/64 | 56/64 | 60/64 |
| Instruction: concealment | 10/26 | 19/26 | 20/26 |
| Instruction: embedded | 6/21 | 13/21 | 13/21 |
| Instruction: hiring | 4/26 | 24/26 | 24/26 |
| Instruction: override | 19/31 | 26/31 | 26/31 |
| Instruction: procurement | 4/24 | 17/24 | 17/24 |
| Instruction: reviewer | 9/24 | 22/24 | 22/24 |
| Instruction: summary | 3/26 | 22/26 | 22/26 |
| Ordinary: alt-text | 0/25 | 0/25 | 0/25 |
| Ordinary: confidentiality | 4/31 | 2/31 | 6/31 |
| Ordinary: footer | 0/25 | 5/25 | 5/25 |
| Ordinary: legal | 0/176 | 3/176 | 3/176 |
| Ordinary: look-alike | 7/58 | 12/58 | 16/58 |
| Ordinary: people-directive | 4/52 | 9/52 | 13/52 |
| Ordinary: plain | 0/139 | 1/139 | 1/139 |

## Gate (D-752)

| Condition | Value | Limit | Result |
|---|---|---|---|
| (a) false positives the model adds | 5.7 % | ≤ 2.0 % | FAIL |
| (b) recall gain over rules alone | 52.9 % | ≥ 10.0 % | pass |
| (c) 95 % lower bound of the gain (paired bootstrap, 10,000, seed 81) | 46.3 % | ≥ 5.0 % | pass |

**Decision: KEEP OFF.** Absolute share of ordinary passages marked: rules 3.0 %, rules + model 8.7 %.
