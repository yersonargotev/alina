/**
 * Flow: a change made in one session reaches live screens in other sessions
 * without reloading, pushed through the realtime hub.
 */

import { expect, test } from "@playwright/test";
import type { Browser, Page, WebSocketRoute } from "@playwright/test";

import { loadCatalog } from "../../fixtures/db-helpers";
import { clickUntilVisible } from "../../fixtures/sign-in";
import { authStatePath } from "../../fixtures/test-data";
import type { Role } from "../../fixtures/test-data";

/** About a second for the push, plus the refetch it triggers */
const PROFILE_MENU_NAME = /^Perfil de /;
const PUSH_MS = 2000;
/** Longer than a push takes, so a missing update is not just a slow one */
const NO_PUSH_MS = 3000;

type Catalog = Awaited<ReturnType<typeof loadCatalog>>;

const openAs = async (browser: Browser, role: Role, path: string) => {
  const context = await browser.newContext({
    storageState: authStatePath(role),
  });
  const page = await context.newPage();
  await page.goto(path);
  return page;
};

/** The admin's live orders once loaded, whether or not there are any */
const adminOrdersTable = (page: Page) =>
  page.getByRole("table", { name: "Órdenes activas" });

const adminOrdersLoaded = (page: Page) =>
  expect(
    adminOrdersTable(page).or(
      page
        .getByText("No hay órdenes activas en este momento")
        .filter({ visible: true })
    )
  ).toBeVisible();

/** Desktop rows; the Productos column shows at the e2e viewport (xl) */
const ordersFor = (page: Page, catalog: Catalog) =>
  adminOrdersTable(page)
    .getByRole("row")
    .filter({ hasText: catalog.productName });

const createOrderAsMesera = async (browser: Browser, catalog: Catalog) => {
  const page = await openAs(
    browser,
    "mesera",
    `/mesera/nuevo-pedido?tableId=${catalog.tableId}`
  );
  await page.getByLabel(`Agregar ${catalog.productName}`).click();
  await page.getByRole("button", { name: "Crear pedido" }).click();
  await expect(page).toHaveURL(new RegExp(`/mesera/mesa/${catalog.tableId}$`));
  await page.context().close();
};

/** Opens a socket from the page and reports whether the hub accepted it */
const tryRealtimeSocket = (page: Page) =>
  page.evaluate(async () => {
    const outcome = Promise.withResolvers<"open" | "refused">();
    const socket = new WebSocket(
      `${window.location.origin.replace("http", "ws")}/realtime`
    );
    socket.addEventListener("open", () => {
      socket.close();
      outcome.resolve("open");
    });
    socket.addEventListener("close", () => outcome.resolve("refused"));
    return await outcome.promise;
  });

test("a new mesera order reaches the admin's screen within about a second", async ({
  browser,
}) => {
  const catalog = await loadCatalog();
  const admin = await openAs(browser, "admin", "/admin/ordenes");
  await adminOrdersLoaded(admin);
  const before = await ordersFor(admin, catalog).count();

  await createOrderAsMesera(browser, catalog);

  await expect(ordersFor(admin, catalog)).toHaveCount(before + 1, {
    timeout: PUSH_MS,
  });

  await admin.context().close();
});

test("a store setting changed by the admin reaches the cashier's screen within about a second", async ({
  browser,
}) => {
  const admin = await openAs(browser, "admin", "/admin/ordenes");
  const adminToggle = admin.getByRole("switch", {
    name: "Caja gestiona entregas",
  });
  const cashier = await openAs(browser, "caja", "/caja");
  // The cashier's switch lives in the profile menu; keep it open to watch it.
  const cashierToggle = cashier.getByRole("menuitemcheckbox", {
    name: "Gestionar entregas",
  });
  await clickUntilVisible(
    cashier.getByRole("button", { name: PROFILE_MENU_NAME }),
    cashierToggle
  );
  await expect(adminToggle).toBeEnabled();
  await expect(cashierToggle).toBeEnabled();
  const wasOn = await adminToggle.isChecked();
  await expect(cashierToggle).toBeChecked({ checked: wasOn });

  await adminToggle.click();
  await expect(cashierToggle).toBeChecked({
    checked: !wasOn,
    timeout: PUSH_MS,
  });

  await adminToggle.click();
  await expect(cashierToggle).toBeChecked({ checked: wasOn, timeout: PUSH_MS });

  await admin.context().close();
  await cashier.context().close();
});

test("the hub refuses a live-update socket without a session", async ({
  browser,
}) => {
  const anonymous = await browser.newContext();
  const anonymousPage = await anonymous.newPage();
  await anonymousPage.goto("/login");
  const signedIn = await openAs(browser, "cocina", "/cocina");

  expect(await tryRealtimeSocket(anonymousPage)).toBe("refused");
  expect(await tryRealtimeSocket(signedIn)).toBe("open");

  await anonymous.close();
  await signedIn.context().close();
});

test("after a dropped connection the screen reconnects and catches up", async ({
  browser,
}) => {
  const catalog = await loadCatalog();
  const context = await browser.newContext({
    storageState: authStatePath("admin"),
  });
  const admin = await context.newPage();
  const connections: WebSocketRoute[] = [];
  // Until the drop, every event is lost, as on a dying network
  let losingEvents = true;
  await admin.routeWebSocket("**/realtime", (socket) => {
    const hub = socket.connectToServer();
    hub.onMessage((message) => {
      if (!losingEvents) {
        socket.send(message);
      }
    });
    connections.push(socket);
  });
  await admin.goto("/admin/ordenes");
  await adminOrdersLoaded(admin);
  await expect.poll(() => connections.length).toBeGreaterThan(0);
  const before = await ordersFor(admin, catalog).count();

  await createOrderAsMesera(browser, catalog);
  await admin.waitForTimeout(NO_PUSH_MS);
  await expect(ordersFor(admin, catalog)).toHaveCount(before);

  losingEvents = false;
  const opened = connections.length;
  await connections.at(-1)?.close();

  await expect.poll(() => connections.length).toBeGreaterThan(opened);
  await expect(ordersFor(admin, catalog)).toHaveCount(before + 1, {
    timeout: PUSH_MS,
  });

  await context.close();
});
