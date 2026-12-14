import { useRealtimeTopic } from "@alina/realtime";
import { DataList, DataListToolbar } from "@alina/ui/components/data-list";
import type { DataListColumn } from "@alina/ui/components/data-list";
import { Label } from "@alina/ui/components/label";
import { Page, PageHeader } from "@alina/ui/components/page";
import { OrderCard } from "@alina/ui/components/pos/order-card";
import type { OrderData, UserRole } from "@alina/ui/components/pos/order-card";
import { StatusBadge } from "@alina/ui/components/pos/status-badge";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { Switch } from "@alina/ui/components/switch";
import type { Tone } from "@alina/ui/lib/tone";
import { formatPrice, getElapsedTime } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ClipboardList } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import { OrderReservationsDialog } from "@/components/inventory/order-reservations-dialog";
import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

import {
  filterAdminOrders,
  getOrderSummary,
  getOrderTableLabel,
  getOrderTotal,
  groupAdminOrders,
  registerAdminOrdersRealtimeSubscriptions,
} from "./ordenes.helpers";
import type {
  AdminLiveOrder,
  AdminOrderFilter,
  AdminOrderStatus,
} from "./ordenes.helpers";

const ADMIN_ROLE: UserRole = "admin";

export const Route = createFileRoute("/admin/ordenes")({
  component: AdminOrdersPage,
});

const STATUS_LABELS: Record<AdminLiveOrder["status"], string> = {
  pending: "Pendiente",
  in_progress: "En preparación",
  partially_ready: "Parcialmente lista",
  ready: "Lista",
  partially_delivered: "Entrega parcial",
  delivered: "Entregada",
  paid: "Pagada",
  cancelled: "Cancelada",
};

const STATUS_TONES: Record<AdminOrderStatus, Tone> = {
  pending: "warning",
  in_progress: "info",
  partially_ready: "success",
  ready: "success",
  partially_delivered: "brand",
  delivered: "brand",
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
  onToggleCajaManage?: (checked: boolean) => void;
  orders: AdminLiveOrder[];
  togglePending?: boolean;
}

const money = (order: AdminLiveOrder) =>
  `$${formatPrice(getOrderTotal(order))}`;

const ORDER_COLUMNS: DataListColumn<AdminLiveOrder>[] = [
  {
    key: "table",
    header: "Mesa",
    cell: (order) => (
      <span className="font-medium whitespace-nowrap">
        {getOrderTableLabel(order)}
      </span>
    ),
  },
  {
    key: "waitress",
    header: "Mesera",
    hideBelow: "lg",
    cell: (order) => (
      <span className="text-muted-foreground whitespace-nowrap">
        {order.waitress.name}
      </span>
    ),
  },
  {
    key: "items",
    header: "Productos",
    hideBelow: "xl",
    className: "max-w-80",
    cell: (order) => (
      <span className="text-muted-foreground line-clamp-1">
        {getOrderSummary(order)}
      </span>
    ),
  },
  {
    key: "age",
    header: "Hace",
    cell: (order) => (
      <span className="text-muted-foreground whitespace-nowrap tabular-nums">
        {getElapsedTime(order.createdAt)}
      </span>
    ),
  },
  {
    key: "status",
    header: "Estado",
    cell: (order) => <StatusBadge status={order.status} variant="order" />,
  },
  {
    key: "total",
    header: "Total",
    align: "right",
    cell: (order) => (
      <span className="font-medium whitespace-nowrap">{money(order)}</span>
    ),
  },
];

export function AdminOrdersView({
  cajaCanManageOrders = false,
  errorMessage,
  isLoading,
  onAction,
  onItemAction,
  onToggleCajaManage,
  orders,
  togglePending = false,
}: AdminOrdersViewProps) {
  const [status, setStatus] = useState<AdminOrderFilter>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filteredOrders = useMemo(
    () => filterAdminOrders(orders, { query, status }),
    [orders, query, status]
  );
  // Counts follow the search, so each pill says what clicking it would show
  const searched = useMemo(
    () => filterAdminOrders(orders, { query, status: "all" }),
    [orders, query]
  );
  const groups = useMemo(() => groupAdminOrders(searched), [searched]);
  const selected = orders.find((order) => order.id === selectedId);

  const hasFilters = query.trim().length > 0 || status !== "all";

  const header = (
    <PageHeader
      actions={
        onToggleCajaManage ? (
          <div className="flex min-h-11 items-center gap-2">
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
        ) : null
      }
      description="Pedidos activos por estado, mesa y mesera."
      title="Órdenes"
    />
  );

  if (isLoading) {
    return (
      <Page>
        {header}
        <CardGridSkeleton cards={4} />
      </Page>
    );
  }

  if (errorMessage) {
    return (
      <Page>
        {header}
        <p className="text-destructive p-8 text-center text-sm">
          {errorMessage}
        </p>
      </Page>
    );
  }

  return (
    <Page>
      {header}
      <DataList
        aria-label="Órdenes activas"
        columns={ORDER_COLUMNS}
        empty={
          <div className="text-center">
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
                ? "Prueba con otro estado, mesa o mesera."
                : "Cuando entren pedidos, aparecerán aquí automáticamente."}
            </p>
          </div>
        }
        card={(order) => ({
          amount: money(order),
          badge: <StatusBadge status={order.status} variant="order" />,
          meta: `${order.waitress.name} · ${getElapsedTime(order.createdAt)}`,
          subtitle: getOrderSummary(order),
          title: getOrderTableLabel(order),
        })}
        rowAction={{
          cardLabel: "Ver detalle",
          label: "Ver",
          onSelect: (order) => setSelectedId(order.id),
        }}
        rowKey={(order) => order.id}
        rows={filteredOrders}
        toolbar={
          <DataListToolbar
            filter={status}
            filters={[
              { value: "all", label: "Todas", count: searched.length },
              ...groups
                // An empty status is a dead click; keep it only while selected
                .filter(
                  (group) => group.orders.length > 0 || group.status === status
                )
                .map((group) => ({
                  value: group.status,
                  label: group.label,
                  count: group.orders.length,
                  tone: STATUS_TONES[group.status],
                })),
            ]}
            onFilterChange={(value) => setStatus(value as AdminOrderFilter)}
            onSearchChange={setQuery}
            search={query}
            searchLabel="Buscar por mesa o mesera"
            searchPlaceholder="Mesa o mesera…"
          />
        }
        total={orders.length}
      />

      <ResponsiveDialog
        description={
          selected
            ? `${STATUS_LABELS[selected.status]} · ${getElapsedTime(selected.createdAt)}`
            : undefined
        }
        onOpenChange={(open) => {
          if (!open) {
            setSelectedId(null);
          }
        }}
        open={selected !== undefined}
        title={selected ? getOrderTableLabel(selected) : "Orden"}
      >
        {selected ? (
          <OrderCard
            onAction={onAction}
            onItemAction={onItemAction}
            order={selected}
            role={ADMIN_ROLE}
          />
        ) : null}
      </ResponsiveDialog>
    </Page>
  );
}

function AdminOrdersPage() {
  const trpc = useTRPC();
  const delivery = useOperationId();
  const queryClient = useQueryClient();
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
        onToggleCajaManage={handleToggleCajaManage}
        orders={(ordersQuery.data ?? []) as AdminLiveOrder[]}
        togglePending={updateSetting.isPending}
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
