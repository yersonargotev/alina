import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, loadEnv } from "vite";

// The Node build of @libsql/client loads a native SQLite binding at import
// time, which the bundled Vercel function does not ship. The deployed app only
// talks to Turso over HTTP, so bundle the web build, which has no binding.
const LIBSQL_NODE_CLIENT = /^@libsql\/client$/;

const loadServerEnv = (mode: string) => {
  // Server code validates process.env (see @alina/env/server). In production the
  // platform provides it; in local dev it comes from apps/web/.env, without
  // pulling dotenv into the server bundle. Variables already set win.
  for (const [key, value] of Object.entries(
    loadEnv(mode, import.meta.dirname, "")
  )) {
    process.env[key] ??= value;
  }
};

export default defineConfig(({ command, mode }) => {
  if (command === "serve") {
    loadServerEnv(mode);
  }
  return {
    plugins: [
      tailwindcss(),
      tanstackStart(),
      nitro({ preset: "vercel" }),
      viteReact(),
    ],
    resolve: {
      tsconfigPaths: true,
      alias:
        command === "build"
          ? [{ find: LIBSQL_NODE_CLIENT, replacement: "@libsql/client/web" }]
          : [],
    },
    server: { port: 3001 },
    // Vite 8 keeps `require()` of an externalized package as a runtime require.
    // Bundled CommonJS such as use-sync-external-store would then load a second
    // React from node_modules (absent from the Vercel function). Nitro bundles
    // every dependency anyway, so bundle them in the SSR build too.
    ssr: command === "build" ? { noExternal: true } : undefined,
  };
});
