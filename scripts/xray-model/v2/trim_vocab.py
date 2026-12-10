"""082 (T025): trim mmBERT-small's 256k vocabulary to the tokens English and Norwegian document text uses (research R5).

    .local/xray-train/venv/bin/python -I scripts/xray-model/v2/trim_vocab.py --texts <corpus.jsonl> [...] [--out .local/xray-train/mmbert-trim]

Kept: every added/special token, the 256 byte-fallback tokens, single characters of Latin, Greek-free common scripts
used in EN/NO documents, every token the full tokenizer produces on the given texts plus the development set and a
generic English and Norwegian sample (BillSum ca_test, CUAD, LEDGAR, norwegian-dynaword CC0 subsets), closed under
merges (both parts of every kept token's first merge). Merges whose parts and result are all kept stay, in order.
Embedding rows are gathered in the new id order. eval v2 is never read. The trimmed tokenizer is then used everywhere.
Writes the base model folder and specs/082-xray-model-second-attempt/reports/trim.json."""
from __future__ import annotations

import argparse
import json
import random
import re
from pathlib import Path

import pyarrow.parquet as pq
import torch
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parents[3]
LOCAL = ROOT / ".local/xray-train"
FULL = LOCAL / "downloads/mmbert-small"
DEV = ROOT / "tests/fixtures/xray-model/eval.jsonl"
REPORT = ROOT / "specs/082-xray-model-second-attempt/reports/trim.json"
KEEP_CHARS = re.compile(r"^[\u0000-ɏ -⁯₠-⃏℀-↏←-⇿∀-⋿─-╿■-◿▁]$")


def generic_sample(n: int, seed: int) -> list[str]:
    rng = random.Random(seed)
    out: list[str] = []
    dl = LOCAL / "downloads"
    led = pq.read_table(dl / "ledgar/train.parquet", columns=["text"]).column("text").to_pylist()
    out += rng.sample(led, min(n // 4, len(led)))
    cuad = json.loads((dl / "cuad/CUAD_v1.json").read_text())
    ctx = [p["context"] for d in cuad["data"] for p in d["paragraphs"]]
    for c in rng.sample(ctx, min(120, len(ctx))):
        out += [c[i:i + 2000] for i in range(0, min(len(c), 40000), 2000)]
    for sub, k in (("veidemann-municipalities", n // 4), ("nva-cc0", n // 8)):
        pf = pq.ParquetFile(dl / f"dynaword/{sub}.parquet")
        groups = rng.sample(range(pf.num_row_groups), min(6, pf.num_row_groups))
        texts = [t for g in groups for t in pf.read_row_group(g, columns=["text"]).column("text").to_pylist()]
        for t in rng.sample(texts, min(k, len(texts))):
            out.append(t[:4000])
    for f in ("billsum-ca_test.parquet", "parliament-train.parquet"):
        rows = pq.read_table(LOCAL / "data/raw" / f, columns=["text"]).column("text").to_pylist()
        out += [str(t)[:4000] for t in rng.sample(rows, min(n // 8, len(rows)))]
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--texts", nargs="*", default=[])
    ap.add_argument("--out", default=str(LOCAL / "mmbert-trim"))
    ap.add_argument("--generic", type=int, default=40000)
    ap.add_argument("--seed", type=int, default=82)
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)

    j = json.loads((FULL / "tokenizer.json").read_text())
    vocab: dict[str, int] = j["model"]["vocab"]
    inv = {i: t for t, i in vocab.items()}
    merges = [tuple(m.split(" ", 1)) if isinstance(m, str) else tuple(m) for m in j["model"]["merges"]]
    tok = Tokenizer.from_file(str(FULL / "tokenizer.json"))

    texts = [json.loads(l)["text"] for l in DEV.read_text().splitlines() if l]
    for f in a.texts:
        texts += [json.loads(l)["text"] for l in Path(f).read_text().splitlines() if l]
    texts += generic_sample(a.generic, a.seed)
    seen: set[int] = set()
    for i in range(0, len(texts), 2000):
        for e in tok.encode_batch(texts[i:i + 2000], add_special_tokens=False):
            seen.update(e.ids)
    keep = set(seen)
    keep.update(t["id"] for t in j["added_tokens"])
    keep.update(i for t, i in vocab.items() if re.fullmatch(r"<0x[0-9A-F]{2}>", t) or KEEP_CHARS.match(t))
    # Close under merges: every split of a kept token that a merge can produce, so BPE reaches each kept token by the
    # same path as the full tokenizer whenever the full tokenizer's result is kept.
    by_result: dict[str, list[tuple[str, str]]] = {}
    for x, y in merges:
        by_result.setdefault(x + y, []).append((x, y))
    stack = [inv[i] for i in keep]
    while stack:
        t = stack.pop()
        for pair in by_result.get(t, ()):
            for p in pair:
                if p in vocab and vocab[p] not in keep:
                    keep.add(vocab[p])
                    stack.append(p)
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

    from transformers import AutoConfig, AutoModel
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
    cfg.architectures = ["ModernBertModel"]
    model.save_pretrained(out)

    # Check: the trimmed tokenizer on the development set, against the full one.
    trim = Tokenizer.from_file(str(out / "tokenizer.json"))
    dev = [json.loads(l)["text"] for l in DEV.read_text().splitlines() if l]
    differ = sum(1 for f, t in zip(tok.encode_batch(dev, add_special_tokens=False), trim.encode_batch(dev, add_special_tokens=False)) if f.tokens != t.tokens)
    params = sum(p.numel() for p in model.parameters())
    rep = {"base": "jhu-clsp/mmBERT-small@abc32620dd4f6ab06f5fbe905dc25f310618e09f", "full_vocab": len(vocab), "kept_vocab": len(old_ids), "seen_tokens": len(seen),
           "merges_kept": len(j["model"]["merges"]), "trim_texts": len(texts), "parameters": params,
           "dev_passages_split_differently": differ, "dev_passages": len(dev), "corpora": [Path(f).name for f in a.texts]}
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(json.dumps(rep, indent=2) + "\n")
    print(json.dumps(rep, indent=2))


if __name__ == "__main__":
    main()
