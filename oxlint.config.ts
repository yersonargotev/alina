import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import drizzle from "ultracite/oxlint/drizzle";
import playwright from "ultracite/oxlint/playwright";
import react from "ultracite/oxlint/react";
import tanstack from "ultracite/oxlint/tanstack";

export default defineConfig({
  env: core.env,
  extends: [core, react, tanstack, playwright, drizzle],
  // Vendored agent skills are not project source.
  ignorePatterns: [
    ...core.ignorePatterns,
    "**/routeTree.gen.ts",
    ".agents/**",
    ".claude/**",
  ],
  rules: {
    // Style rules added by Ultracite 8 that conflict with the existing codebase
    // conventions (function declarations, hoisted helpers, sequential awaits
    // inside database transactions).
    "eslint/func-style": "off",
    "eslint/no-use-before-define": "off",
    "eslint/no-await-in-loop": "off",
    "unicorn/no-await-expression-member": "off",
    "eslint/require-unicode-regexp": "off",
    "eslint/no-inline-comments": "off",
    "promise/prefer-await-to-callbacks": "off",
  },
});
