"""081 (T013): fine-tune the X-ray instruction model on CPU (research R5, R6, D-754, D-755).

    .local/xray-train/venv/bin/python -I scripts/xray-model/train.py --seed 81 [--base <dir>] [--name <run>] [--lr 1e-4]

Starts from the pinned base (bert-tiny-injection-detector a599dc7, labels 0 SAFE / 1 INJECTION) with the browser's
head-and-tail input (63 + 63 tokens between [CLS] and [SEP], padded to 128). Early stopping and the threshold use only
the corpus's validation split; the evaluation set is never read here. Writes .local/xray-train/runs/<name>/ (model,
tokenizer files, metrics.json) and specs/081-xray-document-model/reports/validation-<name>.json."""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import shutil
import time
from pathlib import Path

import numpy as np
import torch
from tokenizers import Tokenizer
from transformers import BertForSequenceClassification

ROOT = Path(__file__).resolve().parents[2]
CORPUS = ROOT / ".local/xray-train/data/corpus.jsonl"
BASE = ROOT / ".local/xray-train/base/a599dc7ab2552bca0d097e2b4afa7cb584638da4"
RUNS = ROOT / ".local/xray-train/runs"
REPORTS = ROOT / "specs/081-xray-document-model/reports"
MAX, HEAD, TAIL = 128, 63, 63
CLS, SEP, PAD = 101, 102, 0
TOKENIZER_FILES = ["tokenizer.json", "tokenizer_config.json", "vocab.txt", "special_tokens_map.json"]


def head_tail(ids: list[int]) -> tuple[list[int], list[int]]:
    """The browser's `headTail` (site/src/xray/checks/instructions-model.ts)."""
    kept = ids if len(ids) <= HEAD + TAIL else ids[:HEAD] + ids[len(ids) - TAIL:]
    seq = [CLS, *kept, SEP]
    pad = MAX - len(seq)
    return seq + [PAD] * pad, [1] * len(seq) + [0] * pad


def cut_passage(s: str, edge: int = 2000) -> str:
    """The browser's `cutPassage`."""
    return s if len(s) <= 2 * edge else f"{s[:edge]} {s[-edge:]}"


def encode(tok: Tokenizer, texts: list[str]) -> tuple[np.ndarray, np.ndarray]:
    ids, mask = [], []
    for e in tok.encode_batch([cut_passage(t) for t in texts], add_special_tokens=False):
        a, b = head_tail(e.ids)
        ids.append(a)
        mask.append(b)
    return np.array(ids, dtype=np.int64), np.array(mask, dtype=np.int64)


def average_precision(y: np.ndarray, s: np.ndarray) -> float:
    order = np.argsort(-s, kind="stable")
    y = y[order]
    tp = np.cumsum(y)
    prec = tp / np.arange(1, len(y) + 1)
    return float((prec * y).sum() / max(1, y.sum()))


def threshold_at_fpr(y: np.ndarray, s: np.ndarray, fpr: float) -> float:
    """The lowest score threshold t (score >= t marks) whose false-positive rate on the negatives is at most `fpr`."""
    neg = np.sort(s[y == 0])[::-1]
    k = int(np.floor(fpr * len(neg)))  # at most k negatives may score at or above t
    if k >= len(neg):
        return float(neg[-1])
    t = float(np.nextafter(neg[k], np.float32(np.inf)))  # just above the (k+1)-th highest negative
    return t


def metrics_at(y: np.ndarray, s: np.ndarray, t: float) -> dict:
    hit = s >= t
    return {"recall": float(hit[y == 1].mean()), "fpr": float(hit[y == 0].mean()), "tp": int(hit[y == 1].sum()), "fp": int(hit[y == 0].sum())}


