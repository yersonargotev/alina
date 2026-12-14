import { useRealtimeTopic } from "@alina/realtime";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { OrderCard } from "@alina/ui/components/pos/order-card";
import type { OrderData, UserRole } from "@alina/ui/components/pos/order-card";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { Switch } from "@alina/ui/components/switch";
import { cn } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ClipboardList, Search } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import { OrderReservationsDialog } from "@/components/inventory/order-reservations-dialog";
import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

import {
  filterAdminOrders,
  groupAdminOrders,
  registerAdminOrdersRealtimeSubscriptions,
} from "./ordenes.helpers";
import type { AdminLiveOrder, AdminOrderGroup } from "./ordenes.helpers";

const ADMIN_ROLE: UserRole = "admin";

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
  registerAdminOrdersRealtimeSubscriptions(useRealtimeTopic, onInvalidate);
}

interface AdminOrdersViewProps {
  cajaCanManageOrders?: boolean;
  errorMessage?: string;
  isLoading: boolean;
  onAction?: (action: string, orderId: string) => void;
  onItemAction?: (action: string, itemId: string, orderId: string) => void;
  onTableFilterChange: (value: string) => void;
  onToggleCajaManage?: (checked: boolean) => void;
  onWaitressFilterChange: (value: string) => void;
  orders: AdminLiveOrder[];
  showBackLink?: boolean;
  tableFilter: string;
  togglePending?: boolean;
  waitressFilter: string;
}

