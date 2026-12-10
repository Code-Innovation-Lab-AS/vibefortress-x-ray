/* Messages between the page and the analysis worker (contracts/worker-protocol.md). Every message carries `job`, so a
   stopped check's late answers are dropped. Buffers are transferred, never copied. */
import type { Analysis } from "../core/types";
import type { PdfPageData, PdfStructure } from "../formats/pdf";
import type { RawEntry } from "./net-relay";

export type ToWorker =
  | { type: "text"; job: number; name: string; text: string; bytes: number; sha256: string }
  | { type: "docx"; job: number; name: string; bytes: ArrayBuffer; sha256: string }
  | { type: "office"; job: number; name: string; bytes: ArrayBuffer; sha256: string; kind: "pptx" | "xlsx" }
  | { type: "image"; job: number; name: string; bytes: ArrayBuffer; sha256: string; ocr: "skipped" | "pending" }
  | { type: "pdf-page"; job: number; data: PdfPageData; boxes: { itemId: string; rect: [number, number, number, number] }[]; image?: { data: Uint8ClampedArray; width: number; height: number } }
  | { type: "pdf-done"; job: number; name: string; bytes: number; sha256: string; pages: number; checked: number; structure: PdfStructure; stoppedAt?: number; failedPages: number[] }
  | { type: "clean-docx"; job: number; name: string; bytes: ArrayBuffer }
  | { type: "clean-office"; job: number; name: string; bytes: ArrayBuffer; kind: "pptx" | "xlsx" }
  | { type: "markup"; job: number; name: string; text: string; bytes: number; sha256: string; kind: "html" | "markdown" }
  | { type: "clean-text"; job: number; text: string; replaceLookalikes: boolean; cuts?: { start: number; end: number; kind: string }[] }
  | { type: "stop"; job: number };

export type FromWorker =
  | { type: "result"; job: number; analysis: Analysis }
  | { type: "page-done"; job: number; page: number }
  | { type: "cleaned"; job: number; bytes?: ArrayBuffer; fileName?: string; text?: string; removed: { kind: string; count: number }[] }
  | { type: "failed"; job: number; message: string }
  | { type: "net"; source: string; entries: RawEntry[] };

/** The optional instruction model's worker (release phase 2, US7, contracts/worker-protocol.md "model.worker"). */
export type ModelIn =
  | { type: "load"; base: string; files: { path: string; bytes: number }[] }
  | { type: "score"; job: number; passages: { findingId: string; text: string }[] };
export type ModelOut =
  | { type: "progress"; loaded: number; total: number }
  | { type: "ready"; threshold: number }
  | { type: "scores"; job: number; results: { findingId: string; score: number }[] }
  | { type: "failed"; job?: number; message: string }
  | { type: "net"; source: string; entries: RawEntry[] };
