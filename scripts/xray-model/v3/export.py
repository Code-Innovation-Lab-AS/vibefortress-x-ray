"""083 (research R4, D-776): export a trained run to FP32 ONNX and three compressed variants for ONNX Runtime Web.

    .local/xray-train/venv/bin/python -I scripts/xray-model/v3/export.py --run l12 [--variants v1 v2 v3]

Writes .local/xray-train/export/<run>/: model.fp32.onnx, model.v1.onnx, model.v2.onnx, model.v3.onnx, tokenizer files,
window.json, export.json. Every variant keeps LayerNorm, Softmax and the classifier head (`head.*`, `classifier`) in
float and quantises weights only where a MatMul has a constant weight:
  v1  dynamic INT8, per-channel weights, MatMul + Gather (embeddings), MatMulConstBOnly
  v2  static QDQ INT8, per-channel symmetric weights, UINT8 activations calibrated (MinMax) on 512 development windows
  v3  4-bit weight-only MatMulNBits (block 32, symmetric), then INT8 embeddings (dynamic Gather)
Parity is measured on the TypeScript side in ONNX Runtime Web (xray-model-v3.ts --parity)."""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import shutil
import sys
from pathlib import Path

import numpy as np
import onnx
import torch
from onnxruntime.quantization import CalibrationDataReader, CalibrationMethod, QuantFormat, QuantType, quantize_dynamic, quantize_static

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "scripts/xray-model/v2"))
sys.path.insert(1, str(ROOT / "scripts/xray-model/v3"))
import windows as W  # noqa: E402
from train import Arch  # noqa: E402

LOCAL = ROOT / ".local/xray-train"
DEV_FILES = [ROOT / "tests/fixtures/xray-model/eval.jsonl", ROOT / "tests/fixtures/xray-model/eval-v2.jsonl"]


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def head_nodes(path: Path) -> list[str]:
    m = onnx.load(str(path), load_external_data=False)
    return [n.name for n in m.graph.node if "/head/" in n.name or "/classifier/" in n.name or n.name.startswith("/classifier") or n.name.startswith("/head")]


class DevWindows(CalibrationDataReader):
    def __init__(self, arch: Arch, n: int, seed: int):
        texts = [json.loads(l)["text"] for p in DEV_FILES for l in p.read_text().splitlines() if l]
        wins = [w for t in texts for w in W.split(arch.encode_text(t)[0], arch.window)]
        random.Random(seed).shuffle(wins)
        self.feeds = []
        for w in wins[:n]:
            e, m = W.encode(w, None, arch.cls, arch.sep, arch.pad)
            self.feeds.append({"input_ids": np.array([e], dtype=np.int64), "attention_mask": np.array([m], dtype=np.int64)})
        self.it = iter(self.feeds)

    def get_next(self):
        return next(self.it, None)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", required=True)
    ap.add_argument("--variants", nargs="*", default=["v1", "v2", "v3"])
    ap.add_argument("--calib", type=int, default=512)
    ap.add_argument("--seed", type=int, default=83)
    a = ap.parse_args()
    run = LOCAL / "runs" / a.run
    arch = Arch("mmbert", base=run)
    out = LOCAL / "export" / a.run
    out.mkdir(parents=True, exist_ok=True)
    fp32 = out / "model.fp32.onnx"
    if not fp32.exists():
        model = arch.model(run).eval()
        n = 16
        ids = torch.full((1, n), arch.pad, dtype=torch.long)
        ids[0, :4] = torch.tensor([arch.cls, 1000, 1001, arch.sep])
        mask = (ids != arch.pad).long()
        with torch.no_grad():
            torch.onnx.export(model, (ids, mask), str(fp32), input_names=["input_ids", "attention_mask"], output_names=["logits"],
                              dynamic_axes={"input_ids": {0: "batch", 1: "sequence"}, "attention_mask": {0: "batch", 1: "sequence"}, "logits": {0: "batch"}},
                              opset_version=17, dynamo=False)
        del model
    for f in ("tokenizer.json", "tokenizer_config.json"):
        shutil.copy(run / f, out / f)
    (out / "window.json").write_text(json.dumps({"window": arch.window, "max": arch.max_len, "ids": {"pad": arch.pad, "cls": arch.cls, "sep": arch.sep}, "fixed": False}) + "\n")
    exclude = head_nodes(fp32)
    print(f"head nodes kept in float: {exclude}", flush=True)
    rep = {"run": a.run, "fp32": {"sha256": sha(fp32), "bytes": fp32.stat().st_size}, "head_nodes_float": exclude, "variants": {}}
    if "v1" in a.variants:
        v1 = out / "model.v1.onnx"
        quantize_dynamic(str(fp32), str(v1), weight_type=QuantType.QInt8, per_channel=True, op_types_to_quantize=["MatMul", "Gather"], nodes_to_exclude=exclude,
                         extra_options={"MatMulConstBOnly": True})
        rep["variants"]["v1"] = {"sha256": sha(v1), "bytes": v1.stat().st_size}
    if "v2" in a.variants:
        v2 = out / "model.v2.onnx"
        quantize_static(str(fp32), str(v2), DevWindows(arch, a.calib, a.seed), quant_format=QuantFormat.QDQ, op_types_to_quantize=["MatMul", "Gather"],
                        per_channel=True, activation_type=QuantType.QUInt8, weight_type=QuantType.QInt8, nodes_to_exclude=exclude, calibrate_method=CalibrationMethod.MinMax,
                        extra_options={"MatMulConstBOnly": True, "WeightSymmetric": True, "ActivationSymmetric": False})
        rep["variants"]["v2"] = {"sha256": sha(v2), "bytes": v2.stat().st_size, "calibration_windows": a.calib, "seed": a.seed}
    if "v3" in a.variants:
        from onnxruntime.quantization.matmul_nbits_quantizer import MatMulNBitsQuantizer
        tmp = out / "model.v3-matmul.onnx"
        q = MatMulNBitsQuantizer(onnx.load(str(fp32)), block_size=32, is_symmetric=True, nodes_to_exclude=exclude, op_types_to_quantize=("MatMul",))
        q.process()
        q.model.save_model_to_file(str(tmp), use_external_data_format=False)
        v3 = out / "model.v3.onnx"
        quantize_dynamic(str(tmp), str(v3), weight_type=QuantType.QInt8, per_channel=True, op_types_to_quantize=["Gather"], nodes_to_exclude=exclude)
        tmp.unlink()
        rep["variants"]["v3"] = {"sha256": sha(v3), "bytes": v3.stat().st_size}
    prev = json.loads((out / "export.json").read_text()) if (out / "export.json").exists() else {"variants": {}}
    rep["variants"] = {**prev.get("variants", {}), **rep["variants"]}
    import onnxruntime
    rep["onnxruntime"], rep["torch"] = onnxruntime.__version__, torch.__version__
    (out / "export.json").write_text(json.dumps(rep, indent=2) + "\n")
    print(json.dumps(rep, indent=2))


if __name__ == "__main__":
    main()
