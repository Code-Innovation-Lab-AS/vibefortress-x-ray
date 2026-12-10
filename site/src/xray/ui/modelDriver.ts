/* The page's side of the optional instruction model (US7, T063, D-749): starts `workers/model.worker.ts` only after the
   visitor's click, reports load progress, and scores passages one file at a time. The worker's requests reach the
   counter through its own relay (`net` messages). */
import { MODEL_ENGINE, MODEL_FILES } from "../core/engines";
import type { RawEntry } from "../workers/net-relay-core";
import type { ModelIn, ModelOut } from "../workers/protocol";

export class ModelEngine {
  private job = 0;
  private waiting = new Map<number, { ok: (r: { findingId: string; score: number }[]) => void; no: (e: Error) => void }>();
  private constructor(private w: Worker, readonly threshold: number) {
    w.addEventListener("message", ({ data }: MessageEvent<ModelOut>) => {
      if (data.type === "scores") { this.waiting.get(data.job)?.ok(data.results); this.waiting.delete(data.job); }
      if (data.type === "failed" && data.job !== undefined) { this.waiting.get(data.job)?.no(new Error(data.message)); this.waiting.delete(data.job); }
    });
  }

  static load(onProgress: (pct: number) => void, onNet: (source: string, entries: RawEntry[]) => void): Promise<ModelEngine> {
    const w = new Worker(new URL("../workers/model.worker.ts", import.meta.url), { type: "module", name: "model" });
    return new Promise((ok, no) => {
      w.addEventListener("message", ({ data }: MessageEvent<ModelOut>) => {
        if (data.type === "net") onNet(data.source, data.entries);
        else if (data.type === "progress") onProgress(Math.min(99, Math.round((data.loaded / Math.max(1, data.total)) * 100)));
        else if (data.type === "ready") { onProgress(100); ok(new ModelEngine(w, data.threshold)); }
        else if (data.type === "failed" && data.job === undefined) { w.terminate(); no(new Error(data.message)); }
      });
      w.addEventListener("error", (e) => { w.terminate(); no(new Error(e.message || "the model worker failed")); });
      w.postMessage({ type: "load", base: new URL(MODEL_ENGINE.base, location.origin).href, files: MODEL_FILES } satisfies ModelIn);
    });
  }

  score(passages: { findingId: string; text: string }[]): Promise<{ findingId: string; score: number }[]> {
    if (!passages.length) return Promise.resolve([]);
    const job = ++this.job;
    return new Promise((ok, no) => {
      this.waiting.set(job, { ok, no });
      this.w.postMessage({ type: "score", job, passages } satisfies ModelIn);
    });
  }

  terminate() { this.w.terminate(); }
}
