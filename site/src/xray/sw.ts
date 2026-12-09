/* X-ray's offline copy (T040, research R13, D-718, D-722). Built by scripts/xray-sw.ts to /tools/x-ray/sw.js with the
   manifest's address baked in, registered by the tool with scope "/tools/x-ray" (the server allows that scope with a
   Service-Worker-Allowed header). It precaches the page, every chunk the tool needs, its workers and the pdf.js engine
   files, and answers them from this device. It reports each answer to the page so the counter can tell "from this
   device" from "network". Every other address is left to the browser: no respondWith, no fetch. */
declare const XRAY_MANIFEST: string;   // "/tools/x-ray/sw-manifest.<hash>.json", set at build

// The few service-worker types used here (the "webworker" lib clashes with the DOM lib in one type-check).
interface SwClient { postMessage(m: unknown): void }
interface ExtendableEvent extends Event { waitUntil(p: Promise<unknown>): void }
interface FetchEvent extends ExtendableEvent { request: Request; respondWith(r: Promise<Response> | Response): void }
interface SwMessageEvent extends Event { data: unknown; source: SwClient | null }
interface SwScope {
  location: Location;
  clients: { matchAll(o: { type: "window" }): Promise<SwClient[]>; claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(t: "install" | "activate", f: (e: ExtendableEvent) => void): void;
  addEventListener(t: "fetch", f: (e: FetchEvent) => void): void;
  addEventListener(t: "message", f: (e: SwMessageEvent) => void): void;
}
const self = globalThis as unknown as SwScope;

const MANIFEST = XRAY_MANIFEST;
const CACHE = "xray-" + MANIFEST.replace(/^.*sw-manifest\.|\.json$/g, "");
const PAGE = "/tools/x-ray";
const ENGINES = "/tools/x-ray/engines/";

interface Manifest { files: string[]; bytes: number }
let listed: Set<string> | null = null;

async function manifest(): Promise<Manifest> {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(MANIFEST);
  const res = hit ?? (await fetch(MANIFEST, { cache: "no-cache" }));
  if (!hit) await cache.put(MANIFEST, res.clone());
  const m = (await res.json()) as Manifest;
  listed = new Set(m.files);
  return m;
}

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const m = await manifest();
    const cache = await caches.open(CACHE);
    // In batches: a few hundred small engine files, one heavy process at a time on small machines.
    for (let i = 0; i < m.files.length; i += 24) await cache.addAll(m.files.slice(i, i + 24).map((f) => new Request(f, { cache: "no-cache" })));
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    // Optional engines the visitor loaded (versioned folders, never precached) move to the new copy, so a new build of
    // the tool does not download them again; files of the current manifest come fresh with the new copy.
    const cache = await caches.open(CACHE);
    const m = await manifest().catch(() => null);
    for (const k of await caches.keys()) {
      if (!k.startsWith("xray-") || k === CACHE) continue;
      const old = await caches.open(k);
      for (const req of await old.keys()) {
        const path = new URL(req.url).pathname;
        if (!path.startsWith(ENGINES) || path.startsWith(ENGINES + "pdfjs/") || m?.files.includes(path) || (await cache.match(req))) continue;
        const res = await old.match(req);
        if (res) await cache.put(req, res);
      }
    }
    for (const k of await caches.keys()) if (k.startsWith("xray-") && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function tell(msg: unknown) {
  for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage(msg);
}

/** Does the offline copy hold every listed file? */
async function status(): Promise<{ ready: boolean; files: number; bytes: number }> {
  const m = await manifest();
  const cache = await caches.open(CACHE);
  const keys = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
  return { ready: m.files.every((f) => keys.has(f)), files: m.files.length, bytes: m.bytes };
}

self.addEventListener("message", (e) => {
  // A new build's copy waits until the page says no check runs (it asks on load, before any file is opened).
  if ((e.data as { type?: string })?.type === "skip") { void self.skipWaiting(); return; }
  if ((e.data as { type?: string })?.type === "status") void status().then((s) => e.source?.postMessage({ type: "sw-status", ...s }));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  const isPage = path === PAGE && req.mode === "navigate";
  const ours = isPage || path.startsWith(ENGINES) || (listed?.has(path) ?? path.startsWith("/assets/"));
  if (!ours) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (!listed) await manifest().catch(() => null);
    if (isPage) {
      // The page: network first (it is small and names the current chunks), this device when offline.
      try {
        const res = await fetch(req);
        if (res.ok) await cache.put(PAGE, res.clone());
        return res;
      } catch {
        const hit = await cache.match(PAGE);
        if (hit) { void tell({ type: "sw", url: url.href, at: Date.now(), fromCache: true }); return hit; }
        throw new Error("offline and not cached");
      }
    }
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) { void tell({ type: "sw", url: url.href, at: Date.now(), fromCache: true }); return hit; }
    const res = await fetch(req);
    if (res.ok && path.startsWith(ENGINES)) await cache.put(path, res.clone());   // runtime cache for engine files
    void tell({ type: "sw", url: url.href, at: Date.now(), fromCache: false });
    return res;
  })());
});
export {};   // a module, so `self` above is local
