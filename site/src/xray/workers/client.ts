/* The page's side of the analysis worker: one worker for the page's life, started when the tool mounts (D-722), with
   promises per job. Network reports from workers go to the counter. */
import type { Analysis } from "../core/types";
import type { FromWorker, ToWorker } from "./protocol";
import type { RawEntry } from "./net-relay";

type Waiter = { resolve: (m: FromWorker) => void; reject: (e: Error) => void; onPage?: (page: number) => void };

export class AnalyseClient {
  private worker: Worker;
  private waiters = new Map<number, Waiter>();
  private next = 1;
  onNet: (source: string, entries: RawEntry[]) => void = () => {};

  constructor() {
    this.worker = new Worker(new URL("./analyse.worker.ts", import.meta.url), { type: "module", name: "analyse" });
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.type === "net") { this.onNet(m.source, m.entries); return; }
      const w = this.waiters.get(m.job);
      if (!w) return;   // a stopped job: its late answers are dropped
      if (m.type === "page-done") { w.onPage?.(m.page); return; }
      this.waiters.delete(m.job);
      if (m.type === "failed") w.reject(new Error(m.message)); else w.resolve(m);
    };
    this.worker.onerror = (e) => { for (const [, w] of this.waiters) w.reject(new Error(e.message || "worker error")); this.waiters.clear(); };
  }
  newJob() { return this.next++; }
  send(m: ToWorker, transfer: Transferable[] = []) { this.worker.postMessage(m, transfer); }
  /** Send a message and wait for that job's final answer. */
  request(m: ToWorker, transfer: Transferable[] = [], onPage?: (page: number) => void): Promise<FromWorker> {
    return new Promise((resolve, reject) => { this.waiters.set(m.job, { resolve, reject, onPage }); this.send(m, transfer); });
  }
  /** Register a job that will be fed page by page and answered at the end. */
  expect(job: number, onPage?: (page: number) => void): Promise<FromWorker> {
    return new Promise((resolve, reject) => this.waiters.set(job, { resolve, reject, onPage }));
  }
  stop(job: number) { this.waiters.get(job)?.reject(new Error("stopped")); this.waiters.delete(job); this.send({ type: "stop", job }); }
  async text(name: string, text: string, bytes: number, sha256: string): Promise<Analysis> {
    const job = this.newJob();
    const r = await this.request({ type: "text", job, name, text, bytes, sha256 });
    if (r.type !== "result") throw new Error("unexpected answer");
    return r.analysis;
  }
  async cleanDocx(name: string, bytes: ArrayBuffer): Promise<{ bytes: ArrayBuffer; fileName: string; removed: { kind: string; count: number }[] }> {
    const r = await this.request({ type: "clean-docx", job: this.newJob(), name, bytes }, [bytes]);
    if (r.type !== "cleaned" || !r.bytes) throw new Error("unexpected answer");
    return { bytes: r.bytes, fileName: r.fileName ?? name, removed: r.removed };
  }
  async markup(name: string, text: string, bytes: number, sha256: string, kind: "html" | "markdown"): Promise<Analysis> {
    const job = this.newJob();
    const r = await this.request({ type: "markup", job, name, text, bytes, sha256, kind });
    if (r.type !== "result") throw new Error("unexpected answer");
    return r.analysis;
  }
  async cleanText(text: string, replaceLookalikes: boolean, cuts?: { start: number; end: number; kind: string }[]): Promise<{ text: string; removed: { kind: string; count: number }[] }> {
    const r = await this.request({ type: "clean-text", job: this.newJob(), text, replaceLookalikes, cuts });
    if (r.type !== "cleaned" || r.text === undefined) throw new Error("unexpected answer");
    return { text: r.text, removed: r.removed };
  }
  async image(name: string, bytes: ArrayBuffer, sha256: string, ocr: "skipped" | "pending"): Promise<Analysis> {
    const job = this.newJob();
    const r = await this.request({ type: "image", job, name, bytes, sha256, ocr }, [bytes]);
    if (r.type !== "result") throw new Error("unexpected answer");
    return r.analysis;
  }
  async office(name: string, bytes: ArrayBuffer, sha256: string, kind: "pptx" | "xlsx"): Promise<Analysis> {
    const job = this.newJob();
    const r = await this.request({ type: "office", job, name, bytes, sha256, kind }, [bytes]);
    if (r.type !== "result") throw new Error("unexpected answer");
    return r.analysis;
  }
  async cleanOffice(name: string, bytes: ArrayBuffer, kind: "pptx" | "xlsx"): Promise<{ bytes: ArrayBuffer; fileName: string; removed: { kind: string; count: number }[] }> {
    const r = await this.request({ type: "clean-office", job: this.newJob(), name, bytes, kind }, [bytes]);
    if (r.type !== "cleaned" || !r.bytes) throw new Error("unexpected answer");
    return { bytes: r.bytes, fileName: r.fileName ?? name, removed: r.removed };
  }
  async docx(name: string, bytes: ArrayBuffer, sha256: string): Promise<Analysis> {
    const job = this.newJob();
    const r = await this.request({ type: "docx", job, name, bytes, sha256 }, [bytes]);
    if (r.type !== "result") throw new Error("unexpected answer");
    return r.analysis;
  }
}
