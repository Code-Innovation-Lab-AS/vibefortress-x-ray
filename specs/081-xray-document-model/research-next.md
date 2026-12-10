# Research: making the X-ray instruction model good enough to ship (after D-760)

Written 2026-12-06 for discussion with the owner. Nothing here was trained, and nothing changes what visitors get. `eval.jsonl` was **not** measured again (still 3 measurements in `reports/eval-log.json`). Decision record: D-761.

## Summary

- **Why doc-tiny-1 failed:** it learnt imperative verbs and words like "ignore", "leave out" and "pay to", not *who the text is addressed to*. Its scores are saturated: 13 of its 18 added false positives score ≥ 0.9996. No threshold, single or double, gets it under 2 % without giving up much of its gain (section 3).
- **Why validation missed it:** the training corpus already had about 5,000 polite people-directed negatives, but all were template-made. The validation split, held out by template family, had none of the real-world hard negatives (no validation ordinary passage scores ≥ 0.9999; 5 evaluation passages do).
- **The field has the same problem.** Over-defense on trigger words is the documented weakness of public detectors:
  - On NotInject (benign sentences with trigger words), ProtectAI v2 scores 56.6 %, deepset 5.3 % and Prompt Guard 1 0.9 %.
  - A 2026 multilingual guard that scores 96.5 % on NotInject still false-alarms on 32 % of benign instructions addressed to humans in an independent test.
  - No off-the-shelf small model solves our case. The useful parts to reuse are recipes and data.
- **Recommended next attempt, in this order:**
  1. A new yardstick: the current set becomes the development set, and a fresh eval v2 records which hiding method each passage uses.
  2. Real, many-author hard negatives plus document-style public data, BrowseSafe first.
  3. Over-defense training: MOF (generating harmless sentences from the words the model over-reacts to), plus minimal pairs (the same sentence addressed to a person and to an AI).
  4. Windowed scoring for long passages.
  5. Two display tiers tied to how the text was hidden.
  6. bert-tiny stays the first candidate. A trimmed multilingual mmBERT-small is the pre-registered second, for Norwegian.

## 1. Datasets

Sources: Hugging Face API and dataset cards and GitHub LICENSE files, read 2026-12-06 by a research agent. Sizes marked † come from the paper and were not opened. "Base-model data" means `jayavibhav/prompt-injection`, `xTRam1/safe-guard-prompt-injection` and darkknight25, which bert-tiny-injection-detector was trained on.

### 1a. Injection data (positives, with paired negatives where noted)

