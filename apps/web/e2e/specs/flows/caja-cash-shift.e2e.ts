/**
 * Flow: caja opens a shift, charges an order, and closes with no difference.
 */

import { expect, test } from "@playwright/test";

import { loadCatalog, seedOrder } from "../../fixtures/db-helpers";
import { authStatePath } from "../../fixtures/test-data";

const CIERRE_URL = /\/caja\/cierre$/;
// Anchored: the "Listos para cobrar" filter pill also says "cobrar"
const CHARGE_BUTTON_NAME = /^Cobrar \$/;
const CIERRE_HEADING_NAME = /Cierre de caja/;
const OPENING_CASH_LABEL = /Fondo inicial/;
const COUNTED_CASH_LABEL = /Conteo de efectivo/;

test.use({ storageState: authStatePath("caja") });

test("caja abre turno, cobra en efectivo y cierra sin diferencias", async ({
  page,
}) => {
  const catalog = await loadCatalog();
  await seedOrder({
    deliveryStatus: "delivered",
    preparationStatus: "ready",
    status: "delivered",
  });

  // 1. Open shift with $100.00 float
  await page.goto("/caja/cierre");
  await expect(page).toHaveURL(CIERRE_URL);
  await expect(
    page.getByRole("heading", { name: CIERRE_HEADING_NAME })
  ).toBeVisible();

  await page.getByLabel(OPENING_CASH_LABEL).fill("100");
  await page.getByRole("button", { name: "Abrir turno" }).click();
  await expect(page.getByText("Efectivo esperado en caja")).toBeVisible();
  await expect(
    page.getByRole("paragraph").filter({ hasText: "$100.00" })
  ).toBeVisible();

  // 2. Charge the seeded order in cash (default payment method)
  await page.goto("/caja");
  await expect(page.getByText("Listos para cobrar (1)")).toBeVisible();
  await page.getByRole("button", { name: CHARGE_BUTTON_NAME }).click();
  await expect(page.getByText("Pago registrado")).toBeVisible();

  // 3. Expected now includes the order total
  const expectedCents = 10_000 + catalog.productPrice;
  const expectedPesos = (expectedCents / 100).toFixed(2);

  await page.goto("/caja/cierre");
  await expect(page.getByText("Efectivo esperado en caja")).toBeVisible();
  await expect(page.getByText(`$${expectedPesos}`)).toBeVisible();

  // 4. Close with the exact count
  await page
    .getByLabel(COUNTED_CASH_LABEL)
    .fill((expectedCents / 100).toString());
  await page.getByRole("button", { name: "Cerrar turno" }).click();
  await expect(page.getByText("sin diferencias")).toBeVisible();

  // 5. Closed shift appears in history
  await expect(
    page.getByRole("heading", { name: "Historial de cierres" })
  ).toBeVisible();
  await expect(
    page
      .getByRole("table", { name: "Historial de cierres" })
      .getByText("Exacto")
  ).toBeVisible();
});
