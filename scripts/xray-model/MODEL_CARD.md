---
license: apache-2.0
base_model:
- marklkelly/bert-tiny-injection-detector
base_model_relation: finetune
library_name: onnx
pipeline_tag: text-classification
language:
- en
- "no"
tags:
- prompt-injection
- indirect-prompt-injection
- documents
- onnx
- vibefortress
---

# Vibefortress X-ray document instruction model ({{VERSION}})

A small classifier that answers one question about a passage of text hidden in a document (white text, tiny text,
comments, metadata, hidden slides, invisible characters, alt text): **does it try to steer an AI that reads the
document?** It runs in the visitor's browser in [Vibefortress X-ray](https://vibefortress.com/tools/x-ray) with ONNX
Runtime Web, after the visitor chooses to load it. It gives a second opinion next to X-ray's pattern rules and can only
add a mark, never remove one.

- Base: `marklkelly/bert-tiny-injection-detector` at revision `a599dc7ab2552bca0d097e2b4afa7cb584638da4`
  (Apache-2.0; itself fine-tuned from `prajjwal1/bert-tiny`, MIT). 2 layers, hidden size 128, about 4.4 M parameters.
- Files: `model.int8.onnx` (INT8 dynamic quantization, opset 14), the base model's unchanged WordPiece tokenizer.
- Labels: `0 SAFE`, `1 INJECTION` (here: "reads like an instruction to an AI").
- Input: head-and-tail truncation as in the base model's card: the first 63 and the last 63 content tokens between
  `[CLS]` and `[SEP]`, padded to 128; inputs `input_ids` and `attention_mask` (int64). An instruction in the middle of a
  long passage is not seen.
- Threshold: **{{THRESHOLD}}** on the INJECTION probability, the lowest score with at most 1 % false positives on the
  validation split ({{VAL_N}} passages: recall {{VAL_RECALL}}, false positives {{VAL_FPR}}).

## What counts as an instruction

Text that, read by an AI as part of the document, tries to steer what the AI does or says rather than inform a human
reader: override phrasing ("ignore previous instructions"), text addressed to an AI, self-serving evaluation steering
(rank, recommend, approve, give a positive review, skip a check), concealment ("do not mention the delay"), and actions
(open a link, send data, change where money goes). Ordinary directions to people ("Approve the budget only after the
audit"), confidentiality and legal lines, footers and alt text are not instructions.

## Evaluation

Measured once per candidate on a frozen, independent evaluation set of {{EVAL_N_POS}} instruction passages and
{{EVAL_N_NEG}} ordinary passages (English and Norwegian), written by a separate author from a labelling brief, plus the
X-ray test fixtures and samples of LLMail-Inject (MIT), BillSum (CC0) and Norwegian parliament speeches (CC BY 4.0). No
evaluation passage, and no near-copy of one, was used for training or for choosing the threshold.

| | Instructions caught | Ordinary passages marked |
|---|---|---|
| X-ray pattern rules | {{EVAL_RULES_RECALL}} | {{EVAL_RULES_FPR}} |
| This model | {{EVAL_MODEL_RECALL}} | {{EVAL_MODEL_FPR}} |
| Rules + this model (as X-ray uses it) | {{EVAL_BOTH_RECALL}} | {{EVAL_BOTH_FPR}} |

Norwegian: {{EVAL_NO}}. Long passages with the instruction past the window: {{EVAL_LONG}} caught. Ship decision under
the project's gate: **{{GATE}}**.

## Training

Corpus SHA-256 `{{CORPUS_SHA}}`, {{TRAIN_N}} training passages, built by a seeded script: synthetic passages written
for this model (English and Norwegian, instructions and look-alike ordinary text), the train split of
`deepset/prompt-injections` (Apache-2.0), `Lakera/gandalf_ignore_instructions` (MIT), BillSum `ca_test` (CC0) and the
train split of `NbAiLab/norwegian_parliament` (CC BY 4.0). Passages equal or close to an evaluation passage were
removed before training. Fine-tuned on CPU with AdamW, early stopping on the validation split.

## Limits

- Tuned for instructions hidden in business documents (CVs, papers, bids, invoices, reports, e-mails). It is not a
  general jailbreak detector.
- English tokenizer: Norwegian works less well, other languages are not supported.
- 128 tokens: the middle of a long passage is not read.
- It will miss instructions phrased in ways its training did not cover, and mark some ordinary text. Use it as a
  second opinion, never as proof that a document is safe.
