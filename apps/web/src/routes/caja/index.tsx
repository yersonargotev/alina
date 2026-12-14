import { useRealtimeTopic } from "@alina/realtime";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { DataListToolbar, ToneDot } from "@alina/ui/components/data-list";
import { Page, PageHeader } from "@alina/ui/components/page";
import { StatusBadge } from "@alina/ui/components/pos/status-badge";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import type { Tone } from "@alina/ui/lib/tone";
import { cn, formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Banknote, CreditCard, Send, Wallet } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import type { ReceiptSettings } from "@/components/receipt/receipt-ticket";
import { usePrintReceipt } from "@/components/receipt/use-print-receipt";
import { TodaySalesChip } from "@/components/today-sales-chip";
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

type CajaGroupStatus =
  | "delivered"
  | "in_progress"
  | "partially_delivered"
  | "partially_ready"
  | "pending"
  | "ready";
type CajaFilter = CajaGroupStatus | "all";

/** Order of the groups on screen: what can be charged first */
const ORDER_GROUPS: { label: string; status: CajaGroupStatus; tone: Tone }[] = [
  { status: "delivered", label: "Listos para cobrar", tone: "brand" },
  { status: "partially_delivered", label: "Entrega parcial", tone: "brand" },
  { status: "ready", label: "Listos para entregar", tone: "success" },
  { status: "partially_ready", label: "Parcialmente listos", tone: "success" },
  { status: "in_progress", label: "En preparación", tone: "info" },
  { status: "pending", label: "Pendientes", tone: "warning" },
];

const orderTotal = (order: Order) =>
  order.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

