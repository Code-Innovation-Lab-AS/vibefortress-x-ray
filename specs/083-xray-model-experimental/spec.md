# Feature Specification: X-ray instruction model, third attempt (experimental, advisory)

**Feature Branch**: `claude/xray-model-083-5d0263` (spec directory `083-xray-model-experimental`)

**Created**: 2026-12-06

**Status**: Draft

**Input**: Session brief (2026-12-06, after D-771): the third and last planned attempt at the X-ray instruction model, built on mmBERT. Both used evaluation sets become the development set; a separate author session writes a fresh eval v3 sealed in two halves, of which only the first is measured, once. Gate v3 removes the 082 contradiction (one model output, no weak tier, a relative condition for instructions that name no AI). The model is made smaller (vocabulary of 32–48k tokens, possibly fewer layers, at most 60 MB) and compressed so the browser's answer matches the trained model's. It ships as an **experimental, advisory** second opinion with a disclaimer: opt-in by click in the default build if it passes the gate, behind the build switch with the default off if it does not.

## Background (what exists, what changes)

Vibefortress X-ray (`/tools/x-ray`, feature 079) shows text in a document that an AI reads but a person does not see, in the visitor's browser, and marks passages that read like instructions to an AI with pattern rules. An optional model can add marks; it is off by default (D-750).

- **081** (bert-tiny, 4.5 MB) caught many more instructions than the rules but added false positives on 3.6 % of ordinary passages against a 2 % limit.
- **082** built a fresh eval v2 (902 passages, with the finding kind `where` and the field `addressed` on every item), windowed scoring, a seeded corpus of 41,121 passages and two candidates. Candidate 2, mmBERT-small with a vocabulary trimmed to 110k tokens (85 MB INT8), caught 162 of 304 instructions with strong marks against 63 for the rules alone and gained 32 points in Norwegian, but missed the false-positive limit by one passage (2.2 %). Both candidates failed mainly because the gate contradicted itself: on human channels (comments, faint text, metadata) the model could give only a weak note, which condition (d) did not count; and the weak tier slipped from 4 % to 8–10 % ordinary passages between the development set and eval v2. In 082 every development item counted as concealed, which is part of why the tiers did not carry over. The INT8 export differed from FP32 by up to 0.74 and 10 development items changed side of the threshold.

This feature keeps 082's corpus and pipeline, fixes the gate, measures on real hiding places, shrinks and better compresses mmBERT, and ships the result as an honest, opt-in experiment.

## Clarifications

### Session 2026-12-06

Answered by the implementing session under the owner's autonomous-mode order (the recommended option each time); recorded in `docs/decisions.md` D-772 onward. D-772 records gate v3 and the decision rule as the brief proposed them.

