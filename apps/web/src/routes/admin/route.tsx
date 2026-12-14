import { useRealtimeConnection } from "@alina/realtime";
import { Button } from "@alina/ui/components/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@alina/ui/components/sheet";
import {
  createFileRoute,
  Link,
  Outlet,
  useMatches,
} from "@tanstack/react-router";
import {
  BarChart3,
  Bell,
  CalendarClock,
  ClipboardList,
  Grid3X3,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  Scissors,
  Tags,
  Users,
  UtensilsCrossed,
} from "lucide-react";
import { useState } from "react";

import { NotificationBell } from "@/components/notification-bell";
import { ThemeToggle } from "@/components/theme-toggle";
import { authClient } from "@/lib/auth-client";
import { createRoleGuard } from "@/lib/role-guard";
import { getPrivatePageHead } from "@/lib/seo";
import { useOrderNotifications } from "@/utils/use-order-notifications";

export const Route = createFileRoute("/admin")({
  head: () => getPrivatePageHead("Administracion", "/admin"),
  beforeLoad: createRoleGuard(["admin"]),
  component: AdminLayout,
});

const NAV_LINKS = [
  { to: "/admin", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { to: "/admin/inventario", label: "Inventario", icon: Package, exact: false },
  {
    to: "/admin/produccion",
    label: "Producción",
    icon: UtensilsCrossed,
    exact: false,
  },
  { to: "/admin/porciones", label: "Porciones", icon: Scissors, exact: false },
  {
    to: "/caja/encargos",
    label: "Encargos",
    icon: CalendarClock,
    exact: false,
  },
  { to: "/admin/productos", label: "Productos", icon: Package, exact: false },
  { to: "/admin/categorias", label: "Categorias", icon: Tags, exact: false },
  { to: "/admin/mesas", label: "Mesas", icon: Grid3X3, exact: false },
  { to: "/admin/ordenes", label: "Órdenes", icon: ClipboardList, exact: false },
  { to: "/admin/reportes", label: "Reportes", icon: BarChart3, exact: false },
  {
    to: "/admin/notificaciones",
    label: "Notificaciones",
    icon: Bell,
    exact: false,
  },
  {
    to: "/admin/comprobante",
    label: "Comprobante",
    icon: Receipt,
    exact: false,
  },
  { to: "/admin/usuarios", label: "Usuarios", icon: Users, exact: false },
] as const;

function handleLogout() {
  authClient.signOut({
    fetchOptions: {
      onSuccess: () => {
        window.location.href = "/login";
      },
    },
  });
}

function AdminLayout() {
  const { session } = Route.useRouteContext();
  useRealtimeConnection();
  useOrderNotifications({ role: "admin", userId: session.user.id });
  const [sheetOpen, setSheetOpen] = useState(false);
  const matches = useMatches();

  const currentPageTitle =
    matches.length > 1
      ? (NAV_LINKS.find((link) => matches.some((m) => m.fullPath === link.to))
          ?.label ?? "Admin")
      : "Admin";

  const navLinkClass =
    "inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 lg:px-3 font-medium text-sm transition-colors hover:bg-accent hover:text-accent-foreground md:flex-col lg:flex-row";

  return (
    <div className="flex h-full flex-col">
      <nav className="flex items-center justify-between border-b px-3 py-2 md:px-4">
        {/* Mobile nav */}
        <div className="flex items-center gap-2 md:hidden">
          <Sheet onOpenChange={setSheetOpen} open={sheetOpen}>
            <SheetTrigger
              render={<Button aria-label="Menú" size="icon" variant="ghost" />}
            >
              <Menu className="size-5" />
            </SheetTrigger>
            <SheetContent className="w-64" side="left">
              <SheetHeader>
                <SheetTitle>Admin</SheetTitle>
              </SheetHeader>
              <nav className="mt-4 flex flex-col gap-1">
                {NAV_LINKS.map((link) => {
                  const Icon = link.icon;
                  return (
                    <Link
                      activeOptions={link.exact ? { exact: true } : undefined}
                      activeProps={{
                        className: "bg-accent text-accent-foreground",
                      }}
                      className="hover:bg-accent hover:text-accent-foreground inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors"
                      key={link.to}
                      onClick={() => setSheetOpen(false)}
                      to={link.to}
                    >
                      <Icon aria-hidden="true" className="size-4" />
                      {link.label}
                    </Link>
                  );
                })}
              </nav>
            </SheetContent>
          </Sheet>
          <span className="text-sm font-semibold">{currentPageTitle}</span>
        </div>

        {/* Desktop nav */}
        <div className="hidden items-center gap-1 md:flex lg:gap-2">
          {NAV_LINKS.map((link) => {
            const Icon = link.icon;
            return (
              <Link
                activeOptions={link.exact ? { exact: true } : undefined}
                activeProps={{ className: "bg-accent text-accent-foreground" }}
                className={navLinkClass}
                key={link.to}
                title={link.label}
                to={link.to}
              >
                <Icon aria-hidden="true" className="size-4" />
                <span className="hidden md:inline">{link.label}</span>
              </Link>
            );
          })}
        </div>

        {/* Right side — always visible */}
        <div className="flex items-center gap-2 md:gap-3">
          <NotificationBell />
          <span className="text-muted-foreground hidden text-sm lg:inline">
            {session?.user.name}
          </span>
          <ThemeToggle />
          <Button
            aria-label="Cerrar sesion"
            onClick={handleLogout}
            size="sm"
            variant="ghost"
          >
            <LogOut aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </nav>

      <div className="flex-1 overflow-auto">
        <Outlet />
      </div>
    </div>
  );
}
