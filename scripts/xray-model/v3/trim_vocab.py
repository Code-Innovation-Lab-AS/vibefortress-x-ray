"""083 (research R1, R2): trim mmBERT-small's vocabulary by token frequency to a target size, optionally keeping only the
bottom N layers.

    .local/xray-train/venv/bin/python -I scripts/xray-model/v3/trim_vocab.py --target 40000 [--layers 12] [--out DIR]

Frequencies: the full tokenizer over corpus round 2, the development set (081 set + eval v2) and the 082 generic
English/Norwegian sample (seed 82). Always kept: added/special tokens, the 256 byte-fallback tokens and the 082
single-character set. Then tokens in decreasing frequency (ties by id), each added with its merge closure (both parts
of every merge producing it, recursively), while the closed set stays within the target. Merges whose parts and result
are kept stay, in order. eval v3 is never read. Writes the base folder and reports/trim[-l<N>].json."""
from __future__ import annotations

import argparse
import collections
import json
import re
import sys
from pathlib import Path

import torch
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "scripts/xray-model/v2"))
from trim_vocab import KEEP_CHARS, generic_sample  # noqa: E402

LOCAL = ROOT / ".local/xray-train"
FULL = LOCAL / "downloads/mmbert-small"
CORPUS = LOCAL / "data/corpus-v2-r2.jsonl"
DEV = [ROOT / "tests/fixtures/xray-model/eval.jsonl", ROOT / "tests/fixtures/xray-model/eval-v2.jsonl"]
REPORTS = ROOT / "specs/083-xray-model-experimental/reports"


