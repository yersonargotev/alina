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
    "typescript/await-thenable": "off",
    "typescript/consistent-return": "off",
    "typescript/no-base-to-string": "off",
    "typescript/no-confusing-void-expression": "off",
    "typescript/no-deprecated": "off",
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
    "typescript/no-redundant-type-constituents": "off",
    "typescript/no-unnecessary-boolean-literal-compare": "off",
    "typescript/no-unnecessary-type-arguments": "off",
    "typescript/no-unnecessary-type-assertion": "off",
    "typescript/no-unnecessary-type-conversion": "off",
    "typescript/no-unnecessary-type-parameters": "off",
    "typescript/no-unsafe-argument": "off",
    "typescript/no-unsafe-assignment": "off",
    "typescript/no-unsafe-class-instance-assignment": "off",
    "typescript/no-unsafe-member-access": "off",
    "typescript/no-unsafe-return": "off",
    "typescript/no-unsafe-type-assertion": "off",
    "typescript/only-throw-error": "off",
    "typescript/prefer-nullish-coalescing": "off",
    "typescript/prefer-regexp-exec": "off",
    "typescript/promise-function-async": "off",
    "typescript/require-array-sort-compare": "off",
    "typescript/restrict-template-expressions": "off",
    "typescript/return-await": "off",
    "typescript/strict-boolean-expressions": "off",
    "typescript/unbound-method": "off",
    "typescript/use-unknown-in-catch-callback-variable": "off",
  },
});
