import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { BarChart3, Clock, Package, TrendingUp, Wallet } from "lucide-react";
import { lazy, Suspense } from "react";
import type { BarProps } from "recharts";
import { z } from "zod";

import { useTRPC } from "@/utils/trpc";

import {
  InventoryReportFilters,
  MargenesTab,
  UsoTab,
} from "./reportes-inventario";
import {
  CHART_COLORS,
  formatCurrency,
  formatDateLabel,
  formatNumber,
  getDefaultDateRange,
  getDefaultPeriodB,
  isInventoryReportTab,
  PAYMENT_METHOD_OPTIONS,
  REPORT_TABS,
  transformHourlyData,
  transformTopProductsData,
} from "./reportes.helpers";
import type {
  ComparativeResponse,
  HourlyRevenue,
  ReportSearch,
  ReportTab,
  TopProduct,
} from "./reportes.helpers";

// ── Recharts lazy imports ─────────────────────────────────────────────────

const BarChart = lazy(() =>
  import("recharts").then((m) => ({ default: m.BarChart }))
);
const Bar = lazy(() =>
  import("recharts").then((m) => ({
    // recharts Bar export is not a standard ComponentType
    default: m.Bar as unknown as React.ComponentType<BarProps>,
  }))
);
const LineChart = lazy(() =>
  import("recharts").then((m) => ({ default: m.LineChart }))
);
const Line = lazy(() => import("recharts").then((m) => ({ default: m.Line })));
const XAxis = lazy(() =>
  import("recharts").then((m) => ({ default: m.XAxis }))
);
const YAxis = lazy(() =>
  import("recharts").then((m) => ({ default: m.YAxis }))
);
const CartesianGrid = lazy(() =>
  import("recharts").then((m) => ({ default: m.CartesianGrid }))
);
const Tooltip = lazy(() =>
  import("recharts").then((m) => ({ default: m.Tooltip }))
);
const Legend = lazy(() =>
  import("recharts").then((m) => ({ default: m.Legend }))
);
const ResponsiveContainer = lazy(() =>
  import("recharts").then((m) => ({ default: m.ResponsiveContainer }))
);

// ── Route ─────────────────────────────────────────────────────────────────

const reportSearchSchema = z.object({
  tab: z
    .enum(["productos", "horas", "comparativas", "uso", "margenes"])
    .optional(),
  dateFrom: z.string().date().optional(),
  dateTo: z.string().date().optional(),
  categoryId: z.string().uuid().optional(),
  itemId: z.string().uuid().optional(),
  paymentMethod: z.enum(["efectivo", "tarjeta", "transferencia"]).optional(),
  periodBFrom: z.string().date().optional(),
  periodBTo: z.string().date().optional(),
  productId: z.string().uuid().optional(),
});

export const Route = createFileRoute("/admin/reportes")({
  validateSearch: (search) => reportSearchSchema.parse(search),
  component: ReportesPage,
});

// ── ReportFilters component ───────────────────────────────────────────────

interface ReportFiltersProps {
  dateFrom: string;
  dateTo: string;
  onDateFromChange: (v: string) => void;
  onDateToChange: (v: string) => void;
  onPaymentMethodChange: (v: string | undefined) => void;
  paymentMethod?: string;
}

function ReportFilters({
  dateFrom,
  dateTo,
  paymentMethod,
  onDateFromChange,
  onDateToChange,
  onPaymentMethodChange,
}: ReportFiltersProps) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Filtros</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-3">
        <div className="grid gap-1.5">
          <label className="text-sm font-medium" htmlFor="report-date-from">
            Desde
          </label>
          <input
            className="bg-background focus-visible:ring-ring h-9 rounded-md border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
            id="report-date-from"
            max={dateTo}
            onChange={(e) => onDateFromChange(e.target.value)}
            type="date"
            value={dateFrom}
          />
        </div>

        <div className="grid gap-1.5">
          <label className="text-sm font-medium" htmlFor="report-date-to">
            Hasta
          </label>
          <input
            className="bg-background focus-visible:ring-ring h-9 rounded-md border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
            id="report-date-to"
            min={dateFrom}
            onChange={(e) => onDateToChange(e.target.value)}
            type="date"
            value={dateTo}
          />
        </div>

        <div className="grid gap-1.5">
          <label
            className="text-sm font-medium"
            htmlFor="report-payment-method"
          >
            Método de pago
          </label>
          <select
            className="bg-background focus-visible:ring-ring h-9 rounded-md border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
            id="report-payment-method"
            onChange={(e) => onPaymentMethodChange(e.target.value || undefined)}
            value={paymentMethod ?? ""}
          >
            <option value="">Todos</option>
            {PAYMENT_METHOD_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </CardContent>
    </Card>
  );
}

