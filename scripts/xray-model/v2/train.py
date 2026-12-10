"""082 (T016, T021, T026): fine-tune a candidate with windowed inputs, label smoothing and early stopping on the
development set (research R3, R5, D-765, D-766).

    PY=".local/xray-train/venv/bin/python -I"
    $PY scripts/xray-model/v2/train.py --arch tiny   --corpus .local/xray-train/data/corpus-v2-r1.jsonl --name r1
    $PY scripts/xray-model/v2/train.py --arch mmbert --corpus .local/xray-train/data/corpus-v2-r2.jsonl --name cand2 [--device mps] [--probe]
    $PY scripts/xray-model/v2/train.py --windows-report      # reports/windows-dev.json for the TS parity test

Training items are windows (windows.py): every window of an ordinary passage is ordinary; for an instruction passage
with a known `span`, the windows holding it are instructions and the rest are dropped; an instruction passage without a
span that is longer than one window keeps a head-and-tail input. After each epoch the development set
(tests/fixtures/xray-model/eval.jsonl) is scored window by window (highest window), the strong threshold is chosen by
D-765 with the browser rules' answers (reports/dev-rules.json), and the epoch with the highest model-alone recall at that
threshold is kept. eval v2 is never read here."""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import shutil
import sys
import time
from pathlib import Path

import numpy as np
import torch
from tokenizers import Tokenizer

sys.path.insert(0, str(Path(__file__).parent))
import gate  # noqa: E402
import windows as W  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]
LOCAL = ROOT / ".local/xray-train"
DEV = ROOT / "tests/fixtures/xray-model/eval.jsonl"
REPORTS = ROOT / "specs/082-xray-model-second-attempt/reports"
TINY_BASE = LOCAL / "base/a599dc7ab2552bca0d097e2b4afa7cb584638da4"
MMBERT_TRIM = LOCAL / "mmbert-trim"
TOKENIZER_FILES = ["tokenizer.json", "tokenizer_config.json", "special_tokens_map.json", "vocab.txt"]


