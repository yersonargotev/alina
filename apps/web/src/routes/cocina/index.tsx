import { useRealtimeTable } from "@pan-de-yuca/realtime";
import { Button } from "@pan-de-yuca/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@pan-de-yuca/ui/components/card";
import { useSoundNotification } from "@pan-de-yuca/ui/components/pos/sound-notification";
import { StatusBadge } from "@pan-de-yuca/ui/components/pos/status-badge";
import { Separator } from "@pan-de-yuca/ui/components/separator";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Clock, UtensilsCrossed, Volume2, VolumeOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/cocina/")({
  component: CocinaIndex,
});

/**
 * Calculates elapsed time since creation and returns a display string.
 */
const getElapsedTime = (createdAt: Date | string): string => {
  const created =
    typeof createdAt === "string" ? new Date(createdAt) : createdAt;
  const now = new Date();
  const diffMs = now.getTime() - created.getTime();
  const diffMin = Math.floor(diffMs / 60_000);

  if (diffMin < 1) {
    return "Ahora";
  }
  if (diffMin < 60) {
    return `${diffMin} min`;
  }

  const diffHours = Math.floor(diffMin / 60);
  const remainingMin = diffMin % 60;
  return `${diffHours}h ${remainingMin}m`;
};

/**
 * Returns a color class based on elapsed minutes for urgency indication.
 */
const getElapsedColor = (createdAt: Date | string): string => {
  const created =
    typeof createdAt === "string" ? new Date(createdAt) : createdAt;
  const diffMin = Math.floor((Date.now() - created.getTime()) / 60_000);

  if (diffMin >= 30) {
    return "text-red-600 dark:text-red-400";
  }
  if (diffMin >= 15) {
    return "text-yellow-600 dark:text-yellow-400";
  }
  return "text-muted-foreground";
};

interface OrderItem {
  id: string;
  notes: string | null;
  product: {
    name: string;
  };
  quantity: number;
  status: "pending" | "preparing" | "ready";
  unitPrice: number;
}

interface Order {
  createdAt: Date | string;
  id: string;
  items: OrderItem[];
  notes: string | null;
  status: string;
  table: {
    label: string | null;
    number: number;
  };
  waitress: {
    name: string;
  };
}

