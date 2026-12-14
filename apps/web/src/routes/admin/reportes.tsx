import { DataList } from "@alina/ui/components/data-list";
import type { DataListColumn } from "@alina/ui/components/data-list";
import { Input } from "@alina/ui/components/input";
import { Page, PageHeader } from "@alina/ui/components/page";
import { Skeleton } from "@alina/ui/components/skeleton";
import { cn } from "@alina/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { BarChart3, Clock, Package, TrendingUp, Wallet } from "lucide-react";
import { lazy, Suspense } from "react";
import type * as React from "react";
import { z } from "zod";

import { useTRPC } from "@/utils/trpc";

import {
  InventoryReportFilters,
  MargenesTab,
  REPORT_SELECT,
  REPORT_SURFACE,
  ReportField,
  ReportFilterBar,
  ReportMessage,
  ReportSection,
  UsoTab,
} from "./reportes-inventario";
import {
  CHART_COLORS,
  CHART_SERIES,
  formatChartTooltip,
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
const Bar = lazy(() => import("recharts").then((m) => ({ default: m.Bar })));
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
  dateFrom: z.iso.date().optional(),
  dateTo: z.iso.date().optional(),
  categoryId: z.uuid().optional(),
  itemId: z.uuid().optional(),
  paymentMethod: z.enum(["efectivo", "tarjeta", "transferencia"]).optional(),
  periodBFrom: z.iso.date().optional(),
  periodBTo: z.iso.date().optional(),
  productId: z.uuid().optional(),
});

export const Route = createFileRoute("/admin/reportes")({
  validateSearch: (search) => reportSearchSchema.parse(search),
  component: ReportesPage,
});

// ── Chart styling: design-system tokens only ──────────────────────────────

const AXIS_TICK = { fill: "var(--muted-foreground)", fontSize: 12 };
const AXIS_LINE = { stroke: "var(--border)" };
const GRID_STROKE = "var(--border)";
const LEGEND_STYLE = { fontSize: 12, paddingTop: 8 };
const TOOLTIP_CONTENT_STYLE = {
  backgroundColor: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: 12,
  color: "var(--popover-foreground)",
  fontSize: 12,
};
const TOOLTIP_LABEL_STYLE = { color: "var(--muted-foreground)" };
const BAR_CURSOR = { fill: "var(--accent)" };

const formatMoneyTick = (v: number) =>
  v >= 1000 ? `$${Math.round(v / 1000)}k` : `$${v}`;

function ChartFallback() {
  return <Skeleton aria-hidden="true" className="h-64 w-full" />;
}

/** A titled chart in a report surface */
function ChartSurface({
  children,
  description,
  title,
}: {
  children: React.ReactNode;
  description?: React.ReactNode;
  title: string;
}) {
  return (
    <ReportSection description={description} title={title}>
      <div className={cn(REPORT_SURFACE, "p-4 md:p-6")}>
        <Suspense fallback={<ChartFallback />}>{children}</Suspense>
      </div>
    </ReportSection>
  );
}

/** A KPI tile: label, Fraunces tabular numeral, hint */
function KpiCard({
  dotClassName,
  hint,
  label,
  value,
}: {
  dotClassName?: string;
  hint: string;
  label: string;
  value: string;
}) {
  return (
    <div className={cn(REPORT_SURFACE, "flex min-w-0 flex-col gap-1 p-4")}>
      <p className="text-muted-foreground flex items-center gap-2 text-xs font-medium">
        {dotClassName ? (
          <span
            aria-hidden="true"
            className={cn("size-2 shrink-0 rounded-full", dotClassName)}
          />
        ) : null}
        {label}
      </p>
      <p className="font-display truncate text-2xl font-semibold tracking-tight whitespace-nowrap tabular-nums md:text-3xl">
        {value}
      </p>
      <p className="text-muted-foreground text-xs">{hint}</p>
    </div>
  );
}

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
    <ReportFilterBar className="sm:grid-cols-3" label="Filtros">
      <ReportField htmlFor="report-date-from" label="Desde">
        <Input
          id="report-date-from"
          max={dateTo}
          onChange={(e) => onDateFromChange(e.target.value)}
          type="date"
          value={dateFrom}
        />
      </ReportField>
      <ReportField htmlFor="report-date-to" label="Hasta">
        <Input
          id="report-date-to"
          min={dateFrom}
          onChange={(e) => onDateToChange(e.target.value)}
          type="date"
          value={dateTo}
        />
      </ReportField>
      <ReportField htmlFor="report-payment-method" label="Método de pago">
        <select
          className={REPORT_SELECT}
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
      </ReportField>
    </ReportFilterBar>
  );
}

