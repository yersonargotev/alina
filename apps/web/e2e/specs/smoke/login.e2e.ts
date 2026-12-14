/**
 * Smoke tests: each role lands on its role home after login, route guards
 * redirect a missing session to /login and a wrong role to the user's own home,
 * and server functions reject a lost session with a generic error.
 */

import { expect, test } from "@playwright/test";
import type { Request } from "@playwright/test";

import { authStatePath, ROLE_LANDING, ROLES } from "../../fixtures/test-data";

const LOGIN_URL = /\/login$/;
const MESERA_URL = /\/mesera$/;
const GO_TO_ROLE_BUTTON_NAME = /Ir a/;
const SERVER_FN_PATH = "/_serverFn/";
const SERIALIZED_ERROR_KEY = '"error"';
const UNAUTHORIZED_MESSAGE = "Unauthorized";
const INTERNAL_DETAIL = /stack|node_modules|\/src\/|better-auth|getSession/i;
const RETRY_STEP_MS = 2000;

const GUARDED_PATHS = ["/dashboard", ...Object.values(ROLE_LANDING)];

const WRONG_ROLE_VISITS = [
  { role: "mesera", path: "/admin" },
  { role: "cocina", path: "/caja" },
  { role: "caja", path: "/cocina" },
] as const;

/** Headers the app's server-function client sends, minus browser-managed ones. */
const replayableHeaders = (request: Request) =>
  Object.fromEntries(
    Object.entries(request.headers()).filter(
      ([name]) =>
        name === "accept" || name === "content-type" || name.startsWith("x-")
    )
  );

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

for (const { role, path } of WRONG_ROLE_VISITS) {
  test.describe(`smoke: ${role} outside its area`, () => {
    test.use({ storageState: authStatePath(role) });

    test(`visiting ${path} as ${role} redirects to ${ROLE_LANDING[role]}`, async ({
      page,
    }) => {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`${ROLE_LANDING[role]}/?$`));
    });
  });
}

test.describe("smoke: unauthenticated redirects", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  for (const path of GUARDED_PATHS) {
    test(`visiting ${path} without auth redirects to /login`, async ({
      page,
    }) => {
      await page.goto(path);
      await expect(page).toHaveURL(LOGIN_URL);
    });
  }
});

test.describe("smoke: lost session", () => {
  test.use({ storageState: authStatePath("mesera") });

  test("client-side navigation to a guarded route redirects to /login", async ({
    page,
  }) => {
    await page.goto("/dashboard");
    await page.context().clearCookies();

    // The button does nothing until the page hydrates, so retry the click.
    const goToRole = page.getByRole("button", { name: GO_TO_ROLE_BUTTON_NAME });
    await expect(async () => {
      await goToRole.click({ timeout: RETRY_STEP_MS });
      await expect(page).toHaveURL(LOGIN_URL, { timeout: RETRY_STEP_MS });
    }).toPass();
  });

  test("server functions pass the CSRF check and reject a lost session generically", async ({
    page,
  }) => {
    await page.goto("/dashboard");
    const serverFnResponse = page.waitForResponse((response) =>
      response.url().includes(SERVER_FN_PATH)
    );

    const goToRole = page.getByRole("button", { name: GO_TO_ROLE_BUTTON_NAME });
    await expect(async () => {
      await goToRole.click({ timeout: RETRY_STEP_MS });
      await expect(page).toHaveURL(MESERA_URL, { timeout: RETRY_STEP_MS });
    }).toPass();

    const authorized = await serverFnResponse;
    expect(authorized.ok(), "same-origin server function call").toBe(true);

    await page.context().clearCookies();
    const request = authorized.request();
    // Start answers a failed call with the thrown error under an "error" key.
    const replayedBody = await page.evaluate(
      async ({ headers, method, url }) => {
        const response = await fetch(url, { headers, method });
        return await response.text();
      },
      {
        headers: replayableHeaders(request),
        method: request.method(),
        url: request.url(),
      }
    );

    expect(replayedBody).toContain(SERIALIZED_ERROR_KEY);
    expect(replayedBody).toContain(UNAUTHORIZED_MESSAGE);
    expect(replayedBody).not.toMatch(INTERNAL_DETAIL);
  });
});
