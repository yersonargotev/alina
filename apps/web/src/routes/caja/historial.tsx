import { businessDate } from "@alina/db/store-time";
import { Button } from "@alina/ui/components/button";
import { DataList, ToneBadge } from "@alina/ui/components/data-list";
import type { DataListColumn } from "@alina/ui/components/data-list";
import { Input } from "@alina/ui/components/input";
import { Page, PageHeader } from "@alina/ui/components/page";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { cn, formatPrice } from "@alina/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Calendar, ChevronDown, Printer, ReceiptText } from "lucide-react";
import { useCallback, useMemo, useState } from "react";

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

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
};

const tableLabelOf = (order: HistoryOrder) =>
  order.table.label ?? `Mesa ${order.table.number}`;

const totalOf = (order: HistoryOrder) =>
  order.totalAmount ??
  order.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

const itemsSummaryOf = (order: HistoryOrder) =>
  order.items
    .map((item) => `${item.quantity}x ${item.product.name}`)
    .join(", ");

const paymentLabelOf = (order: HistoryOrder) =>
  order.paymentMethod
    ? (PAYMENT_METHOD_LABELS[order.paymentMethod] ?? order.paymentMethod)
    : "—";

function ReprintButton({
  onReprint,
  order,
}: {
  onReprint: (order: HistoryOrder) => void;
  order: HistoryOrder;
}) {
  return (
    <Button
      aria-label={`Reimprimir comprobante de ${tableLabelOf(order)}`}
      onClick={() => onReprint(order)}
      variant="outline"
    >
      <Printer aria-hidden="true" />
      Reimprimir
    </Button>
  );
}

const historyColumnsFor = (
  onReprint: (order: HistoryOrder) => void
): DataListColumn<HistoryOrder>[] => [
  {
    key: "time",
    header: "Hora",
    cell: (order) => (
      <span className="whitespace-nowrap tabular-nums">
        {formatTime(order.createdAt)}
      </span>
    ),
  },
  {
    key: "table",
    header: "Mesa",
    cell: (order) => (
      <span className="font-medium whitespace-nowrap">
        {tableLabelOf(order)}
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
        {itemsSummaryOf(order)}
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
    key: "method",
    header: "Método",
    cell: (order) => (
      <span className="whitespace-nowrap">{paymentLabelOf(order)}</span>
    ),
  },
  {
    key: "total",
    header: "Total",
    align: "right",
    cell: (order) => (
      <span className="font-medium whitespace-nowrap">
        ${formatPrice(totalOf(order))}
      </span>
    ),
  },
  {
    key: "reprint",
    header: <span className="sr-only">Comprobante</span>,
    align: "right",
    cell: (order) => <ReprintButton onReprint={onReprint} order={order} />,
  },
];

function CajaHistorial() {
  const trpc = useTRPC();
  const printReceipt = usePrintReceipt();
  const [selectedDate, setSelectedDate] = useState(businessDate);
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

  const handleReprint = useCallback(
    (order: HistoryOrder) => {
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
    },
    [printReceipt, receiptSettings]
  );
  const columns = useMemo(
    () => historyColumnsFor(handleReprint),
    [handleReprint]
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

  const header = (
    <PageHeader
      description="Pedidos cobrados por día, con su método de pago y comprobante."
      title="Historial"
    />
  );

  if (historyQuery.isLoading && allOrders.length === 0) {
    return (
      <Page>
        {header}
        <CardGridSkeleton cards={6} />
      </Page>
    );
  }

  return (
    <Page>
      {header}

      {summary ? (
        <dl className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
          <Kpi label="Pedidos cobrados" value={String(summary.orderCount)} />
          <Kpi
            label="Ingresos totales"
            tone="success"
            value={`$${formatPrice(summary.totalSales)}`}
          />
          <Kpi
            label="Pagos en efectivo"
            value={String(summary.byPaymentMethod.efectivo ?? 0)}
          />
          <Kpi
            label="Pagos con tarjeta / transf."
            value={String(
              (summary.byPaymentMethod.tarjeta ?? 0) +
                (summary.byPaymentMethod.transferencia ?? 0)
            )}
          />
        </dl>
      ) : null}

      <DataList
        aria-label="Pedidos pagados"
        card={(order) => ({
          amount: `$${formatPrice(totalOf(order))}`,
          badge: <ToneBadge tone="muted">{paymentLabelOf(order)}</ToneBadge>,
          footer: (
            <div className="border-border mt-1 flex justify-end border-t pt-3">
              <ReprintButton onReprint={handleReprint} order={order} />
            </div>
          ),
          meta: `${formatTime(order.createdAt)} · ${order.waitress.name}`,
          subtitle: itemsSummaryOf(order),
          title: tableLabelOf(order),
        })}
        columns={columns}
        empty={
          <div className="text-center">
            <ReceiptText
              aria-hidden="true"
              className="text-muted-foreground mx-auto mb-3 size-10"
            />
            <p className="text-sm font-medium">
              No hay pedidos pagados para esta fecha
            </p>
            <p className="text-muted-foreground mt-1 text-sm">
              Elige otra fecha para ver sus cobros.
            </p>
          </div>
        }
        rowKey={(order) => order.id}
        rows={displayOrders}
        toolbar={
          <div className="flex flex-wrap items-center gap-3">
            <label
              className="flex items-center gap-2 text-sm font-medium"
              htmlFor="historial-date"
            >
              <Calendar
                aria-hidden="true"
                className="text-muted-foreground size-4"
              />
              Fecha
            </label>
            <Input
              className="w-auto"
              id="historial-date"
              onChange={(e) => handleDateChange(e.target.value)}
              type="date"
              value={selectedDate}
            />
          </div>
        }
        total={Math.max(summary?.orderCount ?? 0, displayOrders.length)}
      />

      {hasMore ? (
        <div className="flex justify-center">
          <Button
            disabled={historyQuery.isFetching}
            onClick={handleLoadMore}
            variant="outline"
          >
            <ChevronDown aria-hidden="true" />
            {historyQuery.isFetching ? "Cargando..." : "Cargar más"}
          </Button>
        </div>
      ) : null}
    </Page>
  );
}

function Kpi({
  label,
  tone,
  value,
}: {
  label: string;
  tone?: "success";
  value: string;
}) {
  return (
    <div className="bg-card ring-border rounded-surface flex flex-col gap-1 p-4 shadow-sm ring-1 md:p-5">
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd
        className={cn(
          "font-display text-2xl font-semibold whitespace-nowrap tabular-nums md:text-3xl",
          tone === "success" && "text-success"
        )}
      >
        {value}
      </dd>
    </div>
  );
}
