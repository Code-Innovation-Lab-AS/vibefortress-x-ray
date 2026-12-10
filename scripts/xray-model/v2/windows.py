"""082 (T005): the Python mirror of `windowSplit` and `encodeWindow` (site/src/xray/checks/instructions-model.ts,
contracts/windows.md, D-766). tests/unit/xray-model-v2.test.ts checks both agree on every development passage."""
from __future__ import annotations

MAX_WINDOWS = 8


def split(content: list[int], size: int, max_windows: int = MAX_WINDOWS) -> list[list[int]]:
    if len(content) <= size:
        return [list(content)]
    stride = size // 2
    out: list[list[int]] = []
    s = 0
    while s + size < len(content) and len(out) < max_windows - 1:
        out.append(list(content[s:s + size]))
        s += stride
    out.append(list(content[len(content) - size:]))
    return out


def window_starts(n: int, size: int, max_windows: int = MAX_WINDOWS) -> list[int]:
    """Start offsets of the windows `split` makes for `n` content tokens."""
    if n <= size:
        return [0]
    stride = size // 2
    out, s = [], 0
    while s + size < n and len(out) < max_windows - 1:
        out.append(s)
        s += stride
    out.append(n - size)
    return out


def encode(window: list[int], max_len: int | None, cls: int, sep: int, pad: int) -> tuple[list[int], list[int]]:
    seq = [cls, *window, sep]
    if max_len is None:
        return seq, [1] * len(seq)
    p = max_len - len(seq)
    return seq + [pad] * p, [1] * len(seq) + [0] * p


def cut_passage(s: str, edge: int = 2000) -> str:
    """The browser's `cutPassage`."""
    return s if len(s) <= 2 * edge else f"{s[:edge]} {s[-edge:]}"
