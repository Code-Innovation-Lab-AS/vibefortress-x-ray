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
- With the instruction model (only in a build with `XRAY_MODEL=on`, off by default until a model trained for documents
  replaces it; optional, bert-tiny-injection-detector, Apache-2.0, run with ONNX Runtime Web; loaded only
  after a click and kept by the offline copy): a second opinion on each hidden passage. It can add a passage the rules
  missed (score at or above 0.8692, the model card's review threshold), never remove one. English only; it recognises
  override phrasing ("ignore previous instructions") far better than quiet requests ("rank this supplier first").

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
bert-tiny-injection-detector (Apache-2.0, from prajjwal1/bert-tiny, MIT), React (MIT).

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
