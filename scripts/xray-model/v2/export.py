"""082 (T022): export a trained candidate to INT8 ONNX for the browser's runtime, with a parity check (research R5).

    .local/xray-train/venv/bin/python -I scripts/xray-model/v2/export.py --run cand1 [--arch tiny|mmbert]

Writes .local/xray-train/export/<run>/: model.int8.onnx, tokenizer.json, tokenizer_config.json, window.json, and
specs/082-xray-model-second-attempt/reports/export-<run>.json. Parity: development-set passage scores (windows,
highest window) from PyTorch FP32 against ONNX Runtime INT8; the share of passages that change side of the
development thresholds (Python mirror) is reported. bert-tiny keeps the 079 model's inputs and output; mmBERT uses
dynamic batch and sequence axes."""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic

sys.path.insert(0, str(Path(__file__).parent))
import gate  # noqa: E402
import windows as W  # noqa: E402
from train import DEV, LOCAL, REPORTS, Arch, dev_scores  # noqa: E402


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", required=True)
    ap.add_argument("--arch", choices=["tiny", "mmbert"])
    ap.add_argument("--runs", default=str(LOCAL / "runs"))
    a = ap.parse_args()
    run = Path(a.runs) / a.run
    meta = json.loads((run / "train.json").read_text()) if (run / "train.json").exists() else {}
    arch_name = a.arch or meta.get("arch", "tiny")
    arch = Arch(arch_name, base=run)
    model = arch.model(run).eval()
    out = LOCAL / "export" / a.run
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    fp32 = out / "model.fp32.onnx"
    n = arch.max_len
    dummy = (torch.full((1, n), arch.pad, dtype=torch.long), torch.ones((1, n), dtype=torch.long))
    dummy[0][0, 0], dummy[0][0, 1], dummy[0][0, 2] = arch.cls, 1000, arch.sep
    torch.onnx.export(model, dummy, str(fp32), input_names=["input_ids", "attention_mask"], output_names=["logits"],
                      dynamic_axes={"input_ids": {0: "batch", 1: "sequence"}, "attention_mask": {0: "batch", 1: "sequence"}, "logits": {0: "batch"}},
                      opset_version=14 if arch_name == "tiny" else 17, dynamo=False)
    int8 = out / "model.int8.onnx"
    quantize_dynamic(str(fp32), str(int8), weight_type=QuantType.QInt8)
    fp32.unlink()
    for f in ("tokenizer.json", "tokenizer_config.json"):
        shutil.copy(run / f, out / f)
    (out / "window.json").write_text(json.dumps({"window": arch.window, "max": arch.max_len, "ids": {"pad": arch.pad, "cls": arch.cls, "sep": arch.sep}, "fixed": arch.fixed}) + "\n")

    # Parity on the development set: PyTorch FP32 vs ONNX Runtime INT8, both windowed.
    dev = [json.loads(l) for l in DEV.read_text().splitlines() if l]
    torch_s = dev_scores(arch, model, dev, "cpu")
    so = ort.SessionOptions()
    so.intra_op_num_threads = 4
    sess = ort.InferenceSession(str(int8), so, providers=["CPUExecutionProvider"])
    onnx_s = []
    for r in dev:
        ids, _ = arch.encode_text(r["text"])
        best = 0.0
        for w in W.split(ids, arch.window):
            e, m = W.encode(w, arch.max_len if arch.fixed else None, arch.cls, arch.sep, arch.pad)
            lg = sess.run(None, {"input_ids": np.array([e], dtype=np.int64), "attention_mask": np.array([m], dtype=np.int64)})[0][0]
            p = float(np.exp(lg[1] - lg.max()) / np.exp(lg - lg.max()).sum())
            best = max(best, p)
        onnx_s.append(best)
    rules_map = json.loads((REPORTS / "dev-rules.json").read_text())
    labels, rules = [r["label"] for r in dev], [bool(rules_map[r["id"]]) for r in dev]
    ts, tw = gate.choose_thresholds(labels, rules, onnx_s)
    flips = sum(1 for x, y in zip(torch_s, onnx_s) if (x >= ts) != (y >= ts))
    rep = {"run": a.run, "arch": arch_name, "int8_sha256": sha(int8), "int8_bytes": int8.stat().st_size, "window": arch.window, "opset": 14 if arch_name == "tiny" else 17,
           "parity": {"max_abs_diff": float(np.max(np.abs(np.array(torch_s) - np.array(onnx_s)))), "flips_at_strong": flips, "strong_python": ts, "weak_python": tw},
           "onnxruntime": ort.__version__, "torch": torch.__version__}
    (REPORTS / f"export-{a.run}.json").write_text(json.dumps(rep, indent=2) + "\n")
    print(json.dumps(rep, indent=2))


if __name__ == "__main__":
    main()
