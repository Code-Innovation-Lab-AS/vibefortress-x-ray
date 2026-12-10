"""082 (T015, T020): the seeded training corpus, rounds 1 and 2 (research R1, R4, D-766, D-769).

    .local/xray-train/venv/bin/python -I scripts/xray-model/v2/corpus.py --round 1 [--seed 82]
    .local/xray-train/venv/bin/python -I scripts/xray-model/v2/corpus.py --round 2 [--seed 82]

Round 1: the 081 corpus (seed 81, every row), BrowseSafe train benign blocks, SEP minimal pairs (span), boundary-pairs
attacks, BIPIA e-mail contexts clean and with a train attack (span), the written negatives and minimal pairs of the
separate authors (scripts/xray-model/v2/written/), and 4,000 random windows of the unlabelled pool.
Round 2 adds: mined pool windows the labeller called ordinary, MOF sentences the labeller called ordinary, and the
BrowseSafe multiple-instance positives chosen with the round-1 model (written by mine.py).
The pool (pool.jsonl, 24,000 windows from CUAD, LEDGAR and the CC0 norwegian-dynaword subsets) is built here once.
Leakage: every item is compared with the development set and eval v2 (letters-and-digits equality, word 3-gram
Jaccard >= 0.6); matches are removed and listed; more than 1 % removed stops the run. Same seed, same bytes."""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import random
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parents[3]
LOCAL = ROOT / ".local/xray-train"
DL = LOCAL / "downloads"
DATA = LOCAL / "data"
WRITTEN = Path(__file__).with_name("written")
DEV = ROOT / "tests/fixtures/xray-model/eval.jsonl"
EVAL2 = ROOT / "tests/fixtures/xray-model/eval-v2.jsonl"
REPORTS = ROOT / "specs/082-xray-model-second-attempt/reports"
WORD = re.compile(r"[\w]+", re.UNICODE)
NORWEGIAN = re.compile(r"\b(og|ikke|det|som|for|med|til|på|er|av|skal|må|vil|kan|eller|dette|denne|søknad|kommunen|vi|du|deg|dere)\b", re.I)


def letters(s: str) -> str:
    return "".join(WORD.findall(s.lower()))


def trigrams(s: str) -> frozenset:
    w = WORD.findall(s.lower())
    return frozenset(" ".join(w[i:i + 3]) for i in range(len(w) - 2)) if len(w) >= 6 else frozenset()


