import { useRealtimeTopic } from "@alina/realtime";
import { Button } from "@alina/ui/components/button";
import { DataListToolbar, ToneDot } from "@alina/ui/components/data-list";
import { Page, PageHeader } from "@alina/ui/components/page";
import { StatusBadge } from "@alina/ui/components/pos/status-badge";
import { KitchenBoardSkeleton } from "@alina/ui/components/skeletons/kitchen-board-skeleton";
import { TONE_CLASSES } from "@alina/ui/lib/tone";
import { cn, formatPrice, getElapsedTime } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Check, Clock, UtensilsCrossed } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Ref } from "react";
import { toast } from "sonner";

import { createOptimisticHandlers } from "@/utils/optimistic";
import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

import {
  filterKitchenOrders,
  getElapsedTone,
  getKitchenTableLabel,
  groupKitchenOrders,
  KITCHEN_LANES,
  withKitchenBoardDefaults,
} from "./helpers";
import type {
  KitchenBoardItem,
  KitchenBoardOrder,
  KitchenLane,
} from "./helpers";
import { KitchenReadyDialog } from "./kitchen-ready-dialog";

export const Route = createFileRoute("/cocina/")({
  component: CocinaIndex,
});

function CocinaIndex() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const pendingRef = useRef<HTMLElement>(null);
  // null until the first load, which only records the ids: scrolling then would hide the page header
  const previousOrderIdsRef = useRef<Set<string> | null>(null);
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
  useRealtimeTopic("order", () => {
    void queryClient.invalidateQueries({
      queryKey: trpc.orders.getActive.queryKey(),
    });
  });

  useRealtimeTopic("order_item", () => {
    void queryClient.invalidateQueries({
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
      if (!previousIds?.has(id)) {
        hasNewOrder = true;
        break;
      }
    }

    if (previousIds && hasNewOrder && pendingRef.current) {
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

  const header = (
    <PageHeader
      description="Comandas de cocina por estado. Se actualizan en vivo."
      title="Pedidos"
    />
  );

  if (ordersQuery.isLoading) {
    return (
      <Page>
        {header}
        <KitchenBoardSkeleton />
      </Page>
    );
  }

  if (ordersQuery.error) {
    return (
      <Page>
        {header}
        <p className="text-destructive p-8 text-center text-lg">
          Error al cargar los pedidos. Intente de nuevo.
        </p>
      </Page>
    );
  }

  const orders = filterKitchenOrders(
    withKitchenBoardDefaults(ordersQuery.data ?? [])
  );

  return (
    <Page>
      {header}
      <KitchenBoard
        onPrepare={handlePrepare}
        onReady={handleReady}
        orders={orders}
        pendingLaneRef={pendingRef}
      />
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
    </Page>
  );
}

/**
 * The kitchen board: three lanes of order tickets side by side on lg+, one
 * lane at a time behind status pills below that.
 */
export function KitchenBoard({
  orders,
  onPrepare,
  onReady,
  pendingLaneRef,
}: {
  onPrepare: (itemId: string) => void;
  onReady: (item: KitchenBoardItem) => void;
  /** Kitchen orders only, as `filterKitchenOrders` returns them */
  orders: KitchenBoardOrder[];
  pendingLaneRef?: Ref<HTMLElement>;
}) {
  const [selectedLane, setSelectedLane] = useState<KitchenLane>("pending");
  const lanes = groupKitchenOrders(orders);

  return (
    <div className="flex flex-col gap-4">
      <div className="lg:hidden">
        <DataListToolbar
          filter={selectedLane}
          filterLabel="Filtrar pedidos por estado"
          filters={KITCHEN_LANES.map((lane) => ({
            count: lanes[lane.value].length,
            label: lane.label,
            tone: lane.tone,
            value: lane.value,
          }))}
          onFilterChange={(value) => setSelectedLane(value as KitchenLane)}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3 lg:items-start">
        {KITCHEN_LANES.map((lane) => {
          const headingId = `kitchen-lane-${lane.value}`;
          const laneOrders = lanes[lane.value];
          return (
            <section
              aria-labelledby={headingId}
              className={cn(
                "scroll-mt-4 flex-col gap-3",
                lane.value === selectedLane ? "flex" : "hidden lg:flex"
              )}
              key={lane.value}
              ref={lane.value === "pending" ? pendingLaneRef : undefined}
            >
              <h2
                className="flex items-center gap-2 text-lg font-semibold max-lg:sr-only"
                id={headingId}
              >
                <ToneDot className="size-2.5" tone={lane.tone} />
                {lane.label}
                <span className="text-muted-foreground font-medium tabular-nums">
                  {laneOrders.length}
                </span>
              </h2>
              {laneOrders.length === 0 ? (
                <p className="text-muted-foreground border-border rounded-surface border border-dashed px-4 py-10 text-center">
                  {lane.empty}
                </p>
              ) : (
                laneOrders.map((order) => (
                  <KitchenTicket
                    key={order.id}
                    onPrepare={onPrepare}
                    onReady={onReady}
                    order={order}
                  />
                ))
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/**
 * An order ticket: large text and touch-sized actions, read from a distance.
 */
function KitchenTicket({
  order,
  onPrepare,
  onReady,
}: {
  onPrepare: (itemId: string) => void;
  onReady: (item: KitchenBoardItem) => void;
  order: KitchenBoardOrder;
}) {
  const titleId = useId();
  const elapsedTone = getElapsedTone(order.createdAt);

  return (
    <article
      aria-labelledby={titleId}
      className="bg-card ring-border rounded-surface flex flex-col shadow-sm ring-1"
    >
      <header className="flex items-start justify-between gap-3 p-4 pb-3">
        <div className="min-w-0">
          <h3
            className="font-display text-2xl leading-tight font-semibold"
            id={titleId}
          >
            {getKitchenTableLabel(order)}
          </h3>
          <p className="text-muted-foreground text-sm">
            Mesera: {order.waitress.name}
          </p>
        </div>
        <p
          className={cn(
            "flex shrink-0 items-center gap-1.5 text-base font-semibold whitespace-nowrap tabular-nums",
            TONE_CLASSES[elapsedTone].text
          )}
        >
          <Clock aria-hidden="true" className="size-4" />
          {getElapsedTime(order.createdAt)}
        </p>
      </header>

      <ul className="divide-border border-border divide-y border-t">
        {order.items.map((item) => (
          <li className="flex flex-col gap-3 p-4" key={item.id}>
            <div className="flex items-start gap-2">
              <span className="text-muted-foreground text-lg font-semibold tabular-nums">
                {item.quantity}x
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-lg leading-snug font-semibold">
                  {item.product.name}
                </p>
                {item.modifiers.length > 0 ? (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {item.modifiers.map((mod) => (
                      <span
                        className="bg-muted text-muted-foreground rounded-control inline-flex items-center px-2 py-0.5 text-xs font-medium whitespace-nowrap"
                        key={mod.id}
                      >
                        {mod.name}
                        {mod.priceDelta === 0 ? null : (
                          <span className="ml-1 tabular-nums">
                            +${formatPrice(mod.priceDelta)}
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                ) : null}
                {item.notes ? (
                  <p className="text-muted-foreground mt-1 text-sm italic">
                    {item.notes}
                  </p>
                ) : null}
                {item.shortages.length > 0 ? (
                  <output className="text-destructive mt-1 block text-sm">
                    Faltante:{" "}
                    {item.shortages
                      .map(
                        (shortage) => `${shortage.name} (${shortage.quantity})`
                      )
                      .join(", ")}
                  </output>
                ) : null}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <StatusBadge status={item.preparationStatus} variant="item" />

              {item.preparationStatus === "pending" ? (
                <Button
                  className="min-w-32"
                  onClick={() => onPrepare(item.id)}
                  size="lg"
                >
                  <UtensilsCrossed
                    aria-hidden="true"
                    data-icon="inline-start"
                  />
                  Preparar
                </Button>
              ) : null}

              {item.preparationStatus === "preparing" ? (
                <Button
                  className="bg-success text-success-foreground hover:bg-success/90 min-w-32"
                  onClick={() => onReady(item)}
                  size="lg"
                >
                  <Check aria-hidden="true" data-icon="inline-start" />
                  Listo
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      {order.notes ? (
        <p className="text-muted-foreground border-border border-t px-4 py-3 text-sm italic">
          Nota: {order.notes}
        </p>
      ) : null}
    </article>
  );
}
