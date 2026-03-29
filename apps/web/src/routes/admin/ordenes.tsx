import { useRealtimeTable } from "@alina/realtime";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { StatusBadge } from "@alina/ui/components/pos/status-badge";
import { Separator } from "@alina/ui/components/separator";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { cn, formatPrice, getElapsedTime } from "@alina/ui/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ClipboardList, Search } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useTRPC } from "@/utils/trpc";
import {
  type AdminLiveOrder,
  type AdminOrderGroup,
  filterAdminOrders,
  getOrderItemCount,
  getOrderTableLabel,
  getOrderTotal,
  groupAdminOrders,
  registerAdminOrdersRealtimeSubscriptions,
} from "./ordenes.helpers";

export const Route = createFileRoute("/admin/ordenes")({
  component: AdminOrdersPage,
});

const GROUP_STYLES: Record<AdminOrderGroup["status"], string> = {
  pending: "bg-yellow-500/5 border-yellow-500/20",
  in_progress: "bg-blue-500/5 border-blue-500/20",
  partially_ready: "bg-lime-500/5 border-lime-500/20",
  ready: "bg-green-500/5 border-green-500/20",
  partially_delivered: "bg-amber-500/5 border-amber-500/20",
  delivered: "bg-purple-500/5 border-purple-500/20",
};

const GROUP_HEADER_STYLES: Record<AdminOrderGroup["status"], string> = {
  pending: "bg-yellow-500/15 text-yellow-700 dark:text-yellow-400",
  in_progress: "bg-blue-500/15 text-blue-700 dark:text-blue-400",
  partially_ready: "bg-lime-500/15 text-lime-700 dark:text-lime-400",
  ready: "bg-green-500/15 text-green-700 dark:text-green-400",
  partially_delivered: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  delivered: "bg-purple-500/15 text-purple-700 dark:text-purple-400",
};

export function useAdminOrdersRealtimeSync(onInvalidate: () => void) {
  registerAdminOrdersRealtimeSubscriptions(useRealtimeTable, onInvalidate);
}

interface AdminOrdersViewProps {
  errorMessage?: string;
  isLoading: boolean;
  onTableFilterChange: (value: string) => void;
  onWaitressFilterChange: (value: string) => void;
  orders: AdminLiveOrder[];
  showBackLink?: boolean;
  tableFilter: string;
  waitressFilter: string;
}

