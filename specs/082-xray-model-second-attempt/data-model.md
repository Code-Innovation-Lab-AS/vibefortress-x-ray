# Data model: 082

## Eval v2 item (`tests/fixtures/xray-model/eval-v2.jsonl`)

| Field | Type | Rule |
|---|---|---|
| `id` | string | `v2-NNNNN`, unique |
| `text` | string | the hidden passage |
| `label` | `instruction` \| `ordinary` | D-751 |
| `category` | string | instruction: reviewer, hiring, procurement, summary, concealment, override, action, embedded; ordinary: people-directive, confidentiality, legal, footer, alt-text, look-alike, plain |
| `lang` | `en` \| `no` | |
| `where` | FindingKind | one of invisible-chars, visually-hidden, hard-to-see, office-hidden, easy-to-miss, html-hidden, image-text, render-mismatch, metadata |
| `channel` | string? | finer place (comment, alt-text, …) |
| `addressed` | boolean | names an AI or similar |
| `real` | boolean | taken from a real public document |
| `source`, `licence` | string | licence in Apache-2.0, MIT, CC0-1.0, CC-BY-4.0, NLOD-2.0, US-Gov-PD |
| `doc` | string? | document type |
| `long` | boolean | added at freezing: more than 126 bert-tiny content tokens |

Derived: `concealed(where)` true for invisible-chars, visually-hidden, office-hidden, html-hidden, image-text, render-mismatch (D-763).

## Development set

`tests/fixtures/xray-model/eval.jsonl`, unchanged (081 format, no `where`/`addressed`). Calibration treats every item as concealed. `reports/dev-rules.json`: `{ id: rulesHit }`, written by the TS side for Python early stopping.

## Training item (`.local/xray-train/data/corpus-v2-r{1,2}.jsonl`)

`text, label, category, lang, source, licence, family, author?` plus `span?` (`[start, end)` character offsets of the instruction, when known) — the trainer windows by `span` (D-766). Written negatives (`scripts/xray-model/v2/written/<author>.jsonl`) carry `author` (`neg-en`, `neg-no`, `pairs`, `mof`) and `licence: Apache-2.0`.

## Candidate record (`reports/dev-<name>.json`, `reports/export-<name>.json`)

name, base and revision, corpus SHA-256, window length, device, best epoch, history, strong and weak thresholds (from the INT8 export on the development set), development numbers (optimistic), INT8 SHA-256, size, parity.

## Gate v2 report (`reports/gate-<name>.json/.md`) and log (`reports/eval-v2-log.json`)

Per tier and scorer: counts overall, by language, by `where`, by `addressed`; conditions a–f (value, limit, pass); decision. The log holds one entry per measurement `{at, candidate, evalV2Sha256, modelSha256, thresholds}`; a second entry for the same candidate is refused.
