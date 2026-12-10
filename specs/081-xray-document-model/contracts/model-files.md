# Contract: the model files the worker loads

The worker (`site/src/xray/workers/model.worker.ts`) is not changed. A model can replace the current one only if:

| Item | Requirement |
|---|---|
| `model.int8.onnx` | ONNX, opset ≥ 11, INT8 dynamic quantization, inputs `input_ids` and `attention_mask` (int64, shape `[batch, seq]` with `[1,128]` working), first output `logits` float32 `[batch, 2]` ordered `[SAFE, INJECTION]`; runs in ONNX Runtime Web 1.31.1 WASM with one thread |
| `tokenizer.json`, `tokenizer_config.json` | the base model's WordPiece tokenizer, unchanged (same vocabulary and ids: `[PAD]` 0, `[CLS]` 101, `[SEP]` 102), lower-casing |
| Input | `headTail` of `checks/instructions-model.ts`: 63 + 63 content tokens, 128 total |
| Threshold | `MODEL_THRESHOLD` in `checks/instructions-model.ts` = the threshold chosen on validation (D-754) |
| Card, licence, notice | `MODEL_CARD.md`, `MODEL_LICENSE.txt`, `MODEL_NOTICE.txt` served next to the model |
| Lock | every file in `site/xray-engines.lock.json` `model` with bytes, SHA-256 and `from` |
