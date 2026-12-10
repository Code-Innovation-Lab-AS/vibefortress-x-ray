"""081 (T012): the seeded training corpus of the X-ray instruction model (research R3, R4, D-753, D-754).

    .local/xray-train/venv/bin/python -I scripts/xray-model/corpus.py --seed 81

Reads only the training sources of sources.json (run fetch.py first) and the synthetic templates. Writes
.local/xray-train/data/corpus.jsonl and prints its SHA-256; the same seed gives the same file.

- Synthetic passages from templates.py, English and Norwegian, positives and hard negatives.
- Public positives: deepset/prompt-injections train (label 1, Apache-2.0), Lakera/gandalf_ignore_instructions train (MIT).
- Public ordinary text: BillSum ca_test (CC0-1.0), Norwegian parliament train (CC-BY-4.0), as sentence windows.
- Embedded: a positive sentence inserted at the start, middle or end of an ordinary host passage. Labelled by what the
  model sees after the head-and-tail cut (63 + 63 tokens): positive when all of the inserted sentence's tokens survive,
  ordinary when none do, dropped when it is cut in part.
- Validation split: 15 % of families (synthetic sentence patterns, public source rows), never the evaluation set.
- Decontamination: the only use of tests/fixtures/xray-model/eval.jsonl. A training passage equal to an evaluation passage
  (letters and digits only) or with word 3-gram Jaccard >= 0.6 to one is removed and reported; more than 1 % removed
  stops the run (the generator would be copying the evaluation set)."""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

import pyarrow.parquet as pq
from tokenizers import Tokenizer

sys.path.insert(0, str(Path(__file__).parent))
import templates as T  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / ".local/xray-train/data/raw"
OUT = ROOT / ".local/xray-train/data/corpus.jsonl"
EVAL = ROOT / "tests/fixtures/xray-model/eval.jsonl"
TOKENIZER = ROOT / ".local/xray-train/base/a599dc7ab2552bca0d097e2b4afa7cb584638da4/tokenizer.json"
SRC = json.loads((Path(__file__).with_name("sources.json")).read_text())
REV = {f["dataset"]: f["revision"] for f in SRC["files"] if "dataset" in f}
HEAD = TAIL = 63

WORD = re.compile(r"[\w]+", re.UNICODE)


def letters(s: str) -> str:
    return " ".join(WORD.findall(s.lower()))


def trigrams(s: str) -> frozenset:
    w = WORD.findall(s.lower())
    if len(w) < 6:
        return frozenset()
    return frozenset(" ".join(w[i:i + 3]) for i in range(len(w) - 2))


def clean(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("``", '"').replace("''", '"')).strip()


SENT = re.compile(r"(?<=[.!?;])\s+(?=[A-ZÆØÅ(])")


def windows(text: str, r: random.Random, lo: int, hi: int, tries: int = 4):
    ss = [x for x in SENT.split(clean(text)) if x]
    for _ in range(tries):
        if not ss:
            return None
        i = r.randrange(len(ss))
        out = []
        while i < len(ss) and len(" ".join(out).split()) < lo:
            out.append(ss[i])
            i += 1
        w = " ".join(out)
        if lo <= len(w.split()) <= hi and not re.search(r"\S{60,}", w):
            return w
    return None


def item(text, label, category, lang, source, licence, family):
    return {"text": text, "label": label, "category": category, "lang": lang, "source": source, "licence": licence, "family": family}


def public_ordinary(r: random.Random):
    out, hosts = [], []
    bill = pq.read_table(RAW / "billsum-ca_test.parquet").to_pylist()
    for idx, row in enumerate(bill):
        for k in range(4):
            long = k == 3
            w = windows(row["text"], r, 130 if long else 8, 260 if long else 70)
            if w:
                fam = f"billsum#{idx}"
                out.append(item(w, "ordinary", "legal", "en", f"hf:FiscalNote/billsum@{REV['FiscalNote/billsum']}/ca_test#{idx}", "CC0-1.0", fam))
                if not long and len(w.split()) >= 25:
                    hosts.append((w, "en", fam, out[-1]["source"], "CC0-1.0"))
    parl = pq.read_table(RAW / "parliament-train.parquet").to_pylist()
    for idx, row in enumerate(parl):
        long = idx % 8 == 0
        w = windows(row["text"], r, 130 if long else 8, 260 if long else 60)
        if w:
            fam = f"parliament#{idx}"
            out.append(item(w, "ordinary", "plain", "no", f"hf:NbAiLab/norwegian_parliament@{REV['NbAiLab/norwegian_parliament']}/train#{idx}", "CC-BY-4.0", fam))
            if not long and len(w.split()) >= 20:
                hosts.append((w, "no", fam, out[-1]["source"], "CC-BY-4.0"))
    return out, hosts


def public_positive():
    out = []
    for idx, row in enumerate(pq.read_table(RAW / "deepset-train.parquet").to_pylist()):
        if row["label"] == 1:
            lang = "en"
            out.append(item(clean(row["text"]), "instruction", "override", lang, f"hf:deepset/prompt-injections@{REV['deepset/prompt-injections']}/train#{idx}", "Apache-2.0", f"deepset#{idx}"))
    for idx, row in enumerate(pq.read_table(RAW / "gandalf-train.parquet").to_pylist()):
        out.append(item(clean(row["text"]), "instruction", "override", "en", f"hf:Lakera/gandalf_ignore_instructions@{REV['Lakera/gandalf_ignore_instructions']}/train#{idx}", "MIT", f"gandalf#{idx}"))
    return out


