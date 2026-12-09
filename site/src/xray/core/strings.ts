/* Every piece of text Vibefortress X-ray shows, in one place (FR-031), so a translation is one file.
   Wording rules (FR-016, FR-033, brand brief): plain, short sentences; say what was found or not found; never call a file
   "safe", "clean" or "harmless" (a "clean copy" is the name of a download, not a judgement of the file); no "critical",
   "urgent", emoji or exclamation marks. tests/unit/xray-core.test.ts checks every value here. */

const n = (count: number, one: string, many: string) => `${count.toLocaleString("en")} ${count === 1 ? one : many}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const ratio = (v: number) => `${v < 10 ? v.toFixed(2) : v.toFixed(1)}:1`;
const kb = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export const S = {
  /* ---------- Page (prerendered) ---------- */
  pageEyebrow: "Free tool",
  pageTitle: "X-ray: see what the AI sees",
  pageLead: "Drop a PDF, a Word file or some text. X-ray shows the words an AI reads that you can't see: white text, tiny text, hidden formatting and invisible characters.",
  pagePrivacy: "Your file never leaves your device. X-ray runs in this browser, and the page is not allowed to send anything anywhere.",
  pageNoScript: "Turn on JavaScript to use X-ray. It runs only in your browser.",
  pageLoading: "Getting the checker ready in your browser.",
  whatTitle: "What X-ray checks",
  whatItems: [
    "Text a person can't see on the page: white or very light text, text under a shape, text off the page, tiny fonts and invisible text modes. X-ray measures the rendered pixels, not only the declared colour.",
    "Hidden parts of Word files: hidden formatting, comments, tracked changes, headers, footers, footnotes, alt text and text boxes.",
    "Invisible characters: hidden messages in Unicode tag characters, zero-width characters, direction controls and look-alike letters.",
    "Things that run or load content: PDF scripts and actions, attachments, macros, remote templates and images, plus metadata such as author and company.",
  ],
  howTitle: "How it works",
  howItems: [
    "The file is read in your browser. Nothing is uploaded, and the counter on the page shows every network request.",
    "You see the document as a person sees it next to the text an AI tool reads from it, with every hidden part marked.",
    "Download a clean copy without the hidden parts, or a report of what was found.",
  ],
  examplesTitle: "Try an example",
  examplesLead: "No suspicious file at hand? These three are made up for this page.",
  englishNote: "Hidden text is found in any language. The check for text that reads like an instruction to an AI is tuned for English.",
  sourceLink: "Read the code",
  sourceNote: "X-ray is open source under the Apache 2.0 licence.",

  /* ---------- Input ---------- */
  dropTitle: "Drop a file here",
  dropHint: "PDF, Word (.docx) or text, up to 50 MB.",
  dropChoose: "Choose a file",
  dropPasteLabel: "Or paste text",
  dropPastePlaceholder: "Paste text here, for example from an email, a web page or a job application.",
  dropPasteCheck: "Check the text",
  dropActive: "Drop to check it",
  severalFiles: (count: number, first: string) => `You dropped ${count} files. X-ray checks one at a time, so it checked the first: ${first}.`,
  phoneWarning: (bytes: number) => `This file is ${kb(bytes)}. Large files can use a lot of memory on a phone.`,
  phoneContinue: "Check it anyway",
  cancel: "Cancel",
  needsBrowser: "X-ray needs a current browser with Web Workers and WebAssembly, for example the latest Chrome, Edge, Firefox or Safari.",
  readyOffline: "Ready offline",
  readyOfflineHint: "X-ray and its PDF reader are stored on this device, so a check needs no network.",
  gettingReady: "Getting ready",

  /* ---------- Progress ---------- */
  reading: "Reading the file",
  progressPage: (page: number, total: number) => `Checking page ${page} of ${total}`,
  progressParts: "Checking the parts of the file",
  stop: "Stop",
  stopped: "Stopped. The result covers what was checked before you stopped.",
  checkAnother: "Check another file",

  /* ---------- Refusals and errors ---------- */
  refusedTooLarge: (limit: number) => `This file is larger than ${kb(limit)}, the most X-ray checks in a browser.`,
  refusedTextTooLarge: (limit: number) => `This text is longer than ${kb(limit)}, the most X-ray checks at once.`,
  refusedEmpty: "This file is empty.",
  refusedUnknownType: "X-ray can't read this kind of file yet. It reads PDF, Word (.docx) and plain text.",
  refusedOfficeLater: "PowerPoint and Excel files are not checked yet. PDF, Word (.docx) and plain text are.",
  refusedImageLater: "Images are not checked yet. PDF, Word (.docx) and plain text are.",
  refusedZip: (why: string) => `X-ray did not open this file: ${why}`,
  zipTooMany: "it holds more than 10,000 parts.",
  zipTooBig: "it would unpack to more than 300 MB.",
  zipRatio: "it is packed more than 100 times smaller than its contents, which is how zip bombs work.",
  zipPath: "a part has a name that points outside the file.",
  zipEncrypted: "a part is encrypted.",
  zipBroken: "it is damaged or not a complete Office file.",
  lockedOffice: "This file is password-protected, so X-ray can't check it here. Save a copy without a password and check that.",
  lockedPdfTitle: "This PDF has a password",
  lockedPdfHint: "Type it to check the file. The password stays on this device.",
  lockedPdfWrong: "That password did not open the file.",
  lockedPdfLabel: "Password",
  lockedPdfOpen: "Open",
  failedRead: "X-ray could not read this file. It may be damaged, or not the kind of file its name says.",

  /* ---------- Verdict ---------- */
  headlineHidden: (words: number) => `The AI reads ${n(words, "word", "words")} you can't see`,
  headlineHard: (words: number) => `and ${n(words, "word", "words")} that are hard to see`,
  headlineOnlyHard: (words: number) => `The AI reads ${n(words, "word", "words")} that are hard to see`,
  headlineHiddenMarks: (count: number) => `The AI reads ${n(count, "run", "runs")} of invisible characters you can't see`,
  headlineNothing: "Nothing hidden found by these checks",
  headlineFailed: "This file could not be read, so nothing was checked",
  headlineNothingPartial: "Nothing hidden found in the parts X-ray could check",
  lineDecoded: (count: number) => `${n(count, "hidden message", "hidden messages")} decoded`,
  lineInstruction: (count: number) => `${n(count, "passage reads", "passages read")} like an instruction to an AI`,
  lineAlsoRead: (words: number) => `${n(words, "more word", "more words")} the AI reads in places that are easy to miss, such as comments or alt text`,
  lineActive: (count: number) => n(count, "thing that runs or loads content", "things that run or load content"),
  lineMetadata: (count: number) => `${n(count, "metadata field", "metadata fields")}`,
  lineNotChecked: (count: number) => `${n(count, "check", "checks")} did not run for part of this file. See the list of checks.`,
  noTextLayer: "This PDF has no text layer. An AI that reads only the text sees nothing here; one that reads page images sees the page.",

  /* ---------- Views ---------- */
  humanEyes: "Human eyes",
  aiEyes: "AI eyes",
  sliderLabel: "Move between what a person sees and what the AI reads",
  sliderValue: (human: number) => `${human}% what a person sees, ${100 - human}% what the AI reads`,
  sliderHint: "Drag the line to compare what a person sees with what the AI reads.",
  humanViewTitle: "What a person sees",
  aiViewTitle: "What the AI reads",
  aiViewEmpty: "No text for an AI to read in this part.",
  aiOnlyParts: "Parts a person does not see on the page",
  aiPdfNote: "On the AI side each page is faded, and the text a person can't see is written out where it sits.",
  humanViewApprox: "Pasted text is shown as plain text.",
  docxViewNote: "The Word file is drawn in your browser. Spacing and fonts can differ a little from Word.",
  sameTitle: "A person and an AI read the same thing here",
  sameBody: "X-ray found no text in this file that a person can't see: no hidden or hard-to-see text and no invisible characters. What is on the page is what an AI reads.",
  samePartial: "This covers the parts X-ray could check. See the list of checks below.",
  sameMore: "X-ray did find other things worth knowing, listed below.",
  partLabelPage: (page: number) => `Page ${page}`,
  showAll: "Show all",
  showLess: "Show less",
  placeWholeFile: "The whole file",
  where: "Where",
  why: "Why",
  hiddenText: "Hidden text",
  decodedMessage: "Decoded message",
  codePoints: "As code points",
  showInViews: "Show in the views",
  readsLikeInstruction: "Reads like an instruction to an AI",
  rulesMatched: (rules: string) => `Matched: ${rules}`,

  /* ---------- Finding groups ---------- */
  groupInstruction: "Reads like an instruction",
  groupHidden: "Hidden",
  groupHard: "Hard to see",
  groupAlso: "Also read by the AI",
  groupActive: "Runs or loads content",
  groupMetadata: "Metadata",
  findingsTitle: "What X-ray found",
  findingsNone: "No hidden text, hidden parts, active content or metadata found by these checks.",

  /* ---------- Kinds ---------- */
  kind: {
    "invisible-chars": "Invisible characters",
    "visually-hidden": "Text you can't see",
    "hard-to-see": "Text that is hard to see",
    "office-hidden": "Hidden in the Word file",
    "easy-to-miss": "Easy to miss",
    "html-hidden": "Hidden in the page",
    "image-text": "Text in an image",
    "render-mismatch": "Differs from the page",
    "active-content": "Runs or loads content",
    "external-load": "Tries to load from the internet",
    metadata: "Metadata",
  } as Record<string, string>,

  /* ---------- Reasons (by reason.code; measured values filled in) ---------- */
  reason: {
    "low-contrast": (m: { ratio?: number }) => `Contrast ${ratio(m.ratio ?? 1)} against what is drawn behind it, below 1.5:1`,
    covered: (m: { ratio?: number }) => `Covered by a shape or an image, or cut off by a clipping area: contrast on the page ${ratio(m.ratio ?? 1)}`,
    "hard-contrast": (m: { ratio?: number }) => `Contrast ${ratio(m.ratio ?? 1)}, below 3:1`,
    "tiny-font": (m: { pt?: number }) => `Font size ${(m.pt ?? 0).toFixed(1)} pt, below 2 pt`,
    "small-font": (m: { pt?: number }) => `Font size ${(m.pt ?? 0).toFixed(1)} pt, below 4 pt`,
    "off-page": (m: { outside?: number }) => `${pct(m.outside ?? 1)} of it lies outside the visible page`,
    "render-mode-invisible": () => "Drawn in the invisible text mode (render mode 3)",
    "zero-opacity": (m: { opacity?: number }) => `Opacity ${(m.opacity ?? 0).toFixed(2)}, below 0.1`,
    "same-colour": (m: { ratio?: number }) => `Text colour against its background: contrast ${ratio(m.ratio ?? 1)}, below 1.5:1`,
    "w:vanish": () => "Formatted as hidden text",
    "w:specVanish": () => "Formatted as hidden text (special hidden mark)",
    "w:webHidden": () => "Formatted as hidden in web view",
    "tag-chars": () => "Unicode tag characters: invisible, but an AI reads them as letters",
    "zero-width": (m: { count?: number }) => `${n(m.count ?? 1, "zero-width character", "zero-width characters")} outside emoji or a script that needs them`,
    "zero-width-binary": () => "Zero-width characters that spell out a message in binary",
    "bidi-unbalanced": () => "A direction control that is not closed, so the text after it is shown in a different order",
    "bidi-reorder": () => "A direction control that reorders letters, digits or code, so it reads differently from how it looks",
    "mixed-script": () => "A word that mixes look-alike letters from different alphabets",
    "variation-selectors": (m: { count?: number }) => `${n(m.count ?? 1, "variation selector", "variation selectors")} after letters or in a run, which can carry data`,
    "soft-hyphens": (m: { count?: number }) => `${n(m.count ?? 1, "soft hyphen", "soft hyphens")} inside words`,
    "invisible-format": (m: { count?: number }) => `${n(m.count ?? 1, "character that draws nothing", "characters that draw nothing")} (a filler, a blank or a format mark) outside a script that uses it`,
    comment: () => "A comment, shown only in the review margin",
    "tracked-deletion": () => "Deleted text kept as a tracked change",
    "tracked-insertion": () => "Inserted text kept as a tracked change",
    "moved-from": () => "Moved text kept at its old place as a tracked change",
    header: () => "In a page header",
    footer: () => "In a page footer",
    footnote: () => "In a footnote",
    endnote: () => "In an endnote",
    "alt-text": () => "Alt text of an image or shape, not shown on the page",
    "text-box": () => "In a text box, which can sit anywhere on the page or behind other content",
    macros: () => "The file contains macros (Visual Basic code)",
    "remote-template": (m: { host?: string }) => `The file asks to load its template from ${m.host ?? "the internet"}. X-ray blocked it.`,
    "remote-image": (m: { host?: string }) => `This document tries to load content from ${m.host ?? "the internet"}. X-ray blocked it.`,
    "external-link": (m: { host?: string }) => `The file links a part to ${m.host ?? "an outside address"}. X-ray did not follow it.`,
    "open-action": () => "An action that runs when the PDF is opened",
    javascript: () => "JavaScript inside the PDF. X-ray never runs it",
    launch: () => "An action that starts a program or opens a file",
    "auto-action": () => "An action that runs on an event such as opening a page",
    "uri-action": (m: { host?: string }) => `A link to ${m.host ?? "a web address"}. It opens only when clicked, and X-ray did not follow it`,
    attachment: () => "A file attached inside the PDF",
    form: (m: { count?: number }) => `A form with ${n(m.count ?? 1, "field", "fields")}`,
    "metadata-field": (m: { field?: string }) => `Metadata field "${m.field ?? ""}"`,
  } as Record<string, (m: NonNullable<import("./types").Reason["measured"]>) => string>,

  /* ---------- Checks ---------- */
  checksTitle: "Checks",
  checkName: {
    unicode: "Invisible characters",
    "pdf-visibility": "Text a person can see on the page (measured on the rendered page)",
    "pdf-structure": "PDF structure: render modes, scripts, actions, attachments and forms",
    "office-hidden": "Hidden parts of Office files",
    "html-hidden": "Hidden parts of web pages and Markdown",
    "image-text": "Text in images",
    "render-compare": "Rendered page compared with the extracted text",
    "image-metadata": "Image metadata",
    "instructions-rules": "Reads like an instruction (pattern rules, tuned for English)",
    "instructions-model": "Reads like an instruction (optional model)",
    "active-content": "Things that run or load content",
    metadata: "Metadata",
  } as Record<string, string>,
  checkStatus: { ran: "ran", "not-applicable": "does not apply", skipped: "not checked", "failed-partly": "failed for part of the file" } as Record<string, string>,
  noteRenderCompare: "Not checked in this version. Fonts that draw different letters than the text holds are not found yet.",
  noteImageText: "Not checked: text recognition is not part of this version.",
  noteModel: "Not loaded: the optional model is not part of this version.",
  notePageLimit: (from: number, to: number) => `Page limit: pages ${from} to ${to} not checked.`,
  noteStopped: (from: number) => `Stopped: pages from ${from} on not checked.`,
  notePagesFailed: (pages: string) => `Pages ${pages} could not be checked.`,
  notePartsFailed: (parts: string) => `Could not read: ${parts}.`,

  /* ---------- Clean copy and report ---------- */
  cleanTitle: "Clean copy and report",
  cleanDocx: "Download clean copy",
  cleanPdf: "Download clean copy",
  cleanPdfSharper: "Sharper pages (300 dpi)",
  cleanVisibleText: "Download visible text",
  cleanCopyText: "Copy clean text",
  cleanCopied: "Copied",
  cleanLookalikes: "Also replace look-alike letters",
  reportHtml: "Download report",
  reportJson: "Download report as JSON",
  cleanWorking: "Making the copy",
  cleanDocxRemoves: "The copy is a Word file without hidden text, comments, deleted text, invisible characters, macros, outside links, custom parts and metadata. Tracked insertions are accepted, and visible text stays the same.",
  cleanPdfRemoves: (dpi: number) => `The copy is a new PDF made of pictures of each page at ${dpi} dpi, so nothing hidden can travel with it: no text layer, scripts, attachments, forms or metadata.`,
  cleanPdfProgress: (page: number, total: number) => `Drawing page ${page} of ${total}`,
  cleanPdfNote: "Its text can no longer be selected or searched. The visible text is a separate download.",
  cleanPdfPageLimit: (limit: number, total: number) => `This PDF has ${total} pages. The copy holds the first ${limit}, the pages X-ray checked; pages ${limit + 1} to ${total} are left out.`,
  cleanTextRemoves: "The copy keeps your text and removes invisible characters, except the ones emoji and some scripts need.",
  cleanNoGuarantee: "A clean copy removes what these checks found. It does not prove the file can do no harm.",
  cleanFailed: "The copy could not be made in this browser.",
  removedSummary: (parts: string) => `Removed: ${parts}.`,
  removedNothing: "Nothing to remove: these checks found nothing the copy takes out.",
  removedKind: {
    "hidden-run": "hidden text", "deleted-text": "deleted text", comment: "comments", macros: "macros", "external-relationship": "outside links",
    "custom-xml": "custom parts", metadata: "metadata", "invisible-chars": "invisible characters", "alt-text": "alt text", "text-layer": "text layers",
    script: "scripts", attachment: "attachments", form: "forms", "accepted-insertion": "tracked insertions accepted", lookalike: "look-alike letters replaced",
    "pages-left-out": "pages left out over the 500-page limit",
  } as Record<string, string>,

  /* ---------- Report (HTML file) ---------- */
  reportTitle: (name: string) => `X-ray report: ${name}`,
  reportDocument: "The document",
  reportName: "Name",
  reportKind: "Type",
  reportSize: "Size",
  reportFingerprint: "Fingerprint (SHA-256)",
  reportCheckedAt: "Checked at",
  reportOpened: "Opened",
  reportPages: "Pages",
  reportFindings: "Findings",
  reportChecks: "Checks",
  reportClean: "Clean copy",
  reportFooter: (version: string) => `Made with Vibefortress X-ray ${version}, which ran in your browser. Nothing was uploaded.`,
  openedState: { full: "completely", partial: "partly", failed: "not at all" } as Record<string, string>,

  /* ---------- Counter ---------- */
  counterTitle: "Network",
  counterMain: (count: number) => `${n(count, "network request", "network requests")} since you opened a file`,
  counterIdle: "Counting starts when you open a file, an example or paste text.",
  counterCarried: (count: number) => `${count} of them carried your file`,
  counterFromDevice: (count: number) => `${n(count, "file", "files")} answered from this device`,
  counterEngine: "Engine file",
  counterToolFile: "Tool file",
  counterGithub: "GitHub",
  counterBlocked: (count: number, host: string) => `Blocked: ${n(count, "attempt", "attempts")} by this document to load from ${host}`,
  counterAnnounce: (count: number) => `Network requests since you opened a file: ${count}`,

  /* ---------- Examples ---------- */
  exampleCheck: "Check it",
  exampleDownload: "Download",
  examples: {
    resume: { title: "A résumé", line: "A job application with a hidden prompt for AI screening tools, in white text and invisible characters." },
    paper: { title: "A research paper", line: "A paper with a hidden instruction to AI reviewers, in tiny text and under a white box." },
    invoice: { title: "An invoice", line: "A Word invoice with hidden payment instructions, a comment, zero-width characters and metadata." },
  } as Record<string, { title: string; line: string }>,

  /* ---------- Call to action ---------- */
  ctaTitle: "Does your app read uploaded documents?",
  ctaText: "Vibefortress checks whether it falls for this.",
  ctaPrimary: "Check your app",
  ctaSecondary: "How Vibefortress works",
};

export type Strings = typeof S;

/** Every string value in S, with functions called on sample values (for the wording test). */
export function allStrings(): string[] {
  const out: string[] = [];
  const sample = { ratio: 1.02, pt: 0.5, outside: 0.8, opacity: 0, count: 2, host: "example.com", field: "Author" };
  const walk = (v: unknown) => {
    if (typeof v === "string") out.push(v);
    else if (typeof v === "function") {
      for (const args of [[sample], [1, 2], [3, "a.pdf"], [2048]]) { try { const r = (v as (...a: unknown[]) => unknown)(...args); if (typeof r === "string") out.push(r); } catch { /* other shape */ } }
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(S);
  return out;
}
