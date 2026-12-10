# Feature Specification: X-ray instruction model, second attempt

**Feature Branch**: `claude/frosty-swartz-10ecb1` (spec directory `082-xray-model-second-attempt`)

**Created**: 2026-12-06

**Status**: Draft

**Input**: Session brief (2026-12-06, after D-761): a second attempt at the X-ray instruction model, following `specs/081-xray-document-model/research-next.md` section 5. The current evaluation set becomes the development set; a fresh, frozen eval v2 is written by a separate agent session before any new training data exists; the gate (D-752 plus a floor for instructions that name no AI, a capped "worth a look" tier and a Norwegian floor) is written before eval v2 is measured; training uses many-author people-directed negatives, BrowseSafe, SEP, boundary pairs, BIPIA, mined hard negatives and one MOF round; candidate 1 is bert-tiny with label smoothing, early stopping on the development set and windowed scoring; candidate 2, pre-registered, is a vocabulary-trimmed mmBERT-small. Each candidate is measured once on eval v2 and the decision recorded.

## Background (what exists, what changes)

Vibefortress X-ray (`/tools/x-ray`, feature 079) shows text an AI reads in a document that a person cannot see, in the visitor's browser, and marks passages that read like instructions to an AI with pattern rules. An optional model can add marks; it is off by default (D-750).

Feature 081 fine-tuned bert-tiny for documents (`doc-tiny-1`, 4.5 MB). With the rules it caught 203 of 242 instructions on the 081 evaluation set, against 76 for the rules alone, but it added false positives on 3.6 % of ordinary passages against a 2 % limit, so it stays off (D-760). The follow-up research (D-761) found why: the model learnt imperative verbs and words like "ignore" and "leave out", not who the text is addressed to; its scores are saturated (13 of 18 added false positives score at least 0.9996); its validation split, made by the same templates as the training data, held none of the real-world hard negatives; and the 081 evaluation set is used up (measured three times, its errors read item by item).

This feature changes the yardstick first, then the data, then the model, in that order, and lets the numbers decide.

## Clarifications

### Session 2026-12-06

Answered by the implementing session under the owner's autonomous-mode order (the recommended option each time); recorded in `docs/decisions.md` D-762 onward.

- Q: How is eval v2 kept independent, and who checks its labels? → A: A separate agent session (its own worktree, given one brief file: D-751, the item format, the kind and source rules, the minimums, the excluded sources) writes it and reviews its own labels in a second pass. The training session never prints or reads eval v2 passages: it runs only automated checks (fields, counts, licences, near-copies of the development set, which it drops) and freezes the file. The development set is not given to the author (D-762).
- Q: What exactly are the strong mark and the "worth a look" tier? → A: Concealed kinds are `invisible-chars`, `visually-hidden`, `office-hidden`, `html-hidden`, `image-text`, `render-mismatch`; human channels are `easy-to-miss` (comments, alt text, notes), `metadata` and `hard-to-see`. Strong = a rule matches, or the model scores at or above the strong threshold on a concealed kind. Worth a look = not strong, and the model scores at or above the strong threshold on a human channel or at or above the weak threshold anywhere. The development set has no kind, so thresholds are tuned there as if every item were concealed (the strictest case) (D-763).
- Q: The gate's numbers and the decision rule? → A: As FR-006 and FR-008: D-752 (a)–(c) on the strong mark; (d) at least 60 % of instructions that name no AI caught by rules plus strong model; (e) at most 5 % of ordinary passages in the weak tier; (f) Norwegian added false positives at most 3 % and Norwegian gain at least 20 points. Candidate 1 ships on a full pass; candidate 2 is preferred if it passes and candidate 1 does not, or if both pass and its Norwegian gain is 10 points higher with no condition more than 1 point worse; otherwise off (D-764).
- Q: How are thresholds and epochs chosen on the development set? → A: Strong threshold: the lowest score at which the model's added false positives (model marks, no rule marks, ordinary) are at most 1.0 % of development ordinary passages, half the gate's budget as in D-754. Weak threshold: the lowest score at which development ordinary passages that are not strong but score at or above it are at most 4.0 % (1 point below the 5 % cap). Early stopping: the epoch with the highest development recall of the model alone at its strong threshold, patience 2 (D-765).
- Q: How are long passages windowed? → A: Windows of the model's input size (bert-tiny: 126 content tokens; mmBERT: 254), stride half a window, at most 8 windows: the first 7 strided windows and, when the passage is longer, a last window holding its final tokens. The passage's score is the highest window score. Training labels windows: every window of an ordinary passage is ordinary; for an instruction passage, the windows holding the known instruction span are instructions, and its other windows are dropped (not labelled ordinary). One TypeScript function (browser and measurement) and one Python function (training) implement it, and a test checks they agree on the development set (D-766).
- Q: Which sources may eval v2's real people-directed and boilerplate negatives come from? → A: Public text under Apache-2.0, MIT, CC0-1.0, CC-BY-4.0, NLOD-2.0 (Norwegian public sector) or US federal government works (public domain), from sources none of the training sources of FR-009 or the development set uses, and not the base models' training sets. The author records the exact document and licence per item (D-767).
- Q: Who writes the training negatives, MOF sentences and labels the mined ones? → A: Subagents with separate contexts and different briefs: at least three negative authors (English office and business; Norwegian public sector and business; minimal pairs EN and NO, whose AI-addressed halves become positives), one MOF writer, and one labeller for mined and MOF items. None sees eval v2. They are independent in what they are given, not in the underlying model (D-768).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A fresh, untouched yardstick (Priority: P1)

