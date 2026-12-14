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
  CalendarClock,
  ClipboardList,
  Grid3X3,
  LogOut,
  Menu,
  Package,
} from "lucide-react";
import { useState } from "react";

import { NotificationBell } from "@/components/notification-bell";
import { ThemeToggle } from "@/components/theme-toggle";
import { authClient } from "@/lib/auth-client";
import { createRoleGuard } from "@/lib/role-guard";
import { getPrivatePageHead } from "@/lib/seo";
import { useOrderNotifications } from "@/utils/use-order-notifications";

export const Route = createFileRoute("/mesera")({
  head: () => getPrivatePageHead("Mesera", "/mesera"),
  beforeLoad: createRoleGuard(["mesera", "admin"]),
  component: MeseraLayout,
});

const NAV_LINKS = [
  { to: "/mesera", label: "Mesas", icon: Grid3X3, exact: true },
  {
    to: "/mesera/inventario",
    label: "Inventario",
    icon: Package,
    exact: false,
  },
  {
    to: "/mesera/nuevo-pedido",
    label: "Nuevo Pedido",
    icon: ClipboardList,
    exact: false,
  },
  {
    to: "/mesera/encargos",
    label: "Encargos",
    icon: CalendarClock,
    exact: false,
  },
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

function MeseraLayout() {
  const { session } = Route.useRouteContext();
  useRealtimeConnection();
  useOrderNotifications({ role: "mesera", userId: session.user.id });
  const [sheetOpen, setSheetOpen] = useState(false);
  const matches = useMatches();

  const currentPageTitle =
    matches.length > 1
      ? (NAV_LINKS.find((link) => matches.some((m) => m.fullPath === link.to))
          ?.label ?? "Mesera")
      : "Mesera";

  const navLinkClass =
    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-sm transition-colors hover:bg-accent";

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
                <SheetTitle>Mesera</SheetTitle>
              </SheetHeader>
              <nav className="mt-4 flex flex-col gap-1">
                {NAV_LINKS.map((link) => {
                  const Icon = link.icon;
                  return (
                    <Link
                      activeOptions={link.exact ? { exact: true } : undefined}
                      activeProps={{ className: "bg-accent" }}
                      className="hover:bg-accent inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors"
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
        <div className="hidden items-center gap-2 md:flex">
          {NAV_LINKS.map((link) => {
            const Icon = link.icon;
            return (
              <Link
                activeOptions={link.exact ? { exact: true } : undefined}
                activeProps={{ className: "bg-accent" }}
                className={navLinkClass}
                key={link.to}
                to={link.to}
              >
                <Icon aria-hidden="true" className="size-4" />
                {link.label}
              </Link>
            );
          })}
        </div>

        {/* Right side — always visible */}
        <div className="flex items-center gap-2 md:gap-3">
          <NotificationBell />
          <span className="text-muted-foreground hidden text-sm sm:inline">
            {session?.user.name}
          </span>
          <ThemeToggle />
          <Button
            aria-label="Cerrar sesión"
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
