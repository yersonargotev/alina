/**
 * Flow: cocina processes a pending order item through preparing -> ready.
 */

import { expect, test } from "@playwright/test";

import {
  countItemsWithStatus,
  loadCatalog,
  seedOrder,
} from "../../fixtures/db-helpers";
import { authStatePath } from "../../fixtures/test-data";

test.use({ storageState: authStatePath("cocina") });

test("cocina marks a pending item as ready", async ({ page }) => {
  const catalog = await loadCatalog();
  const notes = `Cocina ${Date.now()}`;
  const { orderId } = await seedOrder({
    notes,
    preparationStatus: "pending",
    status: "pending",
  });

  await page.goto("/cocina");

  // The item note tells this ticket apart; it follows the order across lanes
  const orderCard = page.getByRole("article").filter({ hasText: notes });

  await expect(orderCard).toBeVisible();
  await expect(orderCard.getByText(catalog.productName)).toBeVisible();
  await expect(
    orderCard.getByRole("heading", { name: catalog.tableLabel })
  ).toBeVisible();

  await orderCard.getByRole("button", { name: "Preparar" }).click();
  await expect.poll(() => countItemsWithStatus(orderId, "preparing")).toBe(1);
  await expect(orderCard.getByRole("button", { name: "Listo" })).toBeVisible();

  await orderCard.getByRole("button", { name: "Listo" }).click();
  const obtained = page.getByLabel("Cantidad obtenida");
  if (await obtained.isVisible().catch(() => false)) {
    await obtained.fill(String(1));
    await page.getByRole("button", { name: "Registrar obtenido" }).click();
  }

  await expect.poll(() => countItemsWithStatus(orderId, "ready")).toBe(1);
});
