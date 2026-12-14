import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

export default defineConfig(({ command }) => ({
  plugins: [
    tailwindcss(),
    tanstackStart(),
    nitro({ preset: "vercel" }),
    viteReact(),
  ],
  resolve: { tsconfigPaths: true },
  server: { port: 3001 },
  // Vite 8 keeps `require()` of an externalized package as a runtime require.
  // Bundled CommonJS such as use-sync-external-store would then load a second
  // React from node_modules (absent from the Vercel function). Nitro bundles
  // every dependency anyway, so bundle them in the SSR build too.
  ssr: command === "build" ? { noExternal: true } : undefined,
}));
