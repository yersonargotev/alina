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
import { clickUntilVisible } from "../../fixtures/sign-in";
import { authStatePath } from "../../fixtures/test-data";

const PRODUCTOS_URL = /\/admin\/productos$/;
const NEW_PRODUCT_BUTTON_NAME = /Nuevo producto/i;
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

  const createDialog = page.getByRole("dialog");
  await clickUntilVisible(
    page.getByRole("button", { name: NEW_PRODUCT_BUTTON_NAME }),
    createDialog
  );
  await createDialog.getByLabel("Nombre", { exact: true }).fill(productName);
  await createDialog.getByLabel(PRODUCT_PRICE_LABEL).fill("12.50");

  await page.getByRole("combobox", { name: "Categoria" }).click();
  await page.getByRole("option", { name: catalog.categoryName }).click();

  await page.getByRole("button", { name: "Crear producto" }).click();

  await expect
    .poll(async () => Boolean(await findProductByName(productName)))
    .toBe(true);

  // Desktop renders the catalog as a table; the mobile cards stay hidden.
  const productRow = (name: string) =>
    page
      .getByRole("table", { name: "Productos" })
      .getByRole("row")
      .filter({ has: page.getByText(name, { exact: true }) });

  await expect(productRow(productName)).toBeVisible();
  await productRow(productName).getByRole("button", { name: "Editar" }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Nombre", { exact: true })
    .fill(updatedProductName);
  await page.getByRole("button", { name: "Guardar cambios" }).click();

  await expect
    .poll(async () => Boolean(await findProductByName(updatedProductName)))
    .toBe(true);
  const updatedProductRow = productRow(updatedProductName);
  await expect(updatedProductRow).toBeVisible();

  await updatedProductRow
    .getByRole("button", { name: `Más acciones para ${updatedProductName}` })
    .click();
  await page.getByRole("menuitem", { name: "Desactivar" }).click();
  await expect(updatedProductRow.getByText("No disponible")).toBeVisible();
  await expect
    .poll(
      async () => (await findProductByName(updatedProductName))?.isAvailable
    )
    .toBe(false);

  await deleteProductByName(updatedProductName);
});
