import { cpSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

const here = fileURLToPath(new URL(".", import.meta.url));
const shared = resolve(here, "../../shared");

// shared/terminal.js loads xterm with <script src> from ./vendor/xterm next to
// itself. In a bundle that folder is assets/, so put the vendored files there.
function xtermAssets(): Plugin {
  return {
    name: "mito-xterm-assets",
    apply: "build",
    closeBundle() {
      const from = resolve(shared, "vendor/xterm");
      if (existsSync(from)) cpSync(from, resolve(here, "dist/assets/vendor/xterm"), { recursive: true });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), xtermAssets()],
  resolve: { alias: { "@shared": shared, "@": resolve(here, "src") } },
  server: { fs: { allow: [resolve(here, "../..")] } },
  build: { outDir: "dist", emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 900 },
});
