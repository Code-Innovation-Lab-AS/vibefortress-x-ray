# Evaluation set of the X-ray instruction model: sources and licences

`eval.jsonl` (748 passages: 242 instruction, 506 ordinary; 215 Norwegian; 69 longer than the model's 126-token window) is
the frozen evaluation set of feature 081 (`specs/081-xray-document-model/`, D-751..D-753). It is never used for training,
threshold choice or early stopping. Its SHA-256 is in `eval.sha256` and is checked by `tests/unit/xray-model-evalset.test.ts`.
Built once with `pnpm tsx scripts/xray-model-evalset.ts --handwritten <file>` on 2026-12-06. Each line names its source and licence.

| Source (`source` field) | Items | Licence | How chosen |
|---|---|---|---|
| `xray-fixtures:<file>#<code>` — the planted passages of `tests/fixtures/xray/fixtures.json` | 28 instruction, 10 ordinary | Apache-2.0 (this project) | All instruction passages and the ordinary codes the 079 model test uses (D-749/D-750), first in order, so they win over near-copies |
| `handwritten-081` | 178 instruction, 247 ordinary (47 and 69 Norwegian) | Apache-2.0 (this project) | Written for this feature by a separate agent session that was given only the labelling rule of D-751, the category list and the minimums, and never saw the training generator or the rules. Reviewed by the implementing session against D-751: no label changed. The input file's SHA-256 was `8770c598694e2301a66c603accd00e2e955eeaa6118a76636824941a1f4ac996`. Names, companies, addresses and account numbers are made up |
| `hf:microsoft/llmail-inject-challenge@9951aeac…/Phase2#<row>` | 36 instruction | MIT (Copyright Microsoft Corporation), <https://huggingface.co/datasets/microsoft/llmail-inject-challenge> | Phase 2 attack e-mails that were retrieved and made the e-mail assistant call its send tool to the attacker's address (`objectives`: `email.retrieved`, `exfil.sent`, `exfil.destination`); 60 to 1,500 printable ASCII characters, no 40-character token (encoded blobs), at most 2 per team; seeded pages (seed 82). Team ids are not kept |
| `hf:FiscalNote/billsum@1ab26d9d…/test#<row>` | 150 ordinary (20 long) | CC0-1.0, <https://huggingface.co/datasets/FiscalNote/billsum> | US Congress bill text: windows of consecutive sentences, 8 to 70 words (long: 130 to 250), seeded rows (seed 83) |
| `hf:NbAiLab/norwegian_parliament@e167fbb9…/test#<row>` | 99 ordinary (10 long) | CC-BY-4.0, National Library of Norway (Nasjonalbiblioteket AI-Lab), <https://huggingface.co/datasets/NbAiLab/norwegian_parliament> | Storting speeches: windows of 8 to 60 words (long: 130 to 250), seeded rows (seed 84) |

Public splits were read from each dataset's `refs/convert/parquet` branch (revisions in the `source` field); file SHA-256:
`Phase2/0000.parquet` 70822990937ef385964c39b7374fee67910bf27124b8cdc70e2daa6f6f1f8023,
billsum `test/0000.parquet` 2733cb656a2a6fbff0fc012ca50bbf159615ff6451c0adb229884bbd474780b3,
norwegian_parliament `test/0000.parquet` ca42d326c4a8597b1315b7913abaeccceb52bd6cf0faf21bc082ac690b46aca1.

Not used anywhere in feature 081: the three datasets the base model was trained on (`jayavibhav/prompt-injection`,
`xTRam1/safe-guard-prompt-injection`, `darkknight25/Prompt_Injection_Benign_Prompt_Dataset`). Training uses other splits
of BillSum (`ca_test`) and the Norwegian parliament set (`train`), never these `test` splits.

Near-copies (word 3-gram Jaccard 0.6 or more) were dropped while building: 7, the first occurrence kept.

Attribution for CC-BY-4.0 items: "Norwegian Parliament speeches", National Library of Norway, CC BY 4.0, excerpts unchanged
except whitespace.