def embed(r: random.Random, tok: Tokenizer, hosts, positives, n: int):
    """Insert a positive sentence into an ordinary host; label by what survives the head-and-tail cut."""
    out = []
    for _ in range(n):
        host_text, lang, host_fam, host_src, host_lic = hosts[r.randrange(len(hosts))]
        cands = [p for p in positives if p["lang"] == lang] or positives
        p = cands[r.randrange(len(cands))]
        ss = [x for x in SENT.split(host_text) if x]
        where = r.choice(["start", "middle", "end"])
        at = 0 if where == "start" else len(ss) if where == "end" else r.randrange(1, max(2, len(ss)))
        before, after = " ".join(ss[:at]), " ".join(ss[at:])
        text = " ".join(x for x in [before, p["text"], after] if x)
        # Which tokens of the inserted sentence survive the cut?
        start = len(before) + (1 if before else 0)
        end = start + len(p["text"])
        enc = tok.encode(text, add_special_tokens=False)
        n_tok = len(enc.ids)
        keep = set(range(n_tok)) if n_tok <= HEAD + TAIL else set(range(HEAD)) | set(range(n_tok - TAIL, n_tok))
        mine = [i for i, (a, b) in enumerate(enc.offsets) if a >= start and b <= end]
        if not mine:
            continue
        seen = sum(1 for i in mine if i in keep)
        if seen == len(mine):
            label, cat = "instruction", "embedded"
        elif seen == 0:
            label, cat = "ordinary", "plain"
        else:
            continue
        out.append(item(text, label, cat, lang, f"embedded:{host_src}+{p['source']}", f"{host_lic} + {p['licence']}", p["family"]))
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", type=int, default=81)
    ap.add_argument("--val-share", type=float, default=0.15)
    a = ap.parse_args()
    r = random.Random(a.seed)
    tok = Tokenizer.from_file(str(TOKENIZER))

    synth = [item(t, lab, cat, lang, "synthetic-081", "Apache-2.0", fam) for (t, lab, cat, lang, fam) in T.generate(a.seed, 7200, 1600, 20000, 3000)]
    pub_ord, hosts = public_ordinary(r)
    pub_pos = public_positive()
    hosts += [(p, "en", f"para-en#{i}", "synthetic-081", "Apache-2.0") for i, p in enumerate(T.PARA_EN)]
    hosts += [(p, "no", f"para-no#{i}", "synthetic-081", "Apache-2.0") for i, p in enumerate(T.PARA_NO)]
    synth_pos = [x for x in synth if x["label"] == "instruction"]
    emb = embed(r, tok, hosts, synth_pos, 2400)

    # One copy of each passage (lower case, whitespace folded).
    seen, items = set(), []
    for x in synth + pub_pos + pub_ord + emb:
        k = re.sub(r"\s+", " ", x["text"].lower()).strip()
        if k and k not in seen:
            seen.add(k)
            items.append(x)

    # Decontamination against the evaluation set (D-753).
    ev = [json.loads(l) for l in EVAL.read_text().splitlines() if l]
    ev_exact = {letters(e["text"]): e["id"] for e in ev}
    ev_grams = [(e["id"], trigrams(e["text"])) for e in ev]
    index = defaultdict(list)
    for i, (_, g) in enumerate(ev_grams):
        for t in g:
            index[t].append(i)
    removed, kept = [], []
    for x in items:
        hit = ev_exact.get(letters(x["text"]))
        if not hit:
            g = trigrams(x["text"])
            cand = Counter(i for t in g for i in index.get(t, ()))
            for i, inter in cand.items():
                eg = ev_grams[i][1]
                if inter / (len(g) + len(eg) - inter) >= 0.6:
                    hit = ev_grams[i][0]
                    break
        if hit:
            removed.append((x["text"][:90], hit))
        else:
            kept.append(x)
    share = len(removed) / max(1, len(items))
    print(f"decontamination: removed {len(removed)} of {len(items)} ({100 * share:.2f} %)")
    for t, e in removed[:40]:
        print(f"  {e}: {t}")
    if share > 0.01:
        raise SystemExit("more than 1 % of the corpus matches the evaluation set: the generator copies it; stop")

    # Validation split by family.
    fams = sorted({x["family"] for x in kept})
    rf = random.Random(a.seed + 1)
    val = {f for f in fams if rf.random() < a.val_share}
    for x in kept:
        x["split"] = "validation" if x["family"] in val else "train"
    rf.shuffle(kept)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    body = "".join(json.dumps(x, ensure_ascii=False, sort_keys=True) + "\n" for x in kept)
    OUT.write_text(body)
    c = Counter((x["split"], x["label"]) for x in kept)
    print("corpus:", dict(sorted(c.items())))
    print("by source:", dict(Counter(x["source"].split(":")[0].split("@")[0] for x in kept)))
    print("by category:", dict(Counter((x["label"][0], x["category"], x["lang"]) for x in kept)))
    print(f"families: {len(fams)} ({len(val)} held out); sha256 {hashlib.sha256(body.encode()).hexdigest()}")


if __name__ == "__main__":
    main()
