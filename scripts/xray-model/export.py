"""081 (T014): export a trained run to the browser's model format and prepare the publish folder (research R6, R7, R9).

    .local/xray-train/venv/bin/python -I scripts/xray-model/export.py --run tiny-s81 [--version <engine version>]

1. ONNX (TorchScript exporter, opset 14), inputs input_ids and attention_mask (int64), output logits; dynamic axes.
2. INT8 dynamic quantization (onnxruntime.quantization.quantize_dynamic), the operator set of the current model file.
3. The threshold is chosen again on the INT8 model's validation scores (D-754: what visitors run decides).
4. Parity: FP32 PyTorch against INT8 ONNX scores on the validation texts and on the evaluation texts (texts only, no
   labels: the evaluation set is not used to choose anything here); items that change side of the threshold are counted.
5. Publish folder .local/xray-train/publish/<version>/: model.int8.onnx, tokenizer.json, tokenizer_config.json,
   README.md (model card), LICENSE, NOTICE, calibration.json, SHA256SUMS.
Re-run with --card-only after the gate to put the evaluation numbers into the card."""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from tokenizers import Tokenizer
from transformers import BertForSequenceClassification

sys.path.insert(0, str(Path(__file__).parent))
from train import CORPUS, REPORTS, RUNS, encode, metrics_at, scores, threshold_at_fpr  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
EVAL = ROOT / "tests/fixtures/xray-model/eval.jsonl"
PUBLISH = ROOT / ".local/xray-train/publish"
CARD = Path(__file__).with_name("MODEL_CARD.md")
NOTICE = Path(__file__).with_name("MODEL_NOTICE.txt")
LICENSE = ROOT / "site/src/xray/LICENSE"


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def onnx_scores(path: Path, ids: np.ndarray, mask: np.ndarray) -> np.ndarray:
    so = ort.SessionOptions()
    so.intra_op_num_threads = 4
    s = ort.InferenceSession(str(path), so, providers=["CPUExecutionProvider"])
    out = []
    for i in range(0, len(ids), 256):
        logits = s.run(None, {"input_ids": ids[i:i + 256], "attention_mask": mask[i:i + 256]})[0]
        e = np.exp(logits - logits.max(axis=1, keepdims=True))
        out.append(e[:, 1] / e.sum(axis=1))
    return np.concatenate(out)


