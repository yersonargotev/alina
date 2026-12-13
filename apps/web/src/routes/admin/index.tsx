import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { formatPrice } from "@alina/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BarChart3, ClipboardList, Grid3X3, Package, Tags } from "lucide-react";

import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/admin/")({
  component: AdminDashboard,
});

const QUICK_LINKS = [
  { to: "/admin/productos", label: "Productos", icon: Package },
  { to: "/admin/categorias", label: "Categorias", icon: Tags },
  { to: "/admin/mesas", label: "Mesas", icon: Grid3X3 },
  { to: "/admin/ordenes", label: "Órdenes", icon: ClipboardList },
  { to: "/admin/reportes", label: "Ver reportes", icon: BarChart3 },
] as const;

function AdminDashboard() {
  const trpc = useTRPC();

  const summaryQuery = useQuery(trpc.orders.getDailySummary.queryOptions({}));
  const activeOrdersQuery = useQuery(trpc.orders.getActive.queryOptions());
  const tablesQuery = useQuery(trpc.tables.getWithActiveOrders.queryOptions());

  const summary = summaryQuery.data;
  const activeOrders = activeOrdersQuery.data ?? [];
  const activeTables =
    tablesQuery.data?.filter((t) => t.orders.length > 0) ?? [];

  if (summaryQuery.isLoading) {
    return <CardGridSkeleton cards={4} />;
  }

  return (
    <div className="p-3 md:p-4">
      <h1 className="mb-3 text-xl font-bold md:mb-6">Dashboard</h1>

      {/* Summary cards */}
      <div className="mb-6 grid grid-cols-2 gap-3 md:mb-8 md:gap-4 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-muted-foreground text-sm font-medium">
              Pedidos hoy
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{summary?.orderCount ?? 0}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-muted-foreground text-sm font-medium">
              Ingresos hoy
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-emerald-700 dark:text-emerald-400">
              ${formatPrice(summary?.totalSales ?? 0)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-muted-foreground text-sm font-medium">
              Pedidos activos
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{activeOrders.length}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-muted-foreground text-sm font-medium">
              Mesas ocupadas
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{activeTables.length}</p>
          </CardContent>
        </Card>
      </div>

      {/* Quick links */}
      <h2 className="mb-3 text-lg font-semibold">Accesos rapidos</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {QUICK_LINKS.map((link) => {
          const Icon = link.icon;
          return (
            <Link key={link.to} to={link.to}>
              <Card className="group hover:bg-accent hover:text-accent-foreground transition-colors">
                <CardContent className="flex items-center gap-3 py-4">
                  <Icon
                    aria-hidden="true"
                    className="text-muted-foreground group-hover:text-accent-foreground size-5"
                  />
                  <span className="text-sm font-medium">{link.label}</span>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
