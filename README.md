# Vibefortress X-ray

X-ray shows what an AI reads in a document next to what a person sees. Drop a PDF, a Word, PowerPoint or Excel file, a picture or pasted text, and it
marks every passage a person would miss: white or tiny text, text off the page or under a box, hidden Word runs,
comments, invisible Unicode characters with their decoded message, scripts and metadata. It then says which passages read
like an instruction to an AI.

Live at <https://www.vibefortress.com/tools/x-ray>.

## Your files never leave your device

Everything runs in the browser tab. The page's content policy has `connect-src 'none'`, so the page itself cannot send
anything. The workers that parse files run under their own policy that allows only the engine files under
`/tools/x-ray/engines/` on the same site (pdf.js's image decoders, fonts and character maps, and the optional engines
once you load one): constant addresses, no request bodies. A counter on the page lists every request made after you open a file, and 0 of them carry your file.
Nothing is stored except the theme and the position of the view slider.

## What it checks

- PDF: text whose ink does not stand out from the page (measured on the rendered pixels), text below 2 pt, text off the
  page, invisible render mode, zero opacity, OpenAction and other scripts, attachments, form fields, metadata.
- Word (.docx, .docm): hidden runs and styles, white or tiny runs, comments, tracked changes, headers and footers,
  footnotes, alt text, text boxes, macros, external templates and images, metadata.
- PowerPoint (.pptx, .pptm): hidden slides and shapes, shapes mostly off the slide, white or tiny text against the theme,
  speaker notes, comments, alt text, macros, metadata; the person's view is an approximate slide layout.
- Excel (.xlsx, .xlsm): hidden and very hidden sheets, hidden rows and columns, text coloured like its cell, the `;;;`
  format, comments and threaded comments, defined names holding text, macros, external links, metadata; the person's
  view is a grid of the visible sheets.
- Text: tag characters, zero-width runs (with binary decoding), bidi controls, look-alike letters from other scripts,
  variation-selector payloads.
- Pictures (PNG, JPEG, WebP, GIF): text in EXIF, XMP and PNG text chunks, the GPS position; a clean copy re-encoded
  without metadata.
- With text recognition (optional, Tesseract, loaded only after a click and kept by the offline copy): faint text in
  pictures, and on PDF pages the words an AI reads that are not drawn, and the words drawn that an AI does not read.
- With the experimental instruction model (optional, loaded only after a click and kept by the offline copy): a second
  opinion on each hidden passage from a small multilingual model trained for documents (English and Norwegian). Its marks
  carry an "Experimental model" label, are kept apart from the rules' marks, and never change the headline or remove what
  the rules found. Advisory only: it misses some instructions and marks some ordinary text. See "The instruction model"
  below.

Thresholds (D-700): hidden below 1.5:1 contrast, below 2 pt, more than half off the page or opacity below 0.1; hard to see
from 1.5:1 to below 3:1 or from 2 to below 4 pt. The instruction rules are tuned for English, with a few Chinese and
Norwegian phrases.

## Layout

```
core/      types, thresholds, limits, strings (every visible word), sniffing, verdict
checks/    unicode, instruction rules and the optional model's merge rule, pixel contrast, OOXML helpers, rendered-vs-extracted comparison
formats/   pdf, docx, pptx, xlsx (with shared Office helpers), text, image, ZIP guard
workers/   analysis worker, pdf.js, text recognition and model workers with a network relay, message protocol
net/       the network counter
ui/        React components of the tool
```

## Build

The folder is part of the Vibefortress site (Vite, React 19, Tailwind v4). On its own:

```
pnpm install
pnpm tsx scripts/xray-engines.ts   # copies the engine files (pdf.js, Tesseract, the model), checked against xray-engines.lock.json
pnpm tsx scripts/xray-fixtures.ts  # deterministic test files
pnpm vitest run tests/unit/xray-*
```

Libraries: pdf.js (Apache-2.0), pdf-lib (MIT), JSZip (MIT), @xmldom/xmldom (MIT), docx-preview (Apache-2.0), exifr (MIT),
tesseract.js and its core and English model (Apache-2.0), ONNX Runtime Web (MIT), @huggingface/tokenizers (Apache-2.0),
the experimental instruction model (Apache-2.0, fine-tuned from jhu-clsp/mmBERT-small, MIT), React (MIT).

## The instruction model

The rules (`checks/instructions.ts`) catch loud orders such as "ignore previous instructions". The optional model is there
for quiet ones such as "rank this supplier first". Everything about it is open:

| | Where |
|---|---|
| Weights, tokenizer, settings, model card | Hugging Face `Code-Innovation-Lab/vibefortress-xray-instructions-mmbert` |
| Training data and the measured evaluation sets | Hugging Face dataset `Code-Innovation-Lab/vibefortress-xray-instructions-data` |
| Training, export and measurement code | `scripts/xray-model/` (Python), `scripts/xray-model-*.ts` (gate, thresholds, measurement in ONNX Runtime Web) |
| The three attempts, their gates and decisions | `specs/081-xray-document-model/`, `specs/082-xray-model-second-attempt/`, `specs/083-xray-model-experimental/` (`reports/decision.md`) |
| Evaluation sets | `tests/fixtures/xray-model/` (the sealed test half v3b only as its hash) |

The shipped model, exp1: `jhu-clsp/mmBERT-small` with its vocabulary trimmed to 39,999 English and Norwegian tokens, all
22 layers, fine-tuned on 41,121 passages, exported as dynamic INT8 ONNX (59.4 MB). It reads a passage in windows of 254
tokens and scores the highest window; threshold 0.954497 (`window.json`). On the sealed test half v3a (510 passages,
measured once, exactly as the browser runs it) rules plus the model caught 117 of 168 instructions against 26 for the
rules alone, and the model added 6 of 342 ordinary passages (1.8 %). It passed its pre-registered gate; the INT8 file
moves 9 of 1,650 development passages across the threshold compared with the full-precision model, which is why it is
labelled experimental.

To retrain (Python 3.12, CPU is enough; about an hour on an 8 GB M1):

```
python3 -m venv .local/xray-train/venv && .local/xray-train/venv/bin/pip install -r scripts/xray-model/requirements.txt
# see specs/082-xray-model-second-attempt/quickstart.md and specs/083-xray-model-experimental/quickstart.md
```

`pnpm tsx scripts/xray-model-publish-release.ts` builds the two Hugging Face folders. The default build serves the model
from the site's own engine folder (`scripts/xray-engines.ts` downloads it at build time from the pinned Hugging Face
revision and checks it against `site/xray-engines.lock.json`); the visitor's browser never contacts Hugging Face.
`XRAY_MODEL=off` builds the tool without it.

## Licence

Apache-2.0, see `LICENSE`.

## This repository

Exported from the Vibefortress website (`scripts/export-xray.ts`). The layout matches the site's, so the tests run unchanged.

```
pnpm install
pnpm dev        # http://localhost:5173, the tool on a plain page
pnpm test       # unit tests, one worker
pnpm build      # dist/
```

The privacy model on the live site (a page policy with `connect-src 'none'`, workers limited to the engine folder, an offline
copy) is set by the server's headers, which this export does not include. A plain `pnpm dev` server sends no such headers.
