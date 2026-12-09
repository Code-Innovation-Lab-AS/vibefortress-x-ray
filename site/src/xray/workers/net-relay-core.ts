/* The network relay of every X-ray worker (research R4): a worker's requests are not in the page's resource timeline,
   so each worker watches its own and hands them to `post`. Most workers post to the page that started them
   (`net-relay.ts`); tesseract.js's worker belongs to tesseract.js's own message handler, so the text recognition worker
   posts on a BroadcastChannel the page listens to (`ocr.worker.ts`, D-745). */
/** `delivery` is the timing entry's deliveryType where the browser has it: "cache-storage" means the offline copy
    answered (Chromium reports some of those with no service-worker timing). */
export interface RawEntry { url: string; at: number; bytes: number; workerStart: number; delivery?: string }
export interface NetMessage { type: "net"; source: string; entries: RawEntry[] }

export function startRelay(name: string, post: (m: NetMessage) => void) {
  try {
    new PerformanceObserver((list) => {
      const entries: RawEntry[] = list.getEntries().map((e) => {
        const r = e as PerformanceResourceTiming;
        return { url: r.name, at: performance.timeOrigin + r.startTime, bytes: r.transferSize ?? 0, workerStart: r.workerStart ?? 0, delivery: (r as { deliveryType?: string }).deliveryType };
      });
      if (entries.length) post({ type: "net", source: name, entries });
    }).observe({ type: "resource", buffered: true });
  } catch { /* no PerformanceObserver in this worker: nothing to relay */ }
}

/** The channel the text recognition worker reports on. */
export const OCR_NET_CHANNEL = "xray-ocr-net";
