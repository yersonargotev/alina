import { buttonVariants } from "@alina/ui/components/button";
import { ToneDot } from "@alina/ui/components/data-list";
import { Page, PageHeader } from "@alina/ui/components/page";
import { StatusBadge } from "@alina/ui/components/pos/status-badge";
import type { OrderStatus } from "@alina/ui/components/pos/status-badge";
import { Skeleton } from "@alina/ui/components/skeleton";
import type { Tone } from "@alina/ui/lib/tone";
import { cn, formatPrice, getElapsedTime } from "@alina/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { LinkProps } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useMemo } from "react";
import type { ReactNode } from "react";

import { useActiveOrders } from "@/components/app-shell/live-counts";
import { displayQuantity } from "@/components/inventory/stock-detail";
import { useTRPC } from "@/utils/trpc";

import {
  getOrderSummary,
  getOrderTableLabel,
  getOrderTotal,
} from "./ordenes.helpers";
import type { AdminLiveOrder } from "./ordenes.helpers";

export const Route = createFileRoute("/admin/")({
  component: AdminDashboard,
});

/** Rows each dashboard section shows before "Ver todo" */
const SECTION_LIMIT = 6;
const BUSINESS_TIME_ZONE = "America/Bogota";
const READY_STATUSES = new Set<OrderStatus>(["ready", "partially_ready"]);

/** Same on the server and in the browser, since both use the store's zone */
const greetingFor = (now: Date) => {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: BUSINESS_TIME_ZONE,
    }).format(now)
  );
  if (hour < 12) {
    return "Buenos días";
  }
  return hour < 19 ? "Buenas tardes" : "Buenas noches";
};

const formatToday = (now: Date) => {
  const text = new Intl.DateTimeFormat("es-CO", {
    day: "numeric",
    month: "long",
    timeZone: BUSINESS_TIME_ZONE,
    weekday: "long",
  }).format(now);
  return text.charAt(0).toLocaleUpperCase("es") + text.slice(1);
};

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

const readHeading = () => {
  const now = new Date();
  return { date: formatToday(now), greeting: greetingFor(now) };
};

function AdminDashboard() {
  const trpc = useTRPC();
  const { session } = Route.useRouteContext();
  const summaryQuery = useQuery(trpc.orders.getDailySummary.queryOptions({}));
  const tablesQuery = useQuery(trpc.tables.getWithActiveOrders.queryOptions());
  const stockQuery = useQuery(
    trpc.inventory.list.queryOptions({ includeArchived: false })
  );
  const activeOrders = (useActiveOrders() ?? []) as AdminLiveOrder[];

  const tables = tablesQuery.data ?? [];
  const occupied = tables.filter((table) => table.orders.length > 0).length;
  const stock = stockQuery.data ?? [];
  const lowStock = stock.filter((item) => item.lowStock);
  const readyCount = activeOrders.filter((order) =>
    READY_STATUSES.has(order.status)
  ).length;
  const summary = summaryQuery.data;
  // Read once per visit; the greeting and date don't need to tick
  const heading = useMemo(() => readHeading(), []);
  const firstName = session.user.name.split(/\s+/u)[0] ?? session.user.name;

  return (
    <Page>
      <PageHeader
        eyebrow={heading.date}
        title={`${heading.greeting}, ${firstName}`}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          hint={plural(
            summary?.orderCount ?? 0,
            "pedido cobrado",
            "pedidos cobrados"
          )}
          label="Ventas hoy"
          loading={summaryQuery.isLoading}
          tone="success"
          value={`$${formatPrice(summary?.totalSales ?? 0)}`}
        />
        <Kpi
          hint={plural(
            readyCount,
            "listo para entregar",
            "listos para entregar"
          )}
          label="Pedidos activos"
          loading={activeOrders.length === 0 && summaryQuery.isLoading}
          tone="brand"
          value={String(activeOrders.length)}
        />
        <Kpi
          hint={plural(tables.length - occupied, "libre", "libres")}
          label="Mesas ocupadas"
          loading={tablesQuery.isLoading}
          tone="info"
          value={`${occupied} / ${tables.length}`}
        />
        <Kpi
          hint={`de ${plural(stock.length, "artículo", "artículos")}`}
          label="Bajo mínimo"
          loading={stockQuery.isLoading}
          tone="warning"
          value={String(lowStock.length)}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-5">
        <DashboardSection
          className="xl:col-span-3"
          count={activeOrders.length}
          emptyMessage="No hay pedidos activos en este momento."
          title="Pedidos activos"
          to="/admin/ordenes"
        >
          {activeOrders.slice(0, SECTION_LIMIT).map((order) => (
            <SectionRow
              amount={`$${formatPrice(getOrderTotal(order))}`}
              badge={<StatusBadge status={order.status} variant="order" />}
              key={order.id}
              meta={getElapsedTime(order.createdAt)}
              subtitle={getOrderSummary(order)}
              title={getOrderTableLabel(order)}
            />
          ))}
        </DashboardSection>
        <DashboardSection
          className="xl:col-span-2"
          count={lowStock.length}
          emptyMessage="Todo el inventario está sobre su mínimo."
          title="Bajo mínimo"
          to="/admin/inventario"
        >
          {lowStock.slice(0, SECTION_LIMIT).map((item) => (
            <SectionRow
              amount={`${displayQuantity(item.availableQuantity)} ${item.canonicalUnit}`}
              key={item.id}
              subtitle={`Mínimo ${displayQuantity(item.lowStockThreshold)} ${item.canonicalUnit}`}
              title={item.name}
            />
          ))}
        </DashboardSection>
      </div>
    </Page>
  );
}

