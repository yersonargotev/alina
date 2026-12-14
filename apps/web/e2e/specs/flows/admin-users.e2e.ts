/**
 * Flow: admin creates a user, changes its role, then bans and unbans it.
 */

import { expect, test } from "@playwright/test";

import { deleteUserByEmail } from "../../fixtures/db-helpers";
import { authStatePath, TEST_PASSWORD } from "../../fixtures/test-data";

const USUARIOS_URL = /\/admin\/usuarios$/;
// The role select shows the stored role value.
const MESERA_ROLE = /mesera/i;
const CAJA_ROLE = /caja/i;

const uniqueSuffix = Date.now();
const name = `E2E Usuario ${uniqueSuffix}`;
const email = `e2e-${uniqueSuffix}@example.test`;

test.use({ storageState: authStatePath("admin") });

test.afterEach(async () => {
  await deleteUserByEmail(email);
});

test("admin creates a user, changes its role, bans and unbans it", async ({
  page,
}) => {
  await page.goto("/admin/usuarios");
  await expect(page).toHaveURL(USUARIOS_URL);

  await page.getByRole("button", { name: "Crear Usuario" }).click();
  const createDialog = page.getByRole("dialog");
  await createDialog.getByLabel("Nombre").fill(name);
  await createDialog.getByLabel("Email").fill(email);
  await createDialog.getByLabel("Contraseña").fill(TEST_PASSWORD);
  await createDialog.getByRole("button", { name: "Crear Usuario" }).click();
  await expect(page.getByText("Usuario creado")).toBeVisible();

  const card = page
    .locator("[data-slot='card']")
    .filter({ has: page.getByText(email) });
  const roleSelect = card.getByRole("combobox", { name: "Cambiar rol" });
  await expect(roleSelect).toContainText(MESERA_ROLE);

  await roleSelect.click();
  await page.getByRole("option", { name: "Caja" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirmar" })
    .click();
  await expect(page.getByText("Rol actualizado")).toBeVisible();
  await expect(roleSelect).toContainText(CAJA_ROLE);

  await card.getByRole("button", { name: `Acciones para ${name}` }).click();
  await page.getByRole("menuitem", { name: "Bloquear" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Bloquear" })
    .click();
  await expect(card.getByText("Bloqueado")).toBeVisible();

  await card.getByRole("button", { name: `Acciones para ${name}` }).click();
  await page.getByRole("menuitem", { name: "Desbloquear" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Desbloquear" })
    .click();
  await expect(page.getByText("Usuario desbloqueado")).toBeVisible();
  await expect(card.getByText("Bloqueado")).toBeHidden();
});
