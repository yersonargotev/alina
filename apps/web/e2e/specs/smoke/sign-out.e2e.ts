/**
 * Smoke: each role signs in with a fresh session, signs out from its area and
 * loses access to it. Fresh sessions keep the shared storageState valid.
 */

import { expect, test } from "@playwright/test";

import {
  clickUntilUrl,
  LOGIN_URL,
  signInThroughUi,
} from "../../fixtures/sign-in";
import { ROLE_LANDING, ROLES } from "../../fixtures/test-data";

const SIGN_OUT_BUTTON_NAME = /Cerrar sesi[oó]n/;

test.use({ storageState: { cookies: [], origins: [] } });

for (const role of ROLES) {
  test(`${role} signs out from ${ROLE_LANDING[role]}`, async ({ page }) => {
    await signInThroughUi(page, role);
    await page.goto(ROLE_LANDING[role]);

    const signOutButton = page.getByRole("button", {
      name: SIGN_OUT_BUTTON_NAME,
    });
    await clickUntilUrl(page, signOutButton, LOGIN_URL);

    await page.goto(ROLE_LANDING[role]);
    await expect(page).toHaveURL(LOGIN_URL);
  });
}
