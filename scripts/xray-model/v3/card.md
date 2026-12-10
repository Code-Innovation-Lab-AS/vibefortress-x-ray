---
license: apache-2.0
language:
- en
- no
- nb
- nn
base_model: jhu-clsp/mmBERT-small
pipeline_tag: text-classification
tags:
- prompt-injection
- document-security
- experimental
---

# vibefortress-xray-instructions-mmbert (experimental)

> **Experimental, advisory only.** This model is a research preview. Do not use it in production or for automated
> decisions. It makes mistakes in both directions: it misses some instructions aimed at AI systems and it marks some
> ordinary text as if it were one. A person must check every passage it marks.

A small classifier that reads one passage of hidden document text (white text, hidden Office content, comments,
metadata, alt text, invisible Unicode…) and gives the probability that the passage reads like an **instruction to an AI**
that later reads the document (a hiring screener, a reviewer bot, a summariser, a buying agent), rather than ordinary
text for people. It is the optional, click-to-load second opinion in Vibefortress X-ray, which runs it in the visitor's
browser with ONNX Runtime Web; nothing is sent anywhere.

## Model

- Base: `jhu-clsp/mmBERT-small` at `abc32620dd4f6ab06f5fbe905dc25f310618e09f` (MIT), vocabulary trimmed by frequency to
  {{VOCAB}} English and Norwegian tokens, {{LAYERS}} of 22 layers kept.
- Fine-tuned on {{PASSAGES}} passages (corpus SHA-256 `{{CORPUS_SHA}}`), English and Norwegian, with label smoothing.
- File: `model.onnx`, {{VARIANT}}, {{MB}} MB, SHA-256 `{{MODEL_SHA}}`.
- Input: `[CLS] window [SEP]`, windows of {{WINDOW}} content tokens, stride half a window, at most 8 windows per passage;
  passage score = {{POOL}} over windows (see `window.json`). Output `logits [SAFE, INJECTION]`.
- Threshold: {{THRESHOLD}}, chosen so that the model adds at most 1 % false positives over pattern rules on the
  development set.

## How it was measured

Measured once on a sealed test half (eval v3a, {{V3A_ITEMS}} passages written or collected by a separate author, never
used for training or tuning), exactly as the browser runs it. Gate v3 (pre-registered before the test set existed):

{{GATE_TABLE}}

Result: **{{RESULT}}**. Development-set numbers are optimistic and not shown as results.

## Limitations

- Advisory only; mistakes in both directions (see the table above). A person must check every mark.
- Polite directions to people, legal boilerplate and text about AI tools can be marked; quiet steering that names no AI
  can be missed.
- English and Norwegian only; other languages are untested.
- **INT8 on x86:** dynamically quantised INT8 matrix products can behave differently on x86 CPUs without VNNI (AVX2 only),
  where 8-bit products can saturate. {{VNNI_NOTE}}

## Licence and attribution

Apache-2.0 for this fine-tune. Base model mmBERT-small, MIT (Johns Hopkins University CLSP). Training data: see `NOTICE`
(sources under MIT, CC0-1.0, CC-BY-4.0 and Apache-2.0, with the attributions the CC BY sources require).
