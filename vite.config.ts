import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { samplePacks } from "./tools/sample-packs";

export default defineConfig({
  base: "./",
  plugins: [samplePacks(fileURLToPath(new URL("./samples", import.meta.url)))],
  build: { target: "es2023", chunkSizeWarningLimit: 1100 },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@mediapipe/tasks-vision"] },
  test: { environment: "jsdom", include: ["test/**/*.test.ts"] },
});