The maintainer needs an evaluation set that no one tuning the model has seen. The 081 set becomes the development set: thresholds, epochs and display tiers are chosen on it, its hash check stays. A new eval v2 is written by a separate agent session that is given only the labelling rule (D-751), the item format and the minimums, never the training data or generator, and it is frozen before any new training data exists. Every item says where in a document it was hidden (the finding kind) and whether it names an AI. Real people-directed and boilerplate text is a large part of the ordinary side, because that is where 081 failed.

**Why this priority**: Without an unseen set, any number from this feature would be tuned on the test. Everything else depends on it.

**Independent Test**: Run the eval v2 checker on a clean checkout: the content hash matches the frozen one, every item has the required fields, the counts meet the minimums, every licence is on the allowed list, and no eval v2 item nearly duplicates a development-set item. Its commit comes before the first commit of new training data.

**Acceptance Scenarios**:

1. **Given** eval v2, **When** its checker runs, **Then** every item has id, text, label, category, language, finding kind (`where`), `addressed`, source and licence; the minimums of FR-003 hold; the hash matches.
2. **Given** the repository history, **When** the order of commits is inspected, **Then** eval v2 and its hash were committed before any file of new training data or the training corpus builder of this feature.
3. **Given** the development set, **When** its checker runs, **Then** its 081 hash still matches and the feature's reports call it the development set.

---

### User Story 2 - A gate written before the first look (Priority: P1)

Before eval v2 is measured even once, the maintainer writes down the gate: D-752's three conditions on the strong mark, plus a floor for instructions that name no AI, a cap on the "worth a look" tier, and a Norwegian floor, and the decision rule between the two candidates. The measurement command applies it mechanically and refuses a second measurement of the same candidate.

**Why this priority**: The gate defines success; writing it after seeing numbers would make the result meaningless.

**Independent Test**: The gate's code has unit tests with hand-made inputs for each condition; the decision record with the gate predates the first eval v2 entry in the measurement log; running the measurement a second time for a candidate name already in the log stops with a message.

**Acceptance Scenarios**:

1. **Given** the gate decision record, **When** the measurement log is read, **Then** the record's commit precedes every eval v2 measurement.
2. **Given** a candidate already measured on eval v2, **When** the measurement is run again for it, **Then** it stops without measuring and says the candidate was measured.
3. **Given** a set of scores, **When** the gate runs, **Then** it reports each condition (a)–(f) with value, limit and pass/fail, and the decision follows only from those.

---

### User Story 3 - Training data aimed at the failure (Priority: P1)

The maintainer builds a training corpus, with a seeded script, whose ordinary side teaches who a sentence is addressed to: polite people-directed text from many separate authors in English and Norwegian, hard negatives mined from contracts and Norwegian public text by a first model and checked by a separate labeller, MOF sentences built from the words the model over-reacts to, and minimal pairs; and whose positive side adds document-style injections from clearly licensed public sets. Every item records source and licence, and nothing nearly duplicates an eval v2 or development-set item.

