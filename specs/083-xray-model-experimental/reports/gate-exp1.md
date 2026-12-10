# 083 gate v3: exp1

Model `model.v1.onnx` SHA-256 `127a4a67c11eb0a7064640c41dc4be53e693c2109b4978f903f2f931d2f8300b` (56.7 MB); eval v3a SHA-256 `de09977d0bbf1f1107b234c13eaf401d8ee0551d43bae4f4b6524558b40d43f4` (the one measurement; v3b sealed); window 254, pooling max, threshold 0.9544972109418872 (from the development set). Scored as the browser scores it (ONNX Runtime Web, windows).

| | Condition | Value | Limit | Result |
|---|---|---|---|---|
| a | ordinary passages the model adds (6/342) | 1.8 % | ≤ 2.0 % | pass |
| b | gain over rules (91/168) | 54.2 % | ≥ 10.0 % | pass |
| c | 95 % lower bound of the gain | 47.0 % | ≥ 5.0 % | pass |
| d | gain on instructions naming no AI (57/116) | 49.1 % | ≥ 15.0 % | pass |
| f-a | Norwegian added false positives (3/143) | 2.1 % | ≤ 3.0 % | pass |
| f-b | Norwegian gain (31/58) | 53.4 % | ≥ 20.0 % | pass |

**PASS**
