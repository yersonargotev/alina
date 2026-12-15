import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { CalendarClock, ChefHat, Package, Plus } from "lucide-react";

import { installJsdom } from "@/test/jsdom";

import type { ShellNav } from "./nav";
import { RAIL_PINNED_KEY } from "./nav";

installJsdom(undefined, "http://localhost/");

const signOut = mock(() => Promise.resolve());

mock.module("@/components/notification-bell", () => ({
  NotificationBell: () => <div>Bell</div>,
}));
mock.module("@/components/theme-toggle", () => ({
  ThemeToggle: () => <div>Theme</div>,
}));
mock.module("@/lib/auth-client", () => ({
  authClient: { signOut },
}));

let connectedApps = [
  {
    clientId: "claude",
    name: "Claude",
    connectedAt: "2026-12-01T10:00:00.000Z",
    lastUsedAt: "2026-12-14T09:30:00.000Z",
  },
];
const revokeApp = mock((input: { clientId: string }) => {
  connectedApps = connectedApps.filter(
    (app) => app.clientId !== input.clientId
  );
  return Promise.resolve(input);
});
mock.module("@/utils/trpc", () => ({
  useTRPC: () => ({
    connectedApps: {
      list: {
        queryKey: () => ["connectedApps.list"],
        queryOptions: () => ({
          queryKey: ["connectedApps.list"],
          queryFn: () => connectedApps,
        }),
      },
      revoke: {
        mutationOptions: (options: object) => ({
          ...options,
          mutationFn: revokeApp,
        }),
      },
    },
  }),
}));

// React DOM detects input events when it loads, so it (and everything that
// imports it) must load after jsdom is installed.
const {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} = await import("@tanstack/react-router");
const { cleanup, fireEvent, render, waitFor, within } =
  await import("@testing-library/react");
const { QueryClient, QueryClientProvider } =
  await import("@tanstack/react-query");
const { AppShell } = await import("./app-shell");

const NAV: ShellNav = {
  primary: { icon: Plus, label: "Nuevo encargo", to: "/caja/nuevo-encargo" },
  groups: [
    {
      label: "Turno",
      tone: "brand",
      items: [
        { count: 3, exact: true, icon: ChefHat, label: "Cobrar", to: "/caja" },
        { icon: CalendarClock, label: "Encargos", to: "/caja/encargos" },
      ],
    },
    {
      label: "Inventario",
      tone: "success",
      items: [{ icon: Package, label: "Inventario", to: "/caja/inventario" }],
    },
  ],
};

const renderShell = (path: string) => {
  const rootRoute = createRootRoute({
    component: () => (
      <AppShell
        areaLabel="Caja"
        nav={NAV}
        user={{ email: "caja@alina.com", name: "Sofía Caja" }}
      >
        <p>Contenido</p>
      </AppShell>
    ),
  });
  const routes = ["/caja", "/caja/encargos", "/caja/inventario"].map((p) =>
    createRoute({ getParentRoute: () => rootRoute, path: p })
  );
  const router = createRouter({
    history: createMemoryHistory({ initialEntries: [path] }),
    routeTree: rootRoute.addChildren(routes),
  });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
};

const rail = async (view: ReturnType<typeof render>) =>
  within(await view.findByRole("complementary", { name: "Navegación" }));

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("AppShell", () => {
  it("marks only the section that owns the URL as current", async () => {
    const view = renderShell("/caja/encargos");
    const links = await rail(view);

    const encargos = await links.findByRole("link", { name: /Encargos/ });
    expect(encargos.getAttribute("aria-current")).toBe("page");
    // "/caja" is exact, so the Encargos URL does not also activate Cobrar
    const cobrar = links.getByRole("link", { name: /Cobrar/ });
    expect(cobrar.getAttribute("aria-current")).toBeNull();
  });

  it("filters sections by the rail search and drops empty groups", async () => {
    const view = renderShell("/caja");
    const links = await rail(view);
    await links.findByRole("link", { name: /Cobrar/ });

    fireEvent.change(links.getByRole("searchbox", { name: "Buscar sección" }), {
      target: { value: "inven" },
    });
    await waitFor(() => {
      expect(links.queryByRole("link", { name: /Cobrar/ })).toBeNull();
    });
    expect(links.getByRole("link", { name: /Inventario/ })).toBeTruthy();
    expect(links.queryByText("Turno")).toBeNull();
  });

  it("pins the rail open and remembers it on this device", async () => {
    const view = renderShell("/caja");
    const pin = await (
      await rail(view)
    ).findByRole("button", {
      name: "Fijar barra abierta",
    });

    fireEvent.click(pin);

    expect(window.localStorage.getItem(RAIL_PINNED_KEY)).toBe("true");
    const unpin = (await rail(view)).getByRole("button", {
      name: "Contraer barra",
    });
    expect(unpin.getAttribute("aria-pressed")).toBe("true");
    cleanup();

    const again = renderShell("/caja");
    expect(
      await (await rail(again)).findByRole("button", { name: "Contraer barra" })
    ).toBeTruthy();
  });

  it("shows the current section on the mobile pill and opens the grouped list", async () => {
    const view = renderShell("/caja/inventario");
    const pill = await view.findByRole("button", {
      name: "Secciones: Inventario",
    });
    expect(within(pill).getByText("3")).toBeTruthy();

    fireEvent.click(pill);

    const sheet = within(await view.findByRole("dialog"));
    expect(sheet.getByText("Turno")).toBeTruthy();
    expect(sheet.getByRole("link", { name: /Nuevo encargo/ })).toBeTruthy();
  });

  it("signs out from the profile menu", async () => {
    const view = renderShell("/caja");

    fireEvent.click(
      await view.findByRole("button", { name: "Perfil de Sofía Caja" })
    );
    const menu = within(await view.findByRole("menu"));
    expect(menu.getByText("caja@alina.com")).toBeTruthy();
    fireEvent.click(menu.getByRole("menuitem", { name: /Cerrar sesión/ }));

    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("lists the connected apps from the profile menu and revokes one", async () => {
    const view = renderShell("/caja");

    fireEvent.click(
      await view.findByRole("button", { name: "Perfil de Sofía Caja" })
    );
    fireEvent.click(
      within(await view.findByRole("menu")).getByRole("menuitem", {
        name: /Aplicaciones conectadas/,
      })
    );
    const dialog = within(
      await view.findByRole("dialog", { name: "Aplicaciones conectadas" })
    );
    expect(await dialog.findByText("Claude")).toBeTruthy();

    fireEvent.click(dialog.getByRole("button", { name: "Revocar" }));

    expect(
      await dialog.findByText("Ninguna aplicación conectada")
    ).toBeTruthy();
    expect(revokeApp.mock.calls[0]?.[0]).toEqual({ clientId: "claude" });
  });
});
