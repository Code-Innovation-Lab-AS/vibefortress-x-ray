/* 079 T013: the network counter over synthetic entries (contracts/page-and-headers.md "Counter semantics"). */
import { describe, expect, it } from "vitest";
import { NetCounter, purposeOf } from "../../site/src/xray/net/counter";

const O = "https://www.vibefortress.com";
const e = (url: string, at: number, bytes = 100) => ({ url, at, bytes, workerStart: 0 });

describe("X-ray network counter", () => {
  it("shows nothing before the first file, and ignores what came before it", () => {
    const c = new NetCounter(O);
    c.addEntries("page", [e(`${O}/assets/XRayApp-abc.js`, 10)]);
    expect(c.view()).toMatchObject({ started: false, network: 0, carried: 0 });
    c.begin(100);
    c.begin(500);   // a second file keeps the first start
    expect(c.view()).toMatchObject({ started: true, network: 0, listed: [] });
  });

  it("lists engine files and a late tool chunk by name; data: and blob: never count", () => {
    const c = new NetCounter(O);
    c.begin(100);
    c.addEntries("worker:pdf", [e(`${O}/tools/x-ray/engines/pdfjs/6.5.438/wasm/openjpeg.wasm?v=1`, 120, 4000)]);
    c.addEntries("page", [e(`${O}/assets/docx-preview-xyz.js`, 130), e("blob:https://www.vibefortress.com/1", 131), e("data:image/png;base64,AA", 132)]);
    c.addEntries("page", [e(`${O}/assets/docx-preview-xyz.js`, 130)]);   // the same entry relayed twice counts once
    const v = c.view();
    expect(v.network).toBe(2);
    expect(v.carried).toBe(0);
    expect(v.listed.map((x) => [x.purpose, x.url])).toEqual([
      ["engine", `${O}/tools/x-ray/engines/pdfjs/6.5.438/wasm/openjpeg.wasm`],
      ["tool-file", `${O}/assets/docx-preview-xyz.js`],
    ]);
  });

  it("separates answers from this device (service worker cache) from the network", () => {
    const c = new NetCounter(O);
    c.begin(100);
    c.addEntries("worker:pdf", [e(`${O}/tools/x-ray/engines/pdfjs/6.5.438/cmaps/UniJIS-UCS2-H.bcmap`, 200)]);
    c.addServiceWorker([{ url: `${O}/tools/x-ray/engines/pdfjs/6.5.438/cmaps/UniJIS-UCS2-H.bcmap`, at: 201, fromCache: true }]);
    const v = c.view();
    expect(v.network).toBe(0);
    expect(v.fromDevice).toHaveLength(1);
    expect(v.fromDevice[0].fromCache).toBe(true);
  });

  it("an entry the browser marks as delivered from cache storage is from this device (phase 2)", () => {
    const c = new NetCounter(O);
    c.begin(100);
    c.addEntries("page", [{ ...e(`${O}/assets/ocrDriver-abc.js`, 200), delivery: "cache-storage" }, e(`${O}/assets/late-xyz.js`, 210)]);
    const v = c.view();
    expect(v.fromDevice.map((x) => x.url)).toEqual([`${O}/assets/ocrDriver-abc.js`]);
    expect(v.listed.map((x) => x.url)).toEqual([`${O}/assets/late-xyz.js`]);
  });

  it("counts blocked attempts by host, apart from requests", () => {
    const c = new NetCounter(O);
    c.addBlocked("https://tracker.example/early.png", 50);   // before the start: not ours to report
    c.begin(100);
    c.addBlocked("https://tracker.example/pixel.png", 150);
    c.addBlocked("https://tracker.example/pixel2.png", 160);
    c.addBlocked("inline", 170);
    c.addEntries("page", [e("https://tracker.example/pixel.png", 151, 0)]);   // Chromium's timing entry for the blocked image
    const v = c.view();
    expect(v.network).toBe(0);
    expect(v.listed).toEqual([]);
    expect(v.blocked).toEqual([{ host: "tracker.example", count: 2 }, { host: "inline", count: 1 }]);
  });

  it("knows GitHub, engine and tool files apart", () => {
    expect(purposeOf("https://raw.githubusercontent.com/o/r/main/AGENTS.md", O)).toBe("github");
    expect(purposeOf("/tools/x-ray/engines/pdfjs/6.5.438/iccs/CGATS001Compat-v2-micro.icc", O)).toBe("engine");
    expect(purposeOf("https://other.example/tools/x-ray/engines/x", O)).toBe("tool-file");
  });
});
