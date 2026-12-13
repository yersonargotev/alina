/**
 * Playwright setup project: logs in each role through the real UI and saves
 * the storageState to `e2e/.auth/{role}.json`. Downstream specs consume those
 * files via `test.use({ storageState })` so they skip the login flow.
 */

import { test as setup } from "@playwright/test";

import { authStatePath, CREDENTIALS, ROLES } from "./test-data";

const SUBMIT_BUTTON_NAME = /ingresar|ingresando/i;
const DASHBOARD_URL = /\/dashboard$/;

for (const role of ROLES) {
  setup(`authenticate as ${role}`, async ({ page }) => {
    const { email, password } = CREDENTIALS[role];

    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Contraseña").fill(password);
    await page.getByRole("button", { name: SUBMIT_BUTTON_NAME }).click();

    // After login the app redirects to /dashboard.
    await page.waitForURL(DASHBOARD_URL, { timeout: 15_000 });

    await page.context().storageState({ path: authStatePath(role) });
  });
}