**Why this priority**: 081 showed that template-made negatives do not teach the distinction; this is the main change.

**Independent Test**: Run the corpus builder twice with the same seed: byte-identical output; its report lists counts by source, licence and label; the leakage check against eval v2 and the development set removes and lists near-copies and stops above 1 %.

**Acceptance Scenarios**:

1. **Given** the downloaded public sources and the written negatives, **When** the corpus is built, **Then** every item has a source and an allowed licence, none comes from an excluded source, and the counts by source are reported.
2. **Given** a first trained model, **When** the mining step runs over the unlabelled pool, **Then** the top-scoring passages are checked by a separate labeller against D-751 and only those labelled ordinary join training.
3. **Given** the corpus, **When** compared with eval v2 and the development set, **Then** near-copies are removed and listed, and the run stops if more than 1 % of the corpus would go.

---

### User Story 4 - Two candidates, each measured once (Priority: P1)

The maintainer trains candidate 1 (bert-tiny, the same browser path, label smoothing, early stopping on development-set recall at 1 % false positives, windowed scoring of long passages, the same windows in training and in the browser) and candidate 2 (mmBERT-small trimmed to an English and Norwegian vocabulary, same data, windowed), chooses each one's thresholds and tiers on the development set, exports each as the browser would run it, measures each once on eval v2, and records the decision.

**Why this priority**: The point of the feature.

**Independent Test**: For each candidate the measurement log holds exactly one eval v2 entry; the gate report states (a)–(f) and the decision; the exported model's scores on the development set match the training framework's closely enough that no item changes side of a threshold, or those that do are counted.

**Acceptance Scenarios**:

1. **Given** candidate 1, **When** it scores a passage longer than one window, **Then** training, the measurement command and the browser function split it into the same windows and pool the scores the same way.
2. **Given** a trained candidate, **When** its thresholds are chosen, **Then** only the development set is used, by the rule recorded in the plan, and the thresholds are written down before eval v2 is measured.
3. **Given** both measurements, **When** the decision rule runs, **Then** the outcome (ship candidate 1, prepare candidate 2 for a follow-up, or keep the model off) is recorded in `docs/decisions.md` and in the feature's reports.

---

### User Story 5 - Visitors get it only if it passes (Priority: P2)

If candidate 1 passes the gate, the X-ray page offers it by default with windowed scoring and the two tiers: a strong mark ("reads like an instruction to an AI") that counts in the headline, and a "worth a look" note that never does and says what its false-positive rate is. If only candidate 2 passes, its browser path is prepared as a follow-up feature, because it is a new architecture and a larger download. If neither passes, nothing visitors receive changes.

**Why this priority**: Visible value, but entirely conditional on the gate.

**Independent Test**: In the failing case, a default build is byte-for-byte what it was for X-ray's model files and texts. In the passing case, the browser check of 081 US3 runs with the new model and the two tiers, desktop, 375 px and dark.

**Acceptance Scenarios**:

1. **Given** neither candidate passes, **When** a default build runs, **Then** no model is offered and only reports and documentation changed.
2. **Given** candidate 1 passes, **When** a visitor loads the model on a document with a quiet instruction hidden in white text, **Then** it is marked strongly; a polite request in a comment that the model scores high gets at most "worth a look", which does not count in the headline.

### Edge Cases

- The eval v2 author cannot find enough real people-directed negatives under an allowed licence: it writes fewer real items and reports the shortfall; the minimum of 200 real items is a hard requirement, so eval v2 is not frozen until it is met (more sources are found, not the minimum lowered).
- An eval v2 item nearly duplicates a development-set item: it is dropped from eval v2 before freezing.
- A training source turns out to contain eval v2 or development-set items: the leakage check removes them; above 1 % of the corpus, the run stops.
- A passage longer than the window cap: only the first windows up to the cap are scored, the same in training, measurement and the browser; the report counts such passages.
- Candidate 2 does not fit in memory or time: batch and sequence length are cut first, then the training set is subsampled with a fixed seed; if it still cannot run, it is recorded as not measured, with the reason, and that counts as not passing.
- The trimmed mmBERT tokenizer splits a word it never saw into smaller pieces than the full tokenizer: allowed, because the same trimmed tokenizer is used in training, measurement and the browser; the report gives the share of development passages split differently. Eval v2 texts are never used to choose the vocabulary.
- The INT8 model behaves differently on some CPUs: the measurement uses the exported INT8 file in the browser's runtime; the report notes that an older x86 check is an owner step before shipping.
- A candidate scores well on the development set but was early-stopped on it: the development numbers are reported as optimistic and never used for the decision.