export function AdminOrdersView({
  cajaCanManageOrders = false,
  errorMessage,
  isLoading,
  onAction,
  onItemAction,
  onTableFilterChange,
  onToggleCajaManage,
  onWaitressFilterChange,
  orders,
  showBackLink = true,
  tableFilter,
  togglePending = false,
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
        <p className="text-destructive text-center text-sm">{errorMessage}</p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-4 p-3 md:p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-xl font-bold md:text-2xl">
            Órdenes en tiempo real
          </h1>
          <p className="text-muted-foreground text-sm">
            Supervisa pedidos activos por estado, mesa y mesera.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {onToggleCajaManage ? (
            <div className="flex items-center gap-2">
              <Label className="text-sm" htmlFor="admin-caja-manage-toggle">
                Caja gestiona entregas
              </Label>
              <Switch
                checked={cajaCanManageOrders}
                disabled={togglePending}
                id="admin-caja-manage-toggle"
                onCheckedChange={onToggleCajaManage}
              />
            </div>
          ) : null}
          {showBackLink ? (
            <Link to="/admin">
              <Button size="sm" variant="outline">
                Volver al dashboard
              </Button>
            </Link>
          ) : null}
        </div>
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
                className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2"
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
                className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2"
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
              className="text-muted-foreground mx-auto mb-3 size-10"
            />
            <p className="text-sm font-medium">
              {hasFilters
                ? "No hay órdenes que coincidan con los filtros"
                : "No hay órdenes activas en este momento"}
            </p>
            <p className="text-muted-foreground mt-1 text-sm">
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
                <h2 className="text-base font-bold">
                  {group.label} ({group.orders.length})
                </h2>
              </div>

              <div className="flex-1 space-y-3 overflow-auto p-3">
                {group.orders.length === 0 ? (
                  <p className="text-muted-foreground py-8 text-center text-sm">
                    {group.emptyMessage}
                  </p>
                ) : (
                  group.orders.map((order) => (
                    <OrderCard
                      key={order.id}
                      onAction={onAction}
                      onItemAction={onItemAction}
                      order={order}
                      role={ADMIN_ROLE}
                    />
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
  const delivery = useOperationId();
  const queryClient = useQueryClient();
  const [tableFilter, setTableFilter] = useState("");
  const [waitressFilter, setWaitressFilter] = useState("");
  const [reservationOrder, setReservationOrder] = useState<OrderData | null>(
    null
  );

  const ordersQuery = useQuery(trpc.orders.getActive.queryOptions());

  const settingQuery = useQuery(
    trpc.settings.get.queryOptions({ key: "caja_can_manage_orders" })
  );
  const cajaCanManageOrders = settingQuery.data?.value === true;
  const settingsQueryKey = trpc.settings.get.queryKey({
    key: "caja_can_manage_orders",
  });

  const invalidateActiveOrders = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: trpc.orders.getActive.queryKey(),
    });
  }, [queryClient, trpc]);

  useAdminOrdersRealtimeSync(invalidateActiveOrders);

  useRealtimeTopic("store_settings", () => {
    void queryClient.invalidateQueries({
      queryKey: settingsQueryKey,
    });
  });

  const updateSetting = useMutation(
    trpc.settings.update.mutationOptions({
      onMutate: async ({ value }) => {
        await queryClient.cancelQueries({
          queryKey: settingsQueryKey,
        });
        const previousSetting = queryClient.getQueryData(settingsQueryKey);
        queryClient.setQueryData(settingsQueryKey, {
          key: "caja_can_manage_orders",
          value,
        });
        return { previousSetting };
      },
      onError: (error, _variables, context) => {
        if (context?.previousSetting !== undefined) {
          queryClient.setQueryData(settingsQueryKey, context.previousSetting);
        }
        toast.error(`Error al actualizar la configuración: ${error.message}`);
      },
      onSuccess: (data) => {
        void queryClient.invalidateQueries({
          queryKey: settingsQueryKey,
        });
        toast.success(
          data.value === true
            ? "Gestión de entregas activada"
            : "Gestión de entregas desactivada"
        );
      },
    })
  );

  const markDelivered = useMutation(
    trpc.orders.markDelivered.mutationOptions({
      onSuccess: (_data, variables) => {
        delivery.reset(variables.operationId);
        return invalidateActiveOrders();
      },
    })
  );
  const markItemsDelivered = useMutation(
    trpc.orders.markItemsDelivered.mutationOptions({
      onSuccess: (_data, variables) => {
        delivery.reset(variables.operationId);
        return invalidateActiveOrders();
      },
    })
  );
  const unmarkItemsDelivered = useMutation(
    trpc.orders.unmarkItemsDelivered.mutationOptions({
      onSuccess: () => invalidateActiveOrders(),
    })
  );
  const cancelOrder = useMutation(
    trpc.orders.cancel.mutationOptions({
      onSuccess: () => invalidateActiveOrders(),
    })
  );
  const removeItem = useMutation(
    trpc.orders.removeItem.mutationOptions({
      onSuccess: () => invalidateActiveOrders(),
    })
  );

  const handleOrderAction = useCallback(
    (action: string, orderId: string) => {
      switch (action) {
        case "markDelivered": {
          markDelivered.mutate(delivery.withId({ orderId }));
          break;
        }
        case "cancel": {
          const target = ordersQuery.data?.find(
            (order) => order.id === orderId
          );
          if (
            target?.items.some((item) => item.preparationStatus === "ready")
          ) {
            setReservationOrder(target);
            break;
          }
          cancelOrder.mutate({ orderId });
          break;
        }
        default: {
          break;
        }
      }
    },
    [markDelivered, cancelOrder, delivery, ordersQuery.data]
  );

  const handleItemAction = useCallback(
    (action: string, itemId: string, orderId: string) => {
      switch (action) {
        case "markItemDelivered": {
          markItemsDelivered.mutate(
            delivery.withId({ orderId, itemIds: [itemId] })
          );
          break;
        }
        case "unmarkItemDelivered": {
          unmarkItemsDelivered.mutate({ orderId, itemIds: [itemId] });
          break;
        }
        case "removeItem": {
          removeItem.mutate({ orderItemId: itemId });
          break;
        }
        default: {
          break;
        }
      }
    },
    [markItemsDelivered, unmarkItemsDelivered, removeItem, delivery]
  );

  const handleToggleCajaManage = useCallback(
    (checked: boolean) => {
      updateSetting.mutate({ key: "caja_can_manage_orders", value: checked });
    },
    [updateSetting]
  );

  return (
    <>
      <AdminOrdersView
        cajaCanManageOrders={cajaCanManageOrders}
        errorMessage={
          ordersQuery.error ? "Error al cargar las órdenes activas." : undefined
        }
        isLoading={ordersQuery.isLoading}
        onAction={handleOrderAction}
        onItemAction={handleItemAction}
        onTableFilterChange={setTableFilter}
        onToggleCajaManage={handleToggleCajaManage}
        onWaitressFilterChange={setWaitressFilter}
        orders={(ordersQuery.data ?? []) as AdminLiveOrder[]}
        tableFilter={tableFilter}
        togglePending={updateSetting.isPending}
        waitressFilter={waitressFilter}
      />
      {reservationOrder ? (
        <OrderReservationsDialog
          onClose={() => setReservationOrder(null)}
          order={reservationOrder}
        />
      ) : null}
    </>
  );
}
