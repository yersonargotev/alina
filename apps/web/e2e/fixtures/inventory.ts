import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

const TABLE_NAME = "Artículos de inventario";

/** An inventory item's row in the desktop table on any /…/inventario page */
export function inventoryRow(page: Page, name: string) {
  return page
    .getByRole("table", { name: TABLE_NAME })
    .getByRole("row", { name });
}

/**
 * The row's cell under a column header, e.g. "Físico". Columns hidden at
 * the current viewport drop out of both lists, so the indexes line up.
 */
export async function inventoryCell(row: Locator, column: string) {
  await expect(row).toBeVisible();
  const headers = await row
    .page()
    .getByRole("table", { name: TABLE_NAME })
    .getByRole("columnheader")
    .allTextContents();
  const index = headers.findIndex((header) => header.trim() === column);
  expect(index, `inventory column "${column}"`).toBeGreaterThanOrEqual(0);
  return row.getByRole("cell").nth(index);
}

/**
 * Opens the item's detail dialog and, when given, one of the actions it
 * offers (Recibir, Retirar, Corregir inventario, Editar, Archivar).
 */
export async function openInventoryItem(
  page: Page,
  row: Locator,
  action?: string
) {
  await row.getByRole("button", { name: "Ver", exact: true }).click();
  const dialog = page.getByRole("dialog");
  if (action) {
    await dialog.getByRole("button", { name: action, exact: true }).click();
  }
  return dialog;
}
