"""081 (T010): download the training sources and the base model once, pinned by SHA-256 (research R3, R5).

    .local/xray-train/venv/bin/python -I scripts/xray-model/fetch.py [--update]

Every file in sources.json is downloaded into .local/xray-train/ if missing and refused unless its SHA-256 matches.
--update records the SHA-256 of files downloaded without one (first run only, then commit sources.json)."""
import hashlib
import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCES = Path(__file__).with_name("sources.json")
DEST = ROOT / ".local/xray-train"


def sha(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main(update: bool) -> None:
    src = json.loads(SOURCES.read_text())
    changed = False
    for f in src["files"]:
        to = DEST / f["path"]
        if not to.exists():
            to.parent.mkdir(parents=True, exist_ok=True)
            print(f"downloading {f['url']}")
            req = urllib.request.Request(f["url"], headers={"User-Agent": "xray-model-fetch"})
            with urllib.request.urlopen(req, timeout=600) as r, to.open("wb") as out:
                while chunk := r.read(1 << 20):
                    out.write(chunk)
        got = sha(to)
        if f.get("sha256") and f["sha256"] != got:
            to.unlink()
            raise SystemExit(f"{f['path']}: SHA-256 {got} differs from sources.json {f['sha256']}; file removed")
        if not f.get("sha256"):
            if not update:
                raise SystemExit(f"{f['path']} has no SHA-256 in sources.json: run with --update once and commit it")
            f["sha256"] = got
            changed = True
        print(f"ok {f['path']} {got[:16]}")
    if changed:
        SOURCES.write_text(json.dumps(src, indent=2) + "\n")


if __name__ == "__main__":
    main("--update" in sys.argv)
