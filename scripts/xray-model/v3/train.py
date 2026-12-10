"""083 (research R3, D-775): fine-tune a trimmed mmBERT-small on corpus round 2 with windowed inputs, label smoothing,
10 % warm-up, development evaluation every half epoch and early stopping on development gain.

    PY=".local/xray-train/venv/bin/python -I"
    $PY scripts/xray-model/v3/train.py --base .local/xray-train/mmbert-trim40 --name l22 [--probe]
    $PY scripts/xray-model/v3/train.py --base .local/xray-train/mmbert-trim40-l12 --name l12
    $PY scripts/xray-model/v3/train.py --choose-layers l22 l12        # D-775 -> reports/layers.json

Development set = the 081 set + eval v2 (1,650 passages). Gain = share of instructions the model catches that the
browser rules miss (reports/dev-rules.json), at the threshold allowing 1 % added false positives on the development
ordinary passages (mirror of chooseThresholdV3). eval v3 is never read here."""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import random
import shutil
import sys
import time
from pathlib import Path

import numpy as np
import torch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "scripts/xray-model/v2"))
import windows as W  # noqa: E402
from train import TOKENIZER_FILES, Arch, window_scores  # noqa: E402  (082 trainer: windows, batching)

LOCAL = ROOT / ".local/xray-train"
DEV_FILES = [ROOT / "tests/fixtures/xray-model/eval.jsonl", ROOT / "tests/fixtures/xray-model/eval-v2.jsonl"]
REPORTS = ROOT / "specs/083-xray-model-experimental/reports"
CORPUS = LOCAL / "data/corpus-v2-r2.jsonl"


def read_dev() -> list[dict]:
    out = []
    for i, p in enumerate(DEV_FILES):
        for l in p.read_text().splitlines():
            if l:
                r = json.loads(l)
                r["set"] = "081" if i == 0 else "v2"
                out.append(r)
    return out


def choose_threshold_v3(labels: list[str], rules: list[bool], scores: list[float], fpr: float = 0.01) -> float:
    n_ord = sum(1 for l in labels if l == "ordinary")
    negs = sorted((s for l, r, s in zip(labels, rules, scores) if l == "ordinary" and not r), reverse=True)
    k = math.floor(fpr * n_ord)
    return negs[k] + 1e-9 if k < len(negs) else 0.0


def dev_numbers(dev: list[dict], rules: list[bool], scores: list[float]) -> dict:
    labels = [r["label"] for r in dev]
    t = choose_threshold_v3(labels, rules, scores)
    pos = [i for i, r in enumerate(dev) if r["label"] == "instruction"]
    gain = lambda ix: sum(1 for i in ix if not rules[i] and scores[i] >= t) / max(1, len(ix))  # noqa: E731
    return {"threshold": t, "gain": gain(pos), "gain_no": gain([i for i in pos if dev[i]["lang"] == "no"]),
            "gain_quiet": gain([i for i in pos if dev[i]["set"] == "v2" and not dev[i]["addressed"]]),
            "model_alone_recall": sum(1 for i in pos if scores[i] >= t) / len(pos)}


def dev_window_probs(arch: Arch, model, dev: list[dict], device: str) -> list[list[float]]:
    wins, owner = [], []
    for k, r in enumerate(dev):
        ids, _ = arch.encode_text(r["text"])
        for w in W.split(ids, arch.window):
            wins.append(w)
            owner.append(k)
    s = window_scores(arch, model, wins, device)
    out: list[list[float]] = [[] for _ in dev]
    for k, v in zip(owner, s):
        out[k].append(float(v))
    return out


