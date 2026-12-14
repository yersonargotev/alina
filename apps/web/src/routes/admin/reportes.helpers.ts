import { formatPrice } from "@alina/ui/lib/utils";

// ── Types ─────────────────────────────────────────────────────────────────

export type ReportTab =
  | "productos"
  | "horas"
  | "comparativas"
  | "uso"
  | "margenes";

export interface ReportSearch {
  categoryId?: string;
  dateFrom?: string;
  dateTo?: string;
  itemId?: string;
  paymentMethod?: "efectivo" | "tarjeta" | "transferencia";
  periodBFrom?: string;
  periodBTo?: string;
  productId?: string;
  tab?: ReportTab;
}

export interface TopProduct {
  categoryName: string;
  productId: string;
  productName: string;
  totalQuantity: number;
  totalRevenue: number;
}

export interface HourlyRevenue {
  hour: number;
  orderCount: number;
  totalRevenue: number;
}

export interface ComparativePeriod {
  avgTicket: number;
  byPaymentMethod: Record<string, number>;
  orderCount: number;
  topProduct: string;
  totalRevenue: number;
}

export interface ComparativeResponse {
  periodA: ComparativePeriod;
  periodB: ComparativePeriod;
}

// ── Constants ─────────────────────────────────────────────────────────────

export const REPORT_TABS: { value: ReportTab; label: string }[] = [
  { value: "productos", label: "Top Productos" },
  { value: "horas", label: "Ingresos por Hora" },
  { value: "comparativas", label: "Comparativas" },
  { value: "uso", label: "Uso y merma" },
  { value: "margenes", label: "Márgenes de materiales" },
];

export const isInventoryReportTab = (
  tab: ReportTab
): tab is "uso" | "margenes" => tab === "uso" || tab === "margenes";

export const PAYMENT_METHOD_OPTIONS = [
  { value: "efectivo", label: "Efectivo" },
  { value: "tarjeta", label: "Tarjeta" },
  { value: "transferencia", label: "Transferencia" },
] as const;

export const CHART_COLORS = {
  primary: "hsl(var(--primary))",
  secondary: "hsl(var(--secondary-foreground))",
  muted: "hsl(var(--muted-foreground))",
  periodA: "#3b82f6", // blue-500
  periodB: "#f97316", // orange-500
} as const;

// ── Date Helpers ──────────────────────────────────────────────────────────

/** Returns the ISO date string for today minus N days */
export const daysAgo = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().split("T")[0];
};

/** Returns today's ISO date string */
export const today = (): string => new Date().toISOString().split("T")[0];

/** Default date range: last 7 days */
export const getDefaultDateRange = (): {
  dateFrom: string;
  dateTo: string;
} => ({
  dateFrom: daysAgo(6),
  dateTo: today(),
});

/** Compute default period B: 7 days before period A */
export const getDefaultPeriodB = (
  periodAFrom: string,
  periodATo: string
): { dateFrom: string; dateTo: string } => {
  const fromMs = new Date(periodAFrom).getTime();
  const toMs = new Date(periodATo).getTime();
  const durationMs = toMs - fromMs + 86_400_000; // +1 day for inclusive range
  return {
    dateFrom: new Date(fromMs - durationMs).toISOString().split("T")[0],
    dateTo: new Date(fromMs - 86_400_000).toISOString().split("T")[0],
  };
};

/** Format a date string for display */
export const formatDateLabel = (dateStr: string): string =>
  new Date(`${dateStr}T00:00:00`).toLocaleDateString("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

// ── Formatting Helpers ────────────────────────────────────────────────────

/** Format cents to currency string with peso sign */
export const formatCurrency = (cents: number): string =>
  `$${formatPrice(cents)}`;

/** Format hour number to display string (e.g. 14 → "14:00") */
export const formatHour = (hour: number): string =>
  `${String(hour).padStart(2, "0")}:00`;

/** Format number with thousands separators */
export const formatNumber = (n: number): string => n.toLocaleString("es-MX");

const TRAILING_DECIMAL_ZEROES = /\.?0+$/;
const LEADING_MINUS = /^-/;

/** Format a signed inventory quantity for admin reports */
export const formatSignedQuantity = (value: string): string => {
  const sign = value.startsWith("-") ? "−" : "";
  const magnitude = value.replace(LEADING_MINUS, "");
  const compact = magnitude.includes(".")
    ? magnitude.replace(TRAILING_DECIMAL_ZEROES, "")
    : magnitude;
  return `${sign}${compact || "0"}`;
};

/** Format a posted cost or margin; incomplete values stay explicit */
export const formatCostStatus = (
  value: string | null,
  status: "complete" | "incomplete"
): string => {
  if (status === "incomplete" || value === null) {
    return "Incompleto";
  }
  return formatCurrency(Number(value));
};

/** Build a custom tooltip label for recharts */
export const buildRevenueTooltip = (value: number): string =>
  formatCurrency(value);

/** Series names shown in chart legends and tooltips */
export const CHART_SERIES = {
  quantity: "Cantidad",
  revenue: "Ingresos",
  orders: "Órdenes",
} as const;

/** Recharts tooltip formatter: revenue as currency, everything else as a count */
export const formatChartTooltip = (
  value: unknown,
  seriesName: unknown
): [string, string] => {
  const name = String(seriesName ?? "");
  const amount = Number(value);
  const formatted =
    name === CHART_SERIES.revenue
      ? formatCurrency(amount)
      : formatNumber(amount);
  return [formatted, name];
};

// ── Chart Data Transformers ───────────────────────────────────────────────

export interface HourlyBarDatum {
  hourLabel: string;
  orderCount: number;
  totalRevenue: number;
}

/** Transform HourlyRevenue[] into recharts-ready data */
export const transformHourlyData = (data: HourlyRevenue[]): HourlyBarDatum[] =>
  data.map((item) => ({
    hourLabel: formatHour(item.hour),
    totalRevenue: item.totalRevenue,
    orderCount: item.orderCount,
  }));

export interface TopProductBarDatum {
  name: string;
  quantity: number;
  revenue: number;
}

/** Transform TopProduct[] into recharts-ready data (top 10, reversed for horizontal bar) */
export const transformTopProductsData = (
  data: TopProduct[]
): TopProductBarDatum[] =>
  data
    .slice(0, 10)
    .toReversed()
    .map((item) => ({
      name: item.productName,
      quantity: item.totalQuantity,
      revenue: item.totalRevenue,
    }));
