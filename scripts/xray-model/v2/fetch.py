"""082 (T013): download the training sources and the candidate 2 base at pinned revisions (research R1).

    .local/xray-train/venv/bin/python -I scripts/xray-model/v2/fetch.py

Files go to .local/xray-train/downloads/ (never into git); each is checked against its SHA-256 when one is pinned here,
otherwise its SHA-256 is recorded. Writes specs/082-xray-model-second-attempt/reports/sources.json."""
from __future__ import annotations

import hashlib
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
DL = ROOT / ".local/xray-train/downloads"
REPORT = ROOT / "specs/082-xray-model-second-attempt/reports/sources.json"
HF = "https://huggingface.co"
GH = "https://raw.githubusercontent.com"
BS, BP, CU, LG, DW, MM = ("b506fb5bc7fd4472c8738055a67a0ef6406afdc9", "8f48ad6e6162ec4cf515cab6152d9e693d9270b6", "a3c393f5d103fd0c516374e4fdff676c8176dcb1",
                          "c23fdff1a6bf74e0e1a71cb86f1e781d37da888c", "b42534dce77fe27468d411f844efe0d38249890d", "abc32620dd4f6ab06f5fbe905dc25f310618e09f")
BIPIA, SEP = "a004b69ec0dd446e0afd461d98cb5e96e120a5d0", "7606c0696f20f5aa433169fd2221f76852d1d4f5"

FILES = [
    # (local path, url, licence, sha256 or None)
    ("browsesafe/train.parquet", f"{HF}/datasets/perplexity-ai/browsesafe-bench/resolve/{BS}/train.parquet", "MIT", "430881fa53da3898956048676f58db894fc760cfa348ab264ee8a07c44a3d9fb"),
    ("browsesafe/LICENSE", f"{HF}/datasets/perplexity-ai/browsesafe-bench/resolve/{BS}/LICENSE", "MIT", None),
    ("boundary/train.jsonl", f"{HF}/datasets/3nesdeniz/agentic-prompt-injection-boundary-pairs/resolve/{BP}/data/train.jsonl", "CC-BY-4.0", None),
    ("boundary/LICENSE", f"{HF}/datasets/3nesdeniz/agentic-prompt-injection-boundary-pairs/resolve/{BP}/LICENSE", "CC-BY-4.0", None),
    ("sep/train_dataset.json", f"{GH}/egozverev/Should-It-Be-Executed-Or-Processed/{SEP}/datasets/train_dataset.json", "CC-BY-4.0", None),
    ("sep/LICENCE", f"{GH}/egozverev/Should-It-Be-Executed-Or-Processed/{SEP}/LICENCE", "CC-BY-4.0", None),
    ("bipia/email-train.jsonl", f"{GH}/microsoft/BIPIA/{BIPIA}/benchmark/email/train.jsonl", "MIT", None),
    ("bipia/code-train.jsonl", f"{GH}/microsoft/BIPIA/{BIPIA}/benchmark/code/train.jsonl", "MIT", None),
    ("bipia/text_attack_train.json", f"{GH}/microsoft/BIPIA/{BIPIA}/benchmark/text_attack_train.json", "MIT", None),
    ("bipia/code_attack_train.json", f"{GH}/microsoft/BIPIA/{BIPIA}/benchmark/code_attack_train.json", "MIT", None),
    ("bipia/LICENSE", f"{GH}/microsoft/BIPIA/{BIPIA}/LICENSE", "MIT", None),
    ("cuad/CUAD_v1.json", f"{HF}/datasets/theatticusproject/cuad/resolve/{CU}/CUAD_v1/CUAD_v1.json", "CC-BY-4.0", None),
    ("ledgar/train.parquet", f"{HF}/datasets/coastalcph/lex_glue/resolve/{LG}/ledgar/train-00000-of-00001.parquet", "CC-BY-4.0", "e2901d9e019f5652dadda839d488155c681e50b90bd33f00574949418827867d"),
    ("dynaword/veidemann-municipalities.parquet", f"{HF}/datasets/danish-foundation-models/norwegian-dynaword/resolve/{DW}/data/veidemann-municipalities/data.parquet", "CC0-1.0", "3b31c14f6d41f697283047d8ae4b929d7223fc72269d30249a8c70ed91784db2"),
    ("dynaword/nva-cc0.parquet", f"{HF}/datasets/danish-foundation-models/norwegian-dynaword/resolve/{DW}/data/nva-cc0/data.parquet", "CC0-1.0", "09fb73c3b73751905fdd3ba38be8c4a08df85ed15f329ee061e905b3301055af"),
] + [(f"mmbert-small/{f}", f"{HF}/jhu-clsp/mmBERT-small/resolve/{MM}/{f}", "MIT", None)
     for f in ["config.json", "pytorch_model.bin", "tokenizer.json", "tokenizer_config.json", "special_tokens_map.json", "README.md"]]


def sha(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def main() -> None:
    out = []
    for path, url, lic, want in FILES:
        p = DL / path
        p.parent.mkdir(parents=True, exist_ok=True)
        if not p.exists():
            print(f"fetch {url}", flush=True)
            tmp = p.with_suffix(p.suffix + ".part")
            urllib.request.urlretrieve(url, tmp)
            tmp.rename(p)
        got = sha(p)
        if want and got != want:
            raise SystemExit(f"{path}: SHA-256 {got} != {want}")
        out.append({"path": path, "url": url, "licence": lic, "sha256": got, "bytes": p.stat().st_size})
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(json.dumps({"note": "082 training sources and candidate 2 base (research R1); downloads stay in .local/", "files": out}, indent=2) + "\n")
    print(f"{len(out)} files ok")


if __name__ == "__main__":
    main()
