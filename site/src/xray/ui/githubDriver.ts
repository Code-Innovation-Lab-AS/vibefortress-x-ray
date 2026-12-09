/* The page's side of the GitHub fetch (release phase 3, US8). The worker is started on the first click, from
   /tools/x-ray/fetch-worker.js, whose own policy allows GitHub's two raw file hosts; the page itself stays at
   connect-src 'none'. Its requests come back as "net" messages for the counter. */
import type { FetchIn, FetchOut } from "../net/github";
import type { NetMessage } from "../workers/net-relay-core";

export const FETCH_WORKER_URL = "/tools/x-ray/fetch-worker.js";

export class GithubFetcher {
  private w: Worker | null = null;
  private n = 0;
  private waiting = new Map<number, (m: FetchOut) => void>();
  constructor(private onNet: (m: NetMessage) => void) {}

  fetch(url: string): Promise<FetchOut> {
    if (!this.w) {
      const w = new Worker(FETCH_WORKER_URL, { name: "fetch" });
      w.onmessage = (e: MessageEvent<FetchOut | NetMessage>) => {
        const m = e.data;
        if (m.type === "net") { this.onNet(m); return; }
        this.waiting.get(m.job)?.(m);
        this.waiting.delete(m.job);
      };
      w.onerror = () => { for (const [job, done] of this.waiting) done({ type: "fetch-failed", job, reason: "error" }); this.waiting.clear(); this.w = null; };
      this.w = w;
    }
    const job = ++this.n;
    return new Promise((resolve) => { this.waiting.set(job, resolve); this.w!.postMessage({ type: "fetch", job, url } satisfies FetchIn); });
  }
}
