import { expect, test } from "@playwright/test";

import {
  inventoryCell,
  inventoryRow,
  openInventoryItem,
} from "../../fixtures/inventory";
import { clickUntilVisible } from "../../fixtures/sign-in";
import { authStatePath } from "../../fixtures/test-data";

test.use({ storageState: authStatePath("admin") });

test("admin receives fractional supplier packs and inspects preserved stock history", async ({
  page,
}) => {
  const name = `E2E Harina ${Date.now()}`;
  await page.goto("/admin/inventario");
  await clickUntilVisible(
    page.getByRole("button", { name: "Nuevo artículo" }),
    page.getByRole("dialog")
  );
  await page.getByLabel("Nombre", { exact: true }).fill(name);
  await page.getByLabel("Incremento permitido").fill("0.001");
  await page.getByLabel("Stock mínimo").fill("2000");
  await page.getByLabel("Nombre de unidad de compra 1").fill("Bolsa");
  await page.getByLabel("Factor de conversión 1").fill("1000");
  await page.getByRole("button", { name: "Crear artículo" }).click();
  const item = inventoryRow(page, name);
  await expect(item).toBeVisible();
  await openInventoryItem(page, item, "Recibir");
  await page.getByLabel("Cantidad recibida").fill("1.250");
  await page.getByLabel("Proveedor o referencia").fill("Proveedor E2E");
  await page.getByRole("checkbox", { name: "Costo total conocido" }).check();
  await page.getByLabel("Costo total (centavos USD)").fill("50000");
  await page.getByRole("button", { name: "Registrar recepción" }).click();
  await expect(await inventoryCell(item, "Físico")).toHaveText("1250 g");
  await expect(await inventoryCell(item, "Disponible")).toHaveText("1250 g");
  await expect(item.getByText("Bajo mínimo", { exact: true })).toBeVisible();
  await openInventoryItem(page, item);
  await expect(page.getByText("Proveedor E2E", { exact: true })).toBeVisible();
  await expect(
    page.getByText("1.25 Bolsa × 1000", { exact: true })
  ).toBeVisible();
  await expect(
    page.getByText("50000 centavos USD", { exact: true })
  ).toBeVisible();
});

test("lot eligibility stays explicit and operational users cannot see purchase costs", async ({
  page,
  browser,
}) => {
  const name = `E2E Leche ${Date.now()}`;
  const tomorrow = new Date();
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const expiry = tomorrow.toISOString().slice(0, 10);
  await page.goto("/admin/inventario");
  await clickUntilVisible(
    page.getByRole("button", { name: "Nuevo artículo" }),
    page.getByRole("dialog")
  );
  await page.getByLabel("Nombre", { exact: true }).fill(name);
  await page.getByLabel("Nombre de unidad de compra 1").fill("Envase");
  await page.getByRole("checkbox", { name: "Controlar vencimientos" }).check();
  await page.getByRole("button", { name: "Crear artículo" }).click();
  const item = inventoryRow(page, name);
  await openInventoryItem(page, item, "Recibir");
  await page.getByLabel("Cantidad recibida").fill("3");
  await page.getByLabel("Proveedor o referencia").fill("Recepción por lotes");
  await expect(
    page.getByText(
      "La fecha de vencimiento es el último día disponible en Bogotá (America/Bogota); el lote vence al comenzar el día siguiente.",
      { exact: true }
    )
  ).toBeVisible();
  await page.getByLabel("Identificación del lote 1").fill("Vencido");
  await page.getByLabel("Cantidad del lote 1 (g)").fill("1");
  await page.getByLabel("Fecha de recepción del lote 1").fill("2020-01-01");
  await page.getByLabel("Vencimiento del lote 1").fill("2020-01-02");
  await page.getByRole("button", { name: "Añadir lote" }).click();
  await page.getByLabel("Identificación del lote 2").fill("Próximo");
  await page.getByLabel("Cantidad del lote 2 (g)").fill("1");
  await page.getByLabel("Fecha de recepción del lote 2").fill("2020-01-01");
  await page.getByLabel("Vencimiento del lote 2").fill(expiry);
  await page.getByRole("button", { name: "Añadir lote" }).click();
  await page.getByLabel("Identificación del lote 3").fill("Sin fecha");
  await page.getByLabel("Cantidad del lote 3 (g)").fill("1");
  await page.getByLabel("Fecha de recepción del lote 3").fill("2020-01-01");
  await page.getByRole("button", { name: "Registrar recepción" }).click();
  await expect(await inventoryCell(item, "Físico")).toHaveText("3 g");
  await expect(await inventoryCell(item, "Disponible")).toHaveText("1 g");
  const unavailable = await inventoryCell(item, "No disponible");
  await expect(unavailable).toContainText("Vencido 1 g");
  await expect(unavailable).toContainText("Elegibilidad desconocida 1 g");
  await expect(
    item.getByText("Valoración incompleta", { exact: true })
  ).toBeVisible();
  await expect(
    item.getByText("Próximo a vencer", { exact: true })
  ).toBeVisible();

  const operationalContext = await browser.newContext({
    storageState: authStatePath("mesera"),
  });
  const operationalPage = await operationalContext.newPage();
  await operationalPage.goto("/mesera/inventario");
  const operationalItem = inventoryRow(operationalPage, name);
  await expect(await inventoryCell(operationalItem, "Disponible")).toHaveText(
    "1 g"
  );
  await expect(
    operationalPage.getByRole("button", { name: "Nuevo artículo" })
  ).toHaveCount(0);
  const operationalDetail = await openInventoryItem(
    operationalPage,
    operationalItem
  );
  await expect(
    operationalDetail.getByRole("button", { name: "Recibir" })
  ).toHaveCount(0);
  await expect(
    operationalPage
      .getByRole("region", { name: "Lotes", exact: true })
      .getByText("Elegibilidad desconocida", { exact: true })
  ).toBeVisible();
  await expect(
    operationalPage.getByText(
      "La fecha de vencimiento es el último día disponible en Bogotá (America/Bogota); el lote vence al comenzar el día siguiente.",
      { exact: true }
    )
  ).toBeVisible();
  await expect(
    operationalPage.getByText("Costo incompleto", { exact: true })
  ).toHaveCount(0);
  await expect(
    operationalPage.getByText("Valoración incompleta", { exact: true })
  ).toHaveCount(0);
  await operationalContext.close();

  await openInventoryItem(page, item, "Editar");
  await page.getByLabel("Stock mínimo").fill("2");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(item.getByText("Bajo mínimo", { exact: true })).toBeVisible();
  await openInventoryItem(page, item, "Archivar");
  await page.getByRole("button", { name: "Confirmar archivo" }).click();
  await expect(item).toHaveCount(0);
  await page.getByRole("button", { name: "Archivados" }).click();
  await expect(item.getByText("Archivado", { exact: true })).toBeVisible();
  await expect(await inventoryCell(item, "Físico")).toHaveText("3 g");
  const archivedDetail = await openInventoryItem(page, item);
  await expect(
    archivedDetail.getByRole("button", { name: "Recibir" })
  ).toHaveCount(0);
  await expect(
    page.getByText("Recepción por lotes", { exact: true })
  ).toBeVisible();
});

