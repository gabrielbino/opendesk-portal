import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

/*
 * Os 3 plugins herdados do Manus saíram em nov/2026 (docs/portal-externo.md, "Cabeçalhos de
 * segurança"): o runtime embutia um script INLINE de ~360 KB no index.html (com um React inteiro
 * dentro), o que impede uma CSP sem 'unsafe-inline'; o debug collector gravava console e requisições
 * do navegador; e o jsx-loc punha o caminho do código-fonte em cada elemento (data-loc). Nada do
 * portal dependia deles. Trava em server/cabecalhosSeguranca.test.ts.
 */
const plugins = [react(), tailwindcss()];

export default defineConfig({
  plugins,
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  envDir: path.resolve(import.meta.dirname),
  root: path.resolve(import.meta.dirname, "client"),
  publicDir: path.resolve(import.meta.dirname, "client", "public"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    host: true,
    allowedHosts: [
      ".manuspre.computer",
      ".manus.computer",
      ".manus-asia.computer",
      ".manuscomputer.ai",
      ".manusvm.computer",
      "localhost",
      "127.0.0.1",
    ],
    // HMR sempre ligado no dev local (o projeto roda fora do Manus). Antes era desligado quando
    // VITE_APP_ID estava definido — o que quebrava o hot reload no dev COM login. Desacoplado.
    hmr: {
      protocol: "ws",
      host: "localhost",
      port: 5173,
    },
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});
