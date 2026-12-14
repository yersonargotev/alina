import type { AppRouter } from "@alina/api/routers/index";
import { DataList, ToneBadge } from "@alina/ui/components/data-list";
import type { DataListColumn } from "@alina/ui/components/data-list";
import { Input } from "@alina/ui/components/input";
import { cn } from "@alina/ui/lib/utils";
import { Link } from "@tanstack/react-router";
import type { inferRouterOutputs } from "@trpc/server";
import { useId } from "react";
import type * as React from "react";

import {
  formatCostStatus,
  formatCurrency,
  formatSignedQuantity,
} from "./reportes.helpers";

type InventoryReport = inferRouterOutputs<AppRouter>["inventory"]["reports"];
type UsageRow = InventoryReport["usage"][number];
type HistoricalMargin = InventoryReport["historicalMargins"][number];
type CurrentEstimate = InventoryReport["currentEstimates"][number];
type MonetaryEvent = InventoryReport["monetaryEvents"][number];
type FulfillmentEvent = InventoryReport["fulfillmentEvents"][number];

// ── Shared report layout ──────────────────────────────────────────────────

/** A report surface: card background, hairline ring and soft shadow */
export const REPORT_SURFACE =
  "bg-card ring-border rounded-surface shadow-sm ring-1";

/** Native select styled like `Input` */
export const REPORT_SELECT =
  "border-input bg-card rounded-control focus-visible:border-ring focus-visible:ring-ring/50 h-11 w-full min-w-0 border px-4 text-base outline-none focus-visible:ring-2 md:text-sm";

/** The filter controls above a report, in one surface */
export function ReportFilterBar({
  children,
  className,
  label,
}: {
  children: React.ReactNode;
  className?: string;
  label: string;
}) {
  return (
    <section
      aria-label={label}
      className={cn(REPORT_SURFACE, "grid gap-4 p-4", className)}
    >
      {children}
    </section>
  );
}

export function ReportField({
  children,
  htmlFor,
  label,
}: {
  children: React.ReactNode;
  htmlFor: string;
  label: string;
}) {
  return (
    <div className="grid min-w-0 gap-2">
      <label className="text-sm font-medium" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
    </div>
  );
}

