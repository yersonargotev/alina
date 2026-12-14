import { createFileRoute, Outlet } from "@tanstack/react-router";
import {
  BarChart3,
  Bell,
  CalendarClock,
  ClipboardList,
  Grid3X3,
  LayoutDashboard,
  Package,
  Plus,
  Receipt,
  Scissors,
  ShoppingBag,
  Tags,
  Users,
  UtensilsCrossed,
} from "lucide-react";

import { AppShell } from "@/components/app-shell/app-shell";
import {
  useActiveOrders,
  useLowStockCount,
} from "@/components/app-shell/live-counts";
import type { ShellNav } from "@/components/app-shell/nav";
import { createRoleGuard } from "@/lib/role-guard";
import { getPrivatePageHead } from "@/lib/seo";
import { useLiveSession } from "@/utils/use-live-session";

export const Route = createFileRoute("/admin")({
  head: () => getPrivatePageHead("Administracion", "/admin"),
  beforeLoad: createRoleGuard(["admin"]),
  component: AdminLayout,
});

function AdminLayout() {
  const { session } = Route.useRouteContext();
  useLiveSession({ role: "admin", userId: session.user.id });
  const activeOrders = useActiveOrders()?.length;
  const lowStock = useLowStockCount();

  const nav: ShellNav = {
    primary: { icon: Plus, label: "Nuevo pedido", to: "/mesera/nuevo-pedido" },
    groups: [
      {
        label: "Operación",
        tone: "brand",
        items: [
          {
            exact: true,
            icon: LayoutDashboard,
            label: "Dashboard",
            to: "/admin",
          },
          {
            count: activeOrders,
            icon: ClipboardList,
            label: "Órdenes",
            to: "/admin/ordenes",
          },
          { icon: CalendarClock, label: "Encargos", to: "/caja/encargos" },
          { icon: Grid3X3, label: "Mesas", to: "/admin/mesas" },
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
            to: "/admin/inventario",
          },
          {
            icon: UtensilsCrossed,
            label: "Producción",
            to: "/admin/produccion",
          },
          { icon: Scissors, label: "Porciones", to: "/admin/porciones" },
        ],
      },
      {
        label: "Catálogo",
        tone: "warning",
        items: [
          { icon: ShoppingBag, label: "Productos", to: "/admin/productos" },
          { icon: Tags, label: "Categorías", to: "/admin/categorias" },
        ],
      },
      {
        label: "Análisis",
        tone: "info",
        items: [
          { icon: BarChart3, label: "Reportes", to: "/admin/reportes" },
          { icon: Receipt, label: "Comprobante", to: "/admin/comprobante" },
        ],
      },
      {
        label: "Sistema",
        tone: "muted",
        items: [
          { icon: Users, label: "Usuarios", to: "/admin/usuarios" },
          {
            icon: Bell,
            label: "Notificaciones",
            to: "/admin/notificaciones",
          },
        ],
      },
    ],
  };

  return (
    <AppShell areaLabel="Administración" nav={nav} user={session.user}>
      <Outlet />
    </AppShell>
  );
}
