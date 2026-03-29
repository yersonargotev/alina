import { useRealtimeTable } from "@alina/realtime";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import type { OrderStatus } from "@alina/ui/components/pos/status-badge";
import { StatusBadge } from "@alina/ui/components/pos/status-badge";
import { Separator } from "@alina/ui/components/separator";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Banknote, CreditCard, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { createMultiKeyOptimisticHandlers } from "@/utils/optimistic";
import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/caja/")({
  component: CajaIndex,
});

type PaymentMethod = "efectivo" | "tarjeta" | "transferencia";

interface OrderItem {
  deliveryStatus: string;
  id: string;
  notes: string | null;
  product: {
    name: string;
  };
  quantity: number;
  unitPrice: number;
}

interface Order {
  createdAt: Date | string;
  id: string;
  items: OrderItem[];
  notes: string | null;
  status: OrderStatus;
  table: {
    label: string | null;
    number: number;
  };
  waitress: {
    name: string;
  };
}

const PAYMENT_METHODS: Array<{
  icon: typeof Banknote;
  label: string;
  value: PaymentMethod;
}> = [
  { value: "efectivo", label: "Efectivo", icon: Banknote },
  { value: "tarjeta", label: "Tarjeta", icon: CreditCard },
  { value: "transferencia", label: "Transferencia", icon: Send },
];

function CajaIndex() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const ordersQuery = useQuery(trpc.orders.getActive.queryOptions());

  // Realtime: refresh when orders change
  useRealtimeTable({ table: "order" }, () => {
    queryClient.invalidateQueries({
      queryKey: trpc.orders.getActive.queryKey(),
    });
    queryClient.invalidateQueries({
      queryKey: trpc.orders.getDailySummary.queryKey({}),
    });
  });

  // Realtime: refresh when order items change (status updates from cocina)
  useRealtimeTable({ table: "order_item" }, () => {
    queryClient.invalidateQueries({
      queryKey: trpc.orders.getActive.queryKey(),
    });
  });

  const orders = (ordersQuery.data ?? []) as Order[];

  const deliveredOrders = orders.filter((o) => o.status === "delivered");
  const partiallyDeliveredOrders = orders.filter(
    (o) => o.status === "partially_delivered"
  );
  const readyOrders = orders.filter(
    (o) => o.status === "ready" || o.status === "partially_ready"
  );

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
      <h1 className="mb-3 font-bold text-xl md:mb-4">Cobrar</h1>

      {deliveredOrders.length === 0 &&
      partiallyDeliveredOrders.length === 0 &&
      readyOrders.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground text-sm">
          No hay pedidos para cobrar
        </p>
      ) : null}

      {/* Delivered orders — ready to pay */}
      {deliveredOrders.length > 0 ? (
        <section className="mb-6">
          <h2 className="mb-3 font-semibold text-lg">
            Listos para cobrar ({deliveredOrders.length})
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
            {deliveredOrders.map((order) => (
              <PaymentCard key={order.id} order={order} />
            ))}
          </div>
        </section>
      ) : null}

      {partiallyDeliveredOrders.length > 0 ? (
        <section className="mb-6">
          <h2 className="mb-3 font-semibold text-lg text-muted-foreground">
            Entrega parcial ({partiallyDeliveredOrders.length})
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
            {partiallyDeliveredOrders.map((order) => (
              <PartialDeliveryCard key={order.id} order={order} />
            ))}
          </div>
        </section>
      ) : null}

      {readyOrders.length > 0 ? (
        <section>
          <h2 className="mb-3 font-semibold text-lg text-muted-foreground">
            Pendiente de entrega ({readyOrders.length})
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
            {readyOrders.map((order) => (
              <ReadyOrderCard key={order.id} order={order} />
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
function PaymentCard({ order }: { order: Order }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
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
        queryClient.invalidateQueries({
          queryKey: trpc.orders.getDailySummary.queryKey({}),
        });
        queryClient.invalidateQueries({
          queryKey: trpc.orders.getHistory.queryKey({ limit: 20 }),
        });
        toast.success("Pago registrado exitosamente");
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
      <Card className="border-emerald-500/30 bg-emerald-500/10">
        <CardContent className="flex items-center justify-center py-8">
          <p className="font-semibold text-emerald-700 text-lg dark:text-emerald-400">
            Pago registrado
          </p>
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
                <span className="font-medium text-muted-foreground">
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

        <div className="flex items-center justify-between font-bold text-lg">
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
 * Simplified card for ready orders (not yet delivered — informational only).
 */
function PartialDeliveryCard({ order }: { order: Order }) {
  const tableLabel = order.table.label ?? `Mesa ${order.table.number}`;
  const total = order.items.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0
  );
  const deliveredCount = order.items.filter(
    (i) => i.deliveryStatus === "delivered"
  ).length;

  return (
    <Card className="w-full border-amber-500/30">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>{tableLabel}</CardTitle>
          <StatusBadge status={order.status} variant="order" />
        </div>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground text-sm">
          {deliveredCount}/{order.items.length} ítems entregados — $
          {formatPrice(total)}
        </p>
        <p className="mt-1 text-muted-foreground text-xs italic">
          Pendiente de entrega completa
        </p>
      </CardContent>
    </Card>
  );
}

function ReadyOrderCard({ order }: { order: Order }) {
  const tableLabel = order.table.label ?? `Mesa ${order.table.number}`;
  const total = order.items.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0
  );

  return (
    <Card className="w-full opacity-70">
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
        <p className="mt-1 text-muted-foreground text-xs italic">
          Pendiente de entrega por mesera
        </p>
      </CardContent>
    </Card>
  );
}