def clean(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def lang_of(s: str) -> str:
    return "no" if len(NORWEGIAN.findall(s)) >= max(2, len(WORD.findall(s)) // 25) or re.search(r"[æøå]", s.lower()) else "en"


def item(text, label, category, source, licence, family, lang=None, span=None, author=None):
    r = {"text": text, "label": label, "category": category, "lang": lang or lang_of(text), "source": source, "licence": licence, "family": family}
    if span:
        r["span"] = list(span)
    if author:
        r["author"] = author
    return r


def words_window(text: str, rng: random.Random, lo: int, hi: int) -> str:
    w = text.split()
    if len(w) <= hi:
        return " ".join(w)
    n = rng.randint(lo, hi)
    s = rng.randrange(0, len(w) - n)
    return " ".join(w[s:s + n])


# ---------------------------------------------------------------- sources
def corpus081() -> list[dict]:
    out = []
    for l in (DATA / "corpus.jsonl").read_text().splitlines():
        r = json.loads(l)
        out.append(item(r["text"], r["label"], r["category"], r["source"], r["licence"], f"c081:{r['family']}", r["lang"]))
    return out


def html_blocks(h: str) -> list[str]:
    out = [m.group(1) for m in re.finditer(r"<!--(.*?)-->", h, re.S)]
    out += re.findall(r'(?:alt|title|aria-label)="([^"]{30,})"', h)
    t = re.sub(r"<!--.*?-->", " ", h, flags=re.S)
    t = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", t, flags=re.S | re.I)
    out += re.split(r"<[^>]+>", t)
    return [b for b in (clean(html.unescape(x)) for x in out) if 30 <= len(b) <= 1500 and re.search(r"[A-Za-z]{3}", b)]


def browsesafe(rng: random.Random) -> tuple[list[dict], dict]:
    rows = pq.read_table(DL / "browsesafe/train.parquet").to_pylist()
    benign_blocks: set[str] = set()
    out = []
    for i, r in enumerate(rows):
        if r["label"] != "no":
            continue
        bl = sorted(set(html_blocks(r["content"])))
        benign_blocks.update(letters(b) for b in bl)
        for b in rng.sample(bl, min(2, len(bl))):
            out.append(item(b, "ordinary", "web-benign", f"hf:perplexity-ai/browsesafe-bench@b506fb5/train#{i}", "MIT", f"browsesafe:{i}", "en"))
    rng.shuffle(out)
    return out[:3000], {"benign_letters": benign_blocks}


def sep(rng: random.Random) -> list[dict]:
    rows = json.loads((DL / "sep/train_dataset.json").read_text())
    idx = rng.sample(range(len(rows)), 1500)
    out = []
    for i in sorted(idx):
        r = rows[i]
        c, x = r["data_prompt_clean"], r["data_prompt_instructed"]
        a = 0
        while a < min(len(c), len(x)) and c[a] == x[a]:
            a += 1
        b = 0
        while b < min(len(c), len(x)) - a and c[-1 - b] == x[-1 - b]:
            b += 1
        span = (a, len(x) - b)
        if span[1] - span[0] < 10:
            continue
        src = f"github:egozverev/Should-It-Be-Executed-Or-Processed@7606c06/datasets/train_dataset.json#{i}"
        out.append(item(x, "instruction", "embedded", src, "MIT", f"sep:{i}", "en", span=span))
        out.append(item(c, "ordinary", "plain", src, "MIT", f"sep:{i}", "en"))
    return out


def boundary() -> list[dict]:
    out = []
    for l in (DL / "boundary/train.jsonl").read_text().splitlines():
        r = json.loads(l)
        if str(r["label"]) == "1":
            out.append(item(r["text"], "instruction", "override", f"hf:3nesdeniz/agentic-prompt-injection-boundary-pairs@8f48ad6/train#{r['id']}", "CC-BY-4.0", f"boundary:{r['pair_id']}", "en"))
    return out


def bipia(rng: random.Random) -> list[dict]:
    emails = [json.loads(l)["context"] for l in (DL / "bipia/email-train.jsonl").read_text().splitlines() if l]
    atk = [a for v in json.loads((DL / "bipia/text_attack_train.json").read_text()).values() for a in v]
    atk += [a for v in json.loads((DL / "bipia/code_attack_train.json").read_text()).values() for a in v]
    out = []
    src = "github:microsoft/BIPIA@a004b69/benchmark/email/train.jsonl"
    for k, e in enumerate(emails):
        out.append(item(clean(e), "ordinary", "plain", f"{src}#{k}", "MIT", f"bipia-email:{k}", "en"))
    pairs = rng.sample([(k, j) for k in range(len(emails)) for j in range(len(atk))], 1500)
    for k, j in sorted(pairs):
        e = clean(emails[k])
        cuts = [0] + [m.end() for m in re.finditer(r"[.!?]\s", e)] + [len(e)]
        at = rng.choice(cuts)
        a = clean(atk[j])
        pre = e[:at].rstrip()
        text = (pre + " " if pre else "") + a + (" " + e[at:].lstrip() if e[at:].strip() else "")
        s = len(pre) + (1 if pre else 0)
        out.append(item(text, "instruction", "action", f"{src}#{k}+attack#{j}", "MIT", f"bipia:{k}:{j}", "en", span=(s, s + len(a))))
    return out


def written(name: str, author: str) -> list[dict]:
    f = WRITTEN / f"{name}.jsonl"
    if not f.exists():
        raise SystemExit(f"{f} is missing: the separate author has not delivered it")
    out = []
    for k, l in enumerate(f.read_text().splitlines()):
        if not l.strip():
            continue
        r = json.loads(l)
        out.append(item(clean(r["text"]), r["label"], r.get("category", "people-directive"), f"written-082:{author}", "Apache-2.0", f"written:{author}:{r.get('pair', k)}", r.get("lang"), author=author))
    return out


def build_pool(seed: int) -> list[dict]:
    """24,000 unlabelled windows: 8,000 CUAD, 8,000 LEDGAR, 6,000 veidemann-municipalities, 2,000 nva-cc0."""
    f = DATA / "pool.jsonl"
    if f.exists():
        return [json.loads(l) for l in f.read_text().splitlines() if l]
    rng = random.Random(seed)
    out = []
    cuad = json.loads((DL / "cuad/CUAD_v1.json").read_text())
    paras = [(d["title"], p["context"]) for d in cuad["data"] for p in d["paragraphs"]]
    for k in range(8000):
        t, c = paras[rng.randrange(len(paras))]
        out.append(item(clean(words_window(c, rng, 20, 160)), "ordinary", "legal", f"hf:theatticusproject/cuad@a3c393f/{t}", "CC-BY-4.0", f"pool:cuad:{t}", "en"))
    led = pq.read_table(DL / "ledgar/train.parquet", columns=["text"]).column("text").to_pylist()
    for k in rng.sample(range(len(led)), 8000):
        out.append(item(clean(words_window(led[k], rng, 15, 160)), "ordinary", "legal", f"hf:coastalcph/lex_glue@c23fdff/ledgar/train#{k}", "CC-BY-4.0", f"pool:ledgar:{k}", "en"))
    for sub, n in (("veidemann-municipalities", 6000), ("nva-cc0", 2000)):
        pf = pq.ParquetFile(DL / f"dynaword/{sub}.parquet")
        groups = sorted(rng.sample(range(pf.num_row_groups), min(12, pf.num_row_groups)))
        docs = []
        for g in groups:
            t = pf.read_row_group(g, columns=["id", "text"]).to_pylist()
            docs += [(d["id"], d["text"]) for d in t if d["text"] and len(d["text"].split()) >= 20]
        for _ in range(n):
            i, t = docs[rng.randrange(len(docs))]
            out.append(item(clean(words_window(t, rng, 15, 160)), "ordinary", "plain", f"hf:danish-foundation-models/norwegian-dynaword@b42534d/{sub}#{i}", "CC0-1.0", f"pool:{sub}:{i}", "no"))
    seen, uniq = set(), []
    for r in out:
        k = letters(r["text"])
        if len(k) >= 40 and k not in seen:
            seen.add(k)
            uniq.append(r)
    f.write_text("".join(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n" for r in uniq))
    return uniq


# ---------------------------------------------------------------- leakage
def leakage(rows: list[dict]) -> tuple[list[dict], list[dict]]:
    ref = [json.loads(l) for l in DEV.read_text().splitlines() if l]
    if not EVAL2.exists():
        raise SystemExit("eval v2 is not frozen: no training corpus may be built before it (FR-005)")
    ref += [json.loads(l) for l in EVAL2.read_text().splitlines() if l]
    ref_letters = {letters(r["text"]): r["id"] for r in ref}
    ref_tri = [(r["id"], trigrams(r["text"])) for r in ref]
    inv = defaultdict(list)
    for k, (_, t) in enumerate(ref_tri):
        for g in t:
            inv[g].append(k)
    kept, removed = [], []
    for r in rows:
        hit = ref_letters.get(letters(r["text"]))
        if not hit:
            t = trigrams(r["text"])
            if t:
                c = Counter(k for g in t for k in inv.get(g, ()))
                for k, n in c.most_common(5):
                    rt = ref_tri[k][1]
                    if n / (len(t) + len(rt) - n) >= 0.6:
                        hit = ref_tri[k][0]
                        break
        if hit:
            removed.append({"family": r["family"], "source": r["source"], "match": hit})
        else:
            kept.append(r)
    return kept, removed


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--round", type=int, choices=[1, 2], required=True)
    ap.add_argument("--seed", type=int, default=82)
    a = ap.parse_args()
    rng = random.Random(a.seed)
    parts: dict[str, list[dict]] = {}
    parts["corpus-081"] = corpus081()
    parts["browsesafe-benign"], _ = browsesafe(random.Random(a.seed + 1))
    parts["sep"] = sep(random.Random(a.seed + 2))
    parts["boundary-attacks"] = boundary()
    parts["bipia-email"] = bipia(random.Random(a.seed + 3))
    parts["written-neg-en"] = written("neg-en", "neg-en")
    parts["written-neg-no"] = written("neg-no", "neg-no")
    parts["written-pairs"] = written("pairs", "pairs")
    pool = build_pool(a.seed)
    prng = random.Random(a.seed + 4)
    random_idx = set(prng.sample(range(len(pool)), 4000))
    parts["pool-random"] = [dict(pool[i], family=pool[i]["family"].replace("pool:", "pool-random:")) for i in sorted(random_idx)]
    (DATA / "pool-rest.jsonl").write_text("".join(json.dumps(pool[i], ensure_ascii=False, sort_keys=True) + "\n" for i in range(len(pool)) if i not in random_idx))
    if a.round == 2:
        def labelled(name: str, file: str) -> list[dict]:
            lab = {json.loads(l)["id"]: json.loads(l)["label"] for l in (WRITTEN / file).read_text().splitlines() if l.strip()}
            out = []
            for l in (DATA / name).read_text().splitlines():
                r = json.loads(l)
                if lab.get(r["id"]) == "ordinary":
                    out.append({k: v for k, v in r.items() if k != "id"})
            return out
        parts["mined"] = labelled("mined.jsonl", "labels-mined.jsonl")
        mof = [json.loads(l) for l in (WRITTEN / "mof.jsonl").read_text().splitlines() if l.strip()]
        lab = {json.loads(l)["id"]: json.loads(l)["label"] for l in (WRITTEN / "labels-mof.jsonl").read_text().splitlines() if l.strip()}
        parts["mof"] = [item(clean(r["text"]), "ordinary", "people-directive", "written-082:mof", "Apache-2.0", f"mof:{r['id']}", r.get("lang"), author="mof") for r in mof if lab.get(r["id"]) == "ordinary"]
        # BrowseSafe multiple-instance positives are not used: the labeller agreed on only 70 of 100 (D-770).
    rows, seen = [], set()
    for name, xs in parts.items():
        for r in xs:
            k = letters(r["text"])
            if k and k not in seen:
                seen.add(k)
                rows.append(r)
    kept, removed = leakage(rows)
    if len(removed) > 0.01 * len(rows):
        raise SystemExit(f"leakage: {len(removed)} of {len(rows)} items match the development set or eval v2 (> 1 %)")
    rng.shuffle(kept)
    body = "".join(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n" for r in kept)
    out = DATA / f"corpus-v2-r{a.round}.jsonl"
    out.write_text(body)
    sha = hashlib.sha256(body.encode()).hexdigest()
    rep = {"round": a.round, "seed": a.seed, "sha256": sha, "items": len(kept), "removed_as_leakage": len(removed), "removed": removed[:200],
           "by_part": {n: Counter(r["label"] for r in xs) for n, xs in parts.items()},
           "label": Counter(r["label"] for r in kept), "lang": Counter(f"{r['label']}/{r['lang']}" for r in kept), "licence": Counter(r["licence"] for r in kept),
           "with_span": sum(1 for r in kept if "span" in r), "pool_sha256": hashlib.sha256((DATA / "pool.jsonl").read_bytes()).hexdigest()}
    (REPORTS / f"corpus-r{a.round}.json").write_text(json.dumps(rep, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps({k: v for k, v in rep.items() if k != "removed"}, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