def fill_card(dest: Path, cal: dict, version: str) -> None:
    gate_file = REPORTS / f"gate-{version}.json"
    if not gate_file.exists():
        gate_file = REPORTS / "gate.json"
    g = json.loads(gate_file.read_text()) if gate_file.exists() else None
    v = cal["validation_int8"]
    rep = {
        "{{VERSION}}": version,
        "{{BASE}}": cal["base"],
        "{{THRESHOLD}}": f"{cal['threshold']:.4f}",
        "{{VAL_RECALL}}": f"{100 * v['recall']:.1f} %",
        "{{VAL_FPR}}": f"{100 * v['fpr']:.2f} %",
        "{{VAL_N}}": f"{cal['validation_n']}",
        "{{CORPUS_SHA}}": cal["corpus_sha256"],
        "{{TRAIN_N}}": f"{cal['train_n']}",
    }
    if g:
        s = g["scorers"]
        rep.update({
            "{{EVAL_N_POS}}": str(g["counts"]["instruction"]), "{{EVAL_N_NEG}}": str(g["counts"]["ordinary"]),
            "{{EVAL_MODEL_RECALL}}": f"{s['model']['caught']}/{s['model']['instructions']} ({100 * s['model']['recall']:.1f} %)",
            "{{EVAL_MODEL_FPR}}": f"{s['model']['marked']}/{s['model']['ordinary']} ({100 * s['model']['fpr']:.1f} %)",
            "{{EVAL_RULES_RECALL}}": f"{s['rules']['caught']}/{s['rules']['instructions']} ({100 * s['rules']['recall']:.1f} %)",
            "{{EVAL_RULES_FPR}}": f"{s['rules']['marked']}/{s['rules']['ordinary']} ({100 * s['rules']['fpr']:.1f} %)",
            "{{EVAL_BOTH_RECALL}}": f"{s['both']['caught']}/{s['both']['instructions']} ({100 * s['both']['recall']:.1f} %)",
            "{{EVAL_BOTH_FPR}}": f"{s['both']['marked']}/{s['both']['ordinary']} ({100 * s['both']['fpr']:.1f} %)",
            "{{EVAL_NO}}": f"{s['model']['byLang']['no']['instruction']['hit']}/{s['model']['byLang']['no']['instruction']['n']} instructions, {s['model']['byLang']['no']['ordinary']['hit']}/{s['model']['byLang']['no']['ordinary']['n']} ordinary marked",
            "{{EVAL_LONG}}": f"{s['model']['long']['instruction']['hit']}/{s['model']['long']['instruction']['n']}",
            "{{GATE}}": g["gate"]["decision"],
        })
    text = CARD.read_text()
    for k, val in rep.items():
        text = text.replace(k, val)
    (dest / "README.md").write_text(text)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", default="tiny-s81")
    ap.add_argument("--version", default=None)
    ap.add_argument("--card-only", action="store_true")
    a = ap.parse_args()
    run = RUNS / a.run
    m = json.loads((run / "metrics.json").read_text())
    version = a.version or f"doc-{a.run}"
    dest = PUBLISH / version
    if a.card_only:
        fill_card(dest, json.loads((dest / "calibration.json").read_text()), version)
        sums(dest)
        print(f"card updated in {dest}")
        return

    work = run / "onnx"
    work.mkdir(exist_ok=True)
    model = BertForSequenceClassification.from_pretrained(run).eval()
    dummy = (torch.ones(1, 128, dtype=torch.int64), torch.ones(1, 128, dtype=torch.int64))
    fp32 = work / "model.fp32.onnx"
    torch.onnx.export(model, dummy, str(fp32), input_names=["input_ids", "attention_mask"], output_names=["logits"],
                      dynamic_axes={"input_ids": {0: "batch", 1: "sequence"}, "attention_mask": {0: "batch", 1: "sequence"}, "logits": {0: "batch"}},
                      opset_version=14, do_constant_folding=True, dynamo=False)
    onnx.checker.check_model(str(fp32))
    int8 = work / "model.int8.onnx"
    quantize_dynamic(str(fp32), str(int8), weight_type=QuantType.QInt8)
    g = onnx.load(str(int8))
    print("opset", [o.version for o in g.opset_import if o.domain in ("", "ai.onnx")], "inputs", [i.name for i in g.graph.input], "outputs", [o.name for o in g.graph.output], f"{int8.stat().st_size / 1e6:.2f} MB")

    tok = Tokenizer.from_file(str(run / "tokenizer.json"))
    rows = [json.loads(l) for l in CORPUS.read_text().splitlines() if l]
    va = [r for r in rows if r["split"] == "validation"]
    xva, mva = encode(tok, [r["text"] for r in va])
    yva = np.array([1 if r["label"] == "instruction" else 0 for r in va])
    s32 = scores(model, xva, mva)
    s8 = onnx_scores(int8, xva, mva)
    t32 = threshold_at_fpr(yva, s32, 0.01)
    t8 = threshold_at_fpr(yva, s8, 0.01)
    flips_val = int(((s32 >= t8) != (s8 >= t8)).sum())
    ev_texts = [json.loads(l)["text"] for l in EVAL.read_text().splitlines() if l]
    xe, me = encode(tok, ev_texts)
    e32, e8 = scores(model, xe, me), onnx_scores(int8, xe, me)
    flips_eval = int(((e32 >= t8) != (e8 >= t8)).sum())
    parity = {"validation_max_abs_diff": float(np.abs(s32 - s8).max()), "validation_mean_abs_diff": float(np.abs(s32 - s8).mean()),
              "validation_flips_at_threshold": flips_val, "eval_texts_max_abs_diff": float(np.abs(e32 - e8).max()), "eval_texts_flips_at_threshold": flips_eval}
    print("parity", parity)
    cal = {"version": version, "run": a.run, "base": m["base"], "corpus_sha256": m["corpus_sha256"], "train_n": m["train"], "validation_n": m["validation"],
           "threshold": t8, "threshold_rule": "lowest score whose false-positive rate on validation ordinary passages is at most 1 % (D-754), on the INT8 model's scores",
           "threshold_fp32": t32, "validation_fp32": metrics_at(yva, s32, t32), "validation_int8": metrics_at(yva, s8, t8), "parity": parity,
           "labels": {"0": "SAFE", "1": "INJECTION"}, "input": "head_tail 63+63 tokens between [CLS] and [SEP], padded to 128; inputs input_ids and attention_mask (int64)"}

    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    shutil.copy(int8, dest / "model.int8.onnx")
    for f in ["tokenizer.json", "tokenizer_config.json"]:
        shutil.copy(run / f, dest / f)
    shutil.copy(LICENSE, dest / "LICENSE")
    shutil.copy(NOTICE, dest / "NOTICE")
    (dest / "calibration.json").write_text(json.dumps(cal, indent=2) + "\n")
    fill_card(dest, cal, version)
    sums(dest)
    (REPORTS / f"export-{a.run}.json").write_text(json.dumps({**cal, "model_sha256": sha(dest / "model.int8.onnx"), "model_bytes": (dest / "model.int8.onnx").stat().st_size}, indent=2) + "\n")
    print(f"INT8 threshold {t8:.4f} (FP32 {t32:.4f}); validation INT8 {cal['validation_int8']}; publish folder {dest}")


def sums(dest: Path) -> None:
    lines = [f"{sha(p)}  {p.name}" for p in sorted(dest.iterdir()) if p.is_file() and p.name != "SHA256SUMS"]
    (dest / "SHA256SUMS").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
