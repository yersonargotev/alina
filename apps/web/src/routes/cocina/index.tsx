import { useRealtimeTable } from "@alina/realtime";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { StatusBadge } from "@alina/ui/components/pos/status-badge";
import { Separator } from "@alina/ui/components/separator";
import { KitchenBoardSkeleton } from "@alina/ui/components/skeletons/kitchen-board-skeleton";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@alina/ui/components/tabs";
import { getElapsedTime } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Clock, UtensilsCrossed } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { createOptimisticHandlers } from "@/utils/optimistic";
import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

import { filterKitchenOrders, withKitchenBoardDefaults } from "./helpers";
import type { KitchenBoardItem, KitchenBoardOrder } from "./helpers";
import { KitchenReadyDialog } from "./kitchen-ready-dialog";

export const Route = createFileRoute("/cocina/")({
  component: CocinaIndex,
});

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

function CocinaIndex() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const pendingRef = useRef<HTMLDivElement>(null);
  const previousOrderIdsRef = useRef<Set<string>>(new Set());
  const [, setTick] = useState(0);
  const [readyItem, setReadyItem] = useState<KitchenBoardItem | null>(null);
  const preparation = useOperationId();

  const ordersQuery = useQuery(trpc.orders.getActive.queryOptions());

  // Timer: force re-render every minute to update elapsed times
  useEffect(() => {
    const interval = setInterval(() => {
      setTick((t) => t + 1);
    }, 60_000);
    return () => clearInterval(interval);
  }, []);

  // Realtime subscriptions
  useRealtimeTable({ table: "order" }, () => {
    queryClient.invalidateQueries({
      queryKey: trpc.orders.getActive.queryKey(),
    });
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

    const currentIds = new Set(ordersQuery.data.map((order) => order.id));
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

  const optimistic = createOptimisticHandlers<
    KitchenBoardOrder[],
    { itemId: string; status: string }
  >({
    queryClient,
    queryKey: trpc.orders.getActive.queryKey(),
    updater: (orders, { itemId, status }) =>
      orders.map((order) => ({
        ...order,
        items: order.items.map((item) =>
          item.id === itemId
            ? {
                ...item,
                preparationStatus:
                  status as KitchenBoardItem["preparationStatus"],
              }
            : item
        ),
      })),
  });

  const updateItemStatus = useMutation(
    trpc.orders.updateItemStatus.mutationOptions({
      ...optimistic,
      onError: (err, vars, ctx) => {
        optimistic.onError(err, vars, ctx);
        toast.error(
          `Error: ${err instanceof Error ? err.message : "desconocido"}`
        );
      },
    })
  );

  const handlePrepare = (itemId: string) => {
    const payload = { itemId, status: "preparing" as const };
    updateItemStatus.mutate({
      ...payload,
      operationId: preparation.forPayload(payload),
    });
  };

  const handleReady = (item: KitchenBoardItem) => {
    if (item.recipeOutput) {
      setReadyItem(item);
      return;
    }
    const payload = { itemId: item.id, status: "ready" as const };
    updateItemStatus.mutate({
      ...payload,
      operationId: preparation.forPayload(payload),
    });
  };

  if (ordersQuery.isLoading) {
    return <KitchenBoardSkeleton />;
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

  const orders = withKitchenBoardDefaults(ordersQuery.data ?? []);

  const ordersWithKitchenItems = filterKitchenOrders(orders);

  const pendingOrders = ordersWithKitchenItems.filter(
    (o) => o.status === "pending"
  );
  const inProgressOrders = ordersWithKitchenItems.filter(
    (o) => o.status === "in_progress"
  );
  const readyOrders = ordersWithKitchenItems.filter(
    (o) => o.status === "ready" || o.status === "partially_ready"
  );

  const renderOrderList = (
    orderList: KitchenBoardOrder[],
    emptyMessage: string
  ) =>
    orderList.length === 0 ? (
      <p className="text-muted-foreground py-8 text-center">{emptyMessage}</p>
    ) : (
      orderList.map((order) => (
        <KitchenOrderCard
          key={order.id}
          onPrepare={handlePrepare}
          onReady={handleReady}
          order={order}
        />
      ))
    );

  return (
    <>
      {/* Mobile: tabbed view */}
      <div className="flex h-full flex-col lg:hidden">
        <div className="flex items-center border-b px-3 py-2">
          <h2 className="text-sm font-bold">Cocina</h2>
        </div>
        <Tabs className="flex flex-1 flex-col" defaultValue="pending">
          <TabsList className="sticky top-0 z-10 w-full">
            <TabsTrigger value="pending">
              Pendientes ({pendingOrders.length})
            </TabsTrigger>
            <TabsTrigger value="preparing">
              Preparando ({inProgressOrders.length})
            </TabsTrigger>
            <TabsTrigger value="ready">
              Listos ({readyOrders.length})
            </TabsTrigger>
          </TabsList>
          <TabsContent className="flex-1 overflow-auto" value="pending">
            <div className="space-y-3 bg-yellow-500/5 p-3" ref={pendingRef}>
              {renderOrderList(pendingOrders, "No hay pedidos pendientes")}
            </div>
          </TabsContent>
          <TabsContent className="flex-1 overflow-auto" value="preparing">
            <div className="space-y-3 bg-blue-500/5 p-3">
              {renderOrderList(
                inProgressOrders,
                "No hay pedidos en preparación"
              )}
            </div>
          </TabsContent>
          <TabsContent className="flex-1 overflow-auto" value="ready">
            <div className="space-y-3 bg-green-500/5 p-3">
              {renderOrderList(readyOrders, "No hay pedidos listos")}
            </div>
          </TabsContent>
        </Tabs>
      </div>

      {/* Desktop: 3-column grid */}
      <div className="hidden h-full grid-cols-3 gap-0 lg:grid">
        {/* Pendientes Column */}
        <div className="flex flex-col border-r bg-yellow-500/5">
          <div className="sticky top-0 z-10 border-b bg-yellow-500/15 px-4 py-3">
            <h2 className="text-lg font-bold text-yellow-700 dark:text-yellow-400">
              Pendientes ({pendingOrders.length})
            </h2>
          </div>
          <div className="flex-1 space-y-3 overflow-auto p-3">
            {renderOrderList(pendingOrders, "No hay pedidos pendientes")}
          </div>
        </div>

        {/* En Preparación Column */}
        <div className="flex flex-col border-r bg-blue-500/5">
          <div className="sticky top-0 z-10 border-b bg-blue-500/15 px-4 py-3">
            <h2 className="text-lg font-bold text-blue-700 dark:text-blue-400">
              En Preparación ({inProgressOrders.length})
            </h2>
          </div>
          <div className="flex-1 space-y-3 overflow-auto p-3">
            {renderOrderList(inProgressOrders, "No hay pedidos en preparación")}
          </div>
        </div>

        {/* Listos Column */}
        <div className="flex flex-col bg-green-500/5">
          <div className="sticky top-0 z-10 border-b bg-green-500/15 px-4 py-3">
            <h2 className="text-lg font-bold text-green-700 dark:text-green-400">
              Listos ({readyOrders.length})
            </h2>
          </div>
          <div className="flex-1 space-y-3 overflow-auto p-3">
            {renderOrderList(readyOrders, "No hay pedidos listos")}
          </div>
        </div>
      </div>
      {readyItem ? (
        <KitchenReadyDialog
          item={readyItem}
          onClose={() => setReadyItem(null)}
          onConfirm={(input) => {
            const payload = {
              itemId: readyItem.id,
              status: "ready" as const,
              outputQuantity: input.outputQuantity,
              lots: input.lots,
            };
            updateItemStatus.mutate(
              {
                ...payload,
                operationId: preparation.forPayload(payload),
              },
              {
                onSuccess: () => setReadyItem(null),
              }
            );
          }}
          pending={updateItemStatus.isPending}
        />
      ) : null}
    </>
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
  onReady: (item: KitchenBoardItem) => void;
  order: KitchenBoardOrder;
}) {
  let tableLabel = "Mesa";
  if (order.table?.label) {
    tableLabel = order.table.label;
  } else if (order.table) {
    tableLabel = `Mesa ${order.table.number}`;
  }
  const elapsed = getElapsedTime(order.createdAt);
  const elapsedColor = getElapsedColor(order.createdAt);

  return (
    <Card className="w-full">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-lg font-bold">{tableLabel}</CardTitle>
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
                <span className="text-muted-foreground text-base font-bold">
                  {item.quantity}x
                </span>
                <div className="flex-1">
                  <span className="text-base font-semibold">
                    {item.product.name}
                  </span>
                  {item.modifiers.length > 0 ? (
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {item.modifiers.map((mod) => (
                        <span
                          className="bg-muted text-muted-foreground inline-flex items-center rounded-sm px-1.5 py-0.5 text-xs font-medium"
                          key={mod.id}
                        >
                          {mod.name}
                          {mod.priceDelta === 0
                            ? null
                            : ` +$${(mod.priceDelta / 100).toFixed(2)}`}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {item.notes ? (
                    <p className="text-muted-foreground text-sm italic">
                      {item.notes}
                    </p>
                  ) : null}
                  {item.shortages.length > 0 ? (
                    <output className="text-destructive block text-sm">
                      Faltante:{" "}
                      {item.shortages
                        .map(
                          (shortage) =>
                            `${shortage.name} (${shortage.quantity})`
                        )
                        .join(", ")}
                    </output>
                  ) : null}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <StatusBadge status={item.preparationStatus} variant="item" />

                {item.preparationStatus === "pending" ? (
                  <Button
                    className="min-h-11 min-w-[100px] text-sm font-semibold"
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

                {item.preparationStatus === "preparing" ? (
                  <Button
                    className="min-h-11 min-w-[100px] bg-green-600 text-sm font-semibold hover:bg-green-700"
                    onClick={() => onReady(item)}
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
