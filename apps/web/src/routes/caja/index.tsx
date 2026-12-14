import { useRealtimeTopic } from "@alina/realtime";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { StatusBadge } from "@alina/ui/components/pos/status-badge";
import { Separator } from "@alina/ui/components/separator";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Banknote, CreditCard, Send } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import type { ReceiptSettings } from "@/components/receipt/receipt-ticket";
import { usePrintReceipt } from "@/components/receipt/use-print-receipt";
import {
  createMultiKeyOptimisticHandlers,
  createOptimisticHandlers,
} from "@/utils/optimistic";
import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

import {
  optimisticallyDeliverItems,
  optimisticallyUndeliverItems,
} from "./optimistic-delivery";
import type { CajaOrder as Order } from "./optimistic-delivery";

export const Route = createFileRoute("/caja/")({
  component: CajaIndex,
});

const RECEIPT_SETTINGS_KEY = "receipt_settings";

type PaymentMethod = "efectivo" | "tarjeta" | "transferencia";

const PAYMENT_METHODS: {
  icon: typeof Banknote;
  label: string;
  value: PaymentMethod;
}[] = [
  { value: "efectivo", label: "Efectivo", icon: Banknote },
  { value: "tarjeta", label: "Tarjeta", icon: CreditCard },
  { value: "transferencia", label: "Transferencia", icon: Send },
];

