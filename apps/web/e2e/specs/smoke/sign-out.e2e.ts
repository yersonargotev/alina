/**
 * Smoke: each role signs in with a fresh session, signs out from its area and
 * loses access to it. Fresh sessions keep the shared storageState valid.
 */

import { expect, test } from "@playwright/test";

import { LOGIN_URL, signInThroughUi } from "../../fixtures/sign-in";
import { ROLE_LANDING, ROLES } from "../../fixtures/test-data";

const PROFILE_MENU_NAME = /^Perfil de /;
const SIGN_OUT_NAME = /Cerrar sesi[oó]n/;
const RETRY_STEP_MS = 2000;

test.use({ storageState: { cookies: [], origins: [] } });

for (const role of ROLES) {
  test(`${role} signs out from ${ROLE_LANDING[role]}`, async ({ page }) => {
    await signInThroughUi(page, role);
    await page.goto(ROLE_LANDING[role]);

    const profileMenu = page.getByRole("button", { name: PROFILE_MENU_NAME });
    const signOut = page.getByRole("menuitem", { name: SIGN_OUT_NAME });
    // Right after page.goto the trigger does nothing until the page hydrates.
    await expect(async () => {
      if (!(await signOut.isVisible())) {
        await profileMenu.click({ timeout: RETRY_STEP_MS });
      }
      await signOut.click({ timeout: RETRY_STEP_MS });
      await expect(page).toHaveURL(LOGIN_URL, { timeout: RETRY_STEP_MS });
    }).toPass();

    await page.goto(ROLE_LANDING[role]);
    await expect(page).toHaveURL(LOGIN_URL);
  });
}