test("cocina records waste and admin corrects it through a linked correction", async ({
  page,
  browser,
}) => {
  const name = `E2E Merma ${Date.now()}`;
  await page.goto("/admin/inventario");
  await clickUntilVisible(
    page.getByRole("button", { name: "Nuevo artículo" }),
    page.getByRole("dialog")
  );
  await page.getByLabel("Nombre", { exact: true }).fill(name);
  await page.getByLabel("Nombre de unidad de compra 1").fill("Bolsa");
  await page.getByLabel("Factor de conversión 1").fill("1000");
  await page.getByRole("checkbox", { name: "Controlar lotes" }).check();
  await page.getByRole("button", { name: "Crear artículo" }).click();
  const item = inventoryRow(page, name);
  await openInventoryItem(page, item, "Recibir");
  await page.getByLabel("Cantidad recibida").fill("0.002");
  await page.getByLabel("Proveedor o referencia").fill("Proveedor E2E");
  await page.getByRole("checkbox", { name: "Costo total conocido" }).check();
  await page.getByLabel("Costo total (centavos USD)").fill("200");
  await page.getByLabel("Identificación del lote 1").fill("Lote A");
  await page.getByLabel("Cantidad del lote 1 (g)").fill("2");
  await page.getByLabel("Fecha de recepción del lote 1").fill("2026-01-01");
  await page.getByRole("button", { name: "Registrar recepción" }).click();
  await expect(await inventoryCell(item, "Físico")).toHaveText("2 g");

  const cocinaContext = await browser.newContext({
    storageState: authStatePath("cocina"),
  });
  const cocinaPage = await cocinaContext.newPage();
  await cocinaPage.goto("/cocina/inventario");
  const cocinaItem = inventoryRow(cocinaPage, name);
  await openInventoryItem(cocinaPage, cocinaItem, "Retirar");
  await cocinaPage.getByLabel("Motivo").click();
  await cocinaPage.getByRole("option", { name: "Consumo propio" }).click();
  await cocinaPage.getByLabel("Cantidad (g)").fill("1");
  await cocinaPage.getByRole("button", { name: "Registrar retiro" }).click();
  await expect(await inventoryCell(cocinaItem, "Físico")).toHaveText("1 g");
  await openInventoryItem(cocinaPage, cocinaItem);
  await expect(
    cocinaPage.getByText("Consumo propio", { exact: true }).first()
  ).toBeVisible();
  await expect(cocinaPage.getByText("Quedan 1 de 2 g")).toBeVisible();
  await cocinaContext.close();

  const meseraContext = await browser.newContext({
    storageState: authStatePath("mesera"),
  });
  const meseraPage = await meseraContext.newPage();
  await meseraPage.goto("/mesera/inventario");
  const meseraDetail = await openInventoryItem(
    meseraPage,
    inventoryRow(meseraPage, name)
  );
  await expect(meseraDetail).toBeVisible();
  await expect(
    meseraDetail.getByRole("button", { name: "Retirar" })
  ).toHaveCount(0);
  await meseraContext.close();

  await openInventoryItem(page, item);
  await page.getByRole("button", { name: "Corregir retiro" }).click();
  await openInventoryItem(page, item);
  await expect(page.getByText("Corregido por")).toBeVisible();
  await page.reload();
  await expect(
    await inventoryCell(inventoryRow(page, name), "Físico")
  ).toHaveText("2 g");
});