- Q: Do the model's marks count in the headline, and how are they shown? → A: No. One threshold, no weak tier; a passage at or above it gets an "Experimental model" mark on its finding, in its own style next to (never merged into) the rules' "reads like an instruction" mark; the headline counts and the verdict are the rules' alone, whether the gate passes or not (D-773).
- Q: How is eval v3 written, sealed and split? → A: A separate author session (its own brief in the shared notes folder, never the training data, the development set or this feature's scripts) writes about 1,000 items to the eval v2 contract plus the FR-003 minimums. The training session's checker (counts and ids only) drops near-copies of development and training items, then splits the rest into v3a and v3b by a mulberry32 shuffle with seed 83 inside each stratum label × lang × concealed/human-channel, alternating halves, so the halves differ by at most one item per stratum. Both halves and their SHA-256 are committed in `tests/fixtures/xray-model/`; the author is not told the split. The measurement command accepts v3a only, once (D-774).
- Q: How is the layer count chosen? → A: Two models are trained on the same corpus, recipe and seed: the full 22 layers and the bottom 12 layers (top-layer dropping; layers 0–11 keep ModernBERT's every-third-layer global attention pattern). The 12-layer model is chosen if, on the combined development set at its own 1 % threshold (FR-007, PyTorch scores), its gain (rules + model over rules) is at most 3 points below the 22-layer model's and its Norwegian gain at most 5 points below; otherwise the 22-layer model, if its export fits 60 MB; otherwise the 12-layer model. Only the chosen one is exported and measured (D-775).
- Q: Which compression variants are tried, and which is chosen? → A: All keep LayerNorm, softmax and the classifier head in float and quantise weights per channel: V1 dynamic INT8 on MatMul/Gemm with INT8 weight-only embeddings (Gather); V2 static QDQ INT8 (per-channel weights, activations calibrated on 512 development passages with a fixed seed); V3 4-bit weight-only MatMul (block 32) with INT8 embeddings. Each is scored on the whole development set with ONNX Runtime Web (WebAssembly) and compared with the PyTorch FP32 scores at the FP32 threshold. Chosen: the smallest file with at most 2 flips and at most 60 MB; if none has at most 2 flips, the one with the fewest flips (ties: smaller), and FR-012 is recorded as failed (D-776).
- Q: How are window, pooling and the per-file cap chosen? → A: Training uses windows of 254 content tokens (as 082). At scoring, four combinations are compared on the development set with the exported file: windows of 254 or 510 content tokens × pooling max or smoothmax (pooled logit = log of the mean of exp(window logit), temperature 1). Chosen: the highest development gain at the 1 % threshold; ties within 0.5 points go to 254, then to max. Stride half a window, at most 8 windows per passage. The per-file cap stays 300 passages unless scoring a long example document (at least 2,000 words and 100 passages, built for this check) in the browser takes more than 20 s on this machine, in which case it is 100 (D-777).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A development set with real hiding places, and a fresh sealed test (Priority: P1)

The maintainer tunes on everything already seen and tests on something no one has seen. The 081 set and eval v2 together are the development set: thresholds, epochs, window and pooling, layer count and compression are chosen on it, and both keep their hash checks. Because eval v2 items say where they were hidden and whether they name an AI, the combined set tunes the model on realistic finding kinds rather than treating everything as concealed. A separate author session writes eval v3 (about 1,000 passages, the same mix and minimums as eval v2, `where` and `addressed` on every item), which is split by a seeded, stratified rule into two halves, v3a and v3b, each with its own hash. Only v3a is measured, once; v3b stays sealed for a future attempt.

**Why this priority**: Every number this feature reports depends on an unseen test. Splitting it keeps an unseen half for after this attempt.

**Independent Test**: On a clean checkout, the eval v3 checks pass: both halves match their hashes, every item has the required fields, each half meets its share of the minimums, no item nearly duplicates a development or training item, and the measurement command refuses v3b.

**Acceptance Scenarios**:

1. **Given** the 081 set and eval v2, **When** the development checks run, **Then** both hashes still match and the feature's reports call them together the development set.
2. **Given** eval v3 from the author, **When** it is checked and frozen, **Then** near-copies of development and training items are dropped, the remaining items are split into v3a and v3b with the same label, language and concealed/human-channel mix, and each half's hash is committed.
3. **Given** v3b, **When** anyone runs the measurement on it, **Then** the command stops and says v3b is sealed.
4. **Given** the repository history, **When** the order of commits is inspected, **Then** gate v3 and its tests were committed before eval v3 was frozen.

---

### User Story 2 - A gate without the 082 contradiction, written before the first look (Priority: P1)

Before eval v3 exists, the maintainer writes gate v3 into code and tests: one model output and one threshold, no weak tier; the model may mark a passage of any finding kind; its marks are shown as "experimental model", visually separate from rule marks, and do not count in the headline. The conditions are (a) ordinary passages the model adds at most 2 %; (b) gain over the rules alone at least 10 points; (c) its 95 % bootstrap lower bound at least 5 points; (d) on instructions that name no AI, rules plus model gain at least 15 points over rules alone; (f) Norwegian: added false positives at most 3 % and gain at least 20 points. The threshold is chosen on the combined development set at at most 1 % added false positives, half the budget.

**Why this priority**: 082 failed by its own rules contradicting each other; the fix must be fixed in code before any number is seen.

**Independent Test**: Unit tests feed hand-made items and scores to the gate and check each condition's value, limit and verdict, the threshold rule, and the refusal of a second measurement.

**Acceptance Scenarios**:

1. **Given** scores for a set of items, **When** gate v3 runs, **Then** it reports (a), (b), (c), (d), (f-a), (f-b) with value, limit and pass/fail, and passes only if all pass.
2. **Given** a human-channel instruction the model scores above the threshold, **When** the gate counts it, **Then** it counts as caught (there is no weak tier).
3. **Given** a candidate already measured on v3a, **When** the measurement is run again, **Then** it stops without measuring.

---

### User Story 3 - A smaller, faithfully compressed mmBERT (Priority: P1)

The maintainer trims the vocabulary by token frequency over English and Norwegian text plus the training corpus to 32–48k tokens, tests whether a model with fewer layers keeps its development quality by a rule written down in advance, trains on the 082 corpus, and compresses it so that the file the browser runs gives the same answers as the trained model: at most 2 development items change side of the threshold, measured with the browser's runtime. The file is at most 60 MB, aiming at 40 MB or less.

**Why this priority**: 85 MB with a large quantisation error is too big to offer and not faithful to what was measured.

**Independent Test**: The export report lists size, maximum score difference and the number of development items that change side of the threshold between the trained model and the browser runtime; the layer and compression choices follow the pre-registered rules from the development numbers alone.

**Acceptance Scenarios**:

1. **Given** the trimmed tokenizer, **When** it tokenizes every development passage, **Then** the report gives the vocabulary size and the share of passages split differently from the full tokenizer.
2. **Given** the trained model and its browser export, **When** both score the development set, **Then** at most 2 items are on different sides of the threshold, or the candidate is recorded as failing that requirement.
3. **Given** the exported file, **When** its size is measured, **Then** it is at most 60 MB.

---

### User Story 4 - One measurement and an honest decision (Priority: P1)

The maintainer chooses the window length and pooling on the development set, fixes the threshold on the exported file, commits it, measures the single pre-registered candidate once on v3a with the browser's runtime, tokenizer and windows, and records the decision.

**Why this priority**: The point of the feature.

**Independent Test**: The measurement log holds exactly one v3a entry; the gate report states every condition; the decision follows the rule.

**Acceptance Scenarios**:

1. **Given** the committed threshold and export, **When** v3a is measured, **Then** the report gives each condition, counts by language, kind and `addressed`, and the decision.
2. **Given** a long document, **When** the browser scores it with the chosen window and the per-file passage cap, **Then** the time it takes is recorded in the report.

---

### User Story 5 - An experimental second opinion visitors can trust to be honest (Priority: P2)

A visitor who chooses to load the model gets its marks as an "Experimental model" second opinion, separate from the rules' marks and outside the headline, with a disclaimer: it is experimental and advisory only, not for production or automated decisions, it makes mistakes in both directions, and a person must check. If the gate passes, the default build offers the model as an opt-in, click-to-load option labelled Experimental. If it fails, it replaces the 079 model behind the build switch, which stays off by default, and the owner decides. Either way the 079 promises hold: nothing loads before a click, every file is SHA-256-pinned, the network counter counts every request, nothing is precached, and the model can only add.

**Why this priority**: Visible value, but its form depends on the gate.

**Independent Test**: In a build with the model available, the browser check (desktop, 375 px, dark) shows the Experimental label, the disclaimer, model marks separate from rule marks and an unchanged headline; screenshots are saved.

**Acceptance Scenarios**:

1. **Given** a build with the model available, **When** a visitor opens X-ray, **Then** no model file is requested until they click to load it, and the model card shows the Experimental label and the disclaimer.
2. **Given** the model loaded and a document with a quiet instruction in a comment, **When** the model scores it above the threshold, **Then** the finding shows an "Experimental model" mark, separate from any rule mark, and the headline count is the rules' alone.
3. **Given** the default build and a failing gate, **When** a visitor opens X-ray, **Then** no model is offered.
4. **Given** the publish folder, **When** the owner reads its model card, **Then** it carries the same disclaimer and the measured numbers.

### Edge Cases

- The author cannot reach a minimum: eval v3 is not frozen until it does (more sources, not a lower minimum).
- An eval v3 item nearly duplicates a development or training item: it is dropped before the split.
- After dropping near-copies, a half misses its share of a minimum: the split is still made by the rule; the shortfall is reported, and the author adds items before freezing if any whole-set minimum fails.
- The 12-layer model is much worse than the full one on the development set: the pre-registered rule picks the larger model if it fits the 60 MB cap; if no model fits, the feature records that and nothing ships.
- No compression variant keeps flips at 2 or fewer: the variant with fewest flips is used, the threshold is fixed on that file, and the requirement is recorded as failed, which sends the model down the failing path (behind the switch).
- A passage is longer than the window cap: only the capped windows are scored, the same in training, measurement and the browser.
- A file has more passages than the per-file cap: the rest keep the rules' answer, and the page says the model looked at the first N.
- Older x86 CPUs without VNNI can give different INT8 results: the card says so and whether it was tested.
- The model's development numbers are optimistic (chosen on it): they are labelled so and never decide.

## Requirements *(mandatory)*

### Functional Requirements

**Yardstick (User Story 1)**

- **FR-001**: The 081 evaluation set and eval v2 together MUST be the development set; both hash checks MUST stay; thresholds, epochs, window, pooling, layer count and compression MUST be chosen on it, using eval v2's `where` and `addressed` fields as they are (081 items have no kind; they count as items of unknown kind, which under gate v3 changes nothing because the model output does not depend on kind).
- **FR-002**: Eval v3 MUST be written by a separate agent session from the D-751 labelling rule and the eval v2 item contract, never by the training session, and the training session MUST NOT read its passages (automated checks print counts and ids only).
- **FR-003**: Eval v3 MUST hold about 1,000 passages (at least 300 instructions and 600 ordinary), at least 25 % Norwegian on each side, at least 220 real people-directed or boilerplate ordinary passages (at least 55 Norwegian), at least 40 % of instructions with `addressed: false`, every category and kind represented as in eval v2, about 10 % long, and the same concealed/human-channel mix as eval v2; `where` and `addressed` on every item.
- **FR-004**: Eval v3 MUST NOT use any source excluded for eval v2, nor eval v2's own sources' exact documents, nor any training source; the checker MUST drop near-copies (word 3-gram Jaccard ≥ 0.6 or equal after normalising) of any development item and any training-corpus item before the split.
- **FR-005**: The checker MUST split eval v3 into v3a and v3b by a seeded rule stratified by label, language and concealed/human-channel kind, write each half and its SHA-256, and commit them. Only v3a MAY be measured; the measurement command MUST refuse v3b and refuse a second measurement on v3a.

**Gate v3 (User Story 2)**

- **FR-006**: Gate v3 MUST be recorded in `docs/decisions.md` and implemented and unit-tested before eval v3 is frozen. With `model[i] = score[i] ≥ threshold` on every finding kind and `caught[i] = rules[i] or model[i]`: (a) ordinary passages with `model and not rules` at most 2.0 % of ordinary passages; (b) recall of `caught` minus recall of rules at least 10 points; (c) the 2.5th percentile of the paired bootstrap of (b) (10,000 resamples, seed 81) at least 5 points; (d) over instructions with `addressed: false`, the same gain at least 15 points; (f-a) on Norwegian items, (a) at most 3.0 %; (f-b) on Norwegian items, (b) at least 20 points. Pass = all six.
- **FR-007**: The threshold MUST be the lowest score at which the model's added false positives (model marks, no rule marks) on the combined development set are at most 1.0 % of its ordinary passages, chosen on the exported file in the browser's runtime and committed before the v3a measurement.
- **FR-008**: The decision rule MUST be fixed with the gate: if the candidate passes gate v3 and meets the size cap (FR-011) and the parity requirement (FR-012), it ships as an opt-in Experimental option in the default build; otherwise it replaces the 079 model behind the build switch, default off, and the owner decides. If no candidate could be built within the size cap, nothing changes for visitors.

**Model (User Story 3)**

- **FR-009**: The vocabulary MUST be trimmed by a frequency rule over an English and Norwegian text sample plus the training corpus and the development set's texts (never eval v3), keeping special and byte-fallback tokens, to between 32,000 and 48,000 tokens; the report MUST give the share of development passages the trimmed tokenizer splits differently from the full one.
- **FR-010**: The layer count MUST be chosen by a rule written in the plan before training, from development numbers only, between the full model and a model with fewer layers.
- **FR-011**: The exported model file MUST be at most 60 MB (target 40 MB).
- **FR-012**: The compression MUST be chosen among pre-listed variants by a rule written in the plan; the chosen file MUST change the side of the threshold of at most 2 development items compared with the trained model, measured with the browser's runtime (WebAssembly).
- **FR-013**: Training MUST use the 082 corpus round 2 (with its mined and MOF items), label smoothing and a learning-rate warm-up, on CPU within 8 GB, one heavy process at a time, in the project-local Python environment; model files and corpora stay out of git. An optional extra mining round MAY use only the training-side pool.
- **FR-014**: The window length (within 256–512 tokens) and pooling (max or smoothmax) MUST be chosen on the development set by a rule written in the plan, and the same windows MUST be used in training, measurement and the browser (a test checks agreement on development passages).
- **FR-015**: The browser MUST cap the number of passages scored per file; the time to score a long example document in the browser MUST be measured and reported.

**Shipping (User Story 5)**

- **FR-016**: Model marks MUST be shown as "Experimental model", visually separate from rule marks, and MUST NOT count in the headline.
- **FR-017**: A disclaimer (experimental; advisory only; not for production or automated decisions; makes mistakes in both directions; a person must check) MUST appear on the page's model card, in the page strings and on the Hugging Face model card in the publish folder.
- **FR-018**: The 079 promises MUST hold: load only after a click, every model file SHA-256-pinned, every request counted by the network counter, nothing precached, the model can only add.
- **FR-019**: The browser check MUST run on desktop, at 375 px and in dark mode, with screenshots in `docs/screenshots/`.
- **FR-020**: The model card MUST state that dynamic INT8 can behave differently on x86 CPUs without VNNI and whether that was tested.
- **FR-021**: Nothing MAY be pushed, merged to `main` or published by this feature's sessions; the publish folder is prepared for the owner.

### Key Entities

- **Development set**: the 081 set (748) and eval v2 (902), unchanged, each with its hash.
- **Eval v3 item**: as an eval v2 item (id, text, label, category, lang, where, channel, addressed, real, source, licence, doc, long), plus its half (`a` or `b`).
- **Candidate**: base, vocabulary size, layer count, corpus hash, window and pooling, threshold, compression variant, export hash and size, parity numbers.
- **Gate v3 report**: conditions (a)–(f) with values and limits; counts by language, kind, `addressed` and category; decision.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Eval v3 is frozen in two halves with their hashes committed after gate v3; v3b is never measured.
- **SC-002**: Exactly one measurement on v3a is logged, and the decision follows gate v3 mechanically with all six conditions reported.
- **SC-003**: The shipped or prepared model file is at most 60 MB (target 40 MB), against 85 MB in 082.
- **SC-004**: At most 2 development items change side of the threshold between the trained model and the browser's runtime (082: 10), or the shortfall is recorded.
- **SC-005**: Visitors see model marks only after choosing to load the model, always labelled Experimental with the disclaimer, and the headline count never includes them.
- **SC-006**: The time for the browser to score a long example document is reported.

## Assumptions

- The 082 working files (corpus round 2, downloads, trimmed base, venv) are available on this machine and are reused, not rebuilt.
- Agent sessions are available as separate authors; they are independent of the training session in what they are given, not in the underlying model.
- "Experimental model" marks never count in the headline, whatever the gate's result (recommended in the brief; confirmed in clarify).
- This is the last planned attempt; v3b is kept for a future attempt that is not planned.
