/* The GitHub fetch worker (release phase 3, US8, research R10, contracts/page-and-headers.md "GitHub worker policy").
   Built by scripts/xray-sw.ts to /tools/x-ray/fetch-worker.js and served with its own policy, which allows connections
   to GitHub's two raw file hosts and nothing else; the X-ray page itself still allows none. Started on the visitor's
   first click on "Fetch from GitHub". It checks every address itself, whatever the page sent: one GET, no cookies, no
   referrer, at most 5 MB, and the answer must come from the same hosts. Its requests are reported to the page's counter. */
import { GITHUB_MAX_BYTES, GITHUB_RAW_HOSTS, githubRawUrl, type FetchFailure, type FetchIn, type FetchOut } from "../net/github";
import { startRelay } from "./net-relay-core";

const scope = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void; onmessage: ((e: MessageEvent<FetchIn>) => void) | null; navigator: Navigator };
startRelay("fetch", (m) => scope.postMessage(m));
const post = (m: FetchOut, t: Transferable[] = []) => scope.postMessage(m, t);

async function fetchFile(job: number, input: string): Promise<void> {
  const fail = (reason: FetchFailure) => post({ type: "fetch-failed", job, reason });
  const a = githubRawUrl(input);
  if (!a.ok) return fail(a.reason);
  let res: Response;
  try {
    res = await fetch(a.url, { method: "GET", credentials: "omit", referrerPolicy: "no-referrer", mode: "cors", cache: "no-store", redirect: "follow" });
  } catch {
    return fail(scope.navigator.onLine === false ? "offline" : "error");
  }
  let final: URL;
  try { final = new URL(res.url || a.url); } catch { return fail("error"); }
  if (final.protocol !== "https:" || !(GITHUB_RAW_HOSTS as readonly string[]).includes(final.hostname)) return fail("not-allowed-host");
  if (res.status === 404 || res.status === 401 || res.status === 403) return fail("not-found");
  if (!res.ok || !res.body) return fail("error");
  if (Number(res.headers.get("content-length") ?? 0) > GITHUB_MAX_BYTES) { void res.body.cancel(); return fail("too-large"); }
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    let r: ReadableStreamReadResult<Uint8Array>;
    try { r = await reader.read(); } catch { return fail("error"); }
    if (r.done) break;
    total += r.value.byteLength;
    if (total > GITHUB_MAX_BYTES) { void reader.cancel(); return fail("too-large"); }
    parts.push(r.value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.byteLength; }
  post({ type: "fetched", job, bytes: out.buffer, finalUrl: final.origin + final.pathname, name: a.name }, [out.buffer]);
}

scope.onmessage = (e) => { if (e.data?.type === "fetch") void fetchFile(e.data.job, e.data.url); };
