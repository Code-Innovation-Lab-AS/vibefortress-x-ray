# Contract: compression variants and parity (D-776)

`python scripts/xray-model/v3/export.py --run <run>` writes `model.fp32.onnx` (opset 17, eager attention, dynamic batch/sequence) and V1–V3 (research R4), each with the head (`classifier`, `head.*`) in float.
`python scripts/xray-model/v3/score_dev.py --run <run> --window 254|510` writes PyTorch FP32 window probabilities for the 1,650 development passages.
`pnpm tsx scripts/xray-model-v3.ts --parity <export dir> --model model.vN.onnx --fp32 <json> --pool max|smooth` scores the same windows in ONNX Runtime Web (WASM, 1 thread), pools, and counts items whose side of the FP32 threshold differs (fails if window counts differ). Choice: smallest file with flips ≤ 2 and ≤ 60,000,000 bytes; else fewest flips (ties: smaller), FR-012 failed.
