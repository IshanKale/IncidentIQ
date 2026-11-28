import { defineConfig } from "vitest/config";

export default defineConfig({
  server: { port: 5173, proxy: { "/collector": { target: "http://localhost:8787", rewrite: (path) => path.replace(/^\/collector/, "") } } },
  preview: { port: 4173 },
  build: {
    sourcemap: true,
    target: "es2022",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/firebase") || id.includes("node_modules/@firebase")) return "firebase";
          if (id.includes("node_modules/react") || id.includes("node_modules/react-router")) return "react";
        }
      }
    }
  },
  test: { environment: "jsdom", setupFiles: ["./src/test/setup.ts"] }
});
