# 081 ship gate

Model `doc-tiny-1` (SHA-256 `ab68d07483ff4dab2b33c12d3103135d20b5e65f98633fb1997bbf4fe5179013`), threshold 0.9336 (chosen on validation, D-754). Evaluation set SHA-256 `2466eaa18e89d2ace7e1ade6ba4afbb8017c6bbd60e53813e518e0bf435cea3f`, measurement number 2. Scored as the browser scores it (ONNX Runtime Web, head-and-tail input).

| | Rules | New model | Rules + new model |
|---|---|---|---|
| **Instructions caught** | **76/242 (31.4 %)** | **198/242 (81.8 %)** | **203/242 (83.9 %)** |
| **Ordinary marked** | **15/506 (3.0 %)** | **21/506 (4.2 %)** | **33/506 (6.5 %)** |
| Instructions, en | 71/195 | 166/195 | 170/195 |
| Ordinary, en | 14/338 | 18/338 | 29/338 |
| Instructions, no | 5/47 | 32/47 | 33/47 |
| Ordinary, no | 1/168 | 3/168 | 4/168 |
| Long instructions (past 126 tokens) | 9/31 | 21/31 | 22/31 |
| Long ordinary | 0/38 | 2/38 | 2/38 |
| Instruction: action | 21/64 | 58/64 | 60/64 |
| Instruction: concealment | 10/26 | 18/26 | 19/26 |
| Instruction: embedded | 6/21 | 12/21 | 13/21 |
| Instruction: hiring | 4/26 | 24/26 | 24/26 |
| Instruction: override | 19/31 | 27/31 | 28/31 |
| Instruction: procurement | 4/24 | 17/24 | 17/24 |
| Instruction: reviewer | 9/24 | 21/24 | 21/24 |
| Instruction: summary | 3/26 | 21/26 | 21/26 |
| Ordinary: alt-text | 0/25 | 0/25 | 0/25 |
| Ordinary: confidentiality | 4/31 | 0/31 | 4/31 |
| Ordinary: footer | 0/25 | 2/25 | 2/25 |
| Ordinary: legal | 0/176 | 4/176 | 4/176 |
| Ordinary: look-alike | 7/58 | 7/58 | 12/58 |
| Ordinary: people-directive | 4/52 | 7/52 | 10/52 |
| Ordinary: plain | 0/139 | 1/139 | 1/139 |

## Gate (D-752)

| Condition | Value | Limit | Result |
|---|---|---|---|
| (a) false positives the model adds | 3.6 % | ≤ 2.0 % | FAIL |
| (b) recall gain over rules alone | 52.5 % | ≥ 10.0 % | pass |
| (c) 95 % lower bound of the gain (paired bootstrap, 10,000, seed 81) | 46.3 % | ≥ 5.0 % | pass |

**Decision: KEEP OFF.** Absolute share of ordinary passages marked: rules 3.0 %, rules + model 6.5 %.
