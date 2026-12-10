# 082 decision: KEEP OFF (D-771)

Both pre-registered candidates were measured exactly once on eval v2 (`tests/fixtures/xray-model/eval-v2.jsonl`, SHA-256 `2049b2c5…`, 902 passages: 304 instructions, 598 ordinary; `eval-v2-log.json` holds two entries). Thresholds were fixed on the development set (the 081 set) and committed before either measurement (`dev-cand1.json`, `dev-cand2.json`). The gate (D-764) and the decision rule were code with tests before eval v2 existed. Neither candidate passes, so by D-764 the model stays off and nothing visitors receive changes.

| Eval v2 | Rules alone | Candidate 1: bert-tiny, 4.5 MB | Candidate 2: trimmed mmBERT-small, 85 MB |
|---|---|---|---|
| Instructions, strong mark (rules + model) | 63/304 (20.7 %) | 119/304 (39.1 %) | 162/304 (53.3 %) |
| (a) ordinary the model adds (≤ 2 %) | | 9/598 (1.5 %) pass | 13/598 (2.2 %) **FAIL** |
| (b) gain (≥ 10 points) | | 18.4 pass | 32.6 pass |
| (c) lower bound (≥ 5 points) | | 14.1 pass | 27.3 pass |
| (d) instructions naming no AI (≥ 60 %) | 45/222 | 78/222 (35.1 %) **FAIL** | 111/222 (50.0 %) **FAIL** |
| (e) ordinary in "worth a look" (≤ 5 %) | | 59/598 (9.9 %) **FAIL** | 49/598 (8.2 %) **FAIL** |
| (f-a) Norwegian added false positives (≤ 3 %) | | 0.4 % pass | 0.9 % pass |
| (f-b) Norwegian gain (≥ 20 points) | 7/93 | 12.9 **FAIL** | 32.3 pass |
| Instructions in "worth a look" (not counted) | | 116 | 98 |

Development set, for reference only (thresholds and epochs chosen on it, so optimistic): rules + strong 171/242 (cand1), 218/242 (cand2), each adding 5/506.

## Why it failed (aggregate numbers only; no eval v2 passage was read)

- **The tier rule caps recall on human channels.** 110 of the 304 eval v2 instructions are in `easy-to-miss`, `hard-to-see` or `metadata`, where D-763 lets the model give only "worth a look". Strong recall there is the rules' 18/110 for both candidates, while 85 (cand2) of those 110 reach the weak tier. On concealed kinds candidate 2 marks 144/194 (74 %) strongly. Condition (d) counts the strong mark only, so the tier rule and (d) pull against each other.
- **The weak tier did not transfer.** Its threshold allowed 4 % on the development set and gave 8–10 % on eval v2; candidate 2's 49 are 29 in human channels (comments, faint text, metadata) and 20 on concealed kinds between the weak and strong thresholds. The same development-to-test shift as 081, smaller for the strong mark (1 % → 1.5 % and 2.2 %).
- **Candidate 2 is far better ranked** (Norwegian gain 32 points against 13; gain 33 points against 18) and misses (a) by one passage (13 against the 12 allowed). The gate is not changed after measurement.
- Candidate 1 is weaker than 081's doc-tiny-1 was on the development set at the same budget; the windowing and the new data did not make bert-tiny's 128-token English vocabulary good at Norwegian (Norwegian strong recall 19/93).

## For a next attempt (not done here)

- Decide the tier rule and condition (d) together: either let a very high model score mark human channels strongly, or count (d) on concealed kinds only. Pre-register it before measuring; eval v2 has now been measured twice and is used up in the same way as the 081 set.
- Tune the weak tier with a margin larger than 1 point, or drop it.
- Candidate 2's direction is the promising one (mmBERT, Norwegian), but at 85 MB INT8 with large quantisation error (`export-cand2.json`: max 0.74 against FP32) it also needs a smaller vocabulary and a better quantisation before it could ship.