// ── Empty state ───────────────────────────────────────────────────────────

function EmptyState({ message }: { message: string }) {
  return (
    <ReportMessage
      hint="Prueba con otro rango de fechas o filtros."
      icon={
        <BarChart3
          aria-hidden="true"
          className="text-muted-foreground mx-auto mb-3 size-10"
        />
      }
      title={message}
    />
  );
}

function LoadingState({ message }: { message: string }) {
  return <ReportMessage busy title={message} />;
}

interface RankedProduct extends TopProduct {
  rank: number;
}

const RANKING_COLUMNS: DataListColumn<RankedProduct>[] = [
  {
    key: "rank",
    header: "#",
    className: "text-muted-foreground w-12 tabular-nums",
    cell: (item) => item.rank,
  },
  {
    key: "product",
    header: "Producto",
    cell: (item) => <span className="font-medium">{item.productName}</span>,
  },
  {
    key: "category",
    header: "Categoría",
    hideBelow: "lg",
    cell: (item) => (
      <span className="text-muted-foreground">{item.categoryName}</span>
    ),
  },
  {
    key: "quantity",
    header: "Cantidad",
    align: "right",
    className: "whitespace-nowrap",
    cell: (item) => formatNumber(item.totalQuantity),
  },
  {
    key: "revenue",
    header: "Ingresos",
    align: "right",
    className: "font-medium whitespace-nowrap",
    cell: (item) => formatCurrency(item.totalRevenue),
  },
];

// ── Top Products Tab ──────────────────────────────────────────────────────

