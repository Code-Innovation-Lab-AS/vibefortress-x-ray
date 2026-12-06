/* The network counter (T039, FR-021, contracts/page-and-headers.md "Counter semantics"). Always visible next to the drop
   zone. Shows the requests that reached the network since a file was opened, that none carried the file, the files
   answered from this device, each engine, GitHub or late tool file by name, and the attempts the page's policy blocked.
   Screen readers hear it only when the count moves away from 0. */
import { S } from "../core/strings";
import type { CounterView } from "../net/counter";

const kb = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const fileName = (u: string) => { try { const x = new URL(u); return { name: decodeURIComponent(x.pathname.split("/").pop() || x.pathname), host: x.host }; } catch { return { name: u, host: "" }; } };
const purpose = { engine: S.counterEngine, "tool-file": S.counterToolFile, github: S.counterGithub, blocked: "" } as const;

export function Counter({ view, offline }: { view: CounterView; offline: "ready" | "pending" | "unavailable" }) {
  return (
    <aside aria-labelledby="xr-counter" className="rounded-[12px] p-4 ring-1 ring-inset ring-line">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="xr-counter" className="text-[15px] font-medium">{S.counterTitle}</h2>
        {offline !== "unavailable" && (
          <span className="flex items-center gap-1.5 text-[13.5px] text-muted" title={offline === "ready" ? S.readyOfflineHint : undefined}>
            <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${offline === "ready" ? "bg-ink" : "ring-1 ring-inset ring-line-strong"}`} />
            {offline === "ready" ? S.readyOffline : S.gettingReady}
          </span>
        )}
      </div>
      {!view.started ? (
        <p className="mt-1 text-[14.5px] text-muted">{S.counterIdle}</p>
      ) : (
        <>
          <p className="mt-1 font-display text-[1.25rem] leading-tight" data-testid="xr-count">{S.counterMain(view.network)}</p>
          <p className="text-[14.5px]">{S.counterCarried(view.carried)}</p>
          {view.fromDevice.length > 0 && <p className="mt-1 text-[14px] text-muted">{S.counterFromDevice(view.fromDevice.length)}</p>}
          {(view.listed.length > 0 || view.blocked.length > 0) && (
            <ul className="mt-2 grid gap-1 text-[13.5px]">
              {view.listed.map((e, i) => { const f = fileName(e.url); return <li key={i} className="break-all"><span className="text-muted">{purpose[e.purpose]}:</span> {f.name} · {f.host}{e.bytes ? ` · ${kb(e.bytes)}` : ""}</li>; })}
              {view.blocked.map((b) => <li key={b.host} className="break-all">{S.counterBlocked(b.count, b.host)}</li>)}
            </ul>
          )}
        </>
      )}
      <p className="sr-only" aria-live="polite">{view.started && view.network > 0 ? S.counterAnnounce(view.network) : ""}</p>
    </aside>
  );
}
