/* Text recognition (US5, T052, D-745): tesseract.js's own worker script, with X-ray's network relay in front of it and
   our own way of loading the core. Built as a classic worker (tesseract.js starts it with `new Worker(workerPath)` and
   the core is loaded with importScripts). It loads only from our engine folder: the core build (SIMD or not) and the
   English model, whose addresses the page passes in. Nothing is cached in IndexedDB (cacheMethod "none"); the offline
   copy caches the engine files once fetched. The model comes gzipped and is unpacked by the browser while it downloads
   (DecompressionStream), so tesseract.js's own gunzip (zlibjs, which needs Node's Buffer) is never used. When a step
   fails, the worker reports it and closes itself: tesseract.js does not end a worker whose model failed to load. */
import worker from "tesseract.js/src/worker-script/index.js";
import { OCR_NET_CHANNEL, startRelay } from "./net-relay-core";

const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(OCR_NET_CHANNEL) : null;
startRelay("ocr", (m) => channel?.postMessage(m));

/** A 16-byte module that uses a SIMD instruction: valid only where WebAssembly SIMD works (as in wasm-feature-detect). */
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
type Scope = { importScripts(u: string): void; TesseractCore?: (o: object) => Promise<unknown> };
const g = self as unknown as Scope;

/** `corePath` is our engine folder. The core's own glue would look for its .wasm next to this worker, so the folder is
    passed to it as `locateFile`. */
async function getCore(_lstmOnly: boolean, corePath: string, res: { progress: (p: object) => void }) {
  if (!g.TesseractCore) {
    res.progress({ status: "loading tesseract core", progress: 0 });
    const base = corePath.replace(/\/?$/, "/");
    const build = WebAssembly.validate(SIMD) ? "tesseract-core-simd-lstm" : "tesseract-core-lstm";
    g.importScripts(`${base}${build}.js`);
    const Core = g.TesseractCore as ((o: object) => Promise<unknown>) | undefined;
    if (!Core) throw new Error("Failed to load TesseractCore");
    g.TesseractCore = (o: object) => Core({ ...o, locateFile: (p: string) => base + p });
    res.progress({ status: "loading tesseract core", progress: 1 });
  }
  return g.TesseractCore;
}

// tesseract.js fetches "<langPath>/eng.traineddata.gz" with the worker's own fetch: unpack it on the way in, unless the
// server sent it with "Content-Encoding: gzip" (as the dev server does), when the browser has unpacked it already.
const fetchRaw = self.fetch.bind(self);
self.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const res = await fetchRaw(input, init);
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!res.ok || !res.body || !/\.traineddata\.gz$/.test(new URL(url, self.location.href).pathname)) return res;
  if (/gzip/i.test(res.headers.get("content-encoding") ?? "")) return res;
  return new Response(res.body.pipeThrough(new DecompressionStream("gzip")), { status: res.status, statusText: res.statusText });
};

const none = async () => undefined;
const post = (o: unknown) => {
  (self as unknown as Worker).postMessage(o);
  if ((o as { status?: string })?.status === "reject") setTimeout(() => self.close(), 0);
};
self.addEventListener("message", ({ data }: MessageEvent) => worker.dispatchHandlers(data, post));
const gunzip = () => { throw new Error("the model is unpacked while it downloads"); };
worker.setAdapter({ getCore, gunzip, fetch: () => {}, readCache: none, writeCache: none, deleteCache: none, checkCache: async () => false });
