/**
 * Smoke tests: each role lands on its role home after login, and unauthenticated
 * access to protected pages is redirected to /login.
 */

import { expect, test } from "@playwright/test";

import { authStatePath, ROLE_LANDING, ROLES } from "../../fixtures/test-data";

const LOGIN_URL = /\/login$/;

for (const role of ROLES) {
  test.describe(`smoke: ${role}`, () => {
    test.use({ storageState: authStatePath(role) });

    test(`${role} reaches ${ROLE_LANDING[role]} landing`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (err) => errors.push(err.message));

      await page.goto(ROLE_LANDING[role]);
      await expect(page).toHaveURL(new RegExp(`${ROLE_LANDING[role]}/?$`));
      await expect(page.locator("body")).toBeVisible();

      expect(errors, `page errors on ${role} landing`).toEqual([]);
    });
  });
}

test.describe("smoke: unauthenticated redirects", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("visiting /admin without auth redirects to /login", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(LOGIN_URL);
  });

  test("visiting /dashboard without auth redirects to /login", async ({
    page,
  }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(LOGIN_URL);
  });
});