// ── Empty state ───────────────────────────────────────────────────────────

function EmptyState({ message }: { message: string }) {
  return (
    <Card>
      <CardContent className="py-16 text-center">
        <BarChart3
          aria-hidden="true"
          className="text-muted-foreground mx-auto mb-3 size-10"
        />
        <p className="text-sm font-medium">{message}</p>
        <p className="text-muted-foreground mt-1 text-sm">
          Prueba con otro rango de fechas o filtros.
        </p>
      </CardContent>
    </Card>
  );
}

// ── Top Products Tab ──────────────────────────────────────────────────────

function TopProductosTab({
  data,
  isLoading,
}: {
  data?: TopProduct[];
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <Card>
        <CardContent className="text-muted-foreground py-16 text-center text-sm">
          Cargando datos...
        </CardContent>
      </Card>
    );
  }

  if (!data || data.length === 0) {
    return <EmptyState message="No hay ventas en el período seleccionado" />;
  }

  const chartData = transformTopProductsData(data);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ventas por producto</CardTitle>
        </CardHeader>
        <CardContent>
          <Suspense
            fallback={
              <div className="bg-muted h-64 animate-pulse rounded-md" />
            }
          >
            <ResponsiveContainer height={300} width="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 4, right: 24, left: 8, bottom: 4 }}
              >
                <CartesianGrid horizontal={false} strokeDasharray="3 3" />
                <XAxis
                  tick={{ fontSize: 12 }}
                  tickFormatter={(v: number) => formatNumber(v)}
                  type="number"
                />
                <YAxis
                  dataKey="name"
                  tick={{ fontSize: 12 }}
                  type="category"
                  width={120}
                />
                <Tooltip
                  formatter={(value, name) => [
                    name === "quantity"
                      ? formatNumber(Number(value))
                      : formatCurrency(Number(value)),
                    name === "quantity" ? "Cantidad" : "Ingresos",
                  ]}
                />
                <Bar
                  dataKey="quantity"
                  fill={CHART_COLORS.periodA}
                  name="Cantidad"
                  radius={[0, 4, 4, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </Suspense>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ranking de productos</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/50 border-b">
                  <th className="px-4 py-3 text-left font-medium">#</th>
                  <th className="px-4 py-3 text-left font-medium">Producto</th>
                  <th className="px-4 py-3 text-left font-medium">Categoría</th>
                  <th className="px-4 py-3 text-right font-medium">Cantidad</th>
                  <th className="px-4 py-3 text-right font-medium">Ingresos</th>
                </tr>
              </thead>
              <tbody>
                {[...data].map((item, idx) => (
                  <tr
                    className="hover:bg-muted/30 border-b transition-colors"
                    key={item.productId}
                  >
                    <td className="text-muted-foreground px-4 py-3">
                      {idx + 1}
                    </td>
                    <td className="px-4 py-3 font-medium">
                      {item.productName}
                    </td>
                    <td className="text-muted-foreground px-4 py-3">
                      {item.categoryName}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {formatNumber(item.totalQuantity)}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-emerald-700 dark:text-emerald-400">
                      {formatCurrency(item.totalRevenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ── Revenue by Hour Tab ───────────────────────────────────────────────────

function IngresosHoraTab({
  data,
  isLoading,
}: {
  data?: HourlyRevenue[];
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <Card>
        <CardContent className="text-muted-foreground py-16 text-center text-sm">
          Cargando datos...
        </CardContent>
      </Card>
    );
  }

  const chartData = data ? transformHourlyData(data) : [];
  const hasData = chartData.some((d) => d.totalRevenue > 0);

  if (!hasData) {
    return (
      <EmptyState message="No hay ingresos registrados en el período seleccionado" />
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          Distribución de ingresos por hora del día
        </CardTitle>
      </CardHeader>
      <CardContent>
        <Suspense
          fallback={<div className="bg-muted h-64 animate-pulse rounded-md" />}
        >
          <ResponsiveContainer height={320} width="100%">
            <BarChart
              data={chartData}
              margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="hourLabel" interval={2} tick={{ fontSize: 11 }} />
              <YAxis
                tick={{ fontSize: 12 }}
                tickFormatter={(v: number) =>
                  v >= 1000 ? `$${Math.round(v / 1000)}k` : `$${v}`
                }
              />
              <Tooltip
                formatter={(value) => [
                  formatCurrency(Number(value)),
                  "Ingresos",
                ]}
                labelFormatter={(label: string) => `Hora: ${label}`}
              />
              <Bar
                dataKey="totalRevenue"
                fill={CHART_COLORS.periodA}
                name="Ingresos"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </Suspense>
      </CardContent>
    </Card>
  );
}

// ── Comparative Tab ───────────────────────────────────────────────────────

interface ComparativaTabProps {
  onPeriodBFromChange: (v: string) => void;
  onPeriodBToChange: (v: string) => void;
  periodAFrom: string;
  periodATo: string;
  periodBFrom: string;
  periodBTo: string;
}

function ComparativasTab({
  periodAFrom,
  periodATo,
  periodBFrom,
  periodBTo,
  onPeriodBFromChange,
  onPeriodBToChange,
}: ComparativaTabProps) {
  const trpc = useTRPC();

  // Validate no overlap before querying
  const aFrom = new Date(periodAFrom);
  const aTo = new Date(periodATo);
  const bFrom = new Date(periodBFrom);
  const bTo = new Date(periodBTo);
  const hasOverlap = aFrom <= bTo && bFrom <= aTo;
  const isValid = periodBFrom && periodBTo && !hasOverlap;

  const compareQuery = useQuery({
    ...trpc.orders.getComparativeSummary.queryOptions({
      periodA: { dateFrom: periodAFrom, dateTo: periodATo },
      periodB: { dateFrom: periodBFrom, dateTo: periodBTo },
    }),
    enabled: Boolean(isValid),
  });

  const data: ComparativeResponse | undefined = compareQuery.data;

  const summaryCards = data
    ? [
        {
          label: "Ingresos A",
          value: formatCurrency(data.periodA.totalRevenue),
          sub: `${formatNumber(data.periodA.orderCount)} órdenes`,
          color: "text-blue-600 dark:text-blue-400",
        },
        {
          label: "Ingresos B",
          value: formatCurrency(data.periodB.totalRevenue),
          sub: `${formatNumber(data.periodB.orderCount)} órdenes`,
          color: "text-orange-600 dark:text-orange-400",
        },
        {
          label: "Ticket Prom. A",
          value: formatCurrency(data.periodA.avgTicket),
          sub: "por orden",
          color: "text-blue-600 dark:text-blue-400",
        },
        {
          label: "Ticket Prom. B",
          value: formatCurrency(data.periodB.avgTicket),
          sub: "por orden",
          color: "text-orange-600 dark:text-orange-400",
        },
      ]
    : [];

  // Build line chart data: daily deltas for A vs B using totalRevenue
  const lineChartData = data
    ? [
        {
          name: "Período A",
          revenue: data.periodA.totalRevenue,
          orders: data.periodA.orderCount,
        },
        {
          name: "Período B",
          revenue: data.periodB.totalRevenue,
          orders: data.periodB.orderCount,
        },
      ]
    : [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Período de comparación (B)
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <label className="text-sm font-medium" htmlFor="period-b-from">
              Período B — Desde
            </label>
            <input
              className="bg-background focus-visible:ring-ring h-9 rounded-md border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
              id="period-b-from"
              onChange={(e) => onPeriodBFromChange(e.target.value)}
              type="date"
              value={periodBFrom}
            />
          </div>
          <div className="grid gap-1.5">
            <label className="text-sm font-medium" htmlFor="period-b-to">
              Período B — Hasta
            </label>
            <input
              className="bg-background focus-visible:ring-ring h-9 rounded-md border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
              id="period-b-to"
              onChange={(e) => onPeriodBToChange(e.target.value)}
              type="date"
              value={periodBTo}
            />
          </div>
        </CardContent>
        {hasOverlap ? (
          <div className="px-6 pb-4">
            <p className="text-destructive text-sm">
              Los períodos se solapan. Selecciona fechas que no se superpongan.
            </p>
          </div>
        ) : null}
      </Card>

      {compareQuery.isLoading && isValid ? (
        <Card>
          <CardContent className="text-muted-foreground py-16 text-center text-sm">
            Cargando comparativa...
          </CardContent>
        </Card>
      ) : null}

      {data ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {summaryCards.map((card) => (
              <Card key={card.label}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-muted-foreground text-xs font-medium">
                    {card.label}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className={`text-xl font-bold ${card.color}`}>
                    {card.value}
                  </p>
                  <p className="text-muted-foreground text-xs">{card.sub}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Comparativa de períodos
              </CardTitle>
              <p className="text-muted-foreground text-xs">
                <span className="font-medium text-blue-600 dark:text-blue-400">
                  A: {formatDateLabel(periodAFrom)} —{" "}
                  {formatDateLabel(periodATo)}
                </span>
                {" · "}
                <span className="font-medium text-orange-600 dark:text-orange-400">
                  B: {formatDateLabel(periodBFrom)} —{" "}
                  {formatDateLabel(periodBTo)}
                </span>
              </p>
            </CardHeader>
            <CardContent>
              <Suspense
                fallback={
                  <div className="bg-muted h-64 animate-pulse rounded-md" />
                }
              >
                <ResponsiveContainer height={280} width="100%">
                  <LineChart
                    data={lineChartData}
                    margin={{ top: 4, right: 24, left: 8, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                    <YAxis
                      tick={{ fontSize: 12 }}
                      tickFormatter={(v: number) =>
                        v >= 1000 ? `$${Math.round(v / 1000)}k` : `$${v}`
                      }
                    />
                    <Tooltip
                      formatter={(value, name) => [
                        name === "revenue"
                          ? formatCurrency(Number(value))
                          : formatNumber(Number(value)),
                        name === "revenue" ? "Ingresos" : "Órdenes",
                      ]}
                    />
                    <Legend />
                    <Line
                      dataKey="revenue"
                      dot={{ r: 6 }}
                      name="Ingresos"
                      stroke={CHART_COLORS.periodA}
                      strokeWidth={2}
                      type="monotone"
                    />
                    <Line
                      dataKey="orders"
                      dot={{ r: 6 }}
                      name="Órdenes"
                      stroke={CHART_COLORS.periodB}
                      strokeWidth={2}
                      type="monotone"
                    />
                  </LineChart>
                </ResponsiveContainer>
              </Suspense>

              <div className="mt-4 grid grid-cols-2 gap-4 border-t pt-4 text-sm">
                <div>
                  <p className="text-muted-foreground mb-1 text-xs font-medium">
                    Top producto A
                  </p>
                  <p className="font-medium">{data.periodA.topProduct}</p>
                </div>
                <div>
                  <p className="text-muted-foreground mb-1 text-xs font-medium">
                    Top producto B
                  </p>
                  <p className="font-medium">{data.periodB.topProduct}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </>
      ) : null}

      {isValid || hasOverlap ? null : (
        <EmptyState message="Selecciona un período de comparación (B) para ver el análisis" />
      )}
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────

function ReportesPage() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const trpc = useTRPC();

  const defaults = getDefaultDateRange();
  const activeTab: ReportTab = search.tab ?? "productos";
  const dateFrom = search.dateFrom ?? defaults.dateFrom;
  const dateTo = search.dateTo ?? defaults.dateTo;
  const { paymentMethod } = search;
  const { itemId } = search;
  const { productId } = search;

  const defaultPeriodB = getDefaultPeriodB(dateFrom, dateTo);
  const periodBFrom = search.periodBFrom ?? defaultPeriodB.dateFrom;
  const periodBTo = search.periodBTo ?? defaultPeriodB.dateTo;
  const inventoryTab = isInventoryReportTab(activeTab);

  const updateSearch = (updates: Partial<ReportSearch>) => {
    navigate({
      search: (prev) => ({ ...prev, ...updates }),
    });
  };

  // ── Data queries ───────────────────────────────────────────────────────
  const topProductsQuery = useQuery({
    ...trpc.orders.getTopProducts.queryOptions({
      dateFrom,
      dateTo,
      ...(paymentMethod ? { paymentMethod } : {}),
    }),
    enabled: activeTab === "productos",
  });

  const revenueByHourQuery = useQuery({
    ...trpc.orders.getRevenueByHour.queryOptions({
      dateFrom,
      dateTo,
    }),
    enabled: activeTab === "horas",
  });

  const inventoryReportQuery = useQuery({
    ...trpc.inventory.reports.queryOptions({
      dateFrom,
      dateTo,
      ...(itemId ? { itemId } : {}),
      ...(productId ? { productId } : {}),
    }),
    enabled: inventoryTab,
  });
  const inventoryItemsQuery = useQuery({
    ...trpc.inventory.list.queryOptions({ includeArchived: true }),
    enabled: inventoryTab,
  });
  const catalogQuery = useQuery({
    ...trpc.products.list.queryOptions({ onlyAvailable: false }),
    enabled: inventoryTab,
  });

  return (
    <div className="space-y-4 p-3 md:p-4">
      {/* Header */}
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold md:text-2xl">Reportes</h1>
        <p className="text-muted-foreground text-sm">
          {inventoryTab
            ? "Uso, merma y margen de materiales"
            : "Analítica histórica de ventas"}{" "}
          — {formatDateLabel(dateFrom)} al {formatDateLabel(dateTo)}
        </p>
      </div>

      {inventoryTab ? (
        <InventoryReportFilters
          dateFrom={dateFrom}
          dateTo={dateTo}
          itemId={itemId}
          items={inventoryItemsQuery.data ?? []}
          onDateFromChange={(v) => updateSearch({ dateFrom: v })}
          onDateToChange={(v) => updateSearch({ dateTo: v })}
          onItemIdChange={(v) => updateSearch({ itemId: v })}
          onProductIdChange={(v) => updateSearch({ productId: v })}
          productId={productId}
          products={catalogQuery.data ?? []}
        />
      ) : (
        <ReportFilters
          dateFrom={dateFrom}
          dateTo={dateTo}
          onDateFromChange={(v) => updateSearch({ dateFrom: v })}
          onDateToChange={(v) => updateSearch({ dateTo: v })}
          onPaymentMethodChange={(v) =>
            updateSearch({
              paymentMethod: v as ReportSearch["paymentMethod"],
            })
          }
          paymentMethod={paymentMethod}
        />
      )}

      {/* Tabs */}
      <div
        aria-label="Secciones de reporte"
        className="bg-muted flex gap-1 rounded-lg border p-1"
        role="tablist"
      >
        {REPORT_TABS.map((tab) => {
          let Icon = TrendingUp;
          if (tab.value === "productos") {
            Icon = BarChart3;
          } else if (tab.value === "horas") {
            Icon = Clock;
          } else if (tab.value === "uso") {
            Icon = Package;
          } else if (tab.value === "margenes") {
            Icon = Wallet;
          }
          const isActive = activeTab === tab.value;
          return (
            <button
              aria-selected={isActive}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                isActive
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              key={tab.value}
              onClick={() => updateSearch({ tab: tab.value })}
              role="tab"
              type="button"
            >
              <Icon aria-hidden="true" className="size-4" />
              <span className="hidden sm:inline">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab panels */}
      {activeTab === "productos" ? (
        <TopProductosTab
          data={topProductsQuery.data}
          isLoading={topProductsQuery.isLoading}
        />
      ) : null}

      {activeTab === "horas" ? (
        <IngresosHoraTab
          data={revenueByHourQuery.data}
          isLoading={revenueByHourQuery.isLoading}
        />
      ) : null}

      {activeTab === "comparativas" ? (
        <ComparativasTab
          onPeriodBFromChange={(v) => updateSearch({ periodBFrom: v })}
          onPeriodBToChange={(v) => updateSearch({ periodBTo: v })}
          periodAFrom={dateFrom}
          periodATo={dateTo}
          periodBFrom={periodBFrom}
          periodBTo={periodBTo}
        />
      ) : null}

      {activeTab === "uso" ? (
        <UsoTab
          data={inventoryReportQuery.data}
          isLoading={inventoryReportQuery.isLoading}
        />
      ) : null}

      {activeTab === "margenes" ? (
        <MargenesTab
          data={inventoryReportQuery.data}
          isLoading={inventoryReportQuery.isLoading}
        />
      ) : null}
    </div>
  );
}
