import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

export default defineConfig({
  ...ultracite,
  // Vendored agent skills are not project source.
  ignorePatterns: [
    ...(ultracite.ignorePatterns ?? []),
    ".agents/**",
    ".atl/**",
    ".claude/skills/**",
    "packy.json",
    "packy.lock.json",
    "PACKY-NOTICES.md",
  ],
});