/** A titled block of a report: heading, optional explanation, content */
export function ReportSection({
  children,
  description,
  title,
}: {
  children: React.ReactNode;
  description?: React.ReactNode;
  title: string;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div>
        <h2 className="text-base font-semibold" id={headingId}>
          {title}
        </h2>
        {description ? (
          <p className="text-muted-foreground mt-1 text-sm text-pretty">
            {description}
          </p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/** Loading and empty states of a report panel */
export function ReportMessage({
  busy = false,
  hint,
  icon,
  title,
}: {
  busy?: boolean;
  hint?: string;
  icon?: React.ReactNode;
  title: string;
}) {
  return (
    <div
      aria-busy={busy || undefined}
      className={cn(REPORT_SURFACE, "px-4 py-16 text-center")}
    >
      {icon}
      <p
        className={cn(
          "text-sm",
          busy ? "text-muted-foreground" : "font-medium"
        )}
      >
        {title}
      </p>
      {hint ? (
        <p className="text-muted-foreground mt-1 text-sm">{hint}</p>
      ) : null}
    </div>
  );
}

/** Labeled figures for a mobile card, two per row */
function CardFigures({
  figures,
}: {
  figures: { label: string; value: React.ReactNode }[];
}) {
  return (
    <dl className="border-border mt-1 grid grid-cols-2 gap-x-4 gap-y-2 border-t pt-3">
      {figures.map((figure) => (
        <div className="min-w-0" key={figure.label}>
          <dt className="text-muted-foreground text-xs">{figure.label}</dt>
          <dd className="text-sm font-medium whitespace-nowrap tabular-nums">
            {figure.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

// ── Inventory report pieces ───────────────────────────────────────────────

const CASH_KIND_LABEL: Record<MonetaryEvent["kind"], string> = {
  collection: "Cobro",
  refund: "Devolución",
  retention: "Retención",
};

const FULFILLMENT_KIND_LABEL: Record<FulfillmentEvent["kind"], string> = {
  complete: "Entrega cumplida",
  dispatch: "Despacho",
};

const formatOccurredAt = (value: Date | string) =>
  new Date(value).toLocaleString("es-CO");

function ItemHistoryLink({ itemId, label }: { itemId: string; label: string }) {
  return (
    <Link
      className="text-brand font-medium underline-offset-2 hover:underline"
      search={{ itemId }}
      to="/admin/inventario"
    >
      {label}
    </Link>
  );
}

function EncargoLink({ encargoId }: { encargoId: string }) {
  return (
    <Link
      className="text-brand underline-offset-2 hover:underline"
      params={{ encargoId }}
      to="/caja/encargo/$encargoId"
    >
      Encargo
    </Link>
  );
}

/** A posted cost or margin; incomplete values read as a warning */
function CostValue({
  status,
  value,
}: {
  status: "complete" | "incomplete";
  value: string | null;
}) {
  const incomplete = status === "incomplete" || value === null;
  return (
    <span className={cn("whitespace-nowrap", incomplete && "text-warning")}>
      {formatCostStatus(value, status)}
    </span>
  );
}

function NotSaleBadge({ isProductSale = false }: { isProductSale?: boolean }) {
  return isProductSale ? (
    <ToneBadge tone="success">Venta de producto</ToneBadge>
  ) : (
    <ToneBadge tone="muted">No es venta</ToneBadge>
  );
}

// ── Uso y merma: wide reconciliation table ────────────────────────────────

type UsageMetric = Exclude<
  {
    [K in keyof UsageRow]: UsageRow[K] extends {
      quantity: string;
      status: "complete" | "incomplete";
    }
      ? K
      : never;
  }[keyof UsageRow],
  undefined
>;

const USAGE_COLUMNS: { header: string; key: UsageMetric }[] = [
  { key: "opening", header: "Apertura" },
  { key: "receipts", header: "Recepciones" },
  { key: "productionInputs", header: "Prod. in" },
  { key: "productionOutputs", header: "Prod. out" },
  { key: "conversionSources", header: "Conv. origen" },
  { key: "conversionOutputs", header: "Conv. salida" },
  { key: "sales", header: "Ventas" },
  { key: "waste", header: "Merma" },
  { key: "ownConsumption", header: "Consumo propio" },
  { key: "returnsAndCorrections", header: "Devoluciones" },
  { key: "unexplainedVariance", header: "No explicada" },
  { key: "theoreticalUse", header: "Teórico" },
  { key: "observedUsage", header: "Observado" },
  { key: "usageVariance", header: "Variación" },
  { key: "remaining", header: "Restante" },
];

const USAGE_TH =
  "bg-muted border-border sticky top-0 h-11 border-b px-4 font-medium whitespace-nowrap";

function UsageTable({ rows }: { rows: UsageRow[] }) {
  return (
    <div
      className={cn(REPORT_SURFACE, "max-h-[70vh] overflow-auto")}
      // Scrollable region: keyboard users need to reach it to scroll
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
    >
      <table
        aria-label="Reconciliación de uso y merma"
        className="w-full min-w-[72rem] text-sm"
      >
        <thead className="text-muted-foreground text-xs">
          <tr>
            <th className={cn(USAGE_TH, "left-0 z-20 text-left")} scope="col">
              Artículo
            </th>
            {USAGE_COLUMNS.map((column) => (
              <th
                className={cn(USAGE_TH, "z-10 text-right")}
                key={column.key}
                scope="col"
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-border divide-y">
          {rows.map((row) => (
            <tr className="h-14" key={row.itemId}>
              <th
                className="bg-card sticky left-0 z-[1] px-4 text-left font-normal"
                scope="row"
              >
                <ItemHistoryLink itemId={row.itemId} label={row.itemName} />
                <p className="text-muted-foreground text-xs">
                  {row.canonicalUnit}
                  {row.unexplainedVariance.correctionIds.length > 0
                    ? " · historial de conteo"
                    : ""}
                </p>
              </th>
              {USAGE_COLUMNS.map((column) => {
                const { quantity, status } = row[column.key];
                return (
                  <td
                    className="px-4 text-right whitespace-nowrap tabular-nums"
                    key={column.key}
                  >
                    {formatSignedQuantity(quantity)}
                    {status === "incomplete" ? (
                      <span className="text-warning ml-1 text-xs">
                        Incompleto
                      </span>
                    ) : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function UsoTab({
  data,
  isLoading,
}: {
  data?: InventoryReport;
  isLoading: boolean;
}) {
  if (isLoading) {
    return <ReportMessage busy title="Cargando uso y merma..." />;
  }
  if (!data || data.usage.length === 0) {
    return (
      <ReportMessage
        hint="Prueba con otro rango de fechas o filtros."
        title="No hay movimientos de inventario en el período"
      />
    );
  }
  return (
    <ReportSection
      description="El desperdicio y el consumo propio registrados no se cuentan otra vez como merma no explicada. El uso teórico sale de la receta usada en producción; el observado, de consumos y ventas."
      title="Reconciliación de uso y merma"
    >
      <UsageTable rows={data.usage} />
    </ReportSection>
  );
}

// ── Márgenes: lists of records ────────────────────────────────────────────

function MarginSource({ row }: { row: HistoricalMargin }) {
  return (
    <>
      {row.encargoId ? <EncargoLink encargoId={row.encargoId} /> : "Venta"}
      {row.conversionId ? " · porción" : ""}
      {row.modifiersIncludedOnce ? " · modificadores una vez" : ""}
    </>
  );
}

const MARGIN_COLUMNS: DataListColumn<HistoricalMargin>[] = [
  {
    key: "item",
    header: "Artículo",
    cell: (row) => (
      <>
        <ItemHistoryLink itemId={row.itemId} label={row.itemName} />
        <p className="text-muted-foreground text-xs">
          <MarginSource row={row} />
        </p>
      </>
    ),
  },
  {
    key: "quantity",
    header: "Cantidad",
    align: "right",
    className: "whitespace-nowrap",
    cell: (row) => formatSignedQuantity(row.quantity),
  },
  {
    key: "sale",
    header: "Venta acordada",
    align: "right",
    className: "whitespace-nowrap",
    cell: (row) => formatCurrency(Number(row.agreedSaleAmount)),
  },
  {
    key: "cost",
    header: "Costo publicado",
    align: "right",
    hideBelow: "lg",
    cell: (row) => (
      <CostValue status={row.status} value={row.postedMaterialCost} />
    ),
  },
  {
    key: "margin",
    header: "Margen materiales",
    align: "right",
    className: "font-medium",
    cell: (row) => (
      <CostValue status={row.status} value={row.marginOverMaterials} />
    ),
  },
];

function EstimateCost({ row }: { row: CurrentEstimate }) {
  return row.estimate ? (
    <CostValue status={row.estimate.status} value={row.estimate.materialCost} />
  ) : (
    <span className="text-muted-foreground whitespace-nowrap">Sin receta</span>
  );
}

function EstimateMargin({ row }: { row: CurrentEstimate }) {
  return row.estimate ? (
    <CostValue
      status={row.estimate.status}
      value={row.estimate.marginOverMaterials}
    />
  ) : (
    <span className="text-muted-foreground">—</span>
  );
}

const ESTIMATE_COLUMNS: DataListColumn<CurrentEstimate>[] = [
  {
    key: "product",
    header: "Producto",
    cell: (row) => (
      <>
        <p className="font-medium">{row.productName}</p>
        <p className="text-muted-foreground line-clamp-1 text-xs">
          {row.disclaimer}
        </p>
      </>
    ),
  },
  {
    key: "quantity",
    header: "Cantidad",
    align: "right",
    className: "whitespace-nowrap",
    cell: (row) => row.soldQuantity,
  },
  {
    key: "price",
    header: "Precio actual",
    align: "right",
    className: "whitespace-nowrap",
    cell: (row) => formatCurrency(row.currentSellingAmount),
  },
  {
    key: "cost",
    header: "Costo actual",
    align: "right",
    hideBelow: "lg",
    cell: (row) => <EstimateCost row={row} />,
  },
  {
    key: "margin",
    header: "Margen estimado",
    align: "right",
    className: "font-medium",
    cell: (row) => <EstimateMargin row={row} />,
  },
];

const CASH_EVENT_COLUMNS: DataListColumn<MonetaryEvent>[] = [
  {
    key: "kind",
    header: "Tipo",
    cell: (row) => (
      <span className="font-medium whitespace-nowrap">
        {CASH_KIND_LABEL[row.kind]}
      </span>
    ),
  },
  {
    key: "history",
    header: "Historial",
    cell: (row) => <EncargoLink encargoId={row.encargoId} />,
  },
  {
    key: "occurredAt",
    header: "Fecha de caja",
    hideBelow: "lg",
    cell: (row) => (
      <span className="text-muted-foreground text-xs whitespace-nowrap tabular-nums">
        {formatOccurredAt(row.occurredAt)}
      </span>
    ),
  },
  {
    key: "notes",
    header: "Notas",
    hideBelow: "xl",
    cell: () => <NotSaleBadge />,
  },
  {
    key: "amount",
    header: "Monto",
    align: "right",
    className: "font-medium whitespace-nowrap",
    cell: (row) => formatCurrency(row.amount),
  },
];

const FULFILLMENT_COLUMNS: DataListColumn<FulfillmentEvent>[] = [
  {
    key: "kind",
    header: "Evento",
    cell: (row) => (
      <span className="font-medium whitespace-nowrap">
        {FULFILLMENT_KIND_LABEL[row.kind]}
      </span>
    ),
  },
  {
    key: "history",
    header: "Historial",
    cell: (row) => <EncargoLink encargoId={row.encargoId} />,
  },
  {
    key: "occurredAt",
    header: "Fecha de cumplimiento",
    cell: (row) => (
      <span className="text-muted-foreground text-xs whitespace-nowrap tabular-nums">
        {formatOccurredAt(row.occurredAt)}
      </span>
    ),
  },
  {
    key: "notes",
    header: "Notas",
    cell: (row) => <NotSaleBadge isProductSale={row.isProductSale} />,
  },
];

function ListEmpty({ message }: { message: string }) {
  return <p className="text-muted-foreground text-center text-sm">{message}</p>;
}

export function MargenesTab({
  data,
  isLoading,
}: {
  data?: InventoryReport;
  isLoading: boolean;
}) {
  if (isLoading) {
    return <ReportMessage busy title="Cargando márgenes de materiales..." />;
  }
  if (!data) {
    return <ReportMessage title="No hay márgenes en el período seleccionado" />;
  }
  return (
    <div className="flex flex-col gap-8">
      <p className="text-muted-foreground text-sm text-pretty">
        {data.disclaimer}
      </p>

      <ReportSection
        description="Cantidad acordada × costo original publicado. Un cambio posterior de receta, precio o valoración no reescribe estas filas."
        title="Margen histórico de materiales"
      >
        <DataList
          aria-label="Margen histórico de materiales"
          card={(row) => ({
            footer: (
              <CardFigures
                figures={[
                  {
                    label: "Cantidad",
                    value: formatSignedQuantity(row.quantity),
                  },
                  {
                    label: "Venta acordada",
                    value: formatCurrency(Number(row.agreedSaleAmount)),
                  },
                  {
                    label: "Costo publicado",
                    value: (
                      <CostValue
                        status={row.status}
                        value={row.postedMaterialCost}
                      />
                    ),
                  },
                  {
                    label: "Margen materiales",
                    value: (
                      <CostValue
                        status={row.status}
                        value={row.marginOverMaterials}
                      />
                    ),
                  },
                ]}
              />
            ),
            subtitle: <MarginSource row={row} />,
            title: <ItemHistoryLink itemId={row.itemId} label={row.itemName} />,
          })}
          columns={MARGIN_COLUMNS}
          empty={
            <ListEmpty message="No hay ventas de producto en el período." />
          }
          rowKey={(row) => row.saleMovementId}
          rows={data.historicalMargins}
        />
      </ReportSection>

      <ReportSection
        description="Receta y costos de hoy. No es el margen histórico ni la utilidad total del negocio."
        title="Estimación actual de receta"
      >
        <DataList
          aria-label="Estimación actual de receta"
          card={(row) => ({
            footer: (
              <CardFigures
                figures={[
                  { label: "Cantidad", value: row.soldQuantity },
                  {
                    label: "Precio actual",
                    value: formatCurrency(row.currentSellingAmount),
                  },
                  { label: "Costo actual", value: <EstimateCost row={row} /> },
                  {
                    label: "Margen estimado",
                    value: <EstimateMargin row={row} />,
                  },
                ]}
              />
            ),
            subtitle: row.disclaimer,
            title: row.productName,
          })}
          columns={ESTIMATE_COLUMNS}
          empty={
            <ListEmpty message="No hay estimaciones para las ventas del período." />
          }
          rowKey={(row) => row.productId}
          rows={data.currentEstimates}
        />
      </ReportSection>

      <ReportSection title="Eventos de caja — no son ventas de producto">
        <DataList
          aria-label="Eventos de caja"
          card={(row) => ({
            amount: formatCurrency(row.amount),
            badge: <NotSaleBadge />,
            meta: formatOccurredAt(row.occurredAt),
            subtitle: <EncargoLink encargoId={row.encargoId} />,
            title: CASH_KIND_LABEL[row.kind],
          })}
          columns={CASH_EVENT_COLUMNS}
          empty={
            <ListEmpty message="No hay cobros, devoluciones ni retenciones en el período." />
          }
          rowKey={(row) => row.id}
          rows={data.monetaryEvents}
        />
      </ReportSection>

      <ReportSection title="Cumplimiento — el despacho no es la venta">
        <DataList
          aria-label="Eventos de cumplimiento"
          card={(row) => ({
            badge: <NotSaleBadge isProductSale={row.isProductSale} />,
            meta: formatOccurredAt(row.occurredAt),
            subtitle: <EncargoLink encargoId={row.encargoId} />,
            title: FULFILLMENT_KIND_LABEL[row.kind],
          })}
          columns={FULFILLMENT_COLUMNS}
          empty={
            <ListEmpty message="No hay despachos ni entregas en el período." />
          }
          rowKey={(row) => row.id}
          rows={data.fulfillmentEvents}
        />
      </ReportSection>
    </div>
  );
}

// ── Filters ───────────────────────────────────────────────────────────────

export function InventoryReportFilters({
  dateFrom,
  dateTo,
  itemId,
  items,
  onDateFromChange,
  onDateToChange,
  onItemIdChange,
  onProductIdChange,
  productId,
  products,
}: {
  dateFrom: string;
  dateTo: string;
  itemId?: string;
  items: { id: string; name: string }[];
  onDateFromChange: (value: string) => void;
  onDateToChange: (value: string) => void;
  onItemIdChange: (value: string | undefined) => void;
  onProductIdChange: (value: string | undefined) => void;
  productId?: string;
  products: { id: string; name: string }[];
}) {
  return (
    <ReportFilterBar
      className="sm:grid-cols-2 lg:grid-cols-4"
      label="Filtros de inventario"
    >
      <ReportField htmlFor="inventory-date-from" label="Desde">
        <Input
          id="inventory-date-from"
          max={dateTo}
          onChange={(event) => onDateFromChange(event.target.value)}
          type="date"
          value={dateFrom}
        />
      </ReportField>
      <ReportField htmlFor="inventory-date-to" label="Hasta">
        <Input
          id="inventory-date-to"
          min={dateFrom}
          onChange={(event) => onDateToChange(event.target.value)}
          type="date"
          value={dateTo}
        />
      </ReportField>
      <ReportField htmlFor="inventory-item" label="Artículo">
        <select
          className={REPORT_SELECT}
          id="inventory-item"
          onChange={(event) => onItemIdChange(event.target.value || undefined)}
          value={itemId ?? ""}
        >
          <option value="">Todos</option>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </ReportField>
      <ReportField htmlFor="inventory-product" label="Producto">
        <select
          className={REPORT_SELECT}
          id="inventory-product"
          onChange={(event) =>
            onProductIdChange(event.target.value || undefined)
          }
          value={productId ?? ""}
        >
          <option value="">Todos</option>
          {products.map((product) => (
            <option key={product.id} value={product.id}>
              {product.name}
            </option>
          ))}
        </select>
      </ReportField>
    </ReportFilterBar>
  );
}
