import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { samplePacks } from "./tools/sample-packs.ts";

export default defineConfig({
  base: "./",
  plugins: [samplePacks(fileURLToPath(new URL("./samples", import.meta.url)))],
  build: { target: "es2023", chunkSizeWarningLimit: 1100 },
  worker: { format: "es" },
  optimizeDeps: {
    exclude: ["@mediapipe/tasks-vision"],
    // The dependency scan does not read jsxImportSource from tsconfig.json and would look for React.
    rolldownOptions: { transform: { jsx: { runtime: "automatic", importSource: "preact" } } },
  },
  test: { environment: "jsdom", include: ["test/**/*.test.ts"] },
});