class Arch:
    def __init__(self, name: str, base: Path | None = None):
        self.name = name
        self.base = base or (TINY_BASE if name == "tiny" else MMBERT_TRIM)
        self.tok = Tokenizer.from_file(str(self.base / "tokenizer.json"))
        cfg = json.loads((self.base / "tokenizer_config.json").read_text())
        if name == "tiny":
            self.window, self.max_len, self.fixed = 126, 128, True
            self.cls, self.sep, self.pad = 101, 102, 0
        else:
            self.window, self.max_len, self.fixed = 254, 256, False
            tid = lambda k: self.tok.token_to_id(cfg[k] if isinstance(cfg[k], str) else cfg[k]["content"])  # noqa: E731
            self.cls, self.sep, self.pad = tid("cls_token"), tid("sep_token"), tid("pad_token")

    def model(self, path: Path | None = None):
        from transformers import AutoModelForSequenceClassification
        kw = {} if self.name == "tiny" else {"attn_implementation": "eager"}
        return AutoModelForSequenceClassification.from_pretrained(str(path or self.base), num_labels=2, id2label={0: "SAFE", 1: "INJECTION"}, label2id={"SAFE": 0, "INJECTION": 1}, **kw)

    def encode_text(self, text: str):
        e = self.tok.encode(W.cut_passage(text), add_special_tokens=False)
        return e.ids, e.offsets

    def head_tail(self, ids: list[int]) -> list[int]:
        h = self.window // 2
        return ids if len(ids) <= self.window else ids[:h] + ids[len(ids) - (self.window - h):]

    def windows_of(self, text: str, label: str, span: list[int] | None) -> list[list[int]]:
        """Training windows of one passage (D-766)."""
        ids, offs = self.encode_text(text)
        if len(ids) <= self.window:
            return [ids]
        starts = W.window_starts(len(ids), self.window)
        if label == "ordinary":
            return [ids[s:s + self.window] for s in starts]
        if not span or len(text) > 4000:
            return [self.head_tail(ids)]
        tok_in = [i for i, (a, b) in enumerate(offs) if b > span[0] and a < span[1]]
        if not tok_in:
            return [self.head_tail(ids)]
        ts, te = tok_in[0], tok_in[-1] + 1
        out = []
        for s in starts:
            e = s + self.window
            if (s <= ts and te <= e) or (te - ts > self.window and min(e, te) - max(s, ts) >= self.window // 2):
                out.append(ids[s:e])
        return out or [self.head_tail(ids)]

    def batch(self, wins: list[list[int]]) -> tuple[torch.Tensor, torch.Tensor]:
        n = self.max_len if self.fixed else max(len(w) for w in wins) + 2
        ids, mask = zip(*(W.encode(w, n, self.cls, self.sep, self.pad) for w in wins))
        return torch.tensor(ids, dtype=torch.long), torch.tensor(mask, dtype=torch.long)


@torch.no_grad()
def window_scores(arch: Arch, model, wins: list[list[int]], device: str, batch: int = 64) -> np.ndarray:
    model.eval()
    order = sorted(range(len(wins)), key=lambda i: len(wins[i]))
    out = np.zeros(len(wins), dtype=np.float64)
    for i in range(0, len(order), batch):
        b = order[i:i + batch]
        ids, mask = arch.batch([wins[j] for j in b])
        logits = model(input_ids=ids.to(device), attention_mask=mask.to(device)).logits.float().cpu()
        out[b] = torch.softmax(logits, dim=-1)[:, 1].numpy()
    return out


def dev_scores(arch: Arch, model, dev: list[dict], device: str) -> list[float]:
    wins, owner = [], []
    for k, r in enumerate(dev):
        ids, _ = arch.encode_text(r["text"])
        for w in W.split(ids, arch.window):
            wins.append(w)
            owner.append(k)
    s = window_scores(arch, model, wins, device)
    best = [0.0] * len(dev)
    for k, v in zip(owner, s):
        best[k] = max(best[k], float(v))
    return best


def windows_report() -> None:
    arch = Arch("tiny")
    dev = [json.loads(l) for l in DEV.read_text().splitlines() if l]
    items = []
    for r in dev:
        ids, _ = arch.encode_text(r["text"])
        items.append({"id": r["id"], "n": len(ids), "starts": W.window_starts(len(ids), arch.window)})
    (REPORTS / "windows-dev.json").write_text(json.dumps({"size": arch.window, "tokenizer": "bert-tiny-injection-detector@a599dc7", "items": items}) + "\n")
    print(f"windows-dev.json: {len(items)} passages, {sum(len(i['starts']) for i in items)} windows")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--arch", choices=["tiny", "mmbert"], default="tiny")
    ap.add_argument("--corpus")
    ap.add_argument("--name")
    ap.add_argument("--seed", type=int, default=82)
    ap.add_argument("--lr", type=float)
    ap.add_argument("--epochs", type=int)
    ap.add_argument("--batch", type=int)
    ap.add_argument("--patience", type=int)
    ap.add_argument("--smoothing", type=float, default=0.1)
    ap.add_argument("--threads", type=int, default=4)
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--max-items", type=int, default=0, help="subsample training windows with the seed (spec edge case)")
    ap.add_argument("--probe", action="store_true", help="time 30 batches and exit")
    ap.add_argument("--windows-report", action="store_true")
    ap.add_argument("--base", help="override the base model folder")
    a = ap.parse_args()
    if a.windows_report:
        return windows_report()
    tiny = a.arch == "tiny"
    lr = a.lr or (1e-4 if tiny else 5e-5)
    epochs = a.epochs or (8 if tiny else 4)
    bs = a.batch or (32 if tiny else 16)
    patience = a.patience or (2 if tiny else 1)

    random.seed(a.seed)
    np.random.seed(a.seed)
    torch.manual_seed(a.seed)
    torch.set_num_threads(a.threads)
    if a.device == "cpu":
        torch.use_deterministic_algorithms(True)

    arch = Arch(a.arch, base=Path(a.base) if a.base else None)
    body = Path(a.corpus).read_bytes()
    corpus_sha = hashlib.sha256(body).hexdigest()
    rows = [json.loads(l) for l in body.decode().splitlines() if l]
    X, Y, fam = [], [], []
    for r in rows:
        for w in arch.windows_of(r["text"], r["label"], r.get("span")):
            X.append(w)
            Y.append(1 if r["label"] == "instruction" else 0)
            fam.append(r.get("family", ""))
    if a.max_items and len(X) > a.max_items:
        keep_first = [i for i in range(len(X)) if Y[i] == 1 or fam[i].split(":")[0] in {"written", "mined", "mof", "pairs"}]
        rest = [i for i in range(len(X)) if i not in set(keep_first)]
        rng = random.Random(a.seed)
        rng.shuffle(rest)
        sel = sorted(keep_first + rest[:max(0, a.max_items - len(keep_first))])
        X, Y = [X[i] for i in sel], [Y[i] for i in sel]
    Y = np.array(Y, dtype=np.int64)
    dev = [json.loads(l) for l in DEV.read_text().splitlines() if l]
    rules_map = json.loads((REPORTS / "dev-rules.json").read_text())
    dev_rules = [bool(rules_map[r["id"]]) for r in dev]
    dev_labels = [r["label"] for r in dev]
    print(f"corpus {corpus_sha[:16]}: {len(rows)} passages -> {len(X)} windows ({Y.mean():.2%} instruction); arch {a.arch}, device {a.device}", flush=True)

    model = arch.model().to(a.device)
    w = torch.tensor([len(Y) / (2 * (Y == 0).sum()), len(Y) / (2 * (Y == 1).sum())], dtype=torch.float32, device=a.device)
    loss_fn = torch.nn.CrossEntropyLoss(weight=w, label_smoothing=a.smoothing)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=0.01)
    steps = (len(X) + bs - 1) // bs
    total = steps * epochs
    warm = int(0.06 * total)
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: (s + 1) / max(1, warm) if s < warm else max(0.0, (total - s) / max(1, total - warm)))
    gen = torch.Generator().manual_seed(a.seed)

    def epoch_batches():
        perm = torch.randperm(len(X), generator=gen).numpy()
        if not arch.fixed:  # bucket by length inside chunks of 50 batches, so padding stays small
            chunks = [perm[i:i + 50 * bs] for i in range(0, len(perm), 50 * bs)]
            perm = np.concatenate([c[np.argsort([len(X[j]) for j in c], kind="stable")] for c in chunks])
            bl = [perm[i:i + bs] for i in range(0, len(perm), bs)]
            order = torch.randperm(len(bl), generator=gen).numpy()
            return [bl[i] for i in order]
        return [perm[i:i + bs] for i in range(0, len(perm), bs)]

    def step(b):
        ids, mask = arch.batch([X[j] for j in b])
        out = model(input_ids=ids.to(a.device), attention_mask=mask.to(a.device))
        loss = loss_fn(out.logits.float(), torch.from_numpy(Y[b]).to(a.device))
        opt.zero_grad()
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()
        sched.step()
        return loss.item()

    if a.probe:
        model.train()
        bl = epoch_batches()[:30]
        t0 = time.time()
        for b in bl:
            step(b)
        per = (time.time() - t0) / len(bl)
        t1 = time.time()
        dev_scores(arch, model, dev, a.device)
        dv = time.time() - t1
        print(json.dumps({"seconds_per_batch": round(per, 3), "batches_per_epoch": steps, "hours_per_epoch": round(per * steps / 3600, 2), "dev_seconds": round(dv, 1), "epochs": epochs}))
        return

    history, best, best_state, bad, best_epoch = [], -1.0, None, 0, 0
    t0 = time.time()
    for ep in range(1, epochs + 1):
        model.train()
        run, n = 0.0, 0
        for i, b in enumerate(epoch_batches()):
            run += step(b) * len(b)
            n += len(b)
            if i % 500 == 0:
                print(f"  epoch {ep} batch {i}/{steps} loss {run / max(1, n):.4f} ({time.time() - t0:.0f} s)", flush=True)
        ds = dev_scores(arch, model, dev, a.device)
        ts, tw = gate.choose_thresholds(dev_labels, dev_rules, ds)
        rec = gate.recall_at(dev_labels, ds, ts)
        both = sum(1 for l, r, s in zip(dev_labels, dev_rules, ds) if l == "instruction" and (r or s >= ts)) / sum(1 for l in dev_labels if l == "instruction")
        h = {"epoch": ep, "train_loss": run / n, "dev_strong": ts, "dev_weak": tw, "dev_model_recall": rec, "dev_rules_plus_model": both, "seconds": round(time.time() - t0, 1)}
        history.append(h)
        print(f"epoch {ep}: loss {h['train_loss']:.4f}, development recall {rec:.3f} (rules+model {both:.3f}) at strong {ts:.4f}, {h['seconds']} s", flush=True)
        if rec > best + 1e-6:
            best, bad, best_epoch = rec, 0, ep
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
        else:
            bad += 1
            if bad >= patience:
                break
    model.load_state_dict(best_state)
    out = LOCAL / "runs" / a.name
    if out.exists():
        shutil.rmtree(out)
    model.cpu().save_pretrained(out)
    for f in TOKENIZER_FILES:
        if (arch.base / f).exists():
            shutil.copy(arch.base / f, out / f)
    rep = {"name": a.name, "arch": a.arch, "base": str(arch.base.relative_to(ROOT)), "seed": a.seed, "corpus": str(Path(a.corpus).name), "corpus_sha256": corpus_sha,
           "passages": len(rows), "windows": len(X), "lr": lr, "batch": bs, "smoothing": a.smoothing, "device": a.device, "best_epoch": best_epoch,
           "history": history, "torch": torch.__version__, "seconds": round(time.time() - t0, 1),
           "note": "Development-set numbers: thresholds and epoch chosen on it, optimistic; the recorded thresholds come from the INT8 export (xray-model-v2.ts --dev)."}
    (out / "train.json").write_text(json.dumps(rep, indent=2) + "\n")
    (REPORTS / f"train-{a.name}.json").write_text(json.dumps(rep, indent=2) + "\n")
    print(f"best epoch {best_epoch}: development recall {best:.3f}; saved {out}")


if __name__ == "__main__":
    main()
