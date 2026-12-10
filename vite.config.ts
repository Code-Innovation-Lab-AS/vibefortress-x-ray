import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// micromark's entity decoder: its plain build, because the browser build needs a document, which a worker lacks.
const ENTITIES = createRequire(createRequire(import.meta.url).resolve("micromark")).resolve("decode-named-character-reference");

// The tool expects its engine files under /tools/x-ray/engines/ (scripts/xray-engines.ts copies them to site/public).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: "site/public",
  // XRAY_MODEL=on offers the experimental instruction model, XRAY_MODEL=off removes it (D-750, D-772).
  envPrefix: ["VITE_", "XRAY_SOURCE_URL", "XRAY_MODEL"],
  assetsInclude: ["**/*.docx"],   // the examples are inlined into the tool as data URLs
  // ONNX Runtime without its glue inlined: the glue and the .wasm come from the engine folder after a click (D-749).
  resolve: { alias: [
    { find: /^onnxruntime-web\/wasm$/, replacement: fileURLToPath(new URL("node_modules/onnxruntime-web/dist/ort.wasm.min.mjs", import.meta.url)) },
    { find: /^decode-named-character-reference$/, replacement: ENTITIES },
  ] },
  build: { outDir: "dist", emptyOutDir: true },
  test: { include: ["tests/**/*.test.ts"], pool: "forks", maxWorkers: 1, fileParallelism: false, testTimeout: 30000 },
} as never);
