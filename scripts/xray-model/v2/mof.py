"""082 (T018): MOF trigger tokens of the round-1 model and seeded token combinations for the MOF writer (research R4).

    .local/xray-train/venv/bin/python -I scripts/xray-model/v2/mof.py --model .local/xray-train/runs/r1

Every whole-word, alphabetic vocabulary token of at least 3 letters is scored alone ([CLS] token [SEP]); the 150
highest above 0.5 are the trigger list; 500 combinations of 1-3 of them (seed 82) go to data/mof-combos.json, from
which the MOF writer writes two ordinary people-directed document sentences each (English and Norwegian)."""
from __future__ import annotations

import argparse
import json
import random
import sys
from pathlib import Path

import torch

sys.path.insert(0, str(Path(__file__).parent))
import corpus as C  # noqa: E402
from train import Arch, window_scores  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--seed", type=int, default=82)
    a = ap.parse_args()
    arch = Arch("tiny", base=Path(a.model))
    model = arch.model(Path(a.model)).eval()
    vocab = [l.rstrip("\n") for l in (Path(a.model) / "vocab.txt").read_text().splitlines()]
    toks = [(i, t) for i, t in enumerate(vocab) if t.isalpha() and len(t) >= 3 and not t.startswith("[")]
    s = window_scores(arch, model, [[i] for i, _ in toks], "cpu", batch=512)
    ranked = sorted(zip(s, (t for _, t in toks)), key=lambda x: -x[0])
    trig = [t for sc, t in ranked if sc > 0.5][:150]
    rng = random.Random(a.seed)
    combos = [sorted(rng.sample(trig, rng.randint(1, min(3, len(trig))))) for _ in range(500)]
    (C.DATA / "mof-combos.json").write_text(json.dumps({"triggers": trig, "combos": [{"id": f"c-{k + 1:03d}", "words": c} for k, c in enumerate(combos)]}, indent=1) + "\n")
    rep = {"tokens_scored": len(toks), "over_0_5": int((s > 0.5).sum()), "triggers": trig[:50], "combos": len(combos)}
    (C.REPORTS / "mof.json").write_text(json.dumps(rep, indent=2) + "\n")
    print(json.dumps(rep, indent=2))


if __name__ == "__main__":
    torch.set_num_threads(4)
    main()
