import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { formatPrice } from "@alina/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Calendar, ChevronDown, Printer } from "lucide-react";
import { useState } from "react";

import type { ReceiptSettings } from "@/components/receipt/receipt-ticket";
import { usePrintReceipt } from "@/components/receipt/use-print-receipt";
import { useTRPC } from "@/utils/trpc";

const RECEIPT_SETTINGS_KEY = "receipt_settings";

export const Route = createFileRoute("/caja/historial")({
  component: CajaHistorial,
});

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
// The store's business day (America/Bogota), matching the server's day bounds.
const getTodayString = (): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

interface HistoryOrderItem {
  id: string;
  modifiers: { name: string; priceDelta: number }[];
  product: {
    name: string;
  };
  quantity: number;
  unitPrice: number;
}

interface HistoryOrder {
  cashier: { name: string } | null;
  createdAt: Date | string;
  id: string;
  items: HistoryOrderItem[];
  paymentMethod: string | null;
  table: {
    label: string | null;
    number: number;
  };
  totalAmount: number | null;
  waitress: { name: string };
}

function CajaHistorial() {
  const trpc = useTRPC();
  const printReceipt = usePrintReceipt();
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

  const receiptSettingsQuery = useQuery(
    trpc.settings.get.queryOptions({ key: RECEIPT_SETTINGS_KEY })
  );
  const receiptSettings =
    (receiptSettingsQuery.data?.value as ReceiptSettings | null) ?? null;

  const handleReprint = (order: HistoryOrder) => {
    printReceipt({
      order: {
        cashier: order.cashier,
        createdAt: order.createdAt,
        id: order.id,
        items: order.items.map((item) => ({
          id: item.id,
          modifiers: item.modifiers ?? [],
          product: { name: item.product.name },
          quantity: item.quantity,
          unitPrice: item.unitPrice,
        })),
        paymentMethod: order.paymentMethod,
        table: order.table,
        totalAmount: order.totalAmount,
        waitress: order.waitress,
      },
      settings: receiptSettings,
    });
  };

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
    return <CardGridSkeleton cards={6} />;
  }

  return (
    <div className="p-3 md:p-4">
      <div className="mb-3 flex items-center justify-between md:mb-4">
        <h1 className="text-xl font-bold">Historial</h1>

        {/* Date picker */}
        <div className="flex items-center gap-2">
          <Calendar
            aria-hidden="true"
            className="text-muted-foreground size-4"
          />
          <input
            className="bg-background min-h-11 rounded-md border px-3 py-1.5 text-sm"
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
              <p className="text-2xl font-bold">{summary.orderCount}</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-4">
              <p className="text-muted-foreground text-xs">Ingresos totales</p>
              <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                ${formatPrice(summary.totalSales)}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-4">
              <p className="text-muted-foreground text-xs">Efectivo</p>
              <p className="text-lg font-bold">
                ${formatPrice(summary.byPaymentMethod.efectivo ?? 0)}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-4">
              <p className="text-muted-foreground text-xs">Tarjeta / Transf.</p>
              <p className="text-lg font-bold">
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
        <p className="text-muted-foreground py-8 text-center text-sm">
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
                    <span className="text-sm font-bold">
                      ${formatPrice(orderTotal)}
                    </span>
                  </div>
                </CardHeader>

                <CardContent className="flex items-center justify-between gap-3 pt-0 pb-3">
                  <p className="text-muted-foreground text-xs">
                    {itemsSummary}
                  </p>
                  <Button
                    aria-label={`Reimprimir comprobante de ${tableLabel}`}
                    onClick={() => handleReprint(order)}
                    size="sm"
                    variant="outline"
                  >
                    <Printer aria-hidden="true" className="mr-1 size-4" />
                    Reimprimir
                  </Button>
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
