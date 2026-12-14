/**
 * Smoke: each role signs in with a fresh session, signs out from its area and
 * loses access to it. Fresh sessions keep the shared storageState valid.
 */

import { expect, test } from "@playwright/test";

import { signInThroughUi } from "../../fixtures/sign-in";
import { ROLE_LANDING, ROLES } from "../../fixtures/test-data";

const LOGIN_URL = /\/login$/;
const SIGN_OUT_BUTTON_NAME = /Cerrar sesi[oó]n/;
const RETRY_STEP_MS = 2000;

test.use({ storageState: { cookies: [], origins: [] } });

for (const role of ROLES) {
  test(`${role} signs out from ${ROLE_LANDING[role]}`, async ({ page }) => {
    await signInThroughUi(page, role);
    await page.goto(ROLE_LANDING[role]);

    // The button does nothing until the page hydrates, so retry the click.
    const signOutButton = page.getByRole("button", {
      name: SIGN_OUT_BUTTON_NAME,
    });
    await expect(async () => {
      await signOutButton.click({ timeout: RETRY_STEP_MS });
      await expect(page).toHaveURL(LOGIN_URL, { timeout: RETRY_STEP_MS });
    }).toPass();

    await page.goto(ROLE_LANDING[role]);
    await expect(page).toHaveURL(LOGIN_URL);
  });
}
