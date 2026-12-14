/**
 * Flow: a change made in one session reaches a live screen in another
 * session without reloading.
 */

import { expect, test } from "@playwright/test";

import { loadCatalog } from "../../fixtures/db-helpers";
import { authStatePath } from "../../fixtures/test-data";

const LIVE_REFRESH_MS = 7000;

test("admin sees a new mesera order within the polling interval", async ({
  browser,
}) => {
  const catalog = await loadCatalog();

  const observer = await browser.newContext({
    storageState: authStatePath("admin"),
  });
  const observerPage = await observer.newPage();
  await observerPage.goto("/admin/ordenes");
  await expect(
    observerPage.getByRole("heading", { name: /^Pendientes/ })
  ).toBeVisible();
  const productOrders = observerPage
    .locator("[data-slot='card']")
    .filter({ hasText: catalog.productName });
  const ordersBefore = await productOrders.count();

  const waitress = await browser.newContext({
    storageState: authStatePath("mesera"),
  });
  const waitressPage = await waitress.newPage();
  await waitressPage.goto(`/mesera/nuevo-pedido?tableId=${catalog.tableId}`);
  await waitressPage.getByLabel(`Agregar ${catalog.productName}`).click();
  await waitressPage.getByRole("button", { name: "Crear Pedido" }).click();
  await expect(waitressPage).toHaveURL(
    new RegExp(`/mesera/mesa/${catalog.tableId}$`)
  );

  await expect(productOrders).toHaveCount(ordersBefore + 1, {
    timeout: LIVE_REFRESH_MS,
  });

  await waitress.close();
  await observer.close();
});
