/**
 * Flow: mesera creates an order from the real UI.
 */

import { expect, test } from "@playwright/test";

import { loadCatalog } from "../../fixtures/db-helpers";
import { authStatePath } from "../../fixtures/test-data";

const TABLE_DETAIL_URL = /\/mesera\/mesa\//;

test.use({ storageState: authStatePath("mesera") });

test("mesera creates an order on the first available table", async ({
  page,
}) => {
  const catalog = await loadCatalog();

  await page.goto("/mesera");
  await page
    .getByRole("button", { name: new RegExp(catalog.tableLabel) })
    .click();
  await expect(page).toHaveURL(TABLE_DETAIL_URL);

  await page.getByRole("button", { name: "Nuevo Pedido" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/mesera/nuevo-pedido\\?tableId=${catalog.tableId}$`)
  );

  await page.getByLabel(`Agregar ${catalog.productName}`).click();
  await page.getByRole("button", { name: "Crear Pedido" }).click();

  await expect(page).toHaveURL(new RegExp(`/mesera/mesa/${catalog.tableId}$`));
  await expect(
    page
      .locator("[data-slot='card']")
      .filter({
        hasText: catalog.productName,
      })
      .first()
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: catalog.tableLabel })
  ).toBeVisible();
});
