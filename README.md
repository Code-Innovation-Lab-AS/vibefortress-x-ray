# Vibefortress X-ray

X-ray shows what an AI reads in a document next to what a person sees. Drop a PDF, a Word file or pasted text, and it
marks every passage a person would miss: white or tiny text, text off the page or under a box, hidden Word runs,
comments, invisible Unicode characters with their decoded message, scripts and metadata. It then says which passages read
like an instruction to an AI.

Live at <https://www.vibefortress.com/tools/x-ray>.

## Your files never leave your device

Everything runs in the browser tab. The page's content policy has `connect-src 'none'`, so the page itself cannot send
anything. The workers that parse files run under their own policy that allows only the engine files under
`/tools/x-ray/engines/` on the same site (pdf.js's image decoders, fonts and character maps): constant addresses, no
request bodies. A counter on the page lists every request made after you open a file, and 0 of them carry your file.
Nothing is stored except the theme and the position of the view slider.

## What it checks

- PDF: text whose ink does not stand out from the page (measured on the rendered pixels), text below 2 pt, text off the
  page, invisible render mode, zero opacity, OpenAction and other scripts, attachments, form fields, metadata.
- Word (.docx, .docm): hidden runs and styles, white or tiny runs, comments, tracked changes, headers and footers,
  footnotes, alt text, text boxes, macros, external templates and images, metadata.
- Text: tag characters, zero-width runs (with binary decoding), bidi controls, look-alike letters from other scripts,
  variation-selector payloads.

Thresholds (D-700): hidden below 1.5:1 contrast, below 2 pt, more than half off the page or opacity below 0.1; hard to see
from 1.5:1 to below 3:1 or from 2 to below 4 pt. The instruction rules are tuned for English, with a few Chinese and
Norwegian phrases.

## Layout

```
core/      types, thresholds, limits, strings (every visible word), sniffing, verdict
checks/    unicode, instruction rules, pixel contrast, OOXML helpers
formats/   pdf, docx, text, ZIP guard
workers/   analysis worker, pdf.js worker with a network relay, message protocol
net/       the network counter
ui/        React components of the tool
```

## Build

The folder is part of the Vibefortress site (Vite, React 19, Tailwind v4). On its own:

```
pnpm install
pnpm tsx scripts/xray-engines.ts   # copies pdf.js engine files, checked against xray-engines.lock.json
pnpm tsx scripts/xray-fixtures.ts  # deterministic test files
pnpm vitest run tests/unit/xray-*
```

Libraries: pdf.js (Apache-2.0), pdf-lib (MIT), JSZip (MIT), @xmldom/xmldom (MIT), docx-preview (Apache-2.0), React (MIT).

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
