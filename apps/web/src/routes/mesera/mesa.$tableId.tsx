import { useRealtimeTable } from "@pan-de-yuca/realtime";
import { Button } from "@pan-de-yuca/ui/components/button";
import {
  OrderCard,
  type OrderData,
  type UserRole,
} from "@pan-de-yuca/ui/components/pos/order-card";
import { TableDetailSkeleton } from "@pan-de-yuca/ui/components/skeletons/table-detail-skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Plus } from "lucide-react";
import { toast } from "sonner";

import { createOptimisticHandlers } from "@/utils/optimistic";
import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/mesera/mesa/$tableId")({
  component: MesaView,
});

const MESERA_ROLE: UserRole = "mesera";

function OrderCardItem({
  order,
  onAction,
}: {
  onAction: (action: string, orderId: string) => void;
  order: OrderData;
}) {
  return <OrderCard onAction={onAction} order={order} role={MESERA_ROLE} />;
}

function MesaView() {
  const { tableId } = Route.useParams();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const ordersQuery = useQuery(
    trpc.orders.getByTable.queryOptions({ tableId })
  );

  // Realtime: refresh when orders or items change for this table
  useRealtimeTable({ table: "order" }, () => {
    queryClient.invalidateQueries({
      queryKey: trpc.orders.getByTable.queryKey({ tableId }),
    });
  });

  useRealtimeTable({ table: "order_item" }, () => {
    queryClient.invalidateQueries({
      queryKey: trpc.orders.getByTable.queryKey({ tableId }),
    });
  });

  const deliverOptimistic = createOptimisticHandlers<
    OrderData[],
    { orderId: string }
  >({
    queryClient,
    queryKey: trpc.orders.getByTable.queryKey({ tableId }),
    updater: (orders, { orderId }) =>
      orders.map((o) => (o.id === orderId ? { ...o, status: "delivered" } : o)),
  });

  const markDelivered = useMutation(
    trpc.orders.markDelivered.mutationOptions({
      ...deliverOptimistic,
      onSuccess: () => {
        toast.success("Pedido marcado como entregado");
      },
      onError: (err, vars, ctx) => {
        deliverOptimistic.onError(err, vars, ctx);
        toast.error(
          `Error: ${err instanceof Error ? err.message : "desconocido"}`
        );
      },
    })
  );

  const cancelOptimistic = createOptimisticHandlers<
    OrderData[],
    { orderId: string }
  >({
    queryClient,
    queryKey: trpc.orders.getByTable.queryKey({ tableId }),
    updater: (orders, { orderId }) => orders.filter((o) => o.id !== orderId),
  });

  const cancelOrder = useMutation(
    trpc.orders.cancel.mutationOptions({
      ...cancelOptimistic,
      onSuccess: () => {
        toast.success("Pedido cancelado");
      },
      onError: (err, vars, ctx) => {
        cancelOptimistic.onError(err, vars, ctx);
        toast.error(
          `Error: ${err instanceof Error ? err.message : "desconocido"}`
        );
      },
    })
  );

  const handleAction = (action: string, orderId: string) => {
    if (action === "markDelivered") {
      markDelivered.mutate({ orderId });
    } else if (action === "cancel") {
      cancelOrder.mutate({ orderId });
    }
  };

  const orders = ordersQuery.data ?? [];
  const tableInfo = orders[0]?.table;
  const tableLabel = tableInfo
    ? (tableInfo.label ?? `Mesa ${tableInfo.number}`)
    : "Mesa";

  if (ordersQuery.isLoading) {
    return <TableDetailSkeleton />;
  }

  return (
    <div className="p-3 md:p-4">
      <div className="mb-3 flex items-center justify-between md:mb-4">
        <div className="flex items-center gap-2">
          <Button
            aria-label="Volver a mesas"
            className="min-h-11 min-w-11"
            onClick={() => navigate({ to: "/mesera" })}
            size="sm"
            variant="ghost"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
          </Button>
          <h1 className="font-bold text-xl">{tableLabel}</h1>
        </div>

        <Link search={{ tableId }} to="/mesera/nuevo-pedido">
          <Button className="min-h-11" size="sm">
            <Plus aria-hidden="true" className="mr-1 size-4" />
            Nuevo Pedido
          </Button>
        </Link>
      </div>

      {orders.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground text-sm">
          No hay pedidos activos para esta mesa
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4">
          {orders.map((orderData) => (
            <OrderCardItem
              key={orderData.id}
              onAction={handleAction}
              order={orderData}
            />
          ))}
        </div>
      )}
    </div>
  );
}
