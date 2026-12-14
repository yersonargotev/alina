import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import drizzle from "ultracite/oxlint/drizzle";
import playwright from "ultracite/oxlint/playwright";
import react from "ultracite/oxlint/react";
import tanstack from "ultracite/oxlint/tanstack";

export default defineConfig({
  env: core.env,
  extends: [core, react, tanstack, playwright, drizzle],
  // Type-aware rules run through oxlint-tsgolint. CI already runs the
  // compiler (`check-types`), so compiler diagnostics stay out of lint.
  options: { typeAware: true, typeCheck: false },
  // Vendored agent skills are not project source.
  ignorePatterns: [
    ...core.ignorePatterns,
    "**/routeTree.gen.ts",
    ".agents/**",
    ".claude/**",
  ],
  overrides: [
    {
      // Tests feed hand-built fixtures and mocks through `any`, as the
      // Cloudflare Oxlint preset allows.
      files: [
        "**/*.test.{ts,tsx}",
        "**/*.integration.ts",
        "**/integration/**",
        "**/e2e/**",
        "**/test/**",
      ],
      rules: {
        // bun:test types `expect(promise).rejects` matchers as returning
        // void, but they return promises the tests must await.
        "typescript/await-thenable": "off",
        "typescript/no-unsafe-argument": "off",
        "typescript/no-unsafe-assignment": "off",
      },
    },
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
    // Type-aware rules that fail on the current code base. Each one is
    // enabled with its fixes, or explained, in a later commit.
    "typescript/no-confusing-void-expression": "off",
    // bun:test types mock.module() as `void | Promise<void>`, but it runs
    // synchronously for the synchronous factories the tests pass it.
    "typescript/no-floating-promises": [
      "error",
      {
        allowForKnownSafeCalls: [
          { from: "package", name: "module", package: "bun:test" },
        ],
      },
    ],
    // Off: it reports async and value-returning JSX handlers
    // (`onClick={() => navigate(...)}`), which no-misused-promises allows on
    // purpose, and catches nothing that rule doesn't.
    "typescript/strict-void-return": "off",
    // Async JSX handlers are fine when they catch their own rejections.
    "typescript/no-misused-promises": [
      "error",
      { checksVoidReturn: { attributes: false } },
    ],
    // TanStack Router's redirect() is meant to be thrown.
    "typescript/only-throw-error": [
      "error",
      {
        allow: [
          {
            from: "package",
            name: "Redirect",
            package: "@tanstack/router-core",
          },
        ],
      },
    ],
    // Off: a useEffect returns a cleanup on some paths and nothing on others.
    "typescript/consistent-return": "off",
    "typescript/no-unsafe-type-assertion": "off",
    // Off: marking promise-returning functions async conflicts with Ultracite's
    // require-await (its autofix leaves 428 new findings).
    "typescript/promise-function-async": "off",
    "typescript/strict-boolean-expressions": "off",
  },
});
