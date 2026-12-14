import { expect, test } from "@playwright/test";

import { loadCatalog } from "../../fixtures/db-helpers";
import {
  inventoryCell,
  inventoryRow,
  openInventoryItem,
} from "../../fixtures/inventory";
import { clickUntilVisible } from "../../fixtures/sign-in";
import { authStatePath } from "../../fixtures/test-data";

test.use({ storageState: authStatePath("admin") });

test("direct stock reserves, hands over once, and refreshes another session", async ({
  page,
  browser,
}) => {
  const catalog = await loadCatalog();
  const name = `E2E Reserva ${Date.now()}`;
  await page.goto("/admin/inventario");
  await clickUntilVisible(
    page.getByRole("button", { name: "Nuevo artículo" }),
    page.getByRole("dialog")
  );
  await page.getByLabel("Nombre", { exact: true }).fill(name);
  await page.getByLabel("Nombre de unidad de compra 1").fill("Unidad");
  await page.getByRole("button", { name: "Crear artículo" }).click();
  const item = inventoryRow(page, name);
  await openInventoryItem(page, item, "Recibir");
  await page.getByLabel("Cantidad recibida").fill("300");
  await page.getByLabel("Proveedor o referencia").fill("Stock para venta");
  await page.getByRole("button", { name: "Registrar recepción" }).click();
  await expect(await inventoryCell(item, "Físico")).toHaveText("300 g");

  await page.goto("/admin/productos");
  await clickUntilVisible(
    page.getByRole("button", { name: "Nuevo producto" }),
    page.getByRole("dialog")
  );
  await page.getByLabel("Nombre", { exact: true }).fill(name);
  await page.getByLabel("Precio (USD)").fill("5");
  await page.getByRole("combobox", { name: "Categoria" }).click();
  await page.getByRole("option", { name: catalog.categoryName }).click();
  await page.getByRole("combobox", { name: "Tipo de entrega" }).click();
  await page
    .getByRole("option", { name: "Listo para entregar", exact: true })
    .click();
  await page.getByRole("button", { name: "Crear producto" }).click();
  const product = page
    .getByRole("table", { name: "Productos" })
    .getByRole("row")
    .filter({ has: page.getByText(name, { exact: true }) });
  await product
    .getByRole("button", { name: `Más acciones para ${name}` })
    .click();
  await page.getByRole("menuitem", { name: "Vincular inventario" }).click();
  await page.getByRole("combobox", { name: "Artículo físico" }).click();
  await page.getByRole("option", { name: `${name} (g)`, exact: true }).click();
  await page.getByLabel("Cantidad del artículo por unidad vendida").fill("100");
  await page
    .getByRole("button", { name: "Activar inventario compartido" })
    .click();
  await expect(
    product.getByText("Disponibles: 3", { exact: true })
  ).toBeVisible();

  const observer = await browser.newContext({
    storageState: authStatePath("cocina"),
  });
  const observerPage = await observer.newPage();
  await observerPage.goto("/cocina/inventario");
  const observed = inventoryRow(observerPage, name);
  const observedCell = (column: string) => inventoryCell(observed, column);
  await expect(await observedCell("Disponible")).toHaveText("300 g");
  await expect(
    observed.getByText("Valoración incompleta", { exact: true })
  ).toHaveCount(0);
  const waitress = await browser.newContext({
    storageState: authStatePath("mesera"),
  });
  const waitressPage = await waitress.newPage();
  await waitressPage.goto(`/mesera/nuevo-pedido?tableId=${catalog.tableId}`);
  await waitressPage.getByLabel(`Agregar ${name}`, { exact: true }).click();
  await waitressPage.getByRole("button", { name: "Crear pedido" }).click();
  await expect(waitressPage).toHaveURL(
    new RegExp(`/mesera/mesa/${catalog.tableId}$`)
  );
  await expect(await observedCell("Reservado")).toHaveText("100 g", {
    timeout: 15_000,
  });
  await expect(await observedCell("Físico")).toHaveText("300 g");
  await expect(await observedCell("Disponible")).toHaveText("200 g");
  // Hold the table's live refresh so the retry still sees the pending item
  const tableRefresh = Promise.withResolvers<boolean>();
  await waitressPage.route("**/trpc/**getByTable**", async (route) => {
    await tableRefresh.promise;
    await route.continue();
  });
  let responseLost = false;
  await waitressPage.route(
    "**/trpc/orders.markItemsDelivered*",
    async (route) => {
      if (responseLost) {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      if (!response.ok()) {
        await route.fulfill({ response });
        return;
      }
      responseLost = true;
      await route.abort("failed");
    }
  );
  const order = waitressPage
    .locator("[data-slot='card']")
    .filter({ hasText: name });
  await order
    .getByRole("button", { name: `Entregar ${name}`, exact: true })
    .click();
  await expect(await observedCell("Físico")).toHaveText("200 g", {
    timeout: 15_000,
  });
  await expect(await observedCell("Reservado")).toHaveText("0 g");
  await expect(await observedCell("Disponible")).toHaveText("200 g");
  expect(responseLost).toBe(true);
  await order
    .getByRole("button", { name: `Entregar ${name}`, exact: true })
    .click();
  tableRefresh.resolve(true);
  await expect(order.getByText("Entregado", { exact: true })).toBeVisible();
  await openInventoryItem(observerPage, observed);
  await expect(
    observerPage.getByText("Entrega de pedido: −100 g", { exact: true })
  ).toBeVisible();
  await expect(
    observerPage.getByText("Entrega de pedido: −100 g", { exact: true })
  ).toHaveCount(1);
  await observer.close();
  await waitress.close();
});
