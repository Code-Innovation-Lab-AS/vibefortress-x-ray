"""082 (T005): the Python mirror of `chooseThresholds` (scripts/xray-model-lib.ts, D-765), for early stopping only.
The recorded thresholds always come from the TypeScript side on the INT8 export."""
from __future__ import annotations

import math


def choose_thresholds(labels: list[str], rules: list[bool], scores: list[float], strong_fpr: float = 0.01, weak_fpr: float = 0.04) -> tuple[float, float]:
    n_ord = sum(1 for l in labels if l == "ordinary")
    negs = sorted((s for l, r, s in zip(labels, rules, scores) if l == "ordinary" and not r), reverse=True)
    k = math.floor(strong_fpr * n_ord)
    strong = negs[k] + 1e-9 if k < len(negs) else 0.0
    below = [s for s in negs if s < strong]
    k2 = math.floor(weak_fpr * n_ord)
    weak = min(strong, below[k2] + 1e-9 if k2 < len(below) else 0.0)
    return strong, weak


def recall_at(labels: list[str], scores: list[float], t: float) -> float:
    pos = [s for l, s in zip(labels, scores) if l == "instruction"]
    return sum(1 for s in pos if s >= t) / max(1, len(pos))
