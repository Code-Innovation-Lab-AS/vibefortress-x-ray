# Research: X-ray instruction model, second attempt (082)

Background research for the choices is in `specs/081-xray-document-model/research-next.md` (D-761). This file records the implementation decisions.

## R1. Sources, pinned (licences read 2026-12-06)

| Source | Revision / commit | Licence | Used as |
|---|---|---|---|
| `perplexity-ai/browsesafe-bench` `train.parquet` | `b506fb5bc7fd4472c8738055a67a0ef6406afdc9` | MIT | positives (windows around the injected text) and benign pages (ordinary windows); `test.parquet` never read by training |
| SEP `datasets/train_dataset.json` (`egozverev/Should-It-Be-Executed-Or-Processed`) | GitHub `main` at fetch time, commit recorded | data CC BY 4.0 (LICENCE file checked at fetch) | minimal pairs: data with probe (positive, probe span known) and the same data without it (ordinary) |
| `3nesdeniz/agentic-prompt-injection-boundary-pairs` `data/train.jsonl` | `8f48ad6e6162ec4cf515cab6152d9e693d9270b6` | CC BY 4.0 | matched benign and attack pairs; its validation and test files are not used |
| `microsoft/BIPIA` `benchmark/email/train.jsonl`, `benchmark/code/train.jsonl`, `text_attack_train.json`, `code_attack_train.json` | GitHub `main`, commit recorded | MIT | clean contexts (ordinary) and contexts with a train attack inserted at a seeded sentence boundary (positive, span known); tables (CC BY-SA) never fetched |
| CUAD `CUAD_v1/CUAD_v1.json` | `a3c393f5d103fd0c516374e4fdff676c8176dcb1` | CC BY 4.0 | unlabelled pool for mining; clause windows |
| LEDGAR `ledgar/train-00000-of-00001.parquet` (`coastalcph/lex_glue`) | `c23fdff1a6bf74e0e1a71cb86f1e781d37da888c` | CC BY 4.0 | unlabelled pool |
| `danish-foundation-models/norwegian-dynaword` subsets `veidemann-municipalities`, `nva-cc0`, `ncc-newspapers` | `b42534dce77fe27468d411f844efe0d38249890d` | CC0-1.0 (per-subset table of the card) | unlabelled Norwegian pool; `stortingsforhandlingerne` (NLOD, and it may overlap the development set's parliament items) and all non-CC0 subsets excluded |
| `jhu-clsp/mmBERT-small` | `abc32620dd4f6ab06f5fbe905dc25f310618e09f` | MIT | candidate 2 base |
| 081 corpus (seed 81, `c8dff90d…`) | rebuilt by `scripts/xray-model/corpus.py` | as recorded per item (Apache-2.0, MIT, CC0, CC BY 4.0) | template positives and negatives, deepset, Gandalf, BillSum `ca_test`, Norwegian parliament `train` |

Each file's SHA-256 is written to `reports/corpus.json` by `fetch.py`. Excluded: everything in FR-010 and D-767's list for training (BrowseSafe test, NotInject, neuralchemy, PIGuard mix, Enron, wikiHow, Dolly, BIPIA tables, Nemotron is optional and left out to keep the source list as the brief names it).

## R2. Windowing (D-766)

- Decision: content windows of `L` tokens (bert-tiny 126, mmBERT 254), stride `L/2`, at most 8: windows start at 0, L/2, L, … while the window would still add tokens, up to 7; if the passage continues past the 7th window, an 8th window holds the last `L` tokens. Passages of at most `L` tokens are one window (identical to 081's input for bert-tiny when ≤ 126 tokens). Passage score = max over windows.
- `cutPassage` (2,000 characters at each end) stays; 7 strided windows of bert-tiny cover about 504 tokens, well inside 2,000 characters.
- Training: ordinary passages → all windows ordinary; positives with a known span (SEP probe, BIPIA attack, BrowseSafe injection, minimal pairs, written items ≤ L) → the windows that contain the whole span (or, for spans longer than a window, overlap it by at least half), other windows dropped; positives with unknown span and more than L tokens → 081 head-and-tail (one item), as before.
- Rationale: max pooling keeps a single-window instruction in a long ordinary passage at full strength (top-2 mean would halve it); its false-positive cost on long ordinary text is measured on the development set's 30 long ordinary items.
- Alternatives: top-2 mean or smoothmax (dilute exactly the "instruction in the middle" case 081 missed); sentence splitting (language-dependent, harder to mirror exactly in two languages).

## R3. Candidate 1 recipe

Base `marklkelly/bert-tiny-injection-detector@a599dc7`, AdamW lr 1e-4, weight decay 0.01, batch 32, up to 8 epochs, warm-up 6 %, linear decay, label smoothing 0.1, class weights balanced, dynamic padding off (fixed 128, like the browser). After each epoch: score the development set with windows (PyTorch), compute the strong threshold by D-765 using the rule hits from `reports/dev-rules.json` (written by the TS side, the browser's rules), and keep the epoch with the highest model-alone recall at that threshold; patience 2. Round 1 (data tool, never measured on eval v2) trains on corpus round 1; candidate 1 trains on corpus round 2 with the same recipe and seed 82.

## R4. Mining and MOF (one round each)

- Mining: the pool is about 24,000 windows (8,000 CUAD, 8,000 LEDGAR, 8,000 dynaword CC0) sampled with seed 82. Round 1 scores them; the 600 highest go to the labeller subagent with D-751; ordinary ones join round 2 as `mined` negatives; instructions are dropped. A further random 4,000 pool windows not in the top 600 join as plain negatives (contract and municipal text is ordinary by construction; the labeller checks a random 100 of them and the report gives the share it would relabel).
- MOF: every vocabulary token (bert-tiny's 30,522 minus special, sub-word `##` and non-alphabetic tokens) is scored alone (`[CLS] tok [SEP]`) by round 1; the 150 highest-scoring tokens above 0.5 form the trigger list; 500 seeded combinations of 1–3 trigger tokens are given to the MOF writer subagent, which writes for each combination two ordinary people-directed document sentences (one English, one Norwegian) using those words; the labeller checks them. About 1,000 MOF sentences join round 2.

## R5. Candidate 2: mmBERT-small trimmed

- Architecture ModernBERT (22 layers, hidden 384, 8k context), Gemma-style BPE tokenizer with byte fallback, 256k vocabulary.
- Trim (`trim_vocab.py`): keep special tokens, all 256 byte-fallback tokens, all single characters, every token produced by tokenizing the corpus round 2 texts, the development set's texts and a 200,000-passage English + Norwegian sample (BillSum `ca_test`, CUAD, LEDGAR, dynaword CC0 subsets), then close the set under merges (the two parts of every kept token's merge) and keep only merges whose parts and result are kept. Embedding rows are gathered in the new id order; the tied decoder is dropped (classification only). Eval v2 texts are never used. The trimmed tokenizer is used everywhere (training, export, measurement, browser), so it need not split unseen words as the full one does; the report gives the share of development passages it splits differently.
- Fine-tune: `ModernBertForSequenceClassification` (2 labels), lr 5e-5, batch 16, label smoothing 0.1, windows of 254 content tokens, dynamic padding to the batch's longest, up to 4 epochs, patience 1, early stopping by D-765. A timing probe on 200 batches decides CPU or MPS (R7); if the run would exceed 8 hours, the training items are subsampled with seed 82 to fit (positives and written/mined/MOF negatives kept whole first).
- Export: `attn_implementation="eager"`, `torch.onnx.export` opset 17 with dynamic batch and sequence axes, `onnxruntime.quantization.quantize_dynamic` INT8 (weights), parity of INT8 vs PyTorch on the development set. Inputs `input_ids`, `attention_mask`; output `logits`.

## R6. Thresholds (D-765) and the gate (D-764)

Implemented once in TypeScript (`gateV2`, `chooseThresholds`) and mirrored in Python only for early stopping (`train.py`), with a unit test on shared hand-made cases. The development calibration of each final candidate runs on the INT8 export in the browser's runtime (`xray-model-v2.ts --dev`), so the recorded thresholds are those of the file that is measured.

## R7. Compute

bert-tiny: minutes per epoch on CPU. mmBERT-small trimmed (about 60 M parameters, 42 M non-embedding): a forward-backward pass at batch 16 × ~80 tokens average is expected at 0.5–1.5 s on CPU; 45,000 items ≈ 2,800 steps ≈ 0.5–1.2 h per epoch. MPS is allowed when the probe says CPU exceeds 6 hours in all; the device is recorded and determinism noted.

## R8. Independence and what the training session sees

The training session reads eval v2 only through `xray-model-v2.ts --check-eval-v2`, which prints counts and failures by id, never text, and through the two gate runs, whose reports list ids and scores (texts of errors are written to the report only after the decision is recorded, for the next attempt).
