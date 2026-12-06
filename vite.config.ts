import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The tool expects its engine files under /tools/x-ray/engines/ (scripts/xray-engines.ts copies them to site/public).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: "site/public",
  assetsInclude: ["**/*.docx"],   // the examples are inlined into the tool as data URLs
  build: { outDir: "dist", emptyOutDir: true },
  test: { include: ["tests/**/*.test.ts"], pool: "forks", maxWorkers: 1, fileParallelism: false, testTimeout: 30000 },
} as never);
