/**
 * Flow: admin creates a user, changes its role, then bans and unbans it.
 */

import { expect, test } from "@playwright/test";

import { deleteUserByEmail } from "../../fixtures/db-helpers";
import { clickUntilVisible } from "../../fixtures/sign-in";
import { authStatePath, TEST_PASSWORD } from "../../fixtures/test-data";

const USUARIOS_URL = /\/admin\/usuarios$/;
// The role column and select show the role label.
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

  const createDialog = page.getByRole("dialog");
  await clickUntilVisible(
    page.getByRole("button", { name: "Nuevo usuario" }),
    createDialog
  );
  await createDialog.getByLabel("Nombre").fill(name);
  await createDialog.getByLabel("Email").fill(email);
  await createDialog.getByLabel("Contraseña").fill(TEST_PASSWORD);
  await createDialog.getByRole("button", { name: "Crear Usuario" }).click();
  await expect(page.getByText("Usuario creado")).toBeVisible();

  const row = page
    .getByRole("table", { name: "Usuarios" })
    .getByRole("row")
    .filter({ hasText: email });
  await expect(row).toContainText(MESERA_ROLE);

  // The row opens the manage dialog, which holds the role and account actions.
  const manage = page.getByRole("dialog", { name });
  await row.getByRole("button", { name: "Gestionar" }).click();
  const roleSelect = manage.getByRole("combobox", { name: "Cambiar rol" });
  await expect(roleSelect).toContainText(MESERA_ROLE);

  await roleSelect.click();
  await page.getByRole("option", { name: "Caja" }).click();
  await page
    .getByRole("dialog", { name: "Confirmar cambio de rol" })
    .getByRole("button", { name: "Confirmar" })
    .click();
  await expect(page.getByText("Rol actualizado")).toBeVisible();
  await expect(row).toContainText(CAJA_ROLE);

  await row.getByRole("button", { name: "Gestionar" }).click();
  await manage.getByRole("button", { name: "Bloquear" }).click();
  await page
    .getByRole("dialog", { name: "Bloquear Usuario" })
    .getByRole("button", { name: "Bloquear" })
    .click();
  await expect(row.getByText("Bloqueado")).toBeVisible();

  await row.getByRole("button", { name: "Gestionar" }).click();
  await manage.getByRole("button", { name: "Desbloquear" }).click();
  await page
    .getByRole("dialog", { name: "Desbloquear Usuario" })
    .getByRole("button", { name: "Desbloquear" })
    .click();
  await expect(page.getByText("Usuario desbloqueado")).toBeVisible();
  await expect(row.getByText("Bloqueado")).toBeHidden();
});