function CajaIndex() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { session } = Route.useRouteContext();
  const cashierName = session?.user.name ?? "";

  const ordersQuery = useQuery(trpc.orders.getActive.queryOptions());
  const summaryQuery = useQuery(trpc.orders.getDailySummary.queryOptions({}));

  const settingQuery = useQuery(
    trpc.settings.get.queryOptions({ key: "caja_can_manage_orders" })
  );
  const cajaCanManageOrders = settingQuery.data?.value === true;

  const receiptSettingsQuery = useQuery(
    trpc.settings.get.queryOptions({ key: RECEIPT_SETTINGS_KEY })
  );
  const receiptSettings =
    (receiptSettingsQuery.data?.value as ReceiptSettings | null) ?? null;

  // Realtime: refresh when orders change
  useRealtimeTopic("order", () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.orders.getActive.queryKey(),
    });
    void queryClient.invalidateQueries({
      queryKey: trpc.orders.getDailySummary.queryKey({}),
    });
  });

  // Realtime: refresh when order items change (status updates from cocina)
  useRealtimeTopic("order_item", () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.orders.getActive.queryKey(),
    });
  });

  // Realtime: refresh when settings change
  useRealtimeTopic("store_settings", () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.settings.get.queryKey({ key: "caja_can_manage_orders" }),
    });
  });

  const orders = (ordersQuery.data ?? []) as Order[];

  const deliveredOrders = orders.filter((o) => o.status === "delivered");
  const partiallyDeliveredOrders = orders.filter(
    (o) => o.status === "partially_delivered"
  );
  const readyOrders = orders.filter((o) => o.status === "ready");
  const partiallyReadyOrders = orders.filter(
    (o) => o.status === "partially_ready"
  );
  const inProgressOrders = orders.filter((o) => o.status === "in_progress");
  const pendingOrders = orders.filter((o) => o.status === "pending");

  const hasAnyOrders = [
    deliveredOrders,
    partiallyDeliveredOrders,
    readyOrders,
    partiallyReadyOrders,
    inProgressOrders,
    pendingOrders,
  ].some((group) => group.length > 0);

  if (ordersQuery.isLoading) {
    return <CardGridSkeleton cards={4} />;
  }

  if (ordersQuery.error) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-destructive text-sm">
          Error al cargar los pedidos. Intente de nuevo.
        </p>
      </div>
    );
  }

  return (
    <div className="p-3 md:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 md:mb-4">
        <h1 className="text-xl font-bold">Cobrar</h1>
        <span className="bg-success-soft text-success rounded-control px-3 py-1 text-sm font-medium whitespace-nowrap tabular-nums">
          Hoy: ${formatPrice(summaryQuery.data?.totalSales ?? 0)}
        </span>
      </div>

      {hasAnyOrders ? null : (
        <p className="text-muted-foreground py-8 text-center text-sm">
          No hay pedidos para cobrar
        </p>
      )}

      {/* Listos para cobrar — delivered */}
      {deliveredOrders.length > 0 ? (
        <section className="mb-6">
          <h2 className="mb-3 text-lg font-semibold">
            Listos para cobrar ({deliveredOrders.length})
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
            {deliveredOrders.map((order) => (
              <PaymentCard
                cashierName={cashierName}
                key={order.id}
                order={order}
                receiptSettings={receiptSettings}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Entrega parcial — partially_delivered */}
      {partiallyDeliveredOrders.length > 0 ? (
        <section className="mb-6">
          <h2 className="text-muted-foreground mb-3 text-lg font-semibold">
            Entrega parcial ({partiallyDeliveredOrders.length})
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
            {partiallyDeliveredOrders.map((order) => (
              <PartialDeliveryCard
                cajaCanManageOrders={cajaCanManageOrders}
                key={order.id}
                order={order}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Listos para entregar — ready */}
      {readyOrders.length > 0 ? (
        <section className="mb-6">
          <h2 className="text-muted-foreground mb-3 text-lg font-semibold">
            Listos para entregar ({readyOrders.length})
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
            {readyOrders.map((order) => (
              <ReadyOrderCard
                cajaCanManageOrders={cajaCanManageOrders}
                key={order.id}
                order={order}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Parcialmente listos — partially_ready */}
      {partiallyReadyOrders.length > 0 ? (
        <section className="mb-6">
          <h2 className="text-muted-foreground mb-3 text-lg font-semibold">
            Parcialmente listos ({partiallyReadyOrders.length})
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
            {partiallyReadyOrders.map((order) => (
              <ReadyOrderCard
                cajaCanManageOrders={cajaCanManageOrders}
                key={order.id}
                order={order}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* En preparación — in_progress */}
      {inProgressOrders.length > 0 ? (
        <section className="mb-6">
          <h2 className="text-muted-foreground mb-3 text-lg font-semibold">
            En preparación ({inProgressOrders.length})
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
            {inProgressOrders.map((order) => (
              <InfoOrderCard key={order.id} order={order} />
            ))}
          </div>
        </section>
      ) : null}

      {/* Pendientes — pending */}
      {pendingOrders.length > 0 ? (
        <section className="mb-6">
          <h2 className="text-muted-foreground mb-3 text-lg font-semibold">
            Pendientes ({pendingOrders.length})
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
            {pendingOrders.map((order) => (
              <InfoOrderCard key={order.id} order={order} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

/**
 * Card for a delivered order, with payment method selection and pay button.
 */
function PaymentCard({
  cashierName,
  order,
  receiptSettings,
}: {
  cashierName: string;
  order: Order;
  receiptSettings: ReceiptSettings | null;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const printReceipt = usePrintReceipt();
  const [selectedMethod, setSelectedMethod] =
    useState<PaymentMethod>("efectivo");
  const [showConfirmation, setShowConfirmation] = useState(false);

  const tableLabel = order.table.label ?? `Mesa ${order.table.number}`;
  const total = order.items.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0
  );

  const paymentOptimistic = createMultiKeyOptimisticHandlers<{
    orderId: string;
    paymentMethod: string;
  }>([
    {
      queryClient,
      queryKey: trpc.orders.getActive.queryKey(),
      updater: (oldData, { orderId }) =>
        Array.isArray(oldData)
          ? oldData.filter((o: Order) => o.id !== orderId)
          : oldData,
    },
  ]);

  const processPayment = useMutation(
    trpc.orders.processPayment.mutationOptions({
      ...paymentOptimistic,
      onSuccess: () => {
        setShowConfirmation(true);
        setTimeout(() => setShowConfirmation(false), 2000);
        void queryClient.invalidateQueries({
          queryKey: trpc.orders.getDailySummary.queryKey({}),
        });
        void queryClient.invalidateQueries({
          queryKey: trpc.orders.getHistory.queryKey({ limit: 20 }),
        });
        toast.success("Pago registrado exitosamente");

        printReceipt({
          order: {
            cashier: cashierName ? { name: cashierName } : null,
            createdAt: order.createdAt,
            id: order.id,
            items: order.items.map((item) => ({
              id: item.id,
              modifiers: item.modifiers ?? [],
              product: { name: item.product.name },
              quantity: item.quantity,
              unitPrice: item.unitPrice,
            })),
            paymentMethod: selectedMethod,
            table: order.table,
            totalAmount: total,
            waitress: order.waitress,
          },
          settings: receiptSettings,
        });
      },
      onError: (err, vars, ctx) => {
        paymentOptimistic.onError(err, vars, ctx);
        toast.error(
          `Error al cobrar: ${err instanceof Error ? err.message : "desconocido"}`
        );
      },
    })
  );

  const handlePay = () => {
    processPayment.mutate({
      orderId: order.id,
      paymentMethod: selectedMethod,
    });
  };

  if (showConfirmation) {
    return (
      <Card className="border-success-line bg-success-soft">
        <CardContent className="flex items-center justify-center py-8">
          <p className="text-success text-lg font-semibold">Pago registrado</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>{tableLabel}</CardTitle>
          <StatusBadge status={order.status} variant="order" />
        </div>
        <p className="text-muted-foreground text-xs">
          Mesera: {order.waitress.name}
        </p>
      </CardHeader>

      <Separator />

      <CardContent>
        <ul className="space-y-1.5">
          {order.items.map((item) => (
            <li
              className="flex items-center justify-between gap-2 text-sm"
              key={item.id}
            >
              <div className="flex items-start gap-2">
                <span className="text-muted-foreground font-medium">
                  {item.quantity}x
                </span>
                <span>{item.product.name}</span>
              </div>
              <span className="text-muted-foreground">
                ${formatPrice(item.unitPrice * item.quantity)}
              </span>
            </li>
          ))}
        </ul>

        <Separator className="my-3" />

        <div className="flex items-center justify-between text-lg font-bold">
          <span>Total</span>
          <span>${formatPrice(total)}</span>
        </div>

        {/* Payment method selector */}
        <div className="mt-3 flex gap-2">
          {PAYMENT_METHODS.map((method) => {
            const Icon = method.icon;
            const isSelected = selectedMethod === method.value;
            return (
              <Button
                className="min-h-11 flex-1"
                key={method.value}
                onClick={() => setSelectedMethod(method.value)}
                size="sm"
                variant={isSelected ? "default" : "outline"}
              >
                <Icon aria-hidden="true" className="mr-1 size-4" />
                <span className="hidden sm:inline">{method.label}</span>
              </Button>
            );
          })}
        </div>
      </CardContent>

      <CardFooter>
        <Button
          className="w-full"
          disabled={processPayment.isPending}
          onClick={handlePay}
        >
          {processPayment.isPending
            ? "Procesando..."
            : `Cobrar $${formatPrice(total)}`}
        </Button>
      </CardFooter>
    </Card>
  );
}

/**
 * Card for partially delivered orders, with optional per-item Entregar/Revertir buttons.
 */
function PartialDeliveryCard({
  cajaCanManageOrders,
  order,
}: {
  cajaCanManageOrders: boolean;
  order: Order;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const activeOrdersQueryKey = trpc.orders.getActive.queryKey();
  const delivery = useOperationId();

  const tableLabel = order.table.label ?? `Mesa ${order.table.number}`;
  const total = order.items.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0
  );
  const deliveredCount = order.items.filter(
    (i) => i.deliveryStatus === "delivered"
  ).length;

  const markItemsOptimistic = createOptimisticHandlers<
    Order[],
    { itemIds: string[]; orderId: string }
  >({
    queryClient,
    queryKey: activeOrdersQueryKey,
    updater: (orders, variables) =>
      optimisticallyDeliverItems(orders, variables),
  });

  const unmarkItemsOptimistic = createOptimisticHandlers<
    Order[],
    { itemIds: string[]; orderId: string }
  >({
    queryClient,
    queryKey: activeOrdersQueryKey,
    updater: (orders, variables) =>
      optimisticallyUndeliverItems(orders, variables),
  });

  const markItemsDelivered = useMutation(
    trpc.orders.markItemsDelivered.mutationOptions({
      ...markItemsOptimistic,
      onSuccess: (_data, variables) => {
        delivery.reset(variables.operationId);
        toast.success("Ítem marcado como entregado");
      },
      onError: (err, vars, ctx) => {
        markItemsOptimistic.onError(err, vars, ctx);
        toast.error(`Error: ${err.message}`);
      },
      onSettled: () => {
        markItemsOptimistic.onSettled();
      },
    })
  );

  const unmarkItemsDelivered = useMutation(
    trpc.orders.unmarkItemsDelivered.mutationOptions({
      ...unmarkItemsOptimistic,
      onSuccess: () => {
        toast.success("Entrega revertida");
      },
      onError: (err, vars, ctx) => {
        unmarkItemsOptimistic.onError(err, vars, ctx);
        toast.error(`Error: ${err.message}`);
      },
      onSettled: () => {
        unmarkItemsOptimistic.onSettled();
      },
    })
  );

  return (
    <Card className="border-warning-line w-full">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>{tableLabel}</CardTitle>
          <StatusBadge status={order.status} variant="order" />
        </div>
      </CardHeader>
      <CardContent>
        {cajaCanManageOrders ? (
          <ul className="space-y-2">
            {order.items.map((item) => {
              const isDelivered = item.deliveryStatus === "delivered";
              const canDeliver =
                item.preparationStatus === "ready" &&
                item.deliveryStatus === "pending";
              let actionButton: ReactNode = null;

              if (isDelivered) {
                actionButton = (
                  <Button
                    disabled={unmarkItemsDelivered.isPending}
                    onClick={() =>
                      unmarkItemsDelivered.mutate({
                        orderId: order.id,
                        itemIds: [item.id],
                      })
                    }
                    size="xs"
                    variant="outline"
                  >
                    Revertir
                  </Button>
                );
              } else if (canDeliver) {
                actionButton = (
                  <Button
                    disabled={markItemsDelivered.isPending}
                    onClick={() =>
                      markItemsDelivered.mutate(
                        delivery.withId({
                          orderId: order.id,
                          itemIds: [item.id],
                        })
                      )
                    }
                    size="xs"
                  >
                    Entregar
                  </Button>
                );
              }

              return (
                <li
                  className="flex items-center justify-between gap-2 text-sm"
                  key={item.id}
                >
                  <span
                    className={
                      isDelivered ? "text-muted-foreground line-through" : ""
                    }
                  >
                    {item.quantity}x {item.product.name}
                  </span>
                  {actionButton}
                </li>
              );
            })}
          </ul>
        ) : (
          <>
            <p className="text-muted-foreground text-sm">
              {deliveredCount}/{order.items.length} ítems entregados — $
              {formatPrice(total)}
            </p>
            <p className="text-muted-foreground mt-1 text-xs italic">
              Pendiente de entrega completa
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Card for ready orders, with optional per-item Entregar buttons when flag is on.
 */
function ReadyOrderCard({
  cajaCanManageOrders,
  order,
}: {
  cajaCanManageOrders: boolean;
  order: Order;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const activeOrdersQueryKey = trpc.orders.getActive.queryKey();
  const delivery = useOperationId();

  const tableLabel = order.table.label ?? `Mesa ${order.table.number}`;
  const total = order.items.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0
  );

  const markItemsOptimistic = createOptimisticHandlers<
    Order[],
    { itemIds: string[]; orderId: string }
  >({
    queryClient,
    queryKey: activeOrdersQueryKey,
    updater: (orders, variables) =>
      optimisticallyDeliverItems(orders, variables),
  });

  const markItemsDelivered = useMutation(
    trpc.orders.markItemsDelivered.mutationOptions({
      ...markItemsOptimistic,
      onSuccess: (_data, variables) => {
        delivery.reset(variables.operationId);
        toast.success("Ítem marcado como entregado");
      },
      onError: (err, vars, ctx) => {
        markItemsOptimistic.onError(err, vars, ctx);
        toast.error(`Error: ${err.message}`);
      },
      onSettled: () => {
        markItemsOptimistic.onSettled();
      },
    })
  );

  return (
    <Card className={`w-full${cajaCanManageOrders ? "" : "opacity-70"}`}>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>{tableLabel}</CardTitle>
          <StatusBadge status={order.status} variant="order" />
        </div>
      </CardHeader>

      <CardContent>
        {cajaCanManageOrders ? (
          <ul className="space-y-2">
            {order.items.map((item) => {
              const canDeliver =
                item.preparationStatus === "ready" &&
                item.deliveryStatus === "pending";
              return (
                <li
                  className="flex items-center justify-between gap-2 text-sm"
                  key={item.id}
                >
                  <span>
                    {item.quantity}x {item.product.name}
                  </span>
                  {canDeliver ? (
                    <Button
                      disabled={markItemsDelivered.isPending}
                      onClick={() =>
                        markItemsDelivered.mutate(
                          delivery.withId({
                            orderId: order.id,
                            itemIds: [item.id],
                          })
                        )
                      }
                      size="xs"
                    >
                      Entregar
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <>
            <p className="text-muted-foreground text-sm">
              {order.items.length} ítems — ${formatPrice(total)}
            </p>
            <p className="text-muted-foreground mt-1 text-xs italic">
              Pendiente de entrega por mesera
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Informational card for orders not yet actionable (partially_ready, in_progress, pending).
 */
function InfoOrderCard({ order }: { order: Order }) {
  const tableLabel = order.table.label ?? `Mesa ${order.table.number}`;
  const total = order.items.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0
  );

  return (
    <Card className="w-full opacity-60">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>{tableLabel}</CardTitle>
          <StatusBadge status={order.status} variant="order" />
        </div>
      </CardHeader>

      <CardContent>
        <p className="text-muted-foreground text-sm">
          {order.items.length} ítems — ${formatPrice(total)}
        </p>
        <p className="text-muted-foreground mt-1 text-xs italic">
          {order.waitress.name}
        </p>
      </CardContent>
    </Card>
  );
}
