# Research: X-ray instruction model, third attempt (083)

Background: `specs/081-xray-document-model/research-next.md`, `specs/082-xray-model-second-attempt/research.md` and `reports/decision.md`. This file records the implementation decisions; all are fixed before eval v3 exists and before any 083 model is trained.

## R1. Vocabulary trim by frequency (FR-009)

- Decision: count token frequencies with the **full** mmBERT tokenizer over (i) corpus round 2 (41,121 passages), (ii) the development set (1,650), (iii) the 082 generic sample (40,000 passages, seed 82: LEDGAR, CUAD, norwegian-dynaword CC0 subsets, BillSum `ca_test`, Norwegian parliament `train`). Always keep: added/special tokens, the 256 byte-fallback tokens `<0xNN>`, and the single characters of the 082 `KEEP_CHARS` set. Then add tokens in decreasing frequency (ties by id) and close the set under merges (both parts of every merge that produces a kept token, recursively), until the closed set reaches the target of **40,000**; stop before the token that would push it past. Merges whose parts and result are all kept stay, in order. Embedding rows are gathered in the new id order.
- Why: 082 kept every seen token (110,099; 77,276 seen). A frequency cut keeps the tokens that carry most text; rarer words fall back to shorter pieces, which is allowed because the trimmed tokenizer is used everywhere. 40k is the middle of the 32–48k range: about 15.4 M embedding parameters.
- Report (`reports/trim.json`): kept tokens, share of corpus and development tokens covered by kept tokens, share of development passages split differently, mean tokens per development passage (full vs trimmed).
- Alternatives: 32k (smaller, more splitting in Norwegian); training a new tokenizer (breaks the pretrained embeddings).

## R2. Layer count (FR-010, D-775)

- 12-layer model: copy layers 0–11 of the trimmed 22-layer model and set `num_hidden_layers = 12`. ModernBERT gives layer `i` global attention when `i % 3 == 0`, so layers 0–11 keep the pattern (global at 0, 3, 6, 9). Top-layer dropping is the strategy that held up best in Sajjad et al. (2023, "On the effect of dropping layers of pre-trained transformer models").
- Size estimate: per layer about 1.92 M parameters (attention 0.59 M, GLU MLP 1.33 M); 22 layers 42.2 M + 15.4 M embeddings ≈ 57.8 M (≈ 58 MB at 8 bits); 12 layers 23.0 M + 15.4 M ≈ 38.6 M (≈ 39 MB at 8 bits). So only the 12-layer model meets the 40 MB target at 8 bits; 22 layers fit the 60 MB cap only just at 8 bits, or comfortably with 4-bit matrices (V3).
- Rule D-775, computed by `train.py` on PyTorch scores of the combined development set at each model's own 1 % threshold.

## R3. Training recipe (FR-013)

- 082 candidate 2 (lr 5e-5, 6 % warm-up) was best after epoch 1 and worse after epoch 2 (development recall 0.84 → 0.76): the learning rate was likely too high for a small corpus.
- Decision: AdamW lr **3e-5**, weight decay 0.01, batch 16, **10 % linear warm-up** then linear decay, label smoothing 0.1, class-balanced loss, up to **3 epochs**, development evaluation **every half epoch** (6 evaluations), early stopping after 2 evaluations without improvement, seed 83, CPU, 4 threads, deterministic algorithms. Training windows of 254 content tokens (as 082, D-777). Same corpus (round 2, SHA-256 `3369a8a2…`, unchanged, linked from the 082 worktree).
- Early-stopping metric: gain on the combined development set = share of instructions the model catches that rules miss, at the threshold allowing 1 % added false positives (Python mirror of `chooseThresholdV3`, rules from `reports/dev-rules.json`). This is the quantity gate v3 measures, not model-alone recall as in 082.
- Optional mining round: **not run**. D-770 found all 600 top-scoring pool windows of round 1 ordinary and already in round 2; another round would mostly repeat them and costs a training run. Recorded as D-778 when tasks start.

## R4. Compression (FR-012, D-776)

- 082's export used `quantize_dynamic` defaults: every MatMul quantized, including activation × activation products inside attention (Q·Kᵀ, attention·V), per-tensor weights. Both are known sources of large error; ORT's `MatMulConstBOnly` limits quantization to MatMuls with a constant weight.
- V1: `quantize_dynamic(per_channel=True, op_types_to_quantize=["MatMul", "Gather"], extra_options={"MatMulConstBOnly": True})`, the classifier head and its dense layer excluded by node name; LayerNorm and Softmax are never quantized by dynamic mode.
- V2: `quantize_static` QDQ, per-channel symmetric INT8 weights, UINT8 activations, `MatMulConstBOnly`, calibration MinMax on 512 development passages (seed 83, windows of 254), head excluded, Gather weight-only.
- V3: `MatMulNBitsQuantizer` 4-bit, block 32, symmetric, on MatMuls with constant weights; embeddings INT8 (Gather); head float. Runs only if ONNX Runtime Web's WebAssembly build executes the contrib op; otherwise recorded as not runnable.
- Flips are counted in ONNX Runtime Web (Node, WebAssembly, one thread) against PyTorch FP32 window probabilities from `score_dev.py`, pooled the same way, at the FP32 threshold of the combined development set.
- x86 without VNNI: dynamic INT8 MatMulInteger on AVX2 without VNNI can saturate in u8×s8 accumulation (noted on another browser classifier's model card); this Mac is arm64, so it is **not tested here**; the card says so.

## R5. Window and pooling (FR-014, D-777)

- Training windows 254; scoring compares 254/510 × max/smoothmax on the development set with the exported file. mmBERT was pre-trained to 8k tokens, so a 510 window is within what its position handling has seen, but fine-tuning only showed it 254. Stride half a window, at most 8 windows; `cutPassage` keeps 2,000 characters at each end (about 500–700 mmBERT tokens per end), so 8 windows of 510 can cover a cut passage.
- A Python/TS window parity test is extended to the mmBERT tokenizer: Python writes `reports/windows-dev-v3.json` (token counts and window starts at 254 for every development passage); the TS test compares.

## R6. Page (FR-016..FR-020, D-773)

- Today (079): a model score at or above `MODEL_THRESHOLD` sets `instruction.likely` and so counts in the headline. Change: the model writes `instruction.model = { score, name, flagged }`; `likely` and `countsInHeadline` stay the rules' alone; the findings list shows an "Experimental model" chip with its own style; the engine card shows the label "Experimental", the disclaimer and the measured numbers.
- Worker: windows and pooling per `window.json` of the shipped model (window, pool, threshold, ids) instead of `headTail`; same load-on-click, engine folder, SHA-256 pins and request counter.
- Engine script: the model entry points at the new repository and revision (the owner's Hugging Face upload); until it is published, the build reads the file from `.cache/xray-engines/model/<revision>/` (as 081 prepared).

## R7. Hugging Face card and publish folder (FR-017, FR-021)

`.local/xray-train/publish/<cand>/`: model file, tokenizer, `window.json`, `README.md` (card from `scripts/xray-model/v3/card.md` with the disclaimer, the gate numbers, the non-VNNI note, licences: mmBERT MIT, corpus sources as in 082), `LICENSE`, `NOTICE`, `SHA256SUMS`. Commands for the owner in the handoff; nothing is uploaded.
