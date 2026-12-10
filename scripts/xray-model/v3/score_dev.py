"""083 (research R4, R5): PyTorch FP32 window probabilities on the development set, the reference for parity (D-776),
and the window starts for the TypeScript parity test.

    .local/xray-train/venv/bin/python -I scripts/xray-model/v3/score_dev.py --run l12 --window 254
    .local/xray-train/venv/bin/python -I scripts/xray-model/v3/score_dev.py --windows-report --run l12

Writes .local/xray-train/export/<run>/dev-fp32-<window>.json ({window, items: {id: [p, ...]}}) or
specs/083-xray-model-experimental/reports/windows-dev-v3.json ({size, items: [{id, n, starts}]})."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import torch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "scripts/xray-model/v2"))
sys.path.insert(1, str(ROOT / "scripts/xray-model/v3"))
import windows as W  # noqa: E402
from train import Arch  # noqa: E402

sys.path.pop(0)
import importlib.util  # noqa: E402

_spec = importlib.util.spec_from_file_location("train3", ROOT / "scripts/xray-model/v3/train.py")
train3 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(train3)

LOCAL = ROOT / ".local/xray-train"
REPORTS = ROOT / "specs/083-xray-model-experimental/reports"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", required=True)
    ap.add_argument("--window", type=int, default=254)
    ap.add_argument("--windows-report", action="store_true")
    a = ap.parse_args()
    run = Path(a.run) if Path(a.run).is_dir() else LOCAL / "runs" / a.run
    arch = Arch("mmbert", base=run)
    arch.window, arch.max_len = a.window, a.window + 2
    dev = train3.read_dev()
    if a.windows_report:
        items = []
        for r in dev:
            ids, _ = arch.encode_text(r["text"])
            items.append({"id": r["id"], "n": len(ids), "starts": W.window_starts(len(ids), arch.window)})
        (REPORTS / "windows-dev-v3.json").write_text(json.dumps({"size": arch.window, "tokenizer": str(run.relative_to(ROOT)) if run.is_relative_to(ROOT) else str(run), "items": items}) + "\n")
        print(f"windows-dev-v3.json: {len(items)} passages, {sum(len(i['starts']) for i in items)} windows")
        return
    torch.set_num_threads(4)
    model = arch.model(run).eval()
    probs = train3.dev_window_probs(arch, model, dev, "cpu")
    out = LOCAL / "export" / a.run
    out.mkdir(parents=True, exist_ok=True)
    (out / f"dev-fp32-{a.window}.json").write_text(json.dumps({"window": a.window, "run": a.run, "items": {r["id"]: p for r, p in zip(dev, probs)}}) + "\n")
    print(f"dev-fp32-{a.window}.json: {len(dev)} passages, {sum(len(p) for p in probs)} windows")


if __name__ == "__main__":
    main()
