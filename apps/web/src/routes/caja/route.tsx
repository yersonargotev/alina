import { Button } from "@alina/ui/components/button";
import { ConnectionBanner } from "@alina/ui/components/pos/connection-banner";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@alina/ui/components/sheet";
import { useQuery } from "@tanstack/react-query";
import {
  createFileRoute,
  Link,
  Outlet,
  useMatches,
} from "@tanstack/react-router";
import { History, LogOut, Menu, Receipt } from "lucide-react";
import { useState } from "react";

import { NotificationBell } from "@/components/notification-bell";
import { NotificationProvider } from "@/components/notification-provider";
import { authClient } from "@/lib/auth-client";
import { createRoleGuard } from "@/lib/role-guard";
import { getPrivatePageHead } from "@/lib/seo";
import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/caja")({
  head: () => getPrivatePageHead("Caja", "/caja"),
  beforeLoad: createRoleGuard(["caja", "admin"]),
  component: CajaLayout,
});

/**
 * Formats a price from cents to display format (e.g., 1550 -> "$15.50").
 */
const formatPrice = (cents: number): string => {
  return `$${(cents / 100).toFixed(2)}`;
};

const NAV_LINKS = [
  { to: "/caja", label: "Cobrar", icon: Receipt, exact: true },
  { to: "/caja/historial", label: "Historial", icon: History, exact: false },
] as const;

function CajaLayout() {
  const { session } = Route.useRouteContext();
  const trpc = useTRPC();
  const [sheetOpen, setSheetOpen] = useState(false);
  const matches = useMatches();

  const summaryQuery = useQuery(trpc.orders.getDailySummary.queryOptions({}));
  const dailyTotal = summaryQuery.data?.totalSales ?? 0;

  const currentPageTitle =
    matches.length > 1
      ? (NAV_LINKS.find((link) => matches.some((m) => m.fullPath === link.to))
          ?.label ?? "Caja")
      : "Caja";

  const handleLogout = () => {
    authClient.signOut({
      fetchOptions: {
        onSuccess: () => {
          window.location.href = "/login";
        },
      },
    });
  };

  const navLinkClass =
    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-sm transition-colors hover:bg-accent";

  return (
    <div className="flex h-full flex-col">
      <ConnectionBanner />
      <NotificationProvider userId={session.user.id} userRole="caja" />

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
                <SheetTitle>Caja</SheetTitle>
              </SheetHeader>
              <nav className="mt-4 flex flex-col gap-1">
                {NAV_LINKS.map((link) => {
                  const Icon = link.icon;
                  return (
                    <Link
                      activeOptions={link.exact ? { exact: true } : undefined}
                      activeProps={{ className: "bg-accent" }}
                      className="inline-flex items-center gap-2 rounded-md px-3 py-2 font-medium text-sm transition-colors hover:bg-accent"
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
          <span className="font-semibold text-sm">{currentPageTitle}</span>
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

        {/* Right side — always visible, responsive */}
        <div className="flex items-center gap-2 md:gap-4">
          <NotificationBell />
          <div className="rounded-md bg-emerald-500/10 px-2 py-1 text-emerald-700 md:px-3 dark:text-emerald-400">
            <span className="font-medium text-xs md:text-sm">
              Hoy: {formatPrice(dailyTotal)}
            </span>
          </div>

          <span className="hidden text-muted-foreground text-sm sm:inline">
            {session?.user.name}
          </span>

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
