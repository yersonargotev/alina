/**
 * Flow: an order's status change made in one session notifies the order's
 * mesera in another session, as the default notification settings say.
 */

import { expect, test } from "@playwright/test";
import type { Browser } from "@playwright/test";

import { loadCatalog, seedOrder } from "../../fixtures/db-helpers";
import { authStatePath } from "../../fixtures/test-data";
import type { Role } from "../../fixtures/test-data";

/** About a second for the push, plus rendering the toast */
const PUSH_MS = 2000;

const openAs = async (browser: Browser, role: Role, path: string) => {
  const context = await browser.newContext({
    storageState: authStatePath(role),
  });
  const page = await context.newPage();
  const hubSocket = page.waitForEvent("websocket", (socket) =>
    socket.url().endsWith("/realtime")
  );
  await page.goto(path);
  await hubSocket;
  return page;
};

test("the mesera hears that the kitchen started her order", async ({
  browser,
}) => {
  const catalog = await loadCatalog();
  const notes = `Aviso ${Date.now()}`;
  await seedOrder({ notes, preparationStatus: "pending", status: "pending" });
  const mesera = await openAs(browser, "mesera", "/mesera");
  await expect(
    mesera.getByRole("button", { name: new RegExp(catalog.tableLabel) })
  ).toBeVisible();
  const cocina = await openAs(browser, "cocina", "/cocina");
  const orderCard = cocina
    .locator("[data-slot='card']")
    .filter({ hasText: notes });

  await orderCard.getByRole("button", { name: "Preparar" }).click();

  await expect(mesera.getByText("Tu pedido está en preparación")).toBeVisible({
    timeout: PUSH_MS,
  });
  // The kitchen made the change and its settings keep this event quiet
  await expect(cocina.getByText("Tu pedido está en preparación")).toHaveCount(
    0
  );

  await mesera.context().close();
  await cocina.context().close();
});