function CajaIndex() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { session } = Route.useRouteContext();
  const cashierName = session?.user.name ?? "";
  const [filter, setFilter] = useState<CajaFilter>("all");

  const ordersQuery = useQuery(trpc.orders.getActive.queryOptions());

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
  const groups = ORDER_GROUPS.map((group) => ({
    ...group,
    orders: orders.filter((order) => order.status === group.status),
  }));
  const groupedCount = groups.reduce(
    (sum, group) => sum + group.orders.length,
    0
  );
  const visibleGroups = groups.filter(
    (group) =>
      group.orders.length > 0 && (filter === "all" || group.status === filter)
  );

  const header = (
    <PageHeader
      actions={<TodaySalesChip />}
      description="Cobra los pedidos entregados y sigue el resto hasta la mesa."
      title="Cobrar"
    />
  );

  if (ordersQuery.isLoading) {
    return (
      <Page>
        {header}
        <CardGridSkeleton cards={4} />
      </Page>
    );
  }

  if (ordersQuery.error) {
    return (
      <Page>
        {header}
        <p className="text-destructive p-8 text-center text-sm">
          Error al cargar los pedidos. Intente de nuevo.
        </p>
      </Page>
    );
  }

  return (
    <Page>
      {header}

      {groupedCount === 0 ? (
        <div className="bg-card ring-border rounded-surface p-10 text-center shadow-sm ring-1">
          <Wallet
            aria-hidden="true"
            className="text-muted-foreground mx-auto mb-3 size-10"
          />
          <p className="text-sm font-medium">No hay pedidos para cobrar</p>
          <p className="text-muted-foreground mt-1 text-sm">
            Cuando las meseras entreguen pedidos, aparecerán aquí.
          </p>
        </div>
      ) : (
        <>
          <DataListToolbar
            filter={filter}
            filters={[
              { value: "all", label: "Todos", count: groupedCount },
              ...groups
                // An empty status is a dead click; keep it only while selected
                .filter(
                  (group) => group.orders.length > 0 || group.status === filter
                )
                .map((group) => ({
                  value: group.status,
                  label: group.label,
                  count: group.orders.length,
                  tone: group.tone,
                })),
            ]}
            onFilterChange={(value) => setFilter(value as CajaFilter)}
          />

          {visibleGroups.length === 0 ? (
            <p className="text-muted-foreground py-8 text-center text-sm">
              No hay pedidos en este estado
            </p>
          ) : null}

          {visibleGroups.map((group) => (
            <section
              aria-labelledby={`caja-group-${group.status}`}
              className="flex flex-col gap-3"
              key={group.status}
            >
              <h2
                className={cn(
                  "flex items-center gap-2 text-lg font-semibold",
                  group.status !== "delivered" && "text-muted-foreground"
                )}
                id={`caja-group-${group.status}`}
              >
                <ToneDot tone={group.tone} />
                {`${group.label} (${group.orders.length})`}
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {group.orders.map((order) => (
                  <OrderGroupCard
                    cajaCanManageOrders={cajaCanManageOrders}
                    cashierName={cashierName}
                    key={order.id}
                    order={order}
                    receiptSettings={receiptSettings}
                  />
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </Page>
  );
}

/** Picks the card for an order by the group it sits in */
function OrderGroupCard({
  cajaCanManageOrders,
  cashierName,
  order,
  receiptSettings,
}: {
  cajaCanManageOrders: boolean;
  cashierName: string;
  order: Order;
  receiptSettings: ReceiptSettings | null;
}) {
  if (order.status === "delivered") {
    return (
      <PaymentCard
        cashierName={cashierName}
        order={order}
        receiptSettings={receiptSettings}
      />
    );
  }
  if (order.status === "partially_delivered") {
    return (
      <PartialDeliveryCard
        cajaCanManageOrders={cajaCanManageOrders}
        order={order}
      />
    );
  }
  if (order.status === "ready" || order.status === "partially_ready") {
    return (
      <ReadyOrderCard cajaCanManageOrders={cajaCanManageOrders} order={order} />
    );
  }
  return <InfoOrderCard order={order} />;
}

/** Table label and status badge at the top of every caja card */
function OrderCardHeader({
  order,
  subtitle,
}: {
  order: Order;
  subtitle?: string;
}) {
  return (
    <CardHeader>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <CardTitle className="font-display text-xl font-semibold">
            {order.table.label ?? `Mesa ${order.table.number}`}
          </CardTitle>
          {subtitle ? (
            <p className="text-muted-foreground text-xs">{subtitle}</p>
          ) : null}
        </div>
        <StatusBadge status={order.status} variant="order" />
      </div>
    </CardHeader>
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

  const total = orderTotal(order);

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
      <Card className="border-success-line bg-success-soft w-full justify-center border">
        <CardContent className="flex items-center justify-center py-8">
          <p className="text-success text-lg font-semibold">Pago registrado</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full">
      <OrderCardHeader
        order={order}
        subtitle={`Mesera: ${order.waitress.name}`}
      />

      <CardContent className="flex flex-col gap-3">
        <ul className="divide-border divide-y text-sm">
          {order.items.map((item) => (
            <li
              className="flex items-start justify-between gap-3 py-2"
              key={item.id}
            >
              <span className="flex min-w-0 items-start gap-2">
                <span className="text-muted-foreground font-medium tabular-nums">
                  {item.quantity}x
                </span>
                <span>{item.product.name}</span>
              </span>
              <span className="text-muted-foreground whitespace-nowrap tabular-nums">
                ${formatPrice(item.unitPrice * item.quantity)}
              </span>
            </li>
          ))}
        </ul>

        <div className="border-border flex items-baseline justify-between border-t pt-3">
          <span className="text-sm font-medium">Total</span>
          <span className="font-display text-2xl font-semibold whitespace-nowrap tabular-nums">
            ${formatPrice(total)}
          </span>
        </div>

        <fieldset className="grid grid-cols-3 gap-2">
          <legend className="sr-only">Método de pago</legend>
          {PAYMENT_METHODS.map((method) => {
            const Icon = method.icon;
            const isSelected = selectedMethod === method.value;
            return (
              <Button
                aria-label={method.label}
                aria-pressed={isSelected}
                className="min-w-0"
                key={method.value}
                onClick={() => setSelectedMethod(method.value)}
                variant={isSelected ? "default" : "outline"}
              >
                <Icon aria-hidden="true" />
                <span className="hidden truncate sm:inline">
                  {method.label}
                </span>
              </Button>
            );
          })}
        </fieldset>
      </CardContent>

      <CardFooter className="mt-auto">
        <Button
          className="w-full"
          disabled={processPayment.isPending}
          onClick={handlePay}
          size="lg"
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

  const total = orderTotal(order);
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
    <Card className="w-full">
      <OrderCardHeader order={order} />
      <CardContent>
        {cajaCanManageOrders ? (
          <ul className="divide-border divide-y">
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
                  >
                    Entregar
                  </Button>
                );
              }

              return (
                <li
                  className="flex min-h-14 items-center justify-between gap-3 py-1.5 text-sm"
                  key={item.id}
                >
                  <span
                    className={cn(
                      "min-w-0",
                      isDelivered && "text-muted-foreground line-through"
                    )}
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
            <p className="text-muted-foreground text-sm tabular-nums">
              {deliveredCount}/{order.items.length} ítems entregados — $
              {formatPrice(total)}
            </p>
            <p className="text-muted-foreground mt-1 text-xs">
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

  const total = orderTotal(order);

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
    <Card
      className={cn(
        "w-full",
        !cajaCanManageOrders && "bg-muted/40 shadow-none"
      )}
    >
      <OrderCardHeader order={order} />

      <CardContent>
        {cajaCanManageOrders ? (
          <ul className="divide-border divide-y">
            {order.items.map((item) => {
              const canDeliver =
                item.preparationStatus === "ready" &&
                item.deliveryStatus === "pending";
              return (
                <li
                  className="flex min-h-14 items-center justify-between gap-3 py-1.5 text-sm"
                  key={item.id}
                >
                  <span className="min-w-0">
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
            <p className="text-muted-foreground text-sm tabular-nums">
              {order.items.length} ítems — ${formatPrice(total)}
            </p>
            <p className="text-muted-foreground mt-1 text-xs">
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
  const total = orderTotal(order);

  return (
    <Card className="bg-muted/40 w-full shadow-none">
      <OrderCardHeader order={order} />

      <CardContent>
        <p className="text-muted-foreground text-sm tabular-nums">
          {order.items.length} ítems — ${formatPrice(total)}
        </p>
        <p className="text-muted-foreground mt-1 text-xs">
          {order.waitress.name}
        </p>
      </CardContent>
    </Card>
  );
}