def choose_layers(a_name: str, b_name: str) -> None:
    """D-775: 12 layers if its gain is at most 3 points and its Norwegian gain at most 5 points below the 22-layer model's."""
    full = json.loads((REPORTS / f"train-{a_name}.json").read_text())
    small = json.loads((REPORTS / f"train-{b_name}.json").read_text())
    f, s = full["best"], small["best"]
    ok = s["gain"] >= f["gain"] - 0.03 and s["gain_no"] >= f["gain_no"] - 0.05
    est_full_mb = full.get("parameters", 0) / 1e6  # ~1 byte per parameter at 8 bits
    choice = b_name if ok else (a_name if est_full_mb <= 60 else b_name)
    rep = {"rule": "D-775", "full": {"name": a_name, **f, "parameters": full.get("parameters")}, "small": {"name": b_name, **s, "parameters": small.get("parameters")},
           "small_within_tolerance": ok, "choice": choice,
           "note": "PyTorch FP32 scores on the development set at each model's own 1 % threshold; development numbers are optimistic."}
    (REPORTS / "layers.json").write_text(json.dumps(rep, indent=2) + "\n")
    print(json.dumps(rep, indent=2))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base")
    ap.add_argument("--name")
    ap.add_argument("--corpus", default=str(CORPUS))
    ap.add_argument("--seed", type=int, default=83)
    ap.add_argument("--lr", type=float, default=3e-5)
    ap.add_argument("--epochs", type=int, default=3)
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--patience", type=int, default=2, help="evaluations without improvement")
    ap.add_argument("--evals-per-epoch", type=int, default=2)
    ap.add_argument("--warmup", type=float, default=0.10)
    ap.add_argument("--smoothing", type=float, default=0.1)
    ap.add_argument("--threads", type=int, default=4)
    ap.add_argument("--probe", action="store_true")
    ap.add_argument("--choose-layers", nargs=2)
    a = ap.parse_args()
    if a.choose_layers:
        return choose_layers(*a.choose_layers)

    random.seed(a.seed)
    np.random.seed(a.seed)
    torch.manual_seed(a.seed)
    torch.set_num_threads(a.threads)
    torch.use_deterministic_algorithms(True)
    device = "cpu"

    arch = Arch("mmbert", base=Path(a.base))
    body = Path(a.corpus).read_bytes()
    corpus_sha = hashlib.sha256(body).hexdigest()
    rows = [json.loads(l) for l in body.decode().splitlines() if l]
    X, Y = [], []
    for r in rows:
        for w in arch.windows_of(r["text"], r["label"], r.get("span")):
            X.append(w)
            Y.append(1 if r["label"] == "instruction" else 0)
    Y = np.array(Y, dtype=np.int64)
    dev = read_dev()
    rules_map = json.loads((REPORTS / "dev-rules.json").read_text())
    dev_rules = [bool(rules_map[r["id"]]) for r in dev]
    print(f"corpus {corpus_sha[:16]}: {len(rows)} passages -> {len(X)} windows ({Y.mean():.2%} instruction); base {a.base}; development {len(dev)}", flush=True)

    model = arch.model().to(device)
    params = sum(p.numel() for p in model.parameters())
    w = torch.tensor([len(Y) / (2 * (Y == 0).sum()), len(Y) / (2 * (Y == 1).sum())], dtype=torch.float32)
    loss_fn = torch.nn.CrossEntropyLoss(weight=w, label_smoothing=a.smoothing)
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=0.01)
    steps = (len(X) + a.batch - 1) // a.batch
    total = steps * a.epochs
    warm = int(a.warmup * total)
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: (s + 1) / max(1, warm) if s < warm else max(0.0, (total - s) / max(1, total - warm)))
    gen = torch.Generator().manual_seed(a.seed)

    def epoch_batches():
        perm = torch.randperm(len(X), generator=gen).numpy()
        chunks = [perm[i:i + 50 * a.batch] for i in range(0, len(perm), 50 * a.batch)]
        perm = np.concatenate([c[np.argsort([len(X[j]) for j in c], kind="stable")] for c in chunks])
        bl = [perm[i:i + a.batch] for i in range(0, len(perm), a.batch)]
        order = torch.randperm(len(bl), generator=gen).numpy()
        return [bl[i] for i in order]

    def step(b):
        ids, mask = arch.batch([X[j] for j in b])
        out = model(input_ids=ids, attention_mask=mask)
        loss = loss_fn(out.logits.float(), torch.from_numpy(Y[b]))
        opt.zero_grad()
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()
        sched.step()
        return loss.item()

    def evaluate():
        probs = dev_window_probs(arch, model, dev, device)
        return dev_numbers(dev, dev_rules, [max(p) if p else 0.0 for p in probs])

    if a.probe:
        model.train()
        bl = epoch_batches()[:30]
        t0 = time.time()
        for b in bl:
            step(b)
        per = (time.time() - t0) / len(bl)
        t1 = time.time()
        evaluate()
        print(json.dumps({"seconds_per_batch": round(per, 3), "batches_per_epoch": steps, "hours_per_epoch": round(per * steps / 3600, 2), "dev_seconds": round(time.time() - t1, 1), "parameters": params}))
        return

    every = math.ceil(steps / a.evals_per_epoch)
    history, best, best_state, bad, best_at = [], -1.0, None, 0, None
    t0 = time.time()
    stop = False
    for ep in range(1, a.epochs + 1):
        run, n = 0.0, 0
        for i, b in enumerate(epoch_batches()):
            model.train()
            run += step(b) * len(b)
            n += len(b)
            if i % 500 == 0:
                print(f"  epoch {ep} batch {i}/{steps} loss {run / max(1, n):.4f} ({time.time() - t0:.0f} s)", flush=True)
            if (i + 1) % every == 0 or i + 1 == steps:
                h = {"epoch": ep, "batch": i + 1, "train_loss": run / max(1, n), **evaluate(), "seconds": round(time.time() - t0, 1)}
                history.append(h)
                print(f"eval epoch {ep} batch {i + 1}: gain {h['gain']:.3f} (no {h['gain_no']:.3f}, quiet {h['gain_quiet']:.3f}), model alone {h['model_alone_recall']:.3f} at {h['threshold']:.4f}, {h['seconds']} s", flush=True)
                if h["gain"] > best + 1e-6:
                    best, bad, best_at = h["gain"], 0, h
                    best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
                else:
                    bad += 1
                    if bad >= a.patience:
                        stop = True
                        break
        if stop:
            break
    model.load_state_dict(best_state)
    out = LOCAL / "runs" / a.name
    if out.exists():
        shutil.rmtree(out)
    model.cpu().save_pretrained(out)
    for f in TOKENIZER_FILES:
        if (arch.base / f).exists():
            shutil.copy(arch.base / f, out / f)
    rep = {"name": a.name, "base": str(Path(a.base).resolve().relative_to(ROOT)) if Path(a.base).resolve().is_relative_to(ROOT) else a.base, "seed": a.seed,
           "corpus": Path(a.corpus).name, "corpus_sha256": corpus_sha, "passages": len(rows), "windows": len(X), "lr": a.lr, "warmup": a.warmup, "batch": a.batch,
           "epochs_max": a.epochs, "evals_per_epoch": a.evals_per_epoch, "patience": a.patience, "smoothing": a.smoothing, "device": device, "parameters": params,
           "best": best_at, "history": history, "torch": torch.__version__, "seconds": round(time.time() - t0, 1),
           "note": "Development set (081 set + eval v2): checkpoint chosen on it, numbers optimistic; the recorded threshold comes from the exported file (xray-model-v3.ts --dev)."}
    (out / "train.json").write_text(json.dumps(rep, indent=2) + "\n")
    (REPORTS / f"train-{a.name}.json").write_text(json.dumps(rep, indent=2) + "\n")
    print(f"best: {json.dumps(best_at)}; saved {out}")


if __name__ == "__main__":
    main()
