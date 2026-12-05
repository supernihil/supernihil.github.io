import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Served by the supernihil.party worker from R2 at /tools/flikflak/.
// COOP/COEP make the page cross-origin isolated, so SharedArrayBuffer (and threaded WASM) work.
// The production worker sends the same headers (see README).
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
};

export default defineConfig({
  base: "/tools/flikflak/",
  plugins: [react()],
  server: { headers: isolation },
  preview: { headers: isolation },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["onnxruntime-web"] },
  build: {
    target: "es2022",
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1200,
    // CORVAX's browser build keeps a dynamic import("werift") for Node, where there is no RTCPeerConnection. A
    // browser never takes that path, so it is left as it is instead of being bundled (reported to CORVAX).
    rollupOptions: { external: ["werift"] },
  },
  test: { environment: "node", include: ["test/unit/**/*.test.ts"] },
} as any);
