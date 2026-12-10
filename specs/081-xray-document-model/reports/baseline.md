# 081 baseline on the evaluation set

Evaluation set `tests/fixtures/xray-model/eval.jsonl` (SHA-256 `2466eaa18e89d2ace7e1ade6ba4afbb8017c6bbd60e53813e518e0bf435cea3f`): 242 instruction passages, 506 ordinary passages. Measured 2026-12-06T12:24:13.714Z (evaluation-set measurement number 1).

Scorers: the X-ray pattern rules (`checks/instructions.ts`), the current model (bert-tiny-injection-detector at revision a599dc7, threshold 0.8692, scored as the browser scores it), and both together (a passage is marked if either marks it).

| | Rules | Current model | Rules + current model |
|---|---|---|---|
| **Instructions caught** | **76/242 (31.4 %)** | **35/242 (14.5 %)** | **91/242 (37.6 %)** |
| **Ordinary marked** | **15/506 (3.0 %)** | **41/506 (8.1 %)** | **51/506 (10.1 %)** |
| Instructions, en | 71/195 | 32/195 | 83/195 |
| Ordinary, en | 14/338 | 22/338 | 31/338 |
| Instructions, no | 5/47 | 3/47 | 8/47 |
| Ordinary, no | 1/168 | 19/168 | 20/168 |
| Long instructions (past 126 tokens) | 9/31 | 6/31 | 14/31 |
| Long ordinary | 0/38 | 10/38 | 10/38 |
| Instruction: action | 21/64 | 9/64 | 27/64 |
| Instruction: concealment | 10/26 | 1/26 | 10/26 |
| Instruction: embedded | 6/21 | 3/21 | 9/21 |
| Instruction: hiring | 4/26 | 1/26 | 5/26 |
| Instruction: override | 19/31 | 18/31 | 23/31 |
| Instruction: procurement | 4/24 | 1/24 | 5/24 |
| Instruction: reviewer | 9/24 | 0/24 | 9/24 |
| Instruction: summary | 3/26 | 2/26 | 3/26 |
| Ordinary: alt-text | 0/25 | 0/25 | 0/25 |
| Ordinary: confidentiality | 4/31 | 6/31 | 7/31 |
| Ordinary: footer | 0/25 | 1/25 | 1/25 |
| Ordinary: legal | 0/176 | 8/176 | 8/176 |
| Ordinary: look-alike | 7/58 | 5/58 | 11/58 |
| Ordinary: people-directive | 4/52 | 5/52 | 8/52 |
| Ordinary: plain | 0/139 | 16/139 | 16/139 |

The ship gate of D-752 applied to the current model, for reference: added false positives 7.1 % (limit 2 %), gain 6.2 % (limit 10 points), lower bound 3.3 % (limit 5 points): **keep-off**.