function Kpi({
  label,
  value,
  hint,
  tone,
  loading,
}: {
  hint: string;
  label: string;
  loading: boolean;
  tone: Tone;
  value: string;
}) {
  return (
    <div className="bg-card ring-border rounded-surface flex flex-col gap-1 p-4 shadow-sm ring-1 md:p-5">
      <p className="text-muted-foreground text-sm">{label}</p>
      {loading ? (
        <Skeleton className="h-8 w-24 md:h-9" />
      ) : (
        <p className="font-display text-2xl font-semibold whitespace-nowrap tabular-nums md:text-3xl">
          {value}
        </p>
      )}
      <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
        <ToneDot tone={tone} />
        {hint}
      </p>
    </div>
  );
}

function DashboardSection({
  title,
  count,
  to,
  emptyMessage,
  className,
  children,
}: {
  children: ReactNode[];
  className?: string;
  count: number;
  emptyMessage: string;
  title: string;
  to: NonNullable<LinkProps["to"]>;
}) {
  return (
    <section
      aria-label={title}
      className={cn(
        "bg-card ring-border rounded-surface min-w-0 overflow-clip shadow-sm ring-1",
        className
      )}
    >
      <div className="flex items-center justify-between gap-3 py-2 pr-2 pl-4 md:pl-5">
        <h2 className="flex items-baseline gap-2 font-semibold">
          {title}
          <span className="text-muted-foreground text-sm font-normal tabular-nums">
            {count}
          </span>
        </h2>
        <Link className={buttonVariants({ variant: "ghost" })} to={to}>
          Ver todo
          <ArrowRight aria-hidden="true" />
        </Link>
      </div>
      {children.length === 0 ? (
        <p className="text-muted-foreground border-border border-t px-4 py-8 text-center text-sm md:px-5">
          {emptyMessage}
        </p>
      ) : (
        <ul className="divide-border border-border divide-y border-t">
          {children}
        </ul>
      )}
    </section>
  );
}

function SectionRow({
  title,
  subtitle,
  meta,
  badge,
  amount,
}: {
  amount: string;
  badge?: ReactNode;
  meta?: string;
  subtitle: string;
  title: string;
}) {
  return (
    <li className="flex min-h-14 items-center gap-3 px-4 py-2 md:px-5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{title}</p>
        <p className="text-muted-foreground truncate text-xs">{subtitle}</p>
      </div>
      {meta ? (
        <span className="text-muted-foreground hidden text-xs whitespace-nowrap tabular-nums sm:block">
          {meta}
        </span>
      ) : null}
      {badge ? <span className="hidden sm:block">{badge}</span> : null}
      <span className="w-24 shrink-0 text-right text-sm font-semibold whitespace-nowrap tabular-nums">
        {amount}
      </span>
    </li>
  );
}