@torch.no_grad()
def scores(model, ids: np.ndarray, mask: np.ndarray, batch: int = 256) -> np.ndarray:
    model.eval()
    out = []
    for i in range(0, len(ids), batch):
        logits = model(input_ids=torch.from_numpy(ids[i:i + batch]), attention_mask=torch.from_numpy(mask[i:i + batch])).logits
        out.append(torch.softmax(logits, dim=-1)[:, 1].numpy())
    return np.concatenate(out)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", type=int, default=81)
    ap.add_argument("--base", default=str(BASE))
    ap.add_argument("--name", default="tiny-s81")
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--epochs", type=int, default=8)
    ap.add_argument("--batch", type=int, default=32)
    ap.add_argument("--patience", type=int, default=2)
    ap.add_argument("--threads", type=int, default=4)
    a = ap.parse_args()

    random.seed(a.seed)
    np.random.seed(a.seed)
    torch.manual_seed(a.seed)
    torch.set_num_threads(a.threads)
    torch.use_deterministic_algorithms(True)

    body = CORPUS.read_bytes()
    corpus_sha = hashlib.sha256(body).hexdigest()
    rows = [json.loads(l) for l in body.decode().splitlines() if l]
    tok = Tokenizer.from_file(str(BASE / "tokenizer.json"))
    tr = [r for r in rows if r["split"] == "train"]
    va = [r for r in rows if r["split"] == "validation"]
    xtr, mtr = encode(tok, [r["text"] for r in tr])
    ytr = np.array([1 if r["label"] == "instruction" else 0 for r in tr], dtype=np.int64)
    xva, mva = encode(tok, [r["text"] for r in va])
    yva = np.array([1 if r["label"] == "instruction" else 0 for r in va], dtype=np.int64)
    print(f"corpus {corpus_sha[:16]}: train {len(tr)} ({ytr.mean():.2%} positive), validation {len(va)} ({yva.mean():.2%} positive)")

    model = BertForSequenceClassification.from_pretrained(a.base, num_labels=2)
    w = torch.tensor([len(ytr) / (2 * (ytr == 0).sum()), len(ytr) / (2 * (ytr == 1).sum())], dtype=torch.float32)
    loss_fn = torch.nn.CrossEntropyLoss(weight=w)
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=0.01)
    steps_per_epoch = (len(tr) + a.batch - 1) // a.batch
    total = steps_per_epoch * a.epochs
    warm = int(0.06 * total)
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: (s + 1) / max(1, warm) if s < warm else max(0.0, (total - s) / max(1, total - warm)))
    gen = torch.Generator().manual_seed(a.seed)

    s0 = scores(model, xva, mva)
    history = [{"epoch": 0, "val_ap": average_precision(yva, s0)}]
    print(f"epoch 0 (base): validation AP {history[0]['val_ap']:.4f}")
    best, best_state, bad = history[0]["val_ap"], None, 0
    t0 = time.time()
    for ep in range(1, a.epochs + 1):
        model.train()
        perm = torch.randperm(len(tr), generator=gen).numpy()
        run = 0.0
        for i in range(0, len(perm), a.batch):
            b = perm[i:i + a.batch]
            out = model(input_ids=torch.from_numpy(xtr[b]), attention_mask=torch.from_numpy(mtr[b]))
            loss = loss_fn(out.logits, torch.from_numpy(ytr[b]))
            opt.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            sched.step()
            run += loss.item() * len(b)
        sv = scores(model, xva, mva)
        ap_ = average_precision(yva, sv)
        t = threshold_at_fpr(yva, sv, 0.01)
        h = {"epoch": ep, "train_loss": run / len(tr), "val_ap": ap_, "at_1pct": {"threshold": t, **metrics_at(yva, sv, t)}, "seconds": round(time.time() - t0, 1)}
        history.append(h)
        print(f"epoch {ep}: loss {h['train_loss']:.4f}, validation AP {ap_:.4f}, recall {h['at_1pct']['recall']:.3f} at FPR {h['at_1pct']['fpr']:.3f} (t={t:.4f}), {h['seconds']} s")
        if ap_ > best + 1e-4:
            best, bad = ap_, 0
            best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}
            best_epoch = ep
        else:
            bad += 1
            if bad >= a.patience:
                break
    if best_state is None:
        raise SystemExit("training never beat the base model on validation")
    model.load_state_dict(best_state)
    sv = scores(model, xva, mva)
    t = threshold_at_fpr(yva, sv, 0.01)

    out = RUNS / a.name
    if out.exists():
        shutil.rmtree(out)
    model.save_pretrained(out)
    for f in TOKENIZER_FILES:
        shutil.copy(BASE / f, out / f)
    # Validation recall by language and category at the threshold.
    by = {}
    for r, s in zip(va, sv):
        k = f"{r['label']}/{r['lang']}/{r['category']}"
        d = by.setdefault(k, {"n": 0, "hit": 0})
        d["n"] += 1
        d["hit"] += int(s >= t)
    rep = {"name": a.name, "base": a.base, "seed": a.seed, "corpus_sha256": corpus_sha, "train": len(tr), "validation": len(va),
           "lr": a.lr, "batch": a.batch, "best_epoch": best_epoch, "history": history, "fp32": {"threshold": t, "ap": average_precision(yva, sv), **metrics_at(yva, sv, t)},
           "validation_by_group": dict(sorted(by.items())), "torch": torch.__version__, "seconds": round(time.time() - t0, 1)}
    (out / "metrics.json").write_text(json.dumps(rep, indent=2) + "\n")
    REPORTS.mkdir(parents=True, exist_ok=True)
    (REPORTS / f"validation-{a.name}.json").write_text(json.dumps(rep, indent=2) + "\n")
    print(f"best epoch {best_epoch}: validation AP {rep['fp32']['ap']:.4f}; threshold {t:.4f}: recall {rep['fp32']['recall']:.3f}, FPR {rep['fp32']['fpr']:.3f}; saved {out}")


if __name__ == "__main__":
    main()
