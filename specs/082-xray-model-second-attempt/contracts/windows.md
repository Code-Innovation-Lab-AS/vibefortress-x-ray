# Contract: windowed scoring (D-766)

`windowSplit(content: number[], L: number, maxWindows = 8): number[][]`

- `content.length <= L` → `[content]`.
- else starts `s = 0, L/2, L, …` (stride `floor(L/2)`) while `s + L < content.length` and fewer than 7 windows; each window is `content.slice(s, s + L)`; then always one final window `content.slice(content.length - L)` (it may overlap the last strided one); total ≤ 8.
- Python `windows.split(content, L, max_windows=8)` returns the same lists; `tests/unit/xray-model-v2.test.ts` compares both on every development passage (from `reports/windows-dev.json`, written by Python).

`encodeWindow(w, L+2, ids)` → `[CLS] w [SEP]` padded to `L+2` (bert-tiny: 128, mmBERT: 256), mask 1 for real tokens.

Passage score = `max` over windows of the INJECTION probability.
