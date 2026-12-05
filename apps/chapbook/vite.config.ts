import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Served by the supernihil.party worker from R2 at /tools/chapbook/
export default defineConfig({
  base: "/tools/chapbook/",
  plugins: [react()],
  build: {
    target: "es2022",
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
  },
});
