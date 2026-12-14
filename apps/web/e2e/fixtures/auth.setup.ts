/**
 * Playwright setup project: logs in each role through the real UI and saves
 * the storageState to `e2e/.auth/{role}.json`. Downstream specs consume those
 * files via `test.use({ storageState })` so they skip the login flow.
 */

import { test as setup } from "@playwright/test";

import { signInThroughUi } from "./sign-in";
import { authStatePath, ROLES } from "./test-data";

for (const role of ROLES) {
  setup(`authenticate as ${role}`, async ({ page }) => {
    await signInThroughUi(page, role);
    await page.context().storageState({ path: authStatePath(role) });
  });
}
