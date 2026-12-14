import { expect, test } from "@playwright/test";

import { loadCatalog } from "../../fixtures/db-helpers";
import {
  inventoryCell,
  inventoryRow,
  openInventoryItem,
} from "../../fixtures/inventory";
import { clickUntilVisible } from "../../fixtures/sign-in";
import { authStatePath } from "../../fixtures/test-data";

const OPENING_CASH_LABEL = /Fondo inicial/;
const CONFIRM_WITHOUT_ADVANCE = /Confirmar sin abono/;
const MESERA_ENCARGO_URL = /\/mesera\/encargo\//;
const CAJA_ENCARGO_DETAIL_URL = /\/caja\/encargo\/[0-9a-f-]+/i;

test.describe.configure({ timeout: 120_000 });
test.use({ storageState: authStatePath("admin") });

function daysFromToday(days: number) {
  const date = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

async function ensureOpenShift(page: import("@playwright/test").Page) {
  await page.goto("/caja/cierre");
  const openButton = page.getByRole("button", { name: "Abrir turno" });
  const expectedCash = page.getByText("Efectivo esperado en caja");
  await expect(openButton.or(expectedCash)).toBeVisible();
  if (await openButton.isVisible()) {
    await page.getByLabel(OPENING_CASH_LABEL).fill("0");
    await openButton.click();
  }
  await expect(expectedCash).toBeVisible();
}

async function createMappedProduct(
  page: import("@playwright/test").Page,
  name: string
) {
  const catalog = await loadCatalog();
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
  await page.getByLabel("Cantidad recibida").fill("5");
  await page.getByLabel("Proveedor o referencia").fill("Stock encargo");
  await page.getByRole("button", { name: "Registrar recepción" }).click();
  await expect(await inventoryCell(item, "Físico")).toHaveText("5 g");

  await page.goto("/admin/productos");
  await clickUntilVisible(
    page.getByRole("button", { name: "Nuevo producto" }),
    page.getByRole("dialog")
  );
  await page.getByLabel("Nombre", { exact: true }).fill(name);
  await page.getByLabel("Precio (USD)").fill("8");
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
  await page.getByLabel("Cantidad del artículo por unidad vendida").fill("1");
  await page
    .getByRole("button", { name: "Activar inventario compartido" })
    .click();
  await expect(
    product.getByText("Disponibles: 5", { exact: true })
  ).toBeVisible();
}

test("pickup remainder is collected by caja and mesera completes after payment", async ({
  page,
  browser,
}) => {
  const name = `E2E Recoger ${Date.now()}`;
  await page.goto("/admin");
  await createMappedProduct(page, name);

  const waitress = await browser.newContext({
    storageState: authStatePath("mesera"),
  });
  const waitressPage = await waitress.newPage();
  await waitressPage.goto("/mesera/nuevo-encargo");
  await waitressPage.getByLabel("Nombre del cliente").fill(name);
  await waitressPage.getByLabel("Teléfono").fill("3101110019");
  await waitressPage.getByLabel("Fecha de cumplimiento").fill(daysFromToday(7));
  await waitressPage.getByRole("button", { name: "Recoger en tienda" }).click();
  await waitressPage.getByLabel(`Agregar ${name}`, { exact: true }).click();
  await waitressPage
    .getByRole("button", { name: CONFIRM_WITHOUT_ADVANCE })
    .click();
  await expect(waitressPage).toHaveURL(MESERA_ENCARGO_URL);
  await expect(waitressPage.getByText("Entrega pendiente")).toBeVisible();
  await expect(waitressPage.getByText("Saldo pendiente")).toBeVisible();
  await expect(
    waitressPage.getByRole("button", { name: "Completar entrega" })
  ).toBeDisabled();

  const kitchen = await browser.newContext({
    storageState: authStatePath("cocina"),
  });
  const kitchenPage = await kitchen.newPage();
  await kitchenPage.goto("/cocina/encargos");
  await kitchenPage.getByRole("link", { name }).click();
  await kitchenPage
    .getByRole("button", { name: "Programar preparación" })
    .click();
  await expect(kitchenPage.getByText("Listo", { exact: true })).toBeVisible();

  const cashier = await browser.newContext({
    storageState: authStatePath("caja"),
  });
  const cashierPage = await cashier.newPage();
  await ensureOpenShift(cashierPage);
  await cashierPage.goto("/caja/encargos");
  await cashierPage.getByRole("link", { name }).click();
  await expect(
    cashierPage.getByRole("button", { name: "Registrar cobro" })
  ).toBeEnabled();
  await cashierPage.getByLabel("Monto a cobrar").fill("3");
  await cashierPage.getByRole("button", { name: "Registrar cobro" }).click();
  await expect(cashierPage.getByText("Adelanto registrado")).toBeVisible();
  await waitressPage.reload();
  await expect(
    waitressPage.getByRole("button", { name: "Completar entrega" })
  ).toBeDisabled();
  await cashierPage.getByLabel("Monto a cobrar").fill("5");
  await cashierPage.getByRole("button", { name: "Registrar cobro" }).click();
  await expect(cashierPage.getByText("Saldo cobrado")).toBeVisible();

  await waitressPage.reload();
  await waitressPage.getByRole("button", { name: "Completar entrega" }).click();
  await expect(waitressPage.getByText("Entregado al cliente")).toBeVisible();
  await cashierPage.reload();
  await expect(cashierPage.getByText("Entregado al cliente")).toBeVisible();
  await expect(cashierPage.getByText("Cobro $3.00")).toBeVisible();
  await expect(cashierPage.getByText("Cobro $5.00")).toBeVisible();
  await waitress.close();
  await kitchen.close();
  await cashier.close();
});

test("home dispatch stays unpaid until caja records collection and a second session sees the history", async ({
  page,
  browser,
}) => {
  const name = `E2E Domicilio ${Date.now()}`;
  await page.goto("/admin");
  await createMappedProduct(page, name);

  const waitress = await browser.newContext({
    storageState: authStatePath("mesera"),
  });
  const waitressPage = await waitress.newPage();
  await waitressPage.goto("/mesera/nuevo-encargo");
  await waitressPage.getByLabel("Nombre del cliente").fill(name);
  await waitressPage.getByLabel("Teléfono").fill("3101110020");
  await waitressPage.getByLabel("Fecha de cumplimiento").fill(daysFromToday(8));
  await waitressPage
    .getByRole("button", { name: "Domicilio", exact: true })
    .click();
  await waitressPage.getByLabel("Dirección").fill("Calle 10 #20-30");
  await waitressPage.getByLabel(`Agregar ${name}`, { exact: true }).click();
  await waitressPage
    .getByRole("button", { name: CONFIRM_WITHOUT_ADVANCE })
    .click();
  await expect(waitressPage).toHaveURL(MESERA_ENCARGO_URL);

  const kitchen = await browser.newContext({
    storageState: authStatePath("cocina"),
  });
  const kitchenPage = await kitchen.newPage();
  await kitchenPage.goto("/cocina/encargos");
  await kitchenPage.getByRole("link", { name }).click();
  await kitchenPage
    .getByRole("button", { name: "Programar preparación" })
    .click();
  await expect(kitchenPage.getByText("Listo", { exact: true })).toBeVisible();

  await waitressPage.reload();
  await waitressPage
    .getByRole("button", { name: "Despachar a domicilio" })
    .click();
  await expect(
    waitressPage.getByText("Despachado, sin entregar")
  ).toBeVisible();
  await expect(
    waitressPage.getByRole("button", { name: "Completar entrega" })
  ).toBeDisabled();

  const cashier = await browser.newContext({
    storageState: authStatePath("caja"),
  });
  const cashierPage = await cashier.newPage();
  await ensureOpenShift(cashierPage);
  await cashierPage.goto("/caja/encargos");
  await cashierPage.getByRole("link", { name }).click();
  await cashierPage
    .getByRole("button", { name: "Recaudador a domicilio" })
    .click();
  await cashierPage.getByLabel("Recaudador").fill("Ana domicilio");
  await cashierPage.getByLabel("Monto a cobrar").fill("8");
  await expect(
    cashierPage.getByRole("button", { name: "Registrar cobro" })
  ).toBeEnabled();
  await cashierPage.getByRole("button", { name: "Registrar cobro" }).click();
  await expect(cashierPage.getByText("Saldo cobrado")).toBeVisible();
  await expect(cashierPage.getByText("Ana domicilio")).toBeVisible();
  await expect(
    cashierPage.getByRole("button", { name: "Completar entrega" })
  ).toHaveCount(0);

  await waitressPage.reload();
  await waitressPage.getByRole("button", { name: "Completar entrega" }).click();
  await expect(waitressPage.getByText("Entregado al cliente")).toBeVisible();

  const observer = await browser.newContext({
    storageState: authStatePath("caja"),
  });
  const observerPage = await observer.newPage();
  await observerPage.goto("/caja/encargos");
  await observerPage.getByRole("link", { name }).click();
  await expect(observerPage).toHaveURL(CAJA_ENCARGO_DETAIL_URL);
  await expect(
    observerPage.getByText("Despacho y entrega al cliente")
  ).toBeVisible();
  await expect(
    observerPage.getByText("Entregado al cliente", { exact: true })
  ).toBeVisible();
  await expect(observerPage.getByText("Despacho a domicilio")).toBeVisible();
  await expect(
    observerPage.getByText("Entrega al cliente", { exact: true })
  ).toBeVisible();
  await expect(observerPage.getByText("Ana domicilio")).toBeVisible();
  await waitress.close();
  await kitchen.close();
  await cashier.close();
  await observer.close();
});

test("caja revises a paid pickup and executes the resulting refund", async ({
  page,
  browser,
}) => {
  const name = `E2E Revisión ${Date.now()}`;
  await page.goto("/admin");
  await createMappedProduct(page, name);
  await ensureOpenShift(page);

  const waitress = await browser.newContext({
    storageState: authStatePath("mesera"),
  });
  const waitressPage = await waitress.newPage();
  await waitressPage.goto("/mesera/nuevo-encargo");
  await waitressPage.getByLabel("Nombre del cliente").fill(name);
  await waitressPage.getByLabel("Teléfono").fill("3101110021");
  await waitressPage.getByLabel("Fecha de cumplimiento").fill(daysFromToday(9));
  await waitressPage.getByRole("button", { name: "Recoger en tienda" }).click();
  await waitressPage.getByLabel(`Agregar ${name}`, { exact: true }).click();
  await waitressPage.getByLabel(`Agregar ${name}`, { exact: true }).click();
  await waitressPage
    .getByRole("button", { name: CONFIRM_WITHOUT_ADVANCE })
    .click();
  await expect(waitressPage).toHaveURL(MESERA_ENCARGO_URL);

  await page.goto("/caja/encargos");
  await page.getByRole("link", { name }).click();
  await page.getByLabel("Monto a cobrar").fill("16");
  await page.getByRole("button", { name: "Registrar cobro" }).click();
  await expect(page.getByText("Saldo cobrado")).toBeVisible();

  await page.getByLabel(new RegExp(`^2 × ${name}`)).fill("1");
  await page.getByRole("button", { name: "Cotizar revisión" }).click();
  await expect(page.getByText("Antes y después")).toBeVisible();
  await page.getByRole("button", { name: "Aceptar revisión" }).click();
  await expect(page.getByText("Revisión aceptada")).toBeVisible();
  await expect(page.getByText("Autorizaciones y liquidación")).toBeVisible();
  await page
    .locator("#encargo-authorize-reason")
    .fill("Sobró una unidad después del cobro");
  await page.getByRole("button", { name: "Actualizar autorización" }).click();
  await expect(
    page.getByText("Autorización actualizada. Caja debe ejecutarla.")
  ).toBeVisible();
  await expect(page.getByText("Pendiente de caja")).toBeVisible();
  await page.getByRole("button", { name: "Ejecutar devolución" }).click();
  await expect(page.getByText("Devolución ejecutada")).toBeVisible();

  const observer = await browser.newContext({
    storageState: authStatePath("caja"),
  });
  const observerPage = await observer.newPage();
  await observerPage.goto("/caja/encargos");
  await observerPage.getByRole("link", { name }).click();
  await expect(observerPage).toHaveURL(CAJA_ENCARGO_DETAIL_URL);
  await expect(observerPage.getByText("Devolución $8.00")).toBeVisible();
  await waitress.close();
  await observer.close();
});
