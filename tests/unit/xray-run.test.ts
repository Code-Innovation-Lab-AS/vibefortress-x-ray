/* 079 T080: a new check while one is running (an example clicked mid-check). The older check's worker job is stopped,
   so its promise settles instead of hanging, and its late finish is ignored, so it never replaces the newer result. */
import { afterAll, describe, expect, it } from "vitest";
import { RunGate } from "../../site/src/xray/ui/runGate";

class FakeWorker {
  static last: FakeWorker;
  posted: unknown[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  constructor() { FakeWorker.last = this; }
  postMessage(m: unknown) { this.posted.push(m); }
  emit(m: unknown) { this.onmessage?.({ data: m }); }
}
const realWorker = (globalThis as { Worker?: unknown }).Worker;
(globalThis as { Worker?: unknown }).Worker = FakeWorker;
afterAll(() => { (globalThis as { Worker?: unknown }).Worker = realWorker; });

describe("X-ray runs", () => {
  it("a newer run stops the older run's job and makes its finish stale", () => {
    const stopped: number[] = [];
    const gate = new RunGate((job) => stopped.push(job));
    const a = gate.start();
    gate.track(a, 7);
    expect(gate.current(a)).toBe(true);
    const b = gate.start();
    expect(stopped).toEqual([7]);
    expect(gate.current(a)).toBe(false);
    expect(gate.current(b)).toBe(true);
    // A job the stale run registers late is stopped at once; the current run's job is kept until it is done.
    gate.track(a, 8);
    expect(stopped).toEqual([7, 8]);
    gate.track(b, 9);
    gate.done(b);
    gate.start();
    expect(stopped).toEqual([7, 8]);
  });

  it("with the analysis client, the older PDF job settles and its late answers are dropped", async () => {
    const { AnalyseClient } = await import("../../site/src/xray/workers/client");
    const client = new AnalyseClient();
    const worker = FakeWorker.last;
    const gate = new RunGate((job) => client.stop(job));
    const first = gate.start();
    const job = client.newJob();
    const done = client.expect(job);
    gate.track(first, job);
    const second = gate.start();   // the example clicked mid-check
    await expect(done).rejects.toThrow("stopped");
    expect(worker.posted).toContainEqual({ type: "stop", job });
    expect(() => worker.emit({ type: "result", job, analysis: {} })).not.toThrow();
    expect(gate.current(second)).toBe(true);
  });
});
