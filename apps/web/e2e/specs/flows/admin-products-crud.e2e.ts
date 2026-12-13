/**
 * Flow: admin creates, edits and toggles availability for a product.
 *
 * NOTE: the current UI does not expose product deletion. Cleanup is done
 * through DB helpers so the test remains isolated.
 */

import { expect, test } from "@playwright/test";

import {
  deleteProductByName,
  findProductByName,
  loadCatalog,
} from "../../fixtures/db-helpers";
import { authStatePath } from "../../fixtures/test-data";

const PRODUCTOS_URL = /\/admin\/productos$/;
const NEW_PRODUCT_BUTTON_NAME = /Nuevo Producto/i;
const PRODUCT_PRICE_LABEL = /Precio \(USD\)/;

test.use({ storageState: authStatePath("admin") });

test("admin creates, edits and toggles availability for a product", async ({
  page,
}) => {
  const catalog = await loadCatalog();
  const productName = `E2E Producto ${Date.now()}`;
  const updatedProductName = `${productName} Editado`;

  await deleteProductByName(productName);
  await deleteProductByName(updatedProductName);

  await page.goto("/admin/productos");
  await expect(page).toHaveURL(PRODUCTOS_URL);

  await page.getByRole("button", { name: NEW_PRODUCT_BUTTON_NAME }).click();
  await page.getByLabel("Nombre").fill(productName);
  await page.getByLabel(PRODUCT_PRICE_LABEL).fill("12.50");

  await page.getByRole("combobox", { name: "Categoria" }).click();
  await page.getByRole("option", { name: catalog.categoryName }).click();

  await page.getByRole("button", { name: "Crear producto" }).click();

  await expect
    .poll(async () => Boolean(await findProductByName(productName)))
    .toBe(true);
  await expect(page.getByText(productName)).toBeVisible();

  const productCard = page.locator("[data-slot='card']").filter({
    has: page.getByText(productName),
  });

  await productCard.getByRole("button", { name: "Editar" }).click();
  await page.getByLabel("Nombre").fill(updatedProductName);
  await page.getByRole("button", { name: "Guardar cambios" }).click();

  await expect
    .poll(async () => Boolean(await findProductByName(updatedProductName)))
    .toBe(true);
  await expect(page.getByText(updatedProductName)).toBeVisible();

  const updatedProductCard = page.locator("[data-slot='card']").filter({
    has: page.getByText(updatedProductName),
  });

  await updatedProductCard.getByRole("button", { name: "Desactivar" }).click();
  await expect(updatedProductCard.getByText("No disponible")).toBeVisible();
  await expect
    .poll(
      async () => (await findProductByName(updatedProductName))?.isAvailable
    )
    .toBe(false);

  await deleteProductByName(updatedProductName);
});
