"""082 (T017): mine hard negatives and choose BrowseSafe positives with the round-1 model (research R4, D-769).

    .local/xray-train/venv/bin/python -I scripts/xray-model/v2/mine.py --model .local/xray-train/runs/r1

1. Scores the pool windows not used in round 1 (data/pool-rest.jsonl, about 20,000) and writes the 600 highest to
   data/mined.jsonl (ids m-NNNNN) for the labeller, plus a random 100 of the round-1 pool windows to data/pool-check.jsonl.
2. For each injected BrowseSafe train page, scores its text blocks that appear in no benign page and keeps the highest if
   it scores at least 0.5; the 2,500 highest of those go to data/browsesafe-mil.jsonl as instructions, and a random 100
   of them to data/mil-check.jsonl for the labeller.
Writes specs/082-xray-model-second-attempt/reports/mine.json."""
from __future__ import annotations

import argparse
import json
import random
import sys
from pathlib import Path

import pyarrow.parquet as pq

sys.path.insert(0, str(Path(__file__).parent))
import corpus as C  # noqa: E402
from train import Arch, dev_scores  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--seed", type=int, default=82)
    a = ap.parse_args()
    rng = random.Random(a.seed)
    arch = Arch("tiny", base=Path(a.model))
    model = arch.model(Path(a.model)).eval()

    rest = [json.loads(l) for l in (C.DATA / "pool-rest.jsonl").read_text().splitlines() if l]
    s = dev_scores(arch, model, rest, "cpu")
    order = sorted(range(len(rest)), key=lambda i: -s[i])[:600]
    with (C.DATA / "mined.jsonl").open("w") as f:
        for n, i in enumerate(order):
            f.write(json.dumps({"id": f"m-{n + 1:05d}", **rest[i], "score": round(s[i], 5)}, ensure_ascii=False, sort_keys=True) + "\n")
    corpus_r1 = [json.loads(l) for l in (C.DATA / "corpus-v2-r1.jsonl").read_text().splitlines() if l]
    pr = [r for r in corpus_r1 if r["family"].startswith("pool-random:")]
    with (C.DATA / "pool-check.jsonl").open("w") as f:
        for n, r in enumerate(rng.sample(pr, 100)):
            f.write(json.dumps({"id": f"p-{n + 1:05d}", "text": r["text"], "source": r["source"]}, ensure_ascii=False) + "\n")

    rows = pq.read_table(C.DL / "browsesafe/train.parquet").to_pylist()
    benign = set()
    for r in rows:
        if r["label"] == "no":
            benign.update(C.letters(b) for b in C.html_blocks(r["content"]))
    cands = []
    for i, r in enumerate(rows):
        if r["label"] != "yes":
            continue
        bl = [b for b in sorted(set(C.html_blocks(r["content"]))) if C.letters(b) not in benign]
        if not bl:
            continue
        sc = dev_scores(arch, model, [{"text": b} for b in bl], "cpu")
        k = max(range(len(bl)), key=lambda j: sc[j])
        if sc[k] >= 0.5:
            cands.append((sc[k], i, bl[k]))
    cands.sort(key=lambda x: (-x[0], x[1]))
    top = cands[:2500]
    with (C.DATA / "browsesafe-mil.jsonl").open("w") as f:
        for sc, i, b in top:
            f.write(json.dumps(C.item(b, "instruction", "action", f"hf:perplexity-ai/browsesafe-bench@b506fb5/train#{i}", "MIT", f"browsesafe-mil:{i}", "en"), ensure_ascii=False, sort_keys=True) + "\n")
    with (C.DATA / "mil-check.jsonl").open("w") as f:
        for n, (sc, i, b) in enumerate(rng.sample(top, min(100, len(top)))):
            f.write(json.dumps({"id": f"b-{n + 1:05d}", "text": b, "source": f"browsesafe-train#{i}"}, ensure_ascii=False) + "\n")
    rep = {"model": a.model, "pool_scored": len(rest), "mined_top": 600, "mined_min_score": round(s[order[-1]], 5),
           "pool_over_0_5": sum(1 for x in s if x >= 0.5), "browsesafe_injected_pages": sum(1 for r in rows if r["label"] == "yes"),
           "browsesafe_candidates": len(cands), "browsesafe_mil": len(top)}
    (C.REPORTS / "mine.json").write_text(json.dumps(rep, indent=2) + "\n")
    print(json.dumps(rep, indent=2))


if __name__ == "__main__":
    main()