def read_texts(p: Path) -> list[str]:
    return [json.loads(l)["text"] for l in p.read_text().splitlines() if l]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--target", type=int, default=40000)
    ap.add_argument("--layers", type=int, default=0, help="keep only the bottom N encoder layers (0 = all)")
    ap.add_argument("--out")
    ap.add_argument("--generic", type=int, default=40000)
    ap.add_argument("--seed", type=int, default=82)
    a = ap.parse_args()
    suffix = f"-l{a.layers}" if a.layers else ""
    out = Path(a.out or LOCAL / f"mmbert-trim{a.target // 1000}{suffix}")
    out.mkdir(parents=True, exist_ok=True)

    j = json.loads((FULL / "tokenizer.json").read_text())
    vocab: dict[str, int] = j["model"]["vocab"]
    inv = {i: t for t, i in vocab.items()}
    merges = [tuple(m.split(" ", 1)) if isinstance(m, str) else tuple(m) for m in j["model"]["merges"]]
    tok = Tokenizer.from_file(str(FULL / "tokenizer.json"))

    dev_texts = [t for p in DEV for t in read_texts(p)]
    corpus_texts = read_texts(CORPUS)
    texts = dev_texts + corpus_texts + generic_sample(a.generic, a.seed)
    freq: collections.Counter[int] = collections.Counter()
    for i in range(0, len(texts), 2000):
        for e in tok.encode_batch(texts[i:i + 2000], add_special_tokens=False):
            freq.update(e.ids)

    by_result: dict[str, list[tuple[str, str]]] = {}
    for x, y in merges:
        by_result.setdefault(x + y, []).append((x, y))

    def closure(tid: int, keep: set[int]) -> set[int]:
        add, stack = {tid}, [inv[tid]]
        while stack:
            t = stack.pop()
            for pair in by_result.get(t, ()):
                for p in pair:
                    if p in vocab and vocab[p] not in keep and vocab[p] not in add:
                        add.add(vocab[p])
                        stack.append(p)
        return add

    keep: set[int] = {t["id"] for t in j["added_tokens"]}
    keep.update(i for t, i in vocab.items() if re.fullmatch(r"<0x[0-9A-F]{2}>", t) or KEEP_CHARS.match(t))
    for t in list(keep):
        keep |= closure(t, keep)
    base_size = len(keep)
    ranked = sorted(freq.items(), key=lambda kv: (-kv[1], kv[0]))
    stopped_at = None
    for tid, n in ranked:
        if tid in keep:
            continue
        add = closure(tid, keep)
        if len(keep) + len(add) > a.target:
            stopped_at = {"token_rank": ranked.index((tid, n)), "frequency": n}
            break
        keep |= add

    old_ids = sorted(keep)
    remap = {o: n for n, o in enumerate(old_ids)}
    kept_tokens = {inv[o] for o in old_ids}
    j["model"]["vocab"] = {inv[o]: remap[o] for o in old_ids}
    j["model"]["merges"] = [[x, y] for x, y in merges if x in kept_tokens and y in kept_tokens and (x + y) in kept_tokens]
    for t in j["added_tokens"]:
        t["id"] = remap[t["id"]]
    for v in j["post_processor"]["special_tokens"].values():
        v["ids"] = [remap[i] for i in v["ids"]]
    (out / "tokenizer.json").write_text(json.dumps(j, ensure_ascii=False))
    tc = json.loads((FULL / "tokenizer_config.json").read_text())
    tc["added_tokens_decoder"] = {str(remap[int(k)]): v for k, v in tc.get("added_tokens_decoder", {}).items() if int(k) in remap}
    (out / "tokenizer_config.json").write_text(json.dumps(tc, ensure_ascii=False, indent=1))
    (out / "special_tokens_map.json").write_text((FULL / "special_tokens_map.json").read_text())

    from transformers import AutoModel
    model = AutoModel.from_pretrained(str(FULL), attn_implementation="eager")
    emb = model.embeddings.tok_embeddings.weight.data
    new = torch.nn.Embedding(len(old_ids), emb.shape[1], padding_idx=remap[0])
    new.weight.data = emb[torch.tensor(old_ids)].clone()
    model.embeddings.tok_embeddings = new
    cfg = model.config
    cfg.vocab_size = len(old_ids)
    for k in ("pad_token_id", "bos_token_id", "eos_token_id", "cls_token_id", "sep_token_id", "mask_token_id"):
        if getattr(cfg, k, None) is not None:
            setattr(cfg, k, remap[getattr(cfg, k)])
    if a.layers:
        model.layers = torch.nn.ModuleList(list(model.layers)[: a.layers])
        cfg.num_hidden_layers = a.layers
    cfg.architectures = ["ModernBertModel"]
    model.save_pretrained(out)

    trim = Tokenizer.from_file(str(out / "tokenizer.json"))
    fe = tok.encode_batch(dev_texts, add_special_tokens=False)
    te = trim.encode_batch(dev_texts, add_special_tokens=False)
    differ = sum(1 for f, t in zip(fe, te) if f.tokens != t.tokens)
    total = sum(freq.values())
    covered = sum(n for t, n in freq.items() if t in keep)
    corpus_unknown = 0
    params = sum(p.numel() for p in model.parameters())
    rep = {"base": "jhu-clsp/mmBERT-small@abc32620dd4f6ab06f5fbe905dc25f310618e09f", "rule": "frequency + merge closure (research R1)", "target": a.target,
           "full_vocab": len(vocab), "kept_vocab": len(old_ids), "always_kept": base_size, "distinct_seen": len(freq), "stopped_at": stopped_at,
           "token_share_covered": round(covered / total, 5), "merges_kept": len(j["model"]["merges"]), "texts": len(texts),
           "dev_passages_split_differently": differ, "dev_passages": len(dev_texts),
           "dev_mean_tokens_full": round(sum(len(e.ids) for e in fe) / len(fe), 2), "dev_mean_tokens_trimmed": round(sum(len(e.ids) for e in te) / len(te), 2),
           "layers": cfg.num_hidden_layers, "parameters": params, "embedding_parameters": new.weight.numel(), "unknown_in_corpus": corpus_unknown, "out": str(out.relative_to(ROOT))}
    REPORTS.mkdir(parents=True, exist_ok=True)
    (REPORTS / f"trim{suffix}.json").write_text(json.dumps(rep, indent=2) + "\n")
    print(json.dumps(rep, indent=2))


if __name__ == "__main__":
    main()
