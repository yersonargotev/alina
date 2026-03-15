import { Button } from "@pan-de-yuca/ui/components/button";
import { ConnectionBanner } from "@pan-de-yuca/ui/components/pos/connection-banner";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { History, LogOut, Receipt } from "lucide-react";

import { authClient } from "@/lib/auth-client";
import { createRoleGuard } from "@/lib/role-guard";
import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/caja")({
  beforeLoad: createRoleGuard(["caja", "admin"]),
  component: CajaLayout,
});

/**
 * Formats a price from cents to display format (e.g., 1550 -> "$15.50").
 */
const formatPrice = (cents: number): string => {
  return `$${(cents / 100).toFixed(2)}`;
};

function CajaLayout() {
  const { session } = Route.useRouteContext();
  const trpc = useTRPC();

  const summaryQuery = useQuery(trpc.orders.getDailySummary.queryOptions({}));
  const dailyTotal = summaryQuery.data?.totalSales ?? 0;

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
    <div className="flex h-full flex-col">
      <ConnectionBanner />

      <nav className="flex items-center justify-between border-b px-4 py-2">
        <div className="flex items-center gap-2">
          <Link
            activeOptions={{ exact: true }}
            activeProps={{ className: "bg-accent" }}
            className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-sm transition-colors hover:bg-accent"
            to="/caja"
          >
            <Receipt aria-hidden="true" className="size-4" />
            Cobrar
          </Link>
          <Link
            activeProps={{ className: "bg-accent" }}
            className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-sm transition-colors hover:bg-accent"
            to="/caja/historial"
          >
            <History aria-hidden="true" className="size-4" />
            Historial
          </Link>
        </div>

        <div className="flex items-center gap-4">
          <div className="rounded-md bg-emerald-500/10 px-3 py-1 text-emerald-700 dark:text-emerald-400">
            <span className="font-medium text-sm">
              Hoy: {formatPrice(dailyTotal)}
            </span>
          </div>

          <span className="text-muted-foreground text-sm">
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
