/* Which GitHub addresses X-ray fetches (release phase 3, US8, research R10, FR-023, contracts/page-and-headers.md).
   Pure: the page checks an address before it starts the fetch worker, and the worker checks it again itself, so an
   address outside GitHub's public file hosts never leads to a request. github.com file pages are rewritten to the raw
   file; the query and fragment are dropped (a raw link's ?token= is never sent: only public files). */

export const GITHUB_RAW_HOSTS = ["raw.githubusercontent.com", "gist.githubusercontent.com"] as const;
export const GITHUB_MAX_BYTES = 5 * 1024 * 1024;

export type GithubAddress = { ok: true; url: string; name: string; host: string } | { ok: false; reason: "not-allowed-host" | "not-a-file" };

export function githubRawUrl(input: string): GithubAddress {
  let s = input.trim();
  if (/^(?:www\.)?github\.com\/|^(?:raw|gist)\.githubusercontent\.com\//i.test(s)) s = "https://" + s;
  let u: URL;
  try { u = new URL(s); } catch { return { ok: false, reason: "not-allowed-host" }; }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || u.username || u.password || u.port) return { ok: false, reason: "not-allowed-host" };
  const seg = u.pathname.split("/").filter(Boolean);
  const name = (() => { try { return decodeURIComponent(seg[seg.length - 1] ?? ""); } catch { return seg[seg.length - 1] ?? ""; } })();
  if (seg.some((x) => x === ".." || x === "." || /%2f|%5c/i.test(x))) return { ok: false, reason: "not-a-file" };
  if (host === "github.com" || host === "www.github.com") {
    // /<owner>/<repo>/blob/<ref>/<path…> or /<owner>/<repo>/raw/<ref>/<path…>
    if (seg.length < 5 || (seg[2] !== "blob" && seg[2] !== "raw")) return { ok: false, reason: "not-a-file" };
    const raw = ["", seg[0], seg[1], ...seg.slice(3)].join("/");
    return { ok: true, url: "https://raw.githubusercontent.com" + raw, name, host: "raw.githubusercontent.com" };
  }
  if (host === "raw.githubusercontent.com") {
    if (seg.length < 4) return { ok: false, reason: "not-a-file" };
    return { ok: true, url: "https://raw.githubusercontent.com/" + seg.join("/"), name, host };
  }
  if (host === "gist.githubusercontent.com") {
    if (seg.length < 3 || !seg.includes("raw")) return { ok: false, reason: "not-a-file" };
    return { ok: true, url: "https://gist.githubusercontent.com/" + seg.join("/"), name, host };
  }
  return { ok: false, reason: "not-allowed-host" };
}

/** Messages between the page and fetch-worker.js (contracts/worker-protocol.md, "fetch-worker"). */
export type FetchIn = { type: "fetch"; job: number; url: string };
export type FetchFailure = "not-allowed-host" | "not-a-file" | "not-found" | "too-large" | "offline" | "error";
export type FetchOut =
  | { type: "fetched"; job: number; bytes: ArrayBuffer; finalUrl: string; name: string }
  | { type: "fetch-failed"; job: number; reason: FetchFailure };
