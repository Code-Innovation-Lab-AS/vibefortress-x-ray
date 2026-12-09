/* Types for the Vite features the tool uses, so it also type-checks on its own (scripts/export-xray.ts). */
declare module "*?inline" { const dataUrl: string; export default dataUrl; }
declare module "*?worker&url" { const url: string; export default url; }
/* tesseract.js's worker script ships without types; X-ray uses only these two entry points (workers/ocr.worker.ts). */
declare module "tesseract.js/src/worker-script/index.js" {
  const worker: { dispatchHandlers(packet: unknown, send: (o: unknown) => void): void; setAdapter(a: object): void };
  export default worker;
}
