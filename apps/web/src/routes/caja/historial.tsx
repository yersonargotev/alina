import { Button } from "@pan-de-yuca/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@pan-de-yuca/ui/components/card";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Calendar, ChevronDown } from "lucide-react";
import { useState } from "react";

import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/caja/historial")({
  component: CajaHistorial,
});

/**
 * Formats a price from cents to display format (e.g., 1550 -> "15.50").
 */
const formatPrice = (cents: number): string => {
  return (cents / 100).toFixed(2);
};

/**
 * Formats a date string or Date object to a short time string (HH:MM).
 */
const formatTime = (dateValue: Date | string): string => {
  const date = typeof dateValue === "string" ? new Date(dateValue) : dateValue;
  return date.toLocaleTimeString("es", {
    hour: "2-digit",
    minute: "2-digit",
  });
};

/**
 * Returns today's date formatted as YYYY-MM-DD.
 */
const getTodayString = (): string => {
  return new Date().toISOString().split("T")[0] ?? "";
};

interface HistoryOrderItem {
  id: string;
  product: {
    name: string;
  };
  quantity: number;
  unitPrice: number;
}

interface HistoryOrder {
  createdAt: Date | string;
  id: string;
  items: HistoryOrderItem[];
  table: {
    label: string | null;
    number: number;
  };
  totalAmount: number | null;
}

function CajaHistorial() {
  const trpc = useTRPC();
  const [selectedDate, setSelectedDate] = useState(getTodayString);
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [allOrders, setAllOrders] = useState<HistoryOrder[]>([]);

  const summaryQuery = useQuery(
    trpc.orders.getDailySummary.queryOptions({ date: selectedDate })
  );

  const historyQuery = useQuery(
    trpc.orders.getHistory.queryOptions({
      date: selectedDate,
      cursor,
      limit: 20,
    })
  );

  // Reset accumulated orders when date changes
  const handleDateChange = (newDate: string) => {
    setSelectedDate(newDate);
    setCursor(undefined);
    setAllOrders([]);
  };

  // Combine paginated results
  const currentPageOrders = (historyQuery.data?.items ?? []) as HistoryOrder[];
  const displayOrders =
    cursor === undefined
      ? currentPageOrders
      : [...allOrders, ...currentPageOrders];
  const hasMore = historyQuery.data?.nextCursor !== undefined;

  const handleLoadMore = () => {
    if (historyQuery.data?.nextCursor) {
      setAllOrders(displayOrders);
      setCursor(historyQuery.data.nextCursor);
    }
  };

  const summary = summaryQuery.data;

  if (historyQuery.isLoading && allOrders.length === 0) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-muted-foreground text-sm">Cargando historial...</p>
      </div>
    );
  }

  return (
    <div className="p-4">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="font-bold text-xl">Historial</h1>

        {/* Date picker */}
        <div className="flex items-center gap-2">
          <Calendar
            aria-hidden="true"
            className="size-4 text-muted-foreground"
          />
          <input
            className="rounded-md border bg-background px-3 py-1.5 text-sm"
            onChange={(e) => handleDateChange(e.target.value)}
            type="date"
            value={selectedDate}
          />
        </div>
      </div>

      {/* Summary stats */}
      {summary ? (
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Card>
            <CardContent className="pt-4">
              <p className="text-muted-foreground text-xs">Total pedidos</p>
              <p className="font-bold text-2xl">{summary.orderCount}</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-4">
              <p className="text-muted-foreground text-xs">Ingresos totales</p>
              <p className="font-bold text-2xl text-emerald-700 dark:text-emerald-400">
                ${formatPrice(summary.totalSales)}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-4">
              <p className="text-muted-foreground text-xs">Efectivo</p>
              <p className="font-bold text-lg">
                ${formatPrice(summary.byPaymentMethod.efectivo ?? 0)}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-4">
              <p className="text-muted-foreground text-xs">Tarjeta / Transf.</p>
              <p className="font-bold text-lg">
                $
                {formatPrice(
                  (summary.byPaymentMethod.tarjeta ?? 0) +
                    (summary.byPaymentMethod.transferencia ?? 0)
                )}
              </p>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Order list */}
      {displayOrders.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground text-sm">
          No hay pedidos pagados para esta fecha
        </p>
      ) : (
        <div className="space-y-3">
          {displayOrders.map((order) => {
            const tableLabel =
              order.table.label ?? `Mesa ${order.table.number}`;
            const orderTotal =
              order.totalAmount ??
              order.items.reduce(
                (sum, item) => sum + item.unitPrice * item.quantity,
                0
              );
            const itemsSummary = order.items
              .map((item) => `${item.quantity}x ${item.product.name}`)
              .join(", ");

            return (
              <Card key={order.id}>
                <CardHeader className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-sm">
                      {formatTime(order.createdAt)} — {tableLabel}
                    </CardTitle>
                    <span className="font-bold text-sm">
                      ${formatPrice(orderTotal)}
                    </span>
                  </div>
                </CardHeader>

                <CardContent className="pt-0 pb-3">
                  <p className="text-muted-foreground text-xs">
                    {itemsSummary}
                  </p>
                </CardContent>
              </Card>
            );
          })}

          {/* Load more button */}
          {hasMore ? (
            <div className="flex justify-center pt-2">
              <Button
                disabled={historyQuery.isFetching}
                onClick={handleLoadMore}
                variant="outline"
              >
                <ChevronDown aria-hidden="true" className="mr-1 size-4" />
                {historyQuery.isFetching ? "Cargando..." : "Cargar más"}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
