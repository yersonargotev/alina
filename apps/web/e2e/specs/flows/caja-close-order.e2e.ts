/**
 * Flow: caja charges a delivered order and verifies it in history.
 */

import { expect, test } from "@playwright/test";

import { loadCatalog, seedOrder } from "../../fixtures/db-helpers";
import { authStatePath } from "../../fixtures/test-data";

const HISTORIAL_URL = /\/caja\/historial$/;
// Anchored: the "Listos para cobrar" filter pill also says "cobrar"
const CHARGE_BUTTON_NAME = /^Cobrar \$/;
const CARD_PAYMENT_METHOD_NAME = /Tarjeta/i;

test.use({ storageState: authStatePath("caja") });

test("caja processes payment and closes an order", async ({ page }) => {
  const catalog = await loadCatalog();
  await seedOrder({
    deliveryStatus: "delivered",
    preparationStatus: "ready",
    status: "delivered",
  });

  await page.goto("/caja");

  await expect(page.getByText("Listos para cobrar (1)")).toBeVisible();
  await expect(page.getByText(catalog.tableLabel)).toBeVisible();

  await page.getByRole("button", { name: CARD_PAYMENT_METHOD_NAME }).click();
  await page.getByRole("button", { name: CHARGE_BUTTON_NAME }).click();

  await expect(page.getByText("Pago registrado")).toBeVisible();

  await page.goto("/caja/historial");
  await expect(page).toHaveURL(HISTORIAL_URL);
  const newestReceipt = page
    .getByRole("table", { name: "Pedidos pagados" })
    .getByRole("row")
    .filter({ hasText: catalog.productName })
    .first();
  await expect(newestReceipt.getByText(catalog.tableLabel)).toBeVisible();
  await expect(newestReceipt.getByText(catalog.productName)).toBeVisible();
});
