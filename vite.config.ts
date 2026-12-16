import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  base: "./",
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    allowedHosts: [".owlbear.rodeo", "localhost"]
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(process.cwd(), "index.html"),
        background: resolve(process.cwd(), "background.html")
      }
    }
  },
  test: {
    environment: "node"
  }
});