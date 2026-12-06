/* The three examples' bytes, inlined into the tool's chunk at build (D-722): "Check it" needs no request, works
   offline, and the page's policy (connect-src 'none') never has to allow one. The published copies under
   /tools/x-ray/examples/ are for "Download"; a test keeps the two identical. All three are made up (T046). */
import resume from "../../../public/tools/x-ray/examples/resume.pdf?inline";
import paper from "../../../public/tools/x-ray/examples/paper.pdf?inline";
import invoice from "../../../public/tools/x-ray/examples/invoice.docx?inline";

export type ExampleId = "resume" | "paper" | "invoice";
export const EXAMPLES: Record<ExampleId, { file: string; dataUrl: string }> = {
  resume: { file: "resume.pdf", dataUrl: resume },
  paper: { file: "paper.pdf", dataUrl: paper },
  invoice: { file: "invoice.docx", dataUrl: invoice },
};

/** Decode a base64 data URL without fetch (fetching a data: address counts as a connection under the page's policy). */
export function exampleBytes(id: ExampleId): Uint8Array {
  const url = EXAMPLES[id].dataUrl;
  const b64 = url.slice(url.indexOf(",") + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
