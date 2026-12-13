import { expect, test } from "@playwright/test";

import { authStatePath } from "../../fixtures/test-data";

test.use({ storageState: authStatePath("admin") });

test("admin establishes supported current value without rewriting an unknown receipt", async ({
  page,
}) => {
  const name = `E2E Valuation ${Date.now()}`;
  await page.goto("/admin/inventario");
  await page.getByRole("button", { name: "Nuevo artículo" }).click();
  await page.getByLabel("Nombre", { exact: true }).fill(name);
  await page.getByLabel("Nombre de unidad de compra 1").fill("g");
  await page.getByRole("button", { name: "Crear artículo" }).click();
  const item = page.getByRole("article", { name });
  await item.getByRole("button", { name: "Recibir", exact: true }).click();
  await page.getByLabel("Cantidad recibida").fill("10");
  await page.getByLabel("Proveedor o referencia").fill("Unknown receipt");
  await page.getByRole("button", { name: "Registrar recepción" }).click();
  await expect(
    item.getByText("Valoración incompleta", { exact: true })
  ).toBeVisible();
  await item.getByRole("button", { name: "Corregir inventario" }).click();
  await page.getByLabel("Tipo de corrección").click();
  await page.getByRole("option", { name: "Valoración actual" }).click();
  await page.getByLabel("Valor total actual (centavos USD)").fill("500");
  await page.getByLabel("Motivo de la corrección").fill("Supported baseline");
  await page.getByLabel("Soporte o referencia").fill("Valuation sheet 8");
  await page.getByRole("button", { name: "Revisar corrección" }).click();
  await expect(
    page.getByText("Valor: Incompleto → 500 centavos USD", { exact: true })
  ).toBeVisible();
  await page.getByRole("button", { name: "Aplicar corrección" }).click();
  await expect(item.getByText("Físico: 10 g", { exact: true })).toBeVisible();
  await expect(
    item.getByText("Valor: 500 centavos USD", { exact: true })
  ).toBeVisible();
  await item.getByRole("button", { name: "Ver detalle" }).click();
  await expect(
    page.getByText("Costo incompleto", { exact: true })
  ).toBeVisible();
  await expect(
    page.getByText("Valuation sheet 8", { exact: true })
  ).toBeVisible();
});

test("admin previews a physical count and inspects its explained adjustment", async ({
  page,
}) => {
  const name = `E2E Count ${Date.now()}`;
  await page.goto("/admin/inventario");
  await page.getByRole("button", { name: "Nuevo artículo" }).click();
  await page.getByLabel("Nombre", { exact: true }).fill(name);
  await page.getByLabel("Nombre de unidad de compra 1").fill("g");
  await page.getByRole("button", { name: "Crear artículo" }).click();
  const item = page.getByRole("article", { name });
  await item.getByRole("button", { name: "Recibir", exact: true }).click();
  await page.getByLabel("Cantidad recibida").fill("10");
  await page.getByLabel("Proveedor o referencia").fill("Receipt before count");
  await page.getByRole("button", { name: "Registrar recepción" }).click();
  await expect(item.getByText("Físico: 10 g", { exact: true })).toBeVisible();
  await item.getByRole("button", { name: "Corregir inventario" }).click();
  await page.getByLabel("Cantidad física contada (g)").fill("7");
  await page.getByLabel("Motivo de la corrección").fill("Physical discrepancy");
  await page.getByLabel("Soporte o referencia").fill("Count sheet 8");
  await page.getByRole("button", { name: "Revisar corrección" }).click();
  await expect(
    page.getByText("Físico: 10 → 7 g", { exact: true })
  ).toBeVisible();
  await page.getByRole("button", { name: "Aplicar corrección" }).click();
  await expect(item.getByText("Físico: 7 g", { exact: true })).toBeVisible();
  await item.getByRole("button", { name: "Ver detalle" }).click();
  await expect(
    page.getByText("Physical discrepancy", { exact: true })
  ).toBeVisible();
  await expect(page.getByText("Count sheet 8", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Receipt before count", { exact: true })
  ).toBeVisible();
});

test("admin corrects lot dates with before and after evidence", async ({
  page,
}) => {
  const name = `E2E Dates ${Date.now()}`;
  await page.goto("/admin/inventario");
  await page.getByRole("button", { name: "Nuevo artículo" }).click();
  await page.getByLabel("Nombre", { exact: true }).fill(name);
  await page.getByLabel("Nombre de unidad de compra 1").fill("g");
  await page.getByRole("checkbox", { name: "Controlar vencimientos" }).check();
  await page.getByRole("button", { name: "Crear artículo" }).click();
  const item = page.getByRole("article", { name });
  await item.getByRole("button", { name: "Recibir", exact: true }).click();
  await page.getByLabel("Cantidad recibida").fill("10");
  await page.getByLabel("Proveedor o referencia").fill("Original lot receipt");
  await page.getByLabel("Identificación del lote 1").fill("Dates lot");
  await page.getByLabel("Cantidad del lote 1 (g)").fill("10");
  await page.getByLabel("Fecha de recepción del lote 1").fill("2020-01-01");
  await page.getByLabel("Vencimiento del lote 1").fill("2099-01-01");
  await page.getByRole("button", { name: "Registrar recepción" }).click();
  await expect(
    item.getByText("Disponible: 10 g", { exact: true })
  ).toBeVisible();
  await item.getByRole("button", { name: "Corregir inventario" }).click();
  await page.getByLabel("Tipo de corrección").click();
  await page.getByRole("option", { name: "Fechas del lote" }).click();
  await expect(page.getByLabel("Fecha de recepción corregida")).toHaveValue(
    "2020-01-01"
  );
  await expect(page.getByLabel("Vencimiento corregido")).toHaveValue(
    "2099-01-01"
  );
  await page.getByLabel("Fecha de recepción corregida").fill("2020-01-02");
  await page.getByLabel("Vencimiento corregido").fill("2020-01-03");
  await page
    .getByLabel("Motivo de la corrección")
    .fill("Incorrect expiry transcription");
  await page.getByLabel("Soporte o referencia").fill("Lot label photograph");
  await page.getByRole("button", { name: "Revisar corrección" }).click();
  const preview = page.getByRole("region", {
    name: "Revisión de la corrección",
  });
  await expect(
    preview.getByText("Disponible: 10 → 0 g", { exact: true })
  ).toBeVisible();
  await expect(
    preview.getByText("Recepción: 2020-01-01 → 2020-01-02", { exact: true })
  ).toBeVisible();
  await expect(
    preview.getByText("Vencimiento: 2099-01-01 → 2020-01-03", { exact: true })
  ).toBeVisible();
  await page.getByRole("button", { name: "Aplicar corrección" }).click();
  await expect(item.getByText("Físico: 10 g", { exact: true })).toBeVisible();
  await expect(
    item.getByText("Disponible: 0 g", { exact: true })
  ).toBeVisible();
  await item.getByRole("button", { name: "Ver detalle" }).click();
  const corrections = page.getByRole("region", {
    name: "Correcciones",
    exact: true,
  });
  await expect(
    corrections.getByText("Recepción: 2020-01-01 → 2020-01-02", { exact: true })
  ).toBeVisible();
  await expect(
    corrections.getByText("Vencimiento: 2099-01-01 → 2020-01-03", {
      exact: true,
    })
  ).toBeVisible();
  await expect(
    corrections.getByText("Lot label photograph", { exact: true })
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Lotes", exact: true })
      .getByText("Vencido · no disponible")
  ).toBeVisible();
});
