import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { CREDENTIALS } from "./test-data";
import type { Role } from "./test-data";

export const LOGIN_URL = /\/login$/;

const SUBMIT_BUTTON_NAME = /ingresar|ingresando/i;
const DASHBOARD_URL = /\/dashboard$/;
const RETRY_STEP_MS = 2000;

/** Signs in through the login form and waits for the post-login redirect. */
export const signInThroughUi = async (page: Page, role: Role) => {
  const { email, password } = CREDENTIALS[role];

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: SUBMIT_BUTTON_NAME }).click();

  await expect(page).toHaveURL(DASHBOARD_URL, { timeout: 15_000 });
};

/**
 * Clicks a button that opens something (a dialog, a menu), retrying until
 * `target` shows: right after `page.goto` the button does nothing until the
 * page hydrates.
 */
export const clickUntilVisible = async (button: Locator, target: Locator) => {
  await expect(async () => {
    await button.click({ timeout: RETRY_STEP_MS });
    await expect(target).toBeVisible({ timeout: RETRY_STEP_MS });
  }).toPass();
};

/**
 * Clicks a button that navigates, retrying until the page reaches `url`:
 * right after `page.goto` the button does nothing until the page hydrates.
 */
export const clickUntilUrl = async (
  page: Page,
  button: Locator,
  url: RegExp
) => {
  await expect(async () => {
    await button.click({ timeout: RETRY_STEP_MS });
    await expect(page).toHaveURL(url, { timeout: RETRY_STEP_MS });
  }).toPass();
};
