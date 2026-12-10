/* The data model of Vibefortress X-ray (specs/079-xray-document-checker/data-model.md).
   Everything here lives in the visitor's browser for the life of the page; nothing is sent anywhere. */

export type DocKind = "pdf" | "docx" | "pptx" | "xlsx" | "text" | "html" | "markdown" | "image";

export type FindingKind =
  | "invisible-chars" | "visually-hidden" | "hard-to-see" | "office-hidden" | "easy-to-miss" | "html-hidden"
  | "image-text" | "render-mismatch" | "active-content" | "external-load" | "metadata";

export type CheckId =
  | "unicode" | "pdf-visibility" | "pdf-structure" | "office-hidden" | "html-hidden" | "image-text" | "render-compare"
  | "image-metadata" | "instructions-rules" | "instructions-model" | "active-content" | "metadata";

export type Opened = "full" | "partial" | "failed";

/** A page, a story part of an Office file, a slide, a sheet, or the one part of pasted text. */
export interface Part {
  id: string;
  /** "Page 3", "Header of section 1", "Comments". */
  label: string;
  /** False for parts a person does not see in the normal view (comments, notes, metadata). */
  visibleToPerson: boolean;
  /** What an AI reads from this part, in reading order. */
  text: string;
}

export interface Document {
  name: string;
  kind: DocKind;
  bytes: number;
  sha256: string;
  parts: Part[];
  opened: Opened;
  locked: false | "pdf" | "office";
  pages?: number;
}

/** A stretch of a part's text that one or more findings point to (the AI view highlights it). */
export interface Span {
  partId: string;
  start: number;
  end: number;
  findingIds: string[];
}

export type Rect = [number, number, number, number];

export interface Place {
  partId: string;
  page?: number;
  /** PDF user space: [x0, y0, x1, y1], origin bottom left. */
  rect?: Rect;
  /** Office part path, for example "word/document.xml". */
  path?: string;
  line?: number;
}

export interface Reason {
  code: string;
  measured?: { ratio?: number; pt?: number; outside?: number; opacity?: number; count?: number; host?: string; field?: string };
}

export interface Instruction {
  rules: string[];
  likely: boolean;
  /** The experimental model's advisory score (D-773); `flagged` is the score at or above its threshold. Never part of `likely`. */
  model?: { score: number; name: string; flagged?: boolean } | null;
}

export interface Finding {
  id: string;
  kind: FindingKind;
  check: CheckId;
  place: Place;
  reason: Reason;
  /** The hidden text as an AI reads it; invisible characters are escaped (U+E0049). */
  text: string;
  decoded?: string | null;
  words: number;
  countsInHeadline: boolean;
  instruction: Instruction;
}

export type CheckStatus = "ran" | "not-applicable" | "skipped" | "failed-partly";
export interface CheckRun {
  check: CheckId;
  status: CheckStatus;
  note?: string;
}

export interface Verdict {
  headline: string;
  lines: string[];
  hiddenWords: number;
  hardToSeeWords: number;
  alsoReadWords: number;
  decodedMessages: number;
  activeContent: number;
  metadataFields: number;
  instructionCount: number;
  nothingFound: boolean;
}

export type CleanMethod = "strip" | "rebuild-images" | "text-only" | "re-encode";
export interface CleanCopy {
  method: CleanMethod;
  fileName: string;
  mime: string;
  bytes: number;
  removed: { kind: string; count: number }[];
  dpi?: number;
}

export interface Report {
  version: 1;
  tool: { name: string; version: string; source?: string };
  checkedAt: string;
  document: { name: string; kind: DocKind; bytes: number; sha256: string; opened: Opened; pages?: number };
  verdict: Omit<Verdict, "lines" | "nothingFound" | "instructionCount">;
  findings: Finding[];
  checks: CheckRun[];
  cleanCopy?: { method: CleanMethod; dpi?: number; removed: { kind: string; count: number }[] };
}

export interface Engine {
  id: "ocr" | "model";
  name: string;
  licence: string;
  files: { path: string; bytes: number; sha256: string }[];
  totalBytes: number;
  state: "not-loaded" | "asked" | "loading" | "ready" | "failed";
  fromCache: boolean;
}

export type NetPurpose = "engine" | "github" | "tool-file" | "blocked";
export interface NetworkEvent {
  at: number;
  /** Origin and path only. */
  url: string;
  initiator: "page" | `worker:${string}` | "document" | "service-worker";
  bytes: number;
  fromCache: boolean;
  purpose: NetPurpose;
}

/** Everything one check of one document produced. */
export interface Analysis {
  document: Document;
  findings: Finding[];
  spans: Span[];
  checks: CheckRun[];
  /** PDF only: text items a person can see, for the "visible text" download. */
  visibleText?: string;
  /** PowerPoint and Excel: what the human view draws (release phase 2, US6). */
  office?: OfficeView;
  /** HTML and Markdown (release phase 3, US8): the copy the page draws and measures. Element n of `html` carries
      data-xr-n="n" and `locs[n]` is its range in the source (null for Markdown, whose places are found by search). */
  markup?: { kind: "html" | "markdown"; html: string; locs: ([number, number] | null)[] | null };
}

/** The approximate human view of a presentation or a workbook: only what a person sees in the normal view. */
export type OfficeView =
  | { kind: "slides"; width: number; height: number; slides: { n: number; partId: string; shapes: { rect: Rect; lines: string[]; marked: boolean }[] }[] }
  | { kind: "sheets"; sheets: { name: string; partId: string; rows: { r: number; cells: { c: number; text: string }[] }[]; cols: number; more: boolean }[] };
