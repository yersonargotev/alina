import { Button } from "@alina/ui/components/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@alina/ui/components/sheet";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import {
  CalendarClock,
  ChefHat,
  LogOut,
  Menu,
  Package,
  Scissors,
  UtensilsCrossed,
} from "lucide-react";
import { useState } from "react";

import { NotificationBell } from "@/components/notification-bell";
import { NotificationProvider } from "@/components/notification-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { authClient } from "@/lib/auth-client";
import { createRoleGuard } from "@/lib/role-guard";
import { getPrivatePageHead } from "@/lib/seo";

export const Route = createFileRoute("/cocina")({
  head: () => getPrivatePageHead("Cocina", "/cocina"),
  beforeLoad: createRoleGuard(["cocina", "admin"]),
  component: CocinaLayout,
});

const NAV_LINKS = [
  { to: "/cocina", label: "Pedidos", icon: ChefHat, exact: true },
  {
    to: "/cocina/encargos",
    label: "Encargos",
    icon: CalendarClock,
    exact: false,
  },
  {
    to: "/cocina/inventario",
    label: "Inventario",
    icon: Package,
    exact: false,
  },
  {
    to: "/cocina/produccion",
    label: "Producción",
    icon: UtensilsCrossed,
    exact: false,
  },
  {
    to: "/cocina/porciones",
    label: "Porciones",
    icon: Scissors,
    exact: false,
  },
] as const;

function CocinaLayout() {
  const { session } = Route.useRouteContext();
  const [sheetOpen, setSheetOpen] = useState(false);

  const handleLogout = () => {
    authClient.signOut({
      fetchOptions: {
        onSuccess: () => {
          window.location.href = "/login";
        },
      },
    });
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <NotificationProvider userId={session.user.id} userRole="cocina" />

      <nav className="flex items-center justify-between border-b bg-card px-3 py-2 md:px-4 md:py-3">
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
                <SheetTitle>Cocina</SheetTitle>
              </SheetHeader>
              <nav className="mt-4 flex flex-col gap-1">
                {NAV_LINKS.map((link) => {
                  const Icon = link.icon;
                  return (
                    <Link
                      activeOptions={link.exact ? { exact: true } : undefined}
                      activeProps={{ className: "bg-accent" }}
                      className="inline-flex items-center gap-2 rounded-md px-3 py-2 font-bold text-sm transition-colors hover:bg-accent"
                      key={link.to}
                      onClick={() => setSheetOpen(false)}
                      to={link.to}
                    >
                      <Icon aria-hidden="true" className="size-5" />
                      {link.label}
                    </Link>
                  );
                })}
              </nav>
            </SheetContent>
          </Sheet>
          <span className="font-bold text-sm">Pedidos</span>
        </div>

        {/* Desktop nav */}
        <div className="hidden items-center gap-3 md:flex">
          {NAV_LINKS.map((link) => {
            const Icon = link.icon;
            return (
              <Link
                activeOptions={link.exact ? { exact: true } : undefined}
                activeProps={{ className: "bg-accent" }}
                className="inline-flex items-center gap-2 rounded-md px-4 py-2 font-bold text-base transition-colors hover:bg-accent"
                key={link.to}
                to={link.to}
              >
                <Icon aria-hidden="true" className="size-5" />
                {link.label}
              </Link>
            );
          })}
        </div>

        {/* Right side — always visible */}
        <div className="flex items-center gap-2 md:gap-3">
          <NotificationBell />
          <span className="hidden text-muted-foreground text-sm sm:inline">
            {session?.user.name}
          </span>
          <ThemeToggle />
          <Button
            aria-label="Cerrar sesión"
            onClick={handleLogout}
            size="sm"
            variant="ghost"
          >
            <LogOut aria-hidden="true" className="size-5" />
          </Button>
        </div>
      </nav>

      <div className="flex-1 overflow-auto">
        <Outlet />
      </div>
    </div>
  );
}
