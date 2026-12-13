import { expect, test } from "@playwright/test";

import { authStatePath } from "../../fixtures/test-data";

test.use({ storageState: authStatePath("admin") });

test("admin reviews the inventory cutover without treating kitchen counters as ingredients", async ({
  page,
}) => {
  await page.goto("/admin/inventario");
  await expect(
    page.getByRole("heading", { name: "Corte de inventario" })
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByText("El contador de cocina no representa insumos", {
      exact: false,
    })
  ).toBeVisible();
  await expect(
    page.getByText(
      "Restaurar una copia anterior de la base de datos no es un rollback de la aplicación.",
      { exact: true }
    )
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cerrar corte" })
  ).toBeVisible();
});
