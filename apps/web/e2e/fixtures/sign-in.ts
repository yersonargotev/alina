import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { CREDENTIALS } from "./test-data";
import type { Role } from "./test-data";

const SUBMIT_BUTTON_NAME = /ingresar|ingresando/i;
const DASHBOARD_URL = /\/dashboard$/;

/** Signs in through the login form and waits for the post-login redirect. */
export const signInThroughUi = async (page: Page, role: Role) => {
  const { email, password } = CREDENTIALS[role];

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: SUBMIT_BUTTON_NAME }).click();

  await expect(page).toHaveURL(DASHBOARD_URL, { timeout: 15_000 });
};
