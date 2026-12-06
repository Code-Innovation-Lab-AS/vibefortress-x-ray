/* Every worker of X-ray reports its own network requests to the page (research R4): a worker's requests are not in the
   page's resource timeline, so without this the counter could not see them. Imported first by each worker. */
export interface RawEntry { url: string; at: number; bytes: number; workerStart: number }

const name = (self as unknown as { name?: string }).name || "worker";
try {
  new PerformanceObserver((list) => {
    const entries: RawEntry[] = list.getEntries().map((e) => {
      const r = e as PerformanceResourceTiming;
      return { url: r.name, at: performance.timeOrigin + r.startTime, bytes: r.transferSize ?? 0, workerStart: r.workerStart ?? 0 };
    });
    if (entries.length) (self as unknown as Worker).postMessage({ type: "net", source: name, entries });
  }).observe({ type: "resource", buffered: true });
} catch { /* no PerformanceObserver in this worker: nothing to relay */ }
