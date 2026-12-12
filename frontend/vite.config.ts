import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { HttpsProxyAgent } from "https-proxy-agent";
import { defineConfig, type Plugin } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import wasm from "vite-plugin-wasm";

// Koios answers CORS preflights but not always the requests that follow, so the
// app reaches it through this server at /koios.
const koios = {
  "/koios": {
    target: "https://preprod.koios.rest",
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/koios/, "/api/v1"),
    agent: process.env.HTTPS_PROXY ? new HttpsProxyAgent(process.env.HTTPS_PROXY) : undefined,
  },
};

// Without a key, Mesh still sends an empty bearer token ("Bearer undefined");
// drop it before the proxy forwards the call, so Koios treats it as public.
type Req = { url?: string; headers: Record<string, string | string[] | undefined> };
const dropEmptyToken = (req: Req, _res: unknown, next: () => void) => {
  if (req.url?.startsWith("/koios/") && /^Bearer\s*(undefined)?\s*$/.test(String(req.headers.authorization ?? ""))) {
    delete req.headers.authorization;
  }
  next();
};
const koiosKeyless: Plugin = {
  name: "coral-koios-keyless",
  configureServer: (server) => void server.middlewares.use(dropEmptyToken),
  configurePreviewServer: (server) => void server.middlewares.use(dropEmptyToken),
};

const local = (p: string) => fileURLToPath(new URL(`./node_modules/${p}`, import.meta.url));

// Mesh (through coral-off-chain) expects Buffer and a few Node built-ins, and
// its serializers ship WebAssembly (loaded with top-level await, which the
// es2022 target supports natively). The plugin's automatic global injection
// cannot resolve its shims inside the linked ../off-chain package, so the
// globals are set in src/polyfills.ts instead and the modules are aliased to
// this package's copies.
export default defineConfig({
  plugins: [
    koiosKeyless,
    react(),
    wasm(),
    nodePolyfills({ include: ["crypto", "events", "stream", "util"], globals: { Buffer: false, global: false, process: false } }),
  ],
  resolve: {
    alias: { buffer: local("buffer/index.js"), process: local("process/browser.js") },
    dedupe: ["react", "react-dom"],
  },
  define: { global: "globalThis" },
  server: { proxy: koios },
  preview: { proxy: koios },
  build: { target: "es2022", chunkSizeWarningLimit: 8000, commonjsOptions: { strictRequires: true } },
  optimizeDeps: { esbuildOptions: { target: "es2022", define: { global: "globalThis" } } },
});
