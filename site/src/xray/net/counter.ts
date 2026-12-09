/* The live network counter (FR-021, research R4, D-722, contracts/page-and-headers.md "Counter semantics").
   Sources: the page's resource timeline, each worker's relayed timeline, the service worker's word on what it answered
   from this device, and content-policy violations (attempts the browser blocked). Counting starts at the first file,
   example or paste. Pure bookkeeping: no DOM here, so a unit test can feed it synthetic entries. */
import type { NetPurpose, NetworkEvent } from "../core/types";
import type { RawEntry } from "../workers/net-relay";

export interface SwRecord { url: string; at: number; fromCache: boolean }
export interface CounterView {
  started: boolean;
  /** Requests that reached the network since the start (not blocked, not answered from this device). */
  network: number;
  /** Always 0: no request has a body and every URL is a constant (research R3). */
  carried: number;
  fromDevice: NetworkEvent[];
  /** Requests to list by name: engine files, GitHub, tool files fetched late. */
  listed: NetworkEvent[];
  blocked: { host: string; count: number }[];
}

const GITHUB = new Set(["raw.githubusercontent.com", "gist.githubusercontent.com"]);
const clean = (u: string) => { try { const x = new URL(u); return x.origin + x.pathname; } catch { return u; } };

export function purposeOf(url: string, origin: string): NetPurpose {
  try {
    const u = new URL(url, origin);
    if (GITHUB.has(u.host)) return "github";
    if (u.origin === origin && u.pathname.startsWith("/tools/x-ray/engines/")) return "engine";
  } catch { /* not a URL */ }
  return "tool-file";
}

export class NetCounter {
  private start: number | null = null;
  private events: NetworkEvent[] = [];
  private sw: SwRecord[] = [];
  private seen = new Set<string>();
  private blocked = new Map<string, number>();
  /** Addresses the policy blocked: browsers still write a timing entry for some of them, which is no request. */
  private blockedUrls = new Set<string>();
  constructor(private origin: string) {}

  /** Start counting (first file, example or paste). Later calls keep the first start. */
  begin(at: number) { if (this.start === null) this.start = at; }
  get started() { return this.start !== null; }

  addEntries(initiator: NetworkEvent["initiator"], entries: RawEntry[]) {
    for (const e of entries) {
      if (!/^https?:/i.test(e.url)) continue;   // data: and blob: never reach the network
      const key = `${initiator}|${e.url}|${Math.round(e.at)}`;
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      this.events.push({ at: e.at, url: clean(e.url), initiator, bytes: e.bytes, fromCache: e.delivery === "cache-storage", purpose: purposeOf(e.url, this.origin) });
    }
  }
  addServiceWorker(records: SwRecord[]) { this.sw.push(...records.map((r) => ({ ...r, url: clean(r.url) }))); }
  addBlocked(url: string, at: number) {
    if (this.start === null || at < this.start) return;
    let host = url;
    try { host = new URL(url).host || url; } catch { /* "inline", "eval" and such */ }
    this.blockedUrls.add(clean(url));
    this.blocked.set(host, (this.blocked.get(host) ?? 0) + 1);
  }

  view(): CounterView {
    const start = this.start;
    if (start === null) return { started: false, network: 0, carried: 0, fromDevice: [], listed: [], blocked: [] };
    const used = new Set<SwRecord>();
    const after = this.events.filter((e) => e.at >= start && !this.blockedUrls.has(e.url)).map((e) => {
      if (e.fromCache) return e;   // the browser itself says the offline copy answered
      const hit = this.sw.find((r) => !used.has(r) && r.url === e.url && r.fromCache && Math.abs(r.at - e.at) < 30_000);
      if (hit) used.add(hit);
      return hit ? { ...e, fromCache: true } : e;
    });
    const network = after.filter((e) => !e.fromCache);
    return {
      started: true,
      network: network.length,
      carried: 0,
      fromDevice: after.filter((e) => e.fromCache),
      listed: network,
      blocked: [...this.blocked].map(([host, count]) => ({ host, count })),
    };
  }
}
