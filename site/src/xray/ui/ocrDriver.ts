/* The page's side of text recognition (US5, T052, D-745). tesseract.js runs its worker (`workers/ocr.worker.ts`, built
   as a classic worker), which loads the core and the English model from our engine folder only. The driver turns the
   contract's messages (contracts/worker-protocol.md, "ocr.worker") into calls: load with progress, then recognise one
   picture at a time. Pictures are contrast-boosted on the page first (`boostContrast`), and each recognised word's
   contrast in the original picture is measured, so faint text can be told from ordinary text. */
import { inkContrast } from "../checks/contrast";
import type { OcrWord } from "../checks/render-compare";
import { OCR_ENGINE } from "../core/engines";
import { boostContrast } from "../formats/image";
import { OCR_NET_CHANNEL, type NetMessage } from "../workers/net-relay-core";
import workerUrl from "../workers/ocr.worker.ts?worker&url";

interface TessWorker {
  recognize(image: Blob, options?: object, output?: object): Promise<{ data: { blocks: { paragraphs: { lines: { words: { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }[] }[] }[] }[] | null } }>;
  setParameters(p: object): Promise<unknown>;
  terminate(): Promise<unknown>;
}

export interface Recognised { words: OcrWord[]; contrast: number[] }

/** The worker's address. A build makes it a classic script, as tesseract.js needs (it starts it with `new Worker(path)`).
    The dev server serves it as an ES module instead, which a classic worker cannot parse, so in dev a small classic
    stand-in imports the module and holds the messages that arrive before it has loaded. */
function workerPath(): string {
  const url = new URL(workerUrl, location.origin).href;
  if (!(import.meta.env.DEV as boolean | undefined)) return url;
  const stub = `const held = [], hold = (e) => held.push(e.data);
self.addEventListener("message", hold);
import(${JSON.stringify(url)}).then(() => {
  self.removeEventListener("message", hold);
  for (const data of held) self.dispatchEvent(new MessageEvent("message", { data }));
});`;
  return URL.createObjectURL(new Blob([stub], { type: "text/javascript" }));
}

export class OcrEngine {
  private constructor(private w: TessWorker, private channel: BroadcastChannel | null) {}

  /** Load the engine: the worker, the core build and the English model. `onNet` gets the worker's requests for the counter. */
  static async load(onProgress: (pct: number) => void, onNet: (m: NetMessage) => void): Promise<OcrEngine> {
    const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(OCR_NET_CHANNEL) : null;
    if (channel) channel.onmessage = (e: MessageEvent<NetMessage>) => { if (e.data?.type === "net") onNet(e.data); };
    const { createWorker, OEM } = await import("tesseract.js");
    const abs = (p: string) => new URL(p, location.origin).href;
    let core = 0, lang = 0, loaded = false;
    // The logger keeps reporting during recognition ("recognizing text"); only loading moves the bar.
    const report = () => loaded || onProgress(Math.min(99, Math.round(core * 45 + lang * 50)));
    // tesseract.js rejects only a failed first step; a failed model load reaches only errorHandler, so that ends it too.
    let fail: (e: unknown) => void = () => {};
    const failed = new Promise<never>((_, no) => { fail = no; });
    try {
      const w = await Promise.race([failed, createWorker("eng", OEM.LSTM_ONLY, {
        workerPath: workerPath(), corePath: abs(OCR_ENGINE.base), langPath: abs(OCR_ENGINE.base.replace(/\/$/, "")),
        workerBlobURL: false, cacheMethod: "none", gzip: true,
        logger: (m: { status: string; progress: number }) => {
          if (m.status.includes("core")) core = m.progress;
          else if (m.status.includes("traineddata")) lang = m.progress;
          else if (m.status.includes("api")) { core = 1; lang = 1; }
          report();
        },
        errorHandler: (e: unknown) => fail(e),
      })]) as unknown as TessWorker;
      loaded = true;
      onProgress(100);
      return new OcrEngine(w, channel);
    } catch (e) { channel?.close(); throw e; }
  }

  /** Recognise the text of one picture (RGBA pixels). Rectangles are in the picture's pixels. */
  async recognise(data: Uint8ClampedArray, width: number, height: number): Promise<Recognised> {
    const boosted = boostContrast(data, width, height);
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d")!.putImageData(new ImageData(boosted as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
    const blob = await canvas.convertToBlob({ type: "image/png" });
    const r = await this.w.recognize(blob, {}, { blocks: true, text: false });
    const words: OcrWord[] = [];
    let line = 0;
    for (const b of r.data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
      line++;
      for (const w of l.words) if (w.text.trim()) words.push({ text: w.text.trim(), confidence: w.confidence, line, rect: [w.bbox.x0, w.bbox.y0, w.bbox.x1, w.bbox.y1] });
    }
    const contrast = words.map((w) => inkContrast(data, width, height, w.rect).ratio);
    return { words, contrast };
  }

  async terminate() { this.channel?.close(); await this.w.terminate().catch(() => {}); }
}
