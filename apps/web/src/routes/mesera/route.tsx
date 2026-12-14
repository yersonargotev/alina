import { createFileRoute, Outlet } from "@tanstack/react-router";
import { CalendarClock, Grid3X3, Package, Plus } from "lucide-react";

import { AppShell } from "@/components/app-shell/app-shell";
import { useOccupiedTableCount } from "@/components/app-shell/live-counts";
import type { ShellNav } from "@/components/app-shell/nav";
import { createRoleGuard } from "@/lib/role-guard";
import { getPrivatePageHead } from "@/lib/seo";
import { useLiveSession } from "@/utils/use-live-session";

export const Route = createFileRoute("/mesera")({
  head: () => getPrivatePageHead("Mesera", "/mesera"),
  beforeLoad: createRoleGuard(["mesera", "admin"]),
  component: MeseraLayout,
});

function MeseraLayout() {
  const { session } = Route.useRouteContext();
  useLiveSession({ role: "mesera", userId: session.user.id });
  const occupiedTables = useOccupiedTableCount();

  const nav: ShellNav = {
    primary: { icon: Plus, label: "Nuevo pedido", to: "/mesera/nuevo-pedido" },
    groups: [
      {
        label: "Salón",
        tone: "brand",
        items: [
          {
            count: occupiedTables,
            exact: true,
            icon: Grid3X3,
            label: "Mesas",
            to: "/mesera",
          },
          { icon: CalendarClock, label: "Encargos", to: "/mesera/encargos" },
        ],
      },
      {
        label: "Consulta",
        tone: "success",
        items: [
          { icon: Package, label: "Inventario", to: "/mesera/inventario" },
        ],
      },
    ],
  };

  return (
    <AppShell areaLabel="Mesera" nav={nav} user={session.user}>
      <Outlet />
    </AppShell>
  );
}