function CocinaIndex() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { isMuted, playNewOrder, toggleMute } = useSoundNotification();
  const pendingRef = useRef<HTMLDivElement>(null);
  const previousOrderIdsRef = useRef<Set<string>>(new Set());
  const [, setTick] = useState(0);

  const ordersQuery = useQuery(trpc.orders.getActive.queryOptions());

  // Timer: force re-render every minute to update elapsed times
  useEffect(() => {
    const interval = setInterval(() => {
      setTick((t) => t + 1);
    }, 60_000);
    return () => clearInterval(interval);
  }, []);

  // Realtime subscriptions
  useRealtimeTable({ table: "order" }, (payload) => {
    queryClient.invalidateQueries({
      queryKey: trpc.orders.getActive.queryKey(),
    });

    // Play sound on new order
    if (payload.eventType === "INSERT") {
      playNewOrder();
    }
  });

  useRealtimeTable({ table: "order_item" }, () => {
    queryClient.invalidateQueries({
      queryKey: trpc.orders.getActive.queryKey(),
    });
  });

  // Auto-scroll to pending section when new orders arrive
  useEffect(() => {
    if (!ordersQuery.data) {
      return;
    }

    const currentIds = new Set(ordersQuery.data.map((o: Order) => o.id));
    const previousIds = previousOrderIdsRef.current;

    let hasNewOrder = false;
    for (const id of currentIds) {
      if (!previousIds.has(id)) {
        hasNewOrder = true;
        break;
      }
    }

    if (hasNewOrder && pendingRef.current) {
      pendingRef.current.scrollIntoView({ behavior: "smooth" });
    }

    previousOrderIdsRef.current = currentIds;
  }, [ordersQuery.data]);

  const updateItemStatus = useMutation(
    trpc.orders.updateItemStatus.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: trpc.orders.getActive.queryKey(),
        });
      },
      onError: (error) => {
        toast.error(`Error: ${error.message}`);
      },
    })
  );

  const handlePrepare = (itemId: string) => {
    updateItemStatus.mutate({ itemId, status: "preparing" });
  };

  const handleReady = (itemId: string) => {
    updateItemStatus.mutate({ itemId, status: "ready" });
  };

  if (ordersQuery.isLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-lg text-muted-foreground">Cargando pedidos...</p>
      </div>
    );
  }

  if (ordersQuery.error) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-destructive text-lg">
          Error al cargar los pedidos. Intente de nuevo.
        </p>
      </div>
    );
  }

  const orders = (ordersQuery.data ?? []) as Order[];

  const pendingOrders = orders.filter((o) => o.status === "pending");
  const inProgressOrders = orders.filter((o) => o.status === "in_progress");
  const readyOrders = orders.filter((o) => o.status === "ready");

  return (
    <div className="grid h-full grid-cols-1 gap-0 lg:grid-cols-3">
      {/* Pendientes Column */}
      <div className="flex flex-col border-r bg-yellow-500/5" ref={pendingRef}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-yellow-500/15 px-4 py-3">
          <h2 className="font-bold text-lg text-yellow-700 dark:text-yellow-400">
            Pendientes ({pendingOrders.length})
          </h2>
          <Button
            aria-label={isMuted ? "Activar sonido" : "Silenciar sonido"}
            onClick={toggleMute}
            size="sm"
            variant="ghost"
          >
            {isMuted ? (
              <VolumeOff aria-hidden="true" className="size-5" />
            ) : (
              <Volume2 aria-hidden="true" className="size-5" />
            )}
          </Button>
        </div>
        <div className="flex-1 space-y-3 overflow-auto p-3">
          {pendingOrders.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">
              No hay pedidos pendientes
            </p>
          ) : (
            pendingOrders.map((order) => (
              <KitchenOrderCard
                key={order.id}
                onPrepare={handlePrepare}
                onReady={handleReady}
                order={order}
              />
            ))
          )}
        </div>
      </div>

      {/* En Preparación Column */}
      <div className="flex flex-col border-r bg-blue-500/5">
        <div className="sticky top-0 z-10 border-b bg-blue-500/15 px-4 py-3">
          <h2 className="font-bold text-blue-700 text-lg dark:text-blue-400">
            En Preparación ({inProgressOrders.length})
          </h2>
        </div>
        <div className="flex-1 space-y-3 overflow-auto p-3">
          {inProgressOrders.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">
              No hay pedidos en preparación
            </p>
          ) : (
            inProgressOrders.map((order) => (
              <KitchenOrderCard
                key={order.id}
                onPrepare={handlePrepare}
                onReady={handleReady}
                order={order}
              />
            ))
          )}
        </div>
      </div>

      {/* Listos Column */}
      <div className="flex flex-col bg-green-500/5">
        <div className="sticky top-0 z-10 border-b bg-green-500/15 px-4 py-3">
          <h2 className="font-bold text-green-700 text-lg dark:text-green-400">
            Listos ({readyOrders.length})
          </h2>
        </div>
        <div className="flex-1 space-y-3 overflow-auto p-3">
          {readyOrders.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">
              No hay pedidos listos
            </p>
          ) : (
            readyOrders.map((order) => (
              <KitchenOrderCard
                key={order.id}
                onPrepare={handlePrepare}
                onReady={handleReady}
                order={order}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Kitchen-optimized order card with large text and touch-friendly buttons.
 */
function KitchenOrderCard({
  order,
  onPrepare,
  onReady,
}: {
  onPrepare: (itemId: string) => void;
  onReady: (itemId: string) => void;
  order: Order;
}) {
  const tableLabel = order.table.label ?? `Mesa ${order.table.number}`;
  const elapsed = getElapsedTime(order.createdAt);
  const elapsedColor = getElapsedColor(order.createdAt);

  return (
    <Card className="w-full">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="font-bold text-lg">{tableLabel}</CardTitle>
          <div className={`flex items-center gap-1.5 text-sm ${elapsedColor}`}>
            <Clock aria-hidden="true" className="size-4" />
            <span className="font-medium">{elapsed}</span>
          </div>
        </div>
        <p className="text-muted-foreground text-xs">
          Mesera: {order.waitress.name}
        </p>
      </CardHeader>

      <Separator />

      <CardContent className="pt-3">
        <ul className="space-y-3">
          {order.items.map((item) => (
            <li
              className="flex items-center justify-between gap-3"
              key={item.id}
            >
              <div className="flex flex-1 items-start gap-2">
                <span className="font-bold text-base text-muted-foreground">
                  {item.quantity}x
                </span>
                <div className="flex-1">
                  <span className="font-semibold text-base">
                    {item.product.name}
                  </span>
                  {item.notes ? (
                    <p className="text-muted-foreground text-sm italic">
                      {item.notes}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <StatusBadge status={item.status} variant="item" />

                {item.status === "pending" ? (
                  <Button
                    className="min-h-10 min-w-[100px] font-semibold text-sm"
                    onClick={() => onPrepare(item.id)}
                    size="sm"
                  >
                    <UtensilsCrossed
                      aria-hidden="true"
                      className="mr-1 size-4"
                    />
                    Preparar
                  </Button>
                ) : null}

                {item.status === "preparing" ? (
                  <Button
                    className="min-h-10 min-w-[100px] bg-green-600 font-semibold text-sm hover:bg-green-700"
                    onClick={() => onReady(item.id)}
                    size="sm"
                  >
                    Listo
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>

        {order.notes ? (
          <>
            <Separator className="my-2" />
            <p className="text-muted-foreground text-sm italic">
              Nota: {order.notes}
            </p>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
