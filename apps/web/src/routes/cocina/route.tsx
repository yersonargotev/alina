import { createFileRoute, Outlet } from "@tanstack/react-router";
import {
  CalendarClock,
  ChefHat,
  Package,
  PackagePlus,
  Scissors,
  UtensilsCrossed,
} from "lucide-react";

import { AppShell } from "@/components/app-shell/app-shell";
import {
  useKitchenOrderCount,
  useLowStockCount,
} from "@/components/app-shell/live-counts";
import type { ShellNav } from "@/components/app-shell/nav";
import { createRoleGuard } from "@/lib/role-guard";
import { getPrivatePageHead } from "@/lib/seo";
import { useLiveSession } from "@/utils/use-live-session";

export const Route = createFileRoute("/cocina")({
  head: () => getPrivatePageHead("Cocina", "/cocina"),
  beforeLoad: createRoleGuard(["cocina", "admin"]),
  component: CocinaLayout,
});

function CocinaLayout() {
  const { session } = Route.useRouteContext();
  useLiveSession({ role: "cocina", userId: session.user.id });
  const kitchenOrders = useKitchenOrderCount();
  const lowStock = useLowStockCount();

  const nav: ShellNav = {
    primary: {
      icon: PackagePlus,
      label: "Registrar producción",
      to: "/cocina/produccion",
    },
    groups: [
      {
        label: "Línea",
        tone: "brand",
        items: [
          {
            count: kitchenOrders,
            exact: true,
            icon: ChefHat,
            label: "Pedidos",
            to: "/cocina",
          },
          { icon: CalendarClock, label: "Encargos", to: "/cocina/encargos" },
        ],
      },
      {
        label: "Inventario",
        tone: "success",
        items: [
          {
            count: lowStock,
            icon: Package,
            label: "Inventario",
            to: "/cocina/inventario",
          },
          {
            icon: UtensilsCrossed,
            label: "Producción",
            to: "/cocina/produccion",
          },
          { icon: Scissors, label: "Porciones", to: "/cocina/porciones" },
        ],
      },
    ],
  };

  return (
    <AppShell areaLabel="Cocina" nav={nav} user={session.user}>
      <Outlet />
    </AppShell>
  );
}
