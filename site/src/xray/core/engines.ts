/* The optional engines (release phase 2, data-model "Engine"): names, licences and what a visitor downloads, read from
   site/xray-engines.lock.json at build time (only these sections reach the bundle). The page shows them before the
   click; the files come only from our own engine folder (contracts/page-and-headers.md). */
import { model, ocr } from "../../../xray-engines.lock.json";
import { MODEL_IN_DEFAULT_BUILD } from "../checks/instructions-model";

export interface EngineInfo { id: "ocr" | "model"; name: string; licence: string; version: string; base: string; bytes: number }

const size = (files: { path: string; bytes: number }[], paths: string[]) => paths.reduce((n, p) => n + (files.find((f) => f.path === p)?.bytes ?? 0), 0);

/** Text recognition: one core build (the SIMD one is the larger, so the figure is never too low) and the English model. */
export const OCR_ENGINE: EngineInfo = {
  id: "ocr", name: "Tesseract", licence: ocr.licence, version: ocr.version, base: `/tools/x-ray/engines/ocr/${ocr.version}/`,
  bytes: size(ocr.files, ["tesseract-core-simd-lstm.js", "tesseract-core-simd-lstm.wasm", "eng.traineddata.gz"]),
};

/** The experimental instruction model (083): offered in a build with XRAY_MODEL=on, or in the default build when it passed
    gate v3 (D-772, `MODEL_IN_DEFAULT_BUILD`); either way only after the visitor's click. */
export const MODEL_OFFERED = (import.meta.env.XRAY_MODEL as string | undefined) === "on" || (MODEL_IN_DEFAULT_BUILD && (import.meta.env.XRAY_MODEL as string | undefined) !== "off");

/** The instruction model (US7, D-749): what the worker fetches (the runtime's WebAssembly file, the model and its
    tokenizer) plus the runtime's glue module, which the runtime imports itself. */
export const MODEL_FILES = ["ort-wasm-simd-threaded.wasm", "model.onnx", "tokenizer.json", "tokenizer_config.json", "window.json"]
  .map((path) => ({ path, bytes: model.files.find((f) => f.path === path)?.bytes ?? 0 }));
export const MODEL_ENGINE: EngineInfo = {
  id: "model", name: (model as { name?: string }).name ?? "instruction model", licence: model.licence, version: model.version, base: `/tools/x-ray/engines/model/${model.version}/`,
  bytes: size(model.files, [...MODEL_FILES.map((f) => f.path), "ort-wasm-simd-threaded.mjs"]),
};
