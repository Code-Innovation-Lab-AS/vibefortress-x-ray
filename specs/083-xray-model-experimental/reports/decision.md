# 083 decision: exp1 passes gate v3 but ships behind the switch (D-783)

**Decision: `behind-switch`** (`reports/decision.json`, `decideV3` in `scripts/xray-model-lib.ts`, rule pre-registered in D-772).
The model replaces the 079 model behind `XRAY_MODEL=on`; the default build does not offer it. Turning it on by default
is the owner's choice.

## Candidate

exp1: mmBERT-small, vocabulary trimmed to 39,999 tokens, all 22 layers (D-775), fine-tuned on corpus round 2 with label
smoothing (`reports/train-l22.json`), exported as V1 dynamic INT8 with the head in float (D-780).
`model.onnx` 59,422,754 bytes (59.4 MB; `gate-exp1.md` prints 56.7 in MiB), SHA-256 `127a4a67…f8300b`.
Windows of 254 content tokens, max pooling, threshold 0.954497 from the development set (D-781).

## Gate v3 on eval v3a (510 passages, measured once at 2026-12-06T20:03Z; v3b sealed and refused)

| | Condition | Value | Limit | Result |
|---|---|---|---|---|
| a | ordinary passages the model adds | 6/342 = 1.8 % | ≤ 2 % | pass (one more would fail) |
| b | gain over rules | 91/168 = 54.2 points | ≥ 10 | pass |
| c | 95 % bootstrap lower bound of the gain | 47.0 points | ≥ 5 | pass |
| d | gain on instructions naming no AI | 57/116 = 49.1 points | ≥ 15 | pass |
| f-a | Norwegian ordinary passages added | 3/143 = 2.1 % | ≤ 3 % | pass |
| f-b | Norwegian gain | 31/58 = 53.4 points | ≥ 20 | pass |

Rules alone caught 26/168 instructions; rules plus the model 117/168. By kind, the model is weakest on long passages
(15/29 caught, rules 6) and text that is hard to see (8/15).

## The other conditions

| Requirement | Result |
|---|---|
| Size ≤ 60 MB hard cap (FR-010) | 59.4 MB, pass |
| Size target ≤ 40 MB | missed (the 4-bit V3 at 43.0 MB flipped 23 development items) |
| Compression ≤ 2 development items change side (FR-012) | **9 flips, fail** (V2 34, V3 23; D-780) |
| Browser time, long example (118 passages) | 8.9 s on an Apple M1, cap stays 300 (D-782) |

## Why behind the switch

D-772 lets the model into the default build only if gate v3 passes **and** compression parity holds (≤ 2 flips). The
gate passed with room on every condition except (a); parity did not: on the development set nine passages that FP32
puts on one side of the threshold land on the other side in the browser. All nine have FP32 scores between 0.898 and
0.960. Label smoothing piles scores up just under 0.975, close to the threshold, so small INT8 errors move them across.
The v3a numbers above were measured with the INT8 file as the browser runs it, so they already include that effect.
The rule was set before the measurement and is kept.

## What the owner can choose

1. Leave it behind `XRAY_MODEL=on` (this branch).
2. Turn it on by default as the "Experimental" opt-in: set `MODEL_IN_DEFAULT_BUILD = true` in
   `site/src/xray/checks/instructions-model.ts`, after publishing the model (`docs/handoff.md`). The gate result
   supports it; the failed parity rule is the reason it is not done here.
3. A later fix for parity would be an export with less error near the threshold (for example 8-bit weight-only at a
   size under 60 MB, or training without label smoothing). That would need a new candidate and a new test half; v3a is
   used and v3b stays sealed for exactly such a confirmation.