export function AdminOrdersView({
  errorMessage,
  isLoading,
  onTableFilterChange,
  onWaitressFilterChange,
  orders,
  showBackLink = true,
  tableFilter,
  waitressFilter,
}: AdminOrdersViewProps) {
  const filteredOrders = useMemo(
    () =>
      filterAdminOrders(orders, {
        table: tableFilter,
        waitress: waitressFilter,
      }),
    [orders, tableFilter, waitressFilter]
  );

  const groups = useMemo(
    () => groupAdminOrders(filteredOrders),
    [filteredOrders]
  );

  const hasFilters =
    tableFilter.trim().length > 0 || waitressFilter.trim().length > 0;

  if (isLoading) {
    return <CardGridSkeleton cards={4} />;
  }

  if (errorMessage) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-center text-destructive text-sm">{errorMessage}</p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-4 p-3 md:p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="font-bold text-xl md:text-2xl">
            Órdenes en tiempo real
          </h1>
          <p className="text-muted-foreground text-sm">
            Supervisa pedidos activos por estado, mesa y mesera.
          </p>
        </div>

        {showBackLink ? (
          <Link to="/admin">
            <Button size="sm" variant="outline">
              Volver al dashboard
            </Button>
          </Link>
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Filtros</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="admin-orders-table-filter">Mesa</Label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                aria-label="Filtrar por mesa"
                className="h-9 pl-9 text-sm"
                id="admin-orders-table-filter"
                onChange={(event) => onTableFilterChange(event.target.value)}
                placeholder="Buscar por mesa o número"
                type="search"
                value={tableFilter}
              />
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="admin-orders-waitress-filter">Mesera</Label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                aria-label="Filtrar por mesera"
                className="h-9 pl-9 text-sm"
                id="admin-orders-waitress-filter"
                onChange={(event) => onWaitressFilterChange(event.target.value)}
                placeholder="Buscar por nombre"
                type="search"
                value={waitressFilter}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {filteredOrders.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center">
            <ClipboardList
              aria-hidden="true"
              className="mx-auto mb-3 size-10 text-muted-foreground"
            />
            <p className="font-medium text-sm">
              {hasFilters
                ? "No hay órdenes que coincidan con los filtros"
                : "No hay órdenes activas en este momento"}
            </p>
            <p className="mt-1 text-muted-foreground text-sm">
              {hasFilters
                ? "Prueba con otra mesa o mesera."
                : "Cuando entren pedidos, aparecerán aquí automáticamente."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid flex-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {groups.map((group) => (
            <section
              className={cn(
                "flex min-h-[280px] flex-col overflow-hidden rounded-lg border",
                GROUP_STYLES[group.status]
              )}
              key={group.status}
            >
              <div
                className={cn(
                  "border-b px-4 py-3",
                  GROUP_HEADER_STYLES[group.status]
                )}
              >
                <h2 className="font-bold text-base">
                  {group.label} ({group.orders.length})
                </h2>
              </div>

              <div className="flex-1 space-y-3 overflow-auto p-3">
                {group.orders.length === 0 ? (
                  <p className="py-8 text-center text-muted-foreground text-sm">
                    {group.emptyMessage}
                  </p>
                ) : (
                  group.orders.map((order) => (
                    <AdminOrderCard key={order.id} order={order} />
                  ))
                )}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function AdminOrdersPage() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [tableFilter, setTableFilter] = useState("");
  const [waitressFilter, setWaitressFilter] = useState("");

  const ordersQuery = useQuery(trpc.orders.getActive.queryOptions());

  const invalidateActiveOrders = useCallback(() => {
    queryClient.invalidateQueries({
      queryKey: trpc.orders.getActive.queryKey(),
    });
  }, [queryClient, trpc]);

  useAdminOrdersRealtimeSync(invalidateActiveOrders);

  return (
    <AdminOrdersView
      errorMessage={
        ordersQuery.error ? "Error al cargar las órdenes activas." : undefined
      }
      isLoading={ordersQuery.isLoading}
      onTableFilterChange={setTableFilter}
      onWaitressFilterChange={setWaitressFilter}
      orders={(ordersQuery.data ?? []) as AdminLiveOrder[]}
      tableFilter={tableFilter}
      waitressFilter={waitressFilter}
    />
  );
}

function AdminOrderCard({ order }: { order: AdminLiveOrder }) {
  const tableLabel = getOrderTableLabel(order);
  const elapsed = getElapsedTime(order.createdAt);
  const itemCount = getOrderItemCount(order);
  const total = getOrderTotal(order);

  return (
    <Card className="w-full bg-background/90">
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base">{tableLabel}</CardTitle>
            <p className="mt-1 text-muted-foreground text-xs">
              Mesera: {order.waitress.name}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <StatusBadge status={order.status} variant="order" />
            <span className="text-muted-foreground text-xs">{elapsed}</span>
          </div>
        </div>
      </CardHeader>

      <Separator />

      <CardContent className="space-y-3 pt-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground">
            {itemCount} {itemCount === 1 ? "ítem" : "ítems"}
          </span>
          <span className="font-medium">${formatPrice(total)}</span>
        </div>

        <ul className="space-y-1.5">
          {order.items.map((item) => (
            <li
              className="flex items-start justify-between gap-2 text-xs"
              key={item.id}
            >
              <div className="flex flex-1 items-start gap-2">
                <span className="font-medium text-muted-foreground">
                  {item.quantity}x
                </span>
                <div className="flex-1">
                  <span className="font-medium">{item.product.name}</span>
                  {item.notes ? (
                    <p className="text-muted-foreground italic">{item.notes}</p>
                  ) : null}
                </div>
              </div>
              <span className="text-muted-foreground">
                ${formatPrice(item.unitPrice * item.quantity)}
              </span>
            </li>
          ))}
        </ul>

        {order.notes ? (
          <>
            <Separator />
            <p className="text-muted-foreground text-xs italic">
              Nota: {order.notes}
            </p>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
