import { defineConfig } from "vitest/config";

export default defineConfig({
  server: { port: 5173, proxy: { "/collector": { target: "http://localhost:8787", rewrite: (path) => path.replace(/^\/collector/, "") } } },
  preview: { port: 4173 },
  build: { sourcemap: true, target: "es2022" },
  test: { environment: "jsdom", setupFiles: ["./src/test/setup.ts"] }
});
