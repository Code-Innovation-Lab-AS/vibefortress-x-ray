/* The optional instruction model (release phase 2, US7, T063, contracts/worker-protocol.md "model.worker", D-749).
   ONNX Runtime Web's WebAssembly build with one thread and no proxy worker, so it starts no other worker and needs no
   cross-origin isolation. Everything it loads comes from our engine folder, whose address the page passes in: the
   runtime's WebAssembly file and its glue module, the model and its tokenizer. The worker fetches the large files
   itself, to report progress, and hands them to the runtime (`wasmBinary`, model bytes). It gets passage text from the
   page and answers with a score per passage; nothing leaves the device. */
import "./net-relay";
import { Tokenizer } from "@huggingface/tokenizers";
import * as ort from "onnxruntime-web/wasm";
import { injectionProbability, type ModelSettings, scorePassage } from "../checks/instructions-model";
import type { ModelIn, ModelOut } from "./protocol";

const post = (m: ModelOut) => (self as unknown as Worker).postMessage(m);
let session: ort.InferenceSession | null = null;
let tokenizer: Tokenizer | null = null;
let settings: ModelSettings | null = null;

/** Fetch one engine file, reporting bytes as they arrive. */
async function fetchBytes(url: string, onBytes: (n: number) => void): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`);
  const chunks: Uint8Array[] = [];
  let n = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    n += value.length;
    onBytes(value.length);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

async function load(base: string, files: { path: string; bytes: number }[]) {
  const total = files.reduce((n, f) => n + f.bytes, 0);
  let got = 0;
  const step = (n: number) => { got += n; post({ type: "progress", loaded: Math.min(got, total), total }); };
  const get = (p: string) => fetchBytes(base + p, step);
  const [wasm, model, tok, conf, win] = await Promise.all([get("ort-wasm-simd-threaded.wasm"), get("model.onnx"), get("tokenizer.json"), get("tokenizer_config.json"), get("window.json")]);
  const text = new TextDecoder();
  settings = JSON.parse(text.decode(win)) as ModelSettings;
  tokenizer = new Tokenizer(JSON.parse(text.decode(tok)), JSON.parse(text.decode(conf)));
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = base;
  ort.env.wasm.wasmBinary = wasm.buffer as ArrayBuffer;
  session = await ort.InferenceSession.create(model, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
}

/** 083 (contracts/page-model.md): the passage in windows of the shipped length, each `[CLS] w [SEP]`, pooled as shipped. */
async function score(text: string): Promise<number> {
  const enc = tokenizer!.encode(text, { add_special_tokens: false });
  return scorePassage(enc.ids, settings!, async (ids, mask) => {
    const out = await session!.run({
      input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]),
      attention_mask: new ort.Tensor("int64", BigInt64Array.from(mask, BigInt), [1, mask.length]),
    });
    return injectionProbability(out[session!.outputNames[0]].data as Float32Array);
  });
}

self.addEventListener("message", async ({ data }: MessageEvent<ModelIn>) => {
  try {
    if (data.type === "load") {
      await load(data.base, data.files);
      post({ type: "ready", threshold: settings!.threshold });
    } else if (data.type === "score") {
      const results: { findingId: string; score: number }[] = [];
      for (const p of data.passages) results.push({ findingId: p.findingId, score: await score(p.text) });
      post({ type: "scores", job: data.job, results });
    }
  } catch (e) {
    post({ type: "failed", ...(data.type === "score" ? { job: data.job } : {}), message: e instanceof Error ? e.message : String(e) });
  }
});