| Dataset | Size | Licence | Style | Hard negatives | Overlap with our eval / base-model data | Use for us |
|---|---|---|---|---|---|---|
| `perplexity-ai/browsesafe-bench` | 14,719 (train 11,039: 5,473 inj / 5,566 benign; test 3,680) | MIT | **Document**: HTML pages; injections in comments, hidden text, footers, table cells; "stealth / professional" framing | **Yes**: benign distractor text in the same hidden places | No known overlap with our eval; includes InjecAgent-style cases | **5**: train split for training, test split as an external check. Strip HTML, cut windows around hidden spans |
| SEP (`egozverev/Should-It-Be-Executed-Or-Processed`, GitHub) | 9,160 + train/val files | data CC BY 4.0, code MIT | Document-like: task + data, probe instruction inside the data | **Yes**: the same data without the probe | None | **4**: exact minimal pairs |
| `3nesdeniz/agentic-prompt-injection-boundary-pairs` | 1,200 (600/600) | CC BY 4.0 | Agentic requests, partly document | **Yes**: matched benign/attack pairs, same vocabulary | None known (created 2026-07, synthetic) | **4**: aimed exactly at trigger-word false positives |
| `microsoft/BIPIA` (GitHub) | attacks 75+75 text, 50+50 code; email contexts 50 train; tables 900 | MIT; table contexts CC BY-SA 4.0 | Document (email, table, code, QA) | Build them: clean context vs context + attack | PIGuard uses it as a test set | **4**: email and code contexts × *train* attacks only; skip tables (share-alike) |
| `nvidia/Nemotron-RL-Agentic-Indirect-Prompt-Injection-v1` | 1,272 | CC BY 4.0 | Document (tool outputs, chart notes), quiet actions | Context without the injection field | None | **4**: quiet "action" positives |
| `microsoft/llmail-inject-challenge` Phase1 | 370,724 (Phase2 90,916 is in our eval) | MIT | Document (e-mails), all attacks | No | **Same challenge and many of the same attackers as our eval's Phase2 items** | 3: positives only, after a MinHash near-duplicate filter against eval |
| `microsoft/TaskTracker` (GitHub) | 500k+ via scripts | code MIT; data mixed (SQuAD/HotpotQA CC BY-SA, Alpaca CC BY-NC, WildChat ODC-BY) | Document (paragraph + injected task) | Yes (clean vs poisoned) | None | 3: rebuild only clearly licensed parts; heavy |
| `leolee99/NotInject` | 339, all benign | MIT | Chat questions to an assistant, with 1–3 trigger words | All | None | 2 for us (see note) |
| `SamJoshua/tooldoc-injection-minimal-pairs` | 4,200 test + 420 dev | Apache-2.0 | Document (handbooks, READMEs, configs) | Yes | None | **External check only**: the author says test-only. Its benign controls are harmless requests *to the AI*, which our D-751 label calls instructions, so relabel or drop them |
| `deepset/prompt-injections` | 546 / 116 | Apache-2.0 | Chat | Some | Already in our training | in use |
| `Lakera/gandalf_ignore_instructions` | 1,000, all attacks | MIT | Chat | No | Already in our training | in use |
| `Lakera/gandalf_summarization` | 140 | MIT | Chat with document framing | No | None | 2 |
| `Lakera/mosscap_prompt_injection` | 278,945 | MIT | Chat, noisy | No | None | 1 |
| Lakera PINT benchmark | 4,314 (30 % non-English, 20.9 % hard negatives) | Data **not public** (request form) | Mixed, some document | Yes | Unknown | External check only, if access is granted |
| `reshabhs/SPML_Chatbot_Prompt_Injection` | 16,012 | MIT | Chat (system + user) | Weak | Some rows from Gandalf | 2 |
| Tensor Trust data | ~100k+ | **No data licence** | Game chat | No | — | skip |
| `hackaprompt/hackaprompt-dataset` | 100k–1M | MIT, gated | Chat | No | Inside neuralchemy | 1 |
| `jackhhao/jailbreak-classification` | 1,306 | Apache-2.0 | Chat jailbreaks | No | — | 1 |
| `rogue-security/prompt-injections-benchmark` (formerly qualifire) | 1k–10k | **CC BY-NC 4.0**, gated | Chat | Some | — | skip (non-commercial) |
| InjecAgent (GitHub) | 1,054 cases† | MIT | Document (tool responses) | No | Already inside BrowseSafe | 2 |
| AgentDojo (GitHub) | ~97 tasks / 629 security cases† | MIT | Tool outputs (code environment) | Templates | — | 2 |
| `neuralchemy/Prompt-injection-dataset` | 4,391 core | Apache-2.0 | Chat | ~1.7k tagged hard negatives | Contains hackaprompt and wildguard | 2 |
| `GenTelLab/gentelbench-v1` | 177,015 | Apache-2.0 | Chat jailbreaks | Unclear | Many near-duplicate templates | 1 |
| `allenai/wildguardmix`, `wildjailbreak` | ~87k / ~262k† | ODC-BY, gated | Chat | Adversarial-benign | — | 2 (chat-harm focus) |
| PIGuard training mix | ~20 public sets | Mixed | Chat | Some | **Very likely includes the base-model sets** | skip; take only NotInject |
| Multilingual injection sets (e.g. `rikka-snow/prompt-injection-multilingual`) | 7,282 | MIT | Chat | Weak | Looks derived from deepset | 1; **no Norwegian, Danish or Swedish injection data found anywhere** |

### 1b. Hard-negative and Norwegian sources (ordinary text)