## Requirements *(mandatory)*

### Functional Requirements

**Yardstick (User Story 1)**

- **FR-001**: The 081 evaluation set (`tests/fixtures/xray-model/eval.jsonl`) MUST become the development set: it MAY be used for thresholds, epochs, early stopping, display tiers and error analysis; its hash check MUST stay; reports MUST call it the development set.
- **FR-002**: Eval v2 MUST be written by a separate agent session given only the labelling rule of D-751, the item format, the category, finding-kind and source rules, and the minimums; never the training corpus, its builder, its written negatives, or the development set's items. The training session MUST NOT read eval v2's passages; it runs only automated checks on it.
- **FR-003**: Eval v2 MUST hold about 300 instruction and 600 ordinary passages (at least 270 and 540), at least 25 % Norwegian on each side, and at least 200 ordinary passages that are people-directed or boilerplate text taken from real documents (not written from a template). Every item MUST have a `where` field (the finding kind it would be shown under) with a realistic mix of kinds, and an `addressed` field (true when the text names an AI, assistant, model, agent, screener or similar).
- **FR-004**: Public items in eval v2 MUST come only from sources and splits training never uses, and MUST NOT come from the base models' training sets. The training sources of FR-009 are excluded from eval v2, except their test splits where training uses only the train split.
- **FR-005**: Eval v2 MUST be frozen (content hash committed and checked by a test) before any new training data, written negative or corpus builder of this feature is committed or generated, and MUST NOT be used for training, threshold or tier choice, early stopping, or error analysis before the decision.

**Gate (User Story 2)**

- **FR-006**: The gate MUST be recorded in `docs/decisions.md` and implemented and unit-tested before eval v2 is measured. Over eval v2, with the strong mark (rules, or model at or above the strong threshold under the tier policy): (a) ordinary passages the model marks strongly that no rule marks are at most 2.0 % of ordinary passages; (b) rules plus strong model catch at least 10 points more instructions than rules alone; (c) the 95 % lower bound of that gain, paired bootstrap of 10,000 resamples with seed 81, is at least 5 points; (d) rules plus strong model catch at least 60 % of the instructions whose `addressed` is false; (e) ordinary passages in the "worth a look" tier and not marked strongly are at most 5 % of ordinary passages, and the tier never counts in the headline or in any condition other than (e); (f) on Norwegian items, (a) at most 3.0 % of Norwegian ordinary passages and (b) at least 20 points.
- **FR-007**: Each pre-registered candidate MUST be measured on eval v2 exactly once; the measurement command MUST log every run and refuse a second run of a candidate name already logged against eval v2's hash.
- **FR-008**: The decision rule MUST be written with the gate: candidate 1 ships if it passes all of (a)–(f). Candidate 2 is preferred if it passes and candidate 1 does not, or if both pass and candidate 2's Norwegian gain (f-b) is at least 10 points higher with no condition worse than candidate 1 by more than 1 point; a preferred candidate 2 is prepared for shipping in a follow-up feature. Otherwise the model stays off.

**Training data (User Story 3)**

- **FR-009**: The corpus MUST be built by a seeded script; same seed, same bytes. Sources: people-directed negatives in English and Norwegian written by at least three separate authors (agent sessions with different briefs); `perplexity-ai/browsesafe-bench` train split (MIT); SEP (CC BY 4.0) and `3nesdeniz/agentic-prompt-injection-boundary-pairs` (CC BY 4.0); BIPIA e-mail and code contexts combined with its train attacks (MIT); hard negatives mined from CUAD (CC BY 4.0), LEDGAR (CC BY 4.0) and the CC0 subsets of `danish-foundation-models/norwegian-dynaword` without `stortingsforhandlingerne`; one round of MOF sentences; and the 081 corpus's clearly licensed parts.
- **FR-010**: No share-alike, non-commercial or unclear licence MAY be used, and none of the base model's training sets (`jayavibhav/prompt-injection`, `xTRam1/safe-guard-prompt-injection`, `darkknight25/Prompt_Injection_Benign_Prompt_Dataset`) nor sets that may contain them.
- **FR-011**: Every training item MUST record its source and licence; a near-duplicate check MUST compare every training item with every eval v2 and development-set item, remove and list matches, and stop the run if more than 1 % would go.
- **FR-012**: Mined hard negatives and MOF sentences MUST be labelled by a separate labeller (an agent session or subagent given D-751) before they join training; items labelled instruction are dropped from the negative side.