function TopProductosTab({
  data,
  isLoading,
}: {
  data?: TopProduct[];
  isLoading: boolean;
}) {
  if (isLoading) {
    return <LoadingState message="Cargando datos..." />;
  }

  if (!data || data.length === 0) {
    return <EmptyState message="No hay ventas en el período seleccionado" />;
  }

  const chartData = transformTopProductsData(data);
  const ranked = data.map((item, idx) => ({ ...item, rank: idx + 1 }));

  return (
    <div className="flex flex-col gap-8">
      <ChartSurface title="Ventas por producto">
        <ResponsiveContainer height={300} width="100%">
          <BarChart
            data={chartData}
            layout="vertical"
            margin={{ top: 4, right: 24, left: 8, bottom: 4 }}
          >
            <CartesianGrid
              horizontal={false}
              stroke={GRID_STROKE}
              strokeDasharray="3 3"
            />
            <XAxis
              axisLine={AXIS_LINE}
              tick={AXIS_TICK}
              tickFormatter={(v: number) => formatNumber(v)}
              tickLine={false}
              type="number"
            />
            <YAxis
              axisLine={AXIS_LINE}
              dataKey="name"
              tick={AXIS_TICK}
              tickLine={false}
              type="category"
              width={120}
            />
            <Tooltip
              contentStyle={TOOLTIP_CONTENT_STYLE}
              cursor={BAR_CURSOR}
              formatter={formatChartTooltip}
              labelStyle={TOOLTIP_LABEL_STYLE}
            />
            <Legend wrapperStyle={LEGEND_STYLE} />
            <Bar
              dataKey="quantity"
              fill={CHART_COLORS.periodA}
              name={CHART_SERIES.quantity}
              radius={[0, 6, 6, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </ChartSurface>

      <ReportSection title="Ranking de productos">
        <DataList
          aria-label="Ranking de productos"
          card={(item) => ({
            amount: formatCurrency(item.totalRevenue),
            meta: `#${item.rank} · ${formatNumber(item.totalQuantity)} uds.`,
            subtitle: item.categoryName,
            title: item.productName,
          })}
          columns={RANKING_COLUMNS}
          empty={null}
          rowKey={(item) => item.productId}
          rows={ranked}
        />
      </ReportSection>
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
    return <LoadingState message="Cargando datos..." />;
  }

  const chartData = data ? transformHourlyData(data) : [];
  const hasData = chartData.some((d) => d.totalRevenue > 0);

  if (!hasData) {
    return (
      <EmptyState message="No hay ingresos registrados en el período seleccionado" />
    );
  }

  return (
    <ChartSurface title="Distribución de ingresos por hora del día">
      <ResponsiveContainer height={320} width="100%">
        <BarChart
          data={chartData}
          margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
        >
          <CartesianGrid
            stroke={GRID_STROKE}
            strokeDasharray="3 3"
            vertical={false}
          />
          <XAxis
            axisLine={AXIS_LINE}
            dataKey="hourLabel"
            interval={2}
            tick={AXIS_TICK}
            tickLine={false}
          />
          <YAxis
            axisLine={AXIS_LINE}
            tick={AXIS_TICK}
            tickFormatter={formatMoneyTick}
            tickLine={false}
          />
          <Tooltip
            contentStyle={TOOLTIP_CONTENT_STYLE}
            cursor={BAR_CURSOR}
            formatter={formatChartTooltip}
            labelFormatter={(label) =>
              typeof label === "number" || typeof label === "string"
                ? `Hora: ${label}`
                : label
            }
            labelStyle={TOOLTIP_LABEL_STYLE}
          />
          <Legend wrapperStyle={LEGEND_STYLE} />
          <Bar
            dataKey="totalRevenue"
            fill={CHART_COLORS.periodA}
            name={CHART_SERIES.revenue}
            radius={[6, 6, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </ChartSurface>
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
          dot: "bg-chart-1",
        },
        {
          label: "Ingresos B",
          value: formatCurrency(data.periodB.totalRevenue),
          sub: `${formatNumber(data.periodB.orderCount)} órdenes`,
          dot: "bg-chart-2",
        },
        {
          label: "Ticket Prom. A",
          value: formatCurrency(data.periodA.avgTicket),
          sub: "por orden",
          dot: "bg-chart-1",
        },
        {
          label: "Ticket Prom. B",
          value: formatCurrency(data.periodB.avgTicket),
          sub: "por orden",
          dot: "bg-chart-2",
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
    <div className="flex flex-col gap-8">
      <ReportSection title="Período de comparación (B)">
        <ReportFilterBar
          className="sm:grid-cols-2"
          label="Período de comparación (B)"
        >
          <ReportField htmlFor="period-b-from" label="Período B — Desde">
            <Input
              id="period-b-from"
              onChange={(e) => onPeriodBFromChange(e.target.value)}
              type="date"
              value={periodBFrom}
            />
          </ReportField>
          <ReportField htmlFor="period-b-to" label="Período B — Hasta">
            <Input
              id="period-b-to"
              onChange={(e) => onPeriodBToChange(e.target.value)}
              type="date"
              value={periodBTo}
            />
          </ReportField>
          {hasOverlap ? (
            <p className="text-destructive text-sm sm:col-span-2" role="alert">
              Los períodos se solapan. Selecciona fechas que no se superpongan.
            </p>
          ) : null}
        </ReportFilterBar>
      </ReportSection>

      {compareQuery.isLoading && isValid ? (
        <LoadingState message="Cargando comparativa..." />
      ) : null}

      {data ? (
        <>
          <section
            aria-label="Indicadores de los períodos"
            className="grid grid-cols-2 gap-3 md:grid-cols-4"
          >
            {summaryCards.map((card) => (
              <KpiCard
                dotClassName={card.dot}
                hint={card.sub}
                key={card.label}
                label={card.label}
                value={card.value}
              />
            ))}
          </section>

          <ChartSurface
            description={
              <>
                <span className="text-foreground inline-flex items-center gap-1.5 font-medium">
                  <span
                    aria-hidden="true"
                    className="bg-chart-1 size-2 rounded-full"
                  />
                  A: {formatDateLabel(periodAFrom)} —{" "}
                  {formatDateLabel(periodATo)}
                </span>
                {" · "}
                <span className="text-foreground inline-flex items-center gap-1.5 font-medium">
                  <span
                    aria-hidden="true"
                    className="bg-chart-2 size-2 rounded-full"
                  />
                  B: {formatDateLabel(periodBFrom)} —{" "}
                  {formatDateLabel(periodBTo)}
                </span>
              </>
            }
            title="Comparativa de períodos"
          >
            <ResponsiveContainer height={280} width="100%">
              <LineChart
                data={lineChartData}
                margin={{ top: 4, right: 24, left: 8, bottom: 4 }}
              >
                <CartesianGrid stroke={GRID_STROKE} strokeDasharray="3 3" />
                <XAxis
                  axisLine={AXIS_LINE}
                  dataKey="name"
                  tick={AXIS_TICK}
                  tickLine={false}
                />
                <YAxis
                  axisLine={AXIS_LINE}
                  tick={AXIS_TICK}
                  tickFormatter={formatMoneyTick}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={TOOLTIP_CONTENT_STYLE}
                  formatter={formatChartTooltip}
                  labelStyle={TOOLTIP_LABEL_STYLE}
                />
                <Legend wrapperStyle={LEGEND_STYLE} />
                <Line
                  dataKey="revenue"
                  dot={{ r: 6 }}
                  name={CHART_SERIES.revenue}
                  stroke={CHART_COLORS.periodA}
                  strokeWidth={2}
                  type="monotone"
                />
                <Line
                  dataKey="orders"
                  dot={{ r: 6 }}
                  name={CHART_SERIES.orders}
                  stroke={CHART_COLORS.periodB}
                  strokeWidth={2}
                  type="monotone"
                />
              </LineChart>
            </ResponsiveContainer>

            <dl className="border-border mt-4 grid grid-cols-2 gap-4 border-t pt-4 text-sm">
              <div className="min-w-0">
                <dt className="text-muted-foreground mb-1 text-xs font-medium">
                  Top producto A
                </dt>
                <dd className="font-medium">{data.periodA.topProduct}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-muted-foreground mb-1 text-xs font-medium">
                  Top producto B
                </dt>
                <dd className="font-medium">{data.periodB.topProduct}</dd>
              </div>
            </dl>
          </ChartSurface>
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
    void navigate({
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
    <Page>
      <PageHeader
        description={`${
          inventoryTab
            ? "Uso, merma y margen de materiales"
            : "Analítica histórica de ventas"
        } — ${formatDateLabel(dateFrom)} al ${formatDateLabel(dateTo)}`}
        title="Reportes"
      />

      <div
        aria-label="Secciones de reporte"
        className="bg-muted rounded-control flex [scrollbar-width:none] gap-1 overflow-x-auto p-1"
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
              className={cn(
                "rounded-control inline-flex h-10 min-w-11 flex-1 shrink-0 items-center justify-center gap-2 px-3 text-sm font-medium whitespace-nowrap transition-transform duration-150 ease-out active:scale-[0.97] motion-reduce:active:scale-100",
                isActive
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
              key={tab.value}
              onClick={() => updateSearch({ tab: tab.value })}
              role="tab"
              type="button"
            >
              <Icon aria-hidden="true" className="size-4" />
              <span className="sr-only md:not-sr-only">{tab.label}</span>
            </button>
          );
        })}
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
    </Page>
  );
}