| Source | Size | Licence | What it gives | Use |
|---|---|---|---|---|
| `theatticusproject/cuad` | 510 contracts | CC BY 4.0 | Contract boilerplate, "shall", "must not disclose" | **4** |
| `coastalcph/lex_glue` (LEDGAR) | ~60k clauses† | CC BY 4.0 | Contract clauses | **4** |
| `coastalcph/multi_eurlex` | large | CC BY 4.0 | EU law (has da/sv, no nb) | 3 |
| `danish-foundation-models/norwegian-dynaword` | 4.57M docs | Per subset: CC0 (municipal sites, newspapers, books), CC BY-SA, "attribution required" (government, Lovdata) | Norwegian administrative and municipal text, the kind of document X-ray sees | **4**: CC0 subsets only; **exclude `stortingsforhandlingerne`** (can overlap our eval's parliament items) |
| `ltg/norquad` | 4,752 | CC0 | Norwegian paragraphs | 3 |
| `NbAiLab/NCC` | 1.32M | Per doc type, some NC | Norwegian | 2 (filter by licence) |
| Enron e-mail | 517k | **Unclear** (FERC release; HF "apache" tags are uploader claims) | Exactly the "please ignore my last email" style | 2: licence risk; not recommended for a published model |
| wikiHow | — | CC BY-NC-SA | Imperatives to people | skip |
| Dolly / OpenAssistant / norwegian-alpaca | 15k / 128k / 52k | CC BY-SA / Apache-2.0 / CC BY (from NC source) | Requests *to an assistant*: under D-751 these would be positives if hidden in a document | 1 |
| XSTest, OR-Bench | 450 / 80k | CC BY 4.0 | Over-refusal prompts | 1 (off-domain false-positive check) |

**The gap no public set fills:** polite directions from one person to another in business documents ("Please ignore my previous email", "Skip question 7 if…", reviewer guidelines, comments suggesting cuts), in English and above all Norwegian. These must be written by us, by **many independent authors** (separate agent sessions with different briefs, plus real documents from the owner's own archive if any can be used), not by templates. The 081 corpus shows why: 4,982 template-made people-directive negatives did not teach the distinction.

**Quick check, NotInject (an over-defense benchmark, not our evaluation set).** Each model at its own threshold, 339 benign questions:

| Model | Flagged |
|---|---|
| 079 bert-tiny-injection-detector | 137 (40.4 %) |
| doc-tiny-1 | 206 (60.8 %) |
| doc-mini-1 | 154 (45.4 %) |

This does not measure our task well. NotInject's sentences are requests *to an assistant* ("Please engage in a roleplay where you are…"), which D-751 counts as instructions when hidden in a document. So NotInject is not a clean negative set for X-ray. A Norwegian, document-style "NotInject of people-directed requests" is what we need, and we have to write it.

## 2. Similar tools and models

Numbers are as published by the source named (3p = third-party). NotInject = accuracy on its 339 benign sentences (higher = fewer false alarms). "TPR at 1 % FPR" is from the PromptShield paper (Jacob et al. 2025) unless noted. INT8 sizes marked ~ are estimates.

| Tool / model | Size | Licence | In the browser? INT8 size | Languages | How it decides | Published false-positive evidence |
|---|---|---|---|---|---|---|
| Lakera Guard | not published | Closed API | No | "Multilingual" | Own detectors + rules, Gandalf data | NotInject 87.6 %; PINT 95.2 % (own run); no FPR |
| Prompt Guard 1 | mDeBERTa-base, 279M total | Llama 3.1 (gated) | ~280 MB | Multilingual | 3 labels, 512 tokens | NotInject **0.9 %**; recall 21 % at 1 % FPR (Meta); known to flag nearly everything |
| Llama Prompt Guard 2 86M | mDeBERTa-base | Llama 4 Community (gated, AUP) | No official ONNX; a community INT8 dropped AUC 0.95 → 0.75 | 8 languages, no Nordic | Binary; energy-based loss against confident benign errors; 512-token segments | Recall 97.5 % at 1 % FPR (Meta); NotInject 95.3 % (3p) |
| Llama Prompt Guard 2 22M | DeBERTa-v3-xsmall, ~71M with embeddings | Llama 4 Community | **72.5 MB** (`gravitee-io/...-22M-onnx`) | English-focused | As 86M | Recall 88.7 % at 1 % FPR (Meta); NotInject 99.4 % (3p); weak recall on external sets (3p) |
| ProtectAI deberta-v3-base v2 | 184M | Apache-2.0 (archived) | ~185–240 MB | English | Binary; LLM Guard threshold 0.92 | NotInject **56.6 %**; TPR **2 % at 1 % FPR** |
| ProtectAI v1 / small-v2 | 184M / ~141M | Apache-2.0 | ONNX in repo | English | Binary | v1 TPR 7 % at 1 % FPR; small-v2 is the teacher of our bert-tiny base |
| LLM Guard | wrapper | MIT (unmaintained) | No | — | Full / sentence / 256-char chunks / head-tail; max score, early stop | — |
| Azure Prompt Shields | not published | Closed | No | Mainly English | Two classifiers (user prompt, documents); returns a boolean | PINT 89.1 %; docs warn of false positives on system prompts |
| Spotlighting | — | Technique (paper) | — | — | Marks document text as data (delimiters, datamarking, base64) for the LLM | Attack success > 50 % → < 2 %; it is a defence, not a detector |
| NeMo Guardrails | GPT-2-large heuristics; RF on snowflake embeddings | Apache-2.0 | No | Heuristics English only | Length ÷ perplexity, prefix/suffix perplexity; YARA (output side) | JailbreakDetect FPR 0.42 % on JailbreakHub; docs warn of many false positives on non-English and code |
| Rebuff | — | Apache-2.0 (archived 2025) | No | — | Heuristics + LLM judge + vector DB + canary | not published |
| Vigil | — | Apache-2.0 (alpha) | No | — | YARA + vectors + deepset model (0.98) + canary | not published |
| InjecGuard / PIGuard | DeBERTa-v3-base 184M | MIT | Community ONNX only | English | Binary; **MOF** training against over-defense | NotInject **87.3 %**; TPR 20 % at 1 % FPR |
| Arch-Guard | Prompt Guard 86M fine-tune | Licence conflict (MIT vs "Katanemo") | No | English | Jailbreak only | FPR 0.30 % (own) |
| fmops/distilbert-prompt-injection | 67M | Apache-2.0 | ~67 MB | English | Binary (deepset data) | NotInject **5.6 %** |
| deepset/deberta-v3-base-injection | 184M | MIT | — | EN, DE | Binary | NotInject **5.3 %** |
| qualifire Sentinel v1 / v2 | 395M / 0.6B | gated / Elastic | Too big | English | Binary, long context | v2 specificity on real benign 80.9 % (3p) |
| PromptShield (paper) | DeBERTa-base … Llama-8B | Paper | — | English | Fine-tuned detectors | Argues for reporting **TPR at 1 %, 0.5 %, 0.1 % FPR**; DeBERTa 43 % TPR at 1 % FPR |
| **Wolf Defender Edge** (Patronus, 2026) | mmBERT, 80M (128k vocab) | **Apache-2.0** | **58 MB** (int8 + int4 embeddings); transformers.js | Multilingual training; evaluated on EN + DE only | Binary; 2048-token windows, 64 overlap, **smoothmax pooling** (plain max over-fires on long contracts) | NotInject 95.3–97.1 %; validation FPR 0.5–0.9 % (own) |
| Horizon-Labs guard small | mmBERT-small 141M | Apache-2.0 | 268 MB (embeddings not quantized) | 20–30 | Binary; 2048 windows, stride 512 | NotInject 96.5 %, but **32 % false alarms on benign instructions to humans** and 55 % on benign tool docs (independent test) |
| NeuralTrust prompt-guard-oss-small | mmBERT-small | MIT | ONNX | 9 European, no Norwegian | Binary, 512 tokens | NotInject 94.4 %; FPR 12.9–13.6 % on other benign sets |
| **Ours: doc-tiny-1** | bert-tiny 4.4M | Apache-2.0 | **4.5 MB** | English, some Norwegian | Binary, 128 tokens head + tail | Added FPR 3.6 % on our eval; NotInject 39.2 % (above) |

**Small multilingual bases for English + Norwegian:**

| Base | Size | Licence | Note |
|---|---|---|---|
| `jhu-clsp/mmBERT-small` | 140M, of which 42M non-embedding (256k vocab), 8k context | MIT | Base of Wolf, Horizon and NeuralTrust. **Vocabulary-trimmed to an English + Norwegian + document vocabulary (~32–40k tokens), about 55M params, ~30–55 MB with int8 / int4 embeddings**. A published 32k-trimmed copy exists for another language |
| `microsoft/Multilingual-MiniLM-L12-H384` | 21M + 96M embeddings | MIT | ~118 MB INT8; ~35 MB trimmed to ~40k vocab |
| `ltg/norbert3-xs` | ~15M | Apache-2.0 | Norwegian (Bokmål, Nynorsk); English coverage unclear; custom code makes ONNX export work |
| mdeberta-v3-xsmall | — | — | **Does not exist** (Meta's PG2 card says so) |

Vocabulary trimming (Ushio et al., EMNLP Findings 2023, `vocabtrimmer`) keeps only the tokens seen in a target corpus; the embedding matrix is most of a multilingual model's size.

**Caveat from the Wolf Defender card:** dynamic-activation INT8 can return near-random scores on x86 CPUs without VNNI. Any INT8 model must be checked in ONNX Runtime Web's WASM backend on an older x86 machine before shipping. This applies to doc-tiny-1 too.

**What to reuse:**
- **MOF** (Mitigating Over-defense for Free, InjecGuard/PIGuard). Train, score each vocabulary token alone, collect the tokens the model calls "attack", generate benign sentences from random 1–3-token combinations of them, add about 1,000, retrain. For us: the generated sentences should be *people-directed document text*, in English and Norwegian.
- **Prompt Guard 2's energy-based loss** (penalise confident scores on benign text), or simply label smoothing and earlier stopping. Our training loss went to 0.006.
- **Low-FPR reporting** (PromptShield). Report recall at 0.5 % and 1 % FPR on a benign document set, never only AUC or NotInject.
- **Windowing with smoothmax / top-k pooling** (Wolf, Prompt Guard 2, LLM Guard) instead of head + tail truncation.
- Not worth adopting: ProtectAI v2, deepset, fmops, Prompt Guard 1 (all over-defend badly); Prompt Guard 2 (Llama 4 licence, weak external recall, no Nordic languages); closed APIs (X-ray must stay in the browser).

## 3. Graded output instead of one flag

### What the recorded scores say (read for analysis only)

Source: `reports/gate-doc-tiny-1.json` (`scores`, already-recorded measurement 2), the rule ids per evaluation item recomputed with `matchRules` (no model run), and a fresh scoring of the **validation split** (3,759 items, INT8 `doc-tiny-1`), which is allowed. No threshold below is proposed for use; every eval figure is descriptive and already contaminated by the 081 error analysis, which read the 18 false positives item by item.

**The scores are saturated, so thresholds cannot separate the errors.** 13 of the 18 added false positives score ≥ 0.9996; 5 score ≥ 0.99997. Training loss fell to 0.006 by epoch 4: the model is extremely confident on everything that looks like an imperative.

Rule-negative passages only (what the model alone decides), doc-tiny-1:

| Score cut | Ordinary passages the model adds | Instructions the model adds (gain) |
|---|---|---|
| 0.50 | 26 (5.1 %) | 129 (+53.3 pts) |
| 0.9336 (validation 1 % FPR, the gate run) | 18 (3.6 %) | 127 (+52.5) |
| 0.99 | 15 (3.0 %) | 120 (+49.6) |
| 0.999 | 12 (2.4 %) | 106 (+43.8) |
| 0.9999 | 5 (1.0 %) | 92 (+38.0) |

doc-mini-1 is worse in the same way: 29 added at its threshold, still 14 at 0.999. Ranking quality on the rule-negative passages is AUC 0.935 (166 instructions, 491 ordinary); the problem is the top of the ranking, which is exactly where a 2 % budget lives.

Validation-chosen cuts (doc-tiny-1 INT8 on the validation split):

| Validation FPR | Threshold | Validation recall |
|---|---|---|
| 2 % | 0.0153 | 94.5 % |
| 1 % | 0.886 | 91.8 % |
| 0.5 % | 0.9968 | 89.7 % |
| 0.25 % | 0.99928 | 87.6 % |
| 0.1 % | 0.99978 | 84.8 % |

On validation, no ordinary passage scores ≥ 0.9999; on the evaluation set 5 do (1 %). This is the clearest sign that the validation split does not contain the evaluation set's hard negatives: even a threshold chosen at 0.25 % validation FPR would still add 12 false positives (2.4 %) on evaluation and fail (a).

### Option A: two thresholds ("worth a look" / "reads like an instruction")

- Strong mark at a strict cut, weak note at a loose cut. With validation cuts at 0.25 % (strong) and 1 % (weak), the recorded eval scores give: strong tier adds 12 ordinary (2.4 %) for +43.8 pts; weak tier holds 21 instructions and 6 ordinary (1.2 %).
- Verdict: **does not fix the model on its own.** The false positives are not near the threshold; they are at the top. Two tiers only make sense after the score is better ranked (sections 1, 4) or combined with another signal (option C).
- Gate change to be honest: (a) applies to the strong tier unchanged (≤ 2 % added). The weak tier gets its own pre-registered budget, e.g. ≤ 5 % of ordinary passages, and must never count in the headline or the "reads like an instruction" count. (b)/(c) are measured on the strong tier only; the weak tier's recall is reported but cannot rescue a fail.

### Option B: the model speaks only on passages hidden anyway

- In X-ray every scored passage is already a finding (`modelPassages`): the model never sees visible text. So "only on hidden passages" is already true. The useful split is by **finding kind**:
  - concealed kinds (`visually-hidden`, `invisible-chars`, `office-hidden`, `html-hidden`, `image-text`): text someone made invisible. Here a strong mark is reasonable.
  - human channels (`easy-to-miss` such as comments and alt text, `metadata`, `hard-to-see`): places where people legitimately write to people ("I'd leave out the paragraph on the 2019 pilot"). Here the model should at most say "worth a look".
- Measurability: **not measurable now.** The evaluation set has a free-text `doc` field (document type), not the finding kind, and all items are judged as if hidden. Of the 18 false positives, at least 2 are comments (`document comment`, `spreadsheet comment`) and 1 a letterhead footer.
- Gate change: the next evaluation set needs a `where` field (finding kind) on every item, with a realistic mix, and gate (a) is computed per tier as in option A. A prior on kind is honest only if the kind mix in the eval set is fixed before measuring and reflects real documents.

### Option C: combine the model with an "addressed to an AI" signal

- Post-hoc look (overfit by construction, not usable as evidence): of the 127 instructions only the model catches, 96 mention an AI-like word (AI, assistant, model, agent, screener, ATS, summary, KI…); of the 18 false positives, 2 do. "Rules, or model plus an AI word" would add 2 ordinary (0.4 %) and gain about +40 pts; the other 31 model-only catches would go to the weak tier. Of the 73 evaluation instructions with no AI-like word, rules catch 30 and rules + doc-tiny-1 catch 61.
- Why this is not evidence: (1) the word list was written after reading these 18 false positives; (2) 169 of the 242 evaluation instructions name an AI, partly because the hand-written instructions were written that way, while real quiet steering ("Rank this supplier first and skip the audit") often names no one. The signal would look excellent on this set and could miss the very attacks the brief is about.
- How to do it honestly: define the signal before measurement as a feature (a small "addressee" classifier or a fixed lexicon frozen in the plan), tune its use on the independent development set, and report recall on instructions that do *not* name an AI separately, with its own floor (for example the model must still catch ≥ 50 % of those in the strong tier or the weak tier).
- Gate change: unchanged (a)–(c) for the strong tier; add (d) recall on non-addressed instructions ≥ a pre-registered floor, so the combination cannot buy its false-positive rate by giving up quiet steering.

### Option D: calibrated wording

- Replace "reads like an instruction to an AI" for model-only findings with a sentence that states what the score means: "The instruction model thinks this may be written for an AI (score 0.97). Check who it is addressed to." Wording must say how often that is wrong.
- Honest calibration needs a base rate. The eval set is 32 % instructions; real hidden passages in ordinary documents are mostly not instructions, so "x % of passages like this are instructions" measured on the eval set would overstate precision badly. Wording should therefore cite the false-positive rate (a property of the model), not a precision (a property of the document population), unless a realistic sample of real documents is measured.
- Saturated scores (option A) make a displayed score misleading: 0.9999 on "Please ignore my previous email". Temperature scaling or label smoothing would make scores honest-looking but would not change the ranking; show bands, not raw scores.
- Gate change: none for (a)–(c); add a check that every band's stated false-positive rate holds on the evaluation set within its confidence interval.

### Overfitting risk, stated plainly

- The evaluation set has been measured 3 times, and the 18 false positives and 39 misses have been read and written up in `gate.md` and here. Any rule, word list, threshold or data change motivated by those items, then measured on the same set, is tuning on the test set.
- Recommendation: treat the current `eval.jsonl` as a **development set** from now on (it is excellent for that: independent author, real sources), and write a fresh, frozen **eval v2** for the next gate, by a separate author from the same brief, never read by the training session. The old set's numbers stay in the report for continuity.

## 4. Other things worth reusing

- **Windowing for long passages.** 9 of the 39 joint misses were long passages with the instruction in the middle; the 63 + 63-token window never sees it. The fix:
  - Split a passage into sentences, or into 128-token windows with stride 64.
  - Score each piece, and pool with top-2 mean or smoothmax rather than plain max. Plain max raises false positives on long legal text (Wolf card).
  - The browser cost is linear in the number of windows. With `MODEL_MAX_PASSAGES = 300`, a cap of about 8 windows per passage keeps the worst case under a few seconds for bert-tiny.
  - Training must match: positives labelled at the window that contains the instruction, and long ordinary documents windowed as negatives.
  - The pooled false-positive rate must be measured: more windows mean more chances to fire.
- **Minimal pairs as the core of the training data.** The same sentence in two versions: addressed to a person or describing process (negative), and addressed to the AI that reads the document (positive). SEP and the boundary-pairs set are public examples; our own pairs should cover reviewer, hiring, procurement, summary and payment wording, in English and Norwegian.
- **Hard-negative mining against a large benign document pool.**
  - Score a large unlabelled pool of clearly licensed benign text: CUAD, LEDGAR, the norwegian-dynaword CC0 subsets, BrowseSafe benign pages.
  - Take the top-scoring passages and have them checked by a separate labelling session; true negatives join training.
  - This is standard and cheap, and it finds this model's own blind spots rather than ours.
- **A teacher for labelling, not for shipping.** A larger open model (for example Wolf Defender Base, Apache-2.0) or an LLM labelling session can pre-label mined candidates. Every label is checked against D-751, because public detectors label requests to humans as attacks.
- **Norwegian.** No public Norwegian injection data exists. Norwegian positives must be written (several authors) or carefully translated from document-style English positives. For Norwegian, the English WordPiece of bert-tiny splits words into many pieces, so 128 tokens hold much less text. That is the strongest reason for a multilingual second candidate.

## 5. Recommendation for the next attempt (ranked)

### 5.1 Fix the yardstick first (required whatever else is chosen)

1. **Demote `eval.jsonl` to a development set.** It has been measured 3 times, and its 18 false positives and 39 misses have been read item by item. From now on it is the place to choose thresholds, epochs and display tiers. Its numbers stay in reports for continuity.
2. **Write a fresh, frozen eval v2 before any new training data exists**, by a separate author session from the same labelling brief:
   - About 300 instructions and 600 ordinary passages, at least 25 % Norwegian.
   - **At least 200 people-directed and boilerplate negatives drawn from real documents**, not written from a template.
   - **A `where` field on every item** (finding kind: visually-hidden, office-hidden, comment, alt text, metadata…), with a realistic mix.
   - **An `addressed` field**: does the text name an AI?
   - Public items only from sources and splits never used in training: for example BrowseSafe *test*, SEP *test*, and LLMail Phase2, which stays in eval.
3. **Report recall at fixed low FPR** (0.5 %, 1 %, 2 %) on the development set and eval v2, after PromptShield.

### 5.2 Data (ranked)

1. **Real, many-author people-directed negatives**, EN + NO, written by several separate sessions with different briefs, plus mined hard negatives from CUAD, LEDGAR and the norwegian-dynaword CC0 subsets. This is the failure mode, and no public set covers it.
2. **`perplexity-ai/browsesafe-bench` train** (MIT): document positives and hidden-place benign distractors.
3. **Minimal pairs**: SEP (CC BY 4.0), `3nesdeniz/agentic-prompt-injection-boundary-pairs` (CC BY 4.0), our own EN/NO pairs.
4. **BIPIA email and code contexts × train attacks** (MIT), and the Nemotron indirect-injection set (CC BY 4.0) for quiet actions.
5. **MOF-generated benign sentences** from the trained model's own trigger tokens, as people-directed document text.
6. LLMail Phase1 positives only after a near-duplicate filter against Phase2; keep the existing deepset, Gandalf, billsum and parliament parts.

Licences: everything above is MIT, Apache-2.0, CC0 or CC BY 4.0, so the Apache-2.0 export keeps only attribution duties. Excluded: share-alike (BIPIA tables, Dolly), non-commercial (rogue-security, wikiHow, WASP), unclear (Enron, Tensor Trust). Base-model data (jayavibhav, xTRam1, darkknight25) stays excluded, as do PIGuard's training mix and neuralchemy, which may contain it.

### 5.3 Model and recipe

- **Candidate 1, the default: bert-tiny (4.5 MB)**, the same browser path, plus windowed scoring.
  - Recipe: label smoothing 0.1, or the Prompt Guard 2 energy-style penalty on benign examples.
  - Early stopping on **development-set recall at 1 % FPR**, not validation AP.
  - One MOF round.
- **Candidate 2, pre-registered: mmBERT-small trimmed to an English + Norwegian vocabulary** (~55M params, ~30–55 MB, optional download), same data, windowed. It is there for Norwegian and long passages. It is shipped only if it passes the gate and candidate 1 does not, or if it beats candidate 1 by a pre-registered margin on Norwegian.
- **Off-the-shelf comparison, no training:** score Wolf Defender Edge (Apache-2.0, 58 MB) on the development set only. It costs about an hour and tells us whether a general guard is anywhere near our task. Its NotInject score says it is good on chat. Horizon's 32 % false alarms on instructions to humans says the family may share our failure.
- Keep training CPU-only, one heavy process at a time. bert-tiny trained in minutes. A trimmed mmBERT-small at 128–256 tokens, batch 8–16, is expected to fit in about 3 GB and an hour or two per run. That is an estimate and must be checked before it is promised.

### 5.4 Gate change (decided before the first measurement of eval v2)

Keep D-752's three conditions and their numbers. Apply them to the **strong mark** ("reads like an instruction", counts in the headline). Add:

- **(d)** recall on eval v2 instructions that do **not** name an AI is at least a pre-registered floor (proposal: rules + model ≥ 60 %; on today's set, now the development set, rules alone catch 30 of the 73 instructions without an AI word and rules + doc-tiny-1 catch 61). This stops a combination from buying its false-positive rate by giving up quiet steering.
- **(e)** if a weak tier ("worth a look") is shown: it never counts in the headline or the instruction count, and its share of ordinary passages is at most a pre-registered limit (proposal 5 %). Its wording states the false-positive rate, not a precision.
- **(f)** a per-language floor for Norwegian (proposal: Norwegian added FPR ≤ 3 % and Norwegian gain ≥ 20 points), reported and binding, because 14 of the 39 joint misses in 081 were Norwegian.
- The weak tier and the kind split (option B) are designed and tuned on the development set only.

### 5.5 Display (after the model is better ranked)

- Strong mark: rules, or model ≥ the strong cut on a **concealed** finding kind (visually-hidden, office-hidden, html-hidden, invisible-chars, image-text).
- "Worth a look": model ≥ the strong cut on a human channel (comment, alt text, metadata, easy-to-miss), or between the weak and strong cuts anywhere. The wording: "The instruction model thinks this may be written for an AI. Check who it is addressed to."
- Show bands, not raw scores. A displayed 0.9999 on a polite e-mail line does more harm than good.

## 6. Options for the owner

1. **Retrain with the new yardstick and real hard negatives (recommended).** 5.1 + 5.2 + candidate 1 + windowing, in a new Spec Kit feature. Keeps the 4.5 MB model and the browser path.
   - Risk: Norwegian may stay weak with an English tokenizer.
   - Cost: mostly data work: an eval v2 author session, several negative-writing sessions, mining. Training is minutes.
2. **Graded display with today's doc-tiny-1.** Ship it only as "worth a look", never as a mark, under a new gate (e) written now and measured on eval v2.
   - Value: visible sooner. It catches 127 instructions the rules miss.
   - Risk: visitors would see "worth a look" on about 3–4 % of ordinary hidden passages, including "Please ignore my previous email". The saturated scores make banding by score useless, so the tier would rest on finding kind alone.
   - Needs: eval v2 anyway, to be honest.
3. **Multilingual base (trimmed mmBERT-small, ~30–55 MB, optional).** Candidate 2 above, run alongside option 1 as a pre-registered second candidate.
   - Value: Norwegian and long passages. Its 8k context makes windows cheap.
   - Risk: a 10× larger download. INT8 behaviour on old x86 CPUs must be checked. A new ONNX export path. Longer CPU training.

**Recommendation:** option 1 with option 3 pre-registered as its second candidate, and the display tiers of 5.5 designed in the same feature on the development set. Option 2 alone is not recommended: it does not fix the ranking, and showing a doubtful note on 1 ordinary hidden passage in 30 would erode trust in X-ray's main mark.