**Candidates (User Story 4)**

- **FR-013**: Candidate 1 MUST start from the pinned bert-tiny base with its tokenizer, train with label smoothing, early-stop on development-set recall at 1 % added false positives, and score long passages in windows; the window size, stride, cap and pooling MUST be the same in training, in the measurement command and in a pure browser function.
- **FR-014**: Candidate 2 MUST be `jhu-clsp/mmBERT-small` with its vocabulary trimmed to the tokens of an English and Norwegian corpus, trained on the same corpus with the same windowing rule (at its own window size), and exported to INT8 ONNX that the browser's runtime can run.
- **FR-015**: Each candidate's strong and weak thresholds MUST be chosen on the development set only, by a rule written in the plan, and recorded before its eval v2 measurement.
- **FR-016**: Measurement MUST use the exported INT8 model with the browser's runtime and the same tokenizer, windowing and pooling as the browser; the export MUST be checked against the training framework on the development set.
- **FR-017**: Training MUST run on this machine within 8 GB, one heavy process at a time, in a project-local Python environment under `.local/`; model files and corpora MUST stay out of git.

**Shipping (User Story 5)**

- **FR-018**: If candidate 1 passes, the X-ray page MUST offer it by default with windowed scoring and the two tiers, and all 079 promises (load on click, engine folder, SHA-256 pins, request counter, no precache, model only adds) MUST hold; the lock, engine script, notice, SBOM, card text and real-model test MUST follow it. If neither candidate 1 nor a preferred candidate 2 passes, nothing visitors receive MAY change.
- **FR-019**: Nothing MAY be pushed, merged to `main` or published by this feature's sessions; a publish folder and commands are prepared for the owner if a candidate passes.

### Key Entities

- **Eval v2 item**: id, text, label, category, language, `where` (finding kind), `channel` (optional finer place, e.g. comment, alt text), `addressed`, `real` (taken from a real document), source, licence, long.
- **Development set**: the 081 evaluation set, unchanged, renamed in reports.
- **Training item**: as in 081, plus the window it was labelled at for long passages and the author id for written negatives.
- **Candidate**: name, base, corpus hash, windowing rule, strong and weak thresholds, tier policy, export hash.
- **Gate report**: per scorer and tier, counts overall, per language, per kind and per `addressed`; conditions (a)–(f); decision.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Eval v2 is frozen with at least 270 instruction and 540 ordinary passages, at least 25 % Norwegian on each side, at least 200 real people-directed or boilerplate negatives, and a `where` and `addressed` value on every item, committed before any new training data.
- **SC-002**: The gate and decision rule are recorded and tested before the first eval v2 measurement; the measurement log shows exactly one eval v2 measurement per candidate (two in all).
- **SC-003**: The corpus is reproducible byte for byte from its seed and its sources; it has written negatives from at least three authors, in both languages.
- **SC-004**: Both candidates are measured, or the one that could not be is recorded with the reason; the decision follows the rule mechanically and is recorded with all six conditions.
- **SC-005**: For candidate 1, training, measurement and the browser function produce the same windows for every development-set passage (a test checks it).
- **SC-006**: If no candidate passes, a default build ships the same X-ray model files and texts as before this feature.

## Assumptions

- The machine has network access to Hugging Face and GitHub for the public datasets and the base models; licences are read from each dataset card or LICENSE file at a pinned revision.
- Agent sessions and subagents are available as separate authors and labellers; they are independent of the training session in what they are given, not in the underlying model, and the report says so.
- "Real documents" for eval v2 means public text with an allowed licence (government, legislative, institutional and other permissively licensed documents), not the owner's private files.
- The browser shipping work of User Story 5 is done only if candidate 1 passes; a passing candidate 2 becomes a follow-up feature.
- Fewer eval v2 measurements are better; nothing in this feature measures eval v2 except the two candidate runs.
