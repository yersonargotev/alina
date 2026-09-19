import type { AppRouter } from "@alina/api/routers/index";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { Link } from "@tanstack/react-router";
import type { inferRouterOutputs } from "@trpc/server";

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

const CASH_KIND_LABEL: Record<MonetaryEvent["kind"], string> = {
  collection: "Cobro",
  refund: "Devolución",
  retention: "Retención",
};

const FULFILLMENT_KIND_LABEL: Record<FulfillmentEvent["kind"], string> = {
  complete: "Entrega cumplida",
  dispatch: "Despacho",
};

function ItemHistoryLink({ itemId, label }: { itemId: string; label: string }) {
  return (
    <Link
      className="font-medium text-primary underline-offset-2 hover:underline"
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
      className="text-primary underline-offset-2 hover:underline"
      params={{ encargoId }}
      to="/caja/encargo/$encargoId"
    >
      Encargo
    </Link>
  );
}

function QuantityCell({
  quantity,
  status,
}: {
  quantity: string;
  status: "complete" | "incomplete";
}) {
  return (
    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
      {formatSignedQuantity(quantity)}
      {status === "incomplete" ? (
        <span className="ml-1 text-amber-700 text-xs dark:text-amber-400">
          Incompleto
        </span>
      ) : null}
    </td>
  );
}

function UsoTableBody({ rows }: { rows: UsageRow[] }) {
  return (
    <tbody>
      {rows.map((row) => (
        <tr className="border-b hover:bg-muted/30" key={row.itemId}>
          <td className="px-3 py-2">
            <ItemHistoryLink itemId={row.itemId} label={row.itemName} />
            <p className="text-muted-foreground text-xs">
              {row.canonicalUnit}
              {row.unexplainedVariance.correctionIds.length > 0
                ? " · historial de conteo"
                : ""}
            </p>
          </td>
          <QuantityCell
            quantity={row.opening.quantity}
            status={row.opening.status}
          />
          <QuantityCell
            quantity={row.receipts.quantity}
            status={row.receipts.status}
          />
          <QuantityCell
            quantity={row.productionInputs.quantity}
            status={row.productionInputs.status}
          />
          <QuantityCell
            quantity={row.productionOutputs.quantity}
            status={row.productionOutputs.status}
          />
          <QuantityCell
            quantity={row.conversionSources.quantity}
            status={row.conversionSources.status}
          />
          <QuantityCell
            quantity={row.conversionOutputs.quantity}
            status={row.conversionOutputs.status}
          />
          <QuantityCell
            quantity={row.sales.quantity}
            status={row.sales.status}
          />
          <QuantityCell
            quantity={row.waste.quantity}
            status={row.waste.status}
          />
          <QuantityCell
            quantity={row.ownConsumption.quantity}
            status={row.ownConsumption.status}
          />
          <QuantityCell
            quantity={row.returnsAndCorrections.quantity}
            status={row.returnsAndCorrections.status}
          />
          <QuantityCell
            quantity={row.unexplainedVariance.quantity}
            status={row.unexplainedVariance.status}
          />
          <QuantityCell
            quantity={row.theoreticalUse.quantity}
            status={row.theoreticalUse.status}
          />
          <QuantityCell
            quantity={row.observedUsage.quantity}
            status={row.observedUsage.status}
          />
          <QuantityCell
            quantity={row.usageVariance.quantity}
            status={row.usageVariance.status}
          />
          <QuantityCell
            quantity={row.remaining.quantity}
            status={row.remaining.status}
          />
        </tr>
      ))}
    </tbody>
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
    return (
      <Card>
        <CardContent className="py-16 text-center text-muted-foreground text-sm">
          Cargando uso y merma...
        </CardContent>
      </Card>
    );
  }
  if (!data || data.usage.length === 0) {
    return (
      <Card>
        <CardContent className="py-16 text-center">
          <p className="font-medium text-sm">
            No hay movimientos de inventario en el período
          </p>
          <p className="mt-1 text-muted-foreground text-sm">
            Prueba con otro rango de fechas o filtros.
          </p>
        </CardContent>
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Reconciliación de uso y merma
          </CardTitle>
          <p className="text-muted-foreground text-sm">
            El desperdicio y el consumo propio registrados no se cuentan otra
            vez como merma no explicada. El uso teórico sale de la receta usada
            en producción; el observado, de consumos y ventas.
          </p>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[72rem] text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="px-3 py-2 text-left font-medium">Artículo</th>
                  <th className="px-3 py-2 text-right font-medium">Apertura</th>
                  <th className="px-3 py-2 text-right font-medium">
                    Recepciones
                  </th>
                  <th className="px-3 py-2 text-right font-medium">Prod. in</th>
                  <th className="px-3 py-2 text-right font-medium">
                    Prod. out
                  </th>
                  <th className="px-3 py-2 text-right font-medium">
                    Conv. origen
                  </th>
                  <th className="px-3 py-2 text-right font-medium">
                    Conv. salida
                  </th>
                  <th className="px-3 py-2 text-right font-medium">Ventas</th>
                  <th className="px-3 py-2 text-right font-medium">Merma</th>
                  <th className="px-3 py-2 text-right font-medium">
                    Consumo propio
                  </th>
                  <th className="px-3 py-2 text-right font-medium">
                    Devoluciones
                  </th>
                  <th className="px-3 py-2 text-right font-medium">
                    No explicada
                  </th>
                  <th className="px-3 py-2 text-right font-medium">Teórico</th>
                  <th className="px-3 py-2 text-right font-medium">
                    Observado
                  </th>
                  <th className="px-3 py-2 text-right font-medium">
                    Variación
                  </th>
                  <th className="px-3 py-2 text-right font-medium">Restante</th>
                </tr>
              </thead>
              <UsoTableBody rows={data.usage} />
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function MarginRow({ row }: { row: HistoricalMargin }) {
  return (
    <tr className="border-b hover:bg-muted/30">
      <td className="px-3 py-2">
        <ItemHistoryLink itemId={row.itemId} label={row.itemName} />
        <p className="text-muted-foreground text-xs">
          {row.encargoId ? <EncargoLink encargoId={row.encargoId} /> : "Venta"}
          {row.conversionId ? " · porción" : ""}
          {row.modifiersIncludedOnce ? " · modificadores una vez" : ""}
        </p>
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
        {formatSignedQuantity(row.quantity)}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
        {formatCurrency(Number(row.agreedSaleAmount))}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
        {formatCostStatus(row.postedMaterialCost, row.status)}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums">
        {formatCostStatus(row.marginOverMaterials, row.status)}
      </td>
    </tr>
  );
}

function EstimateRow({ row }: { row: CurrentEstimate }) {
  return (
    <tr className="border-b hover:bg-muted/30">
      <td className="px-3 py-2">
        <p className="font-medium">{row.productName}</p>
        <p className="text-muted-foreground text-xs">{row.disclaimer}</p>
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
        {row.soldQuantity}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
        {formatCurrency(row.currentSellingAmount)}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
        {row.estimate
          ? formatCostStatus(row.estimate.materialCost, row.estimate.status)
          : "Sin receta"}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
        {row.estimate
          ? formatCostStatus(
              row.estimate.marginOverMaterials,
              row.estimate.status
            )
          : "—"}
      </td>
    </tr>
  );
}

function CashEventRow({ row }: { row: MonetaryEvent }) {
  return (
    <tr className="border-b hover:bg-muted/30">
      <td className="px-3 py-2">{CASH_KIND_LABEL[row.kind]}</td>
      <td className="px-3 py-2">
        <EncargoLink encargoId={row.encargoId} />
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
        {formatCurrency(row.amount)}
      </td>
      <td className="px-3 py-2 text-muted-foreground text-xs">
        {new Date(row.occurredAt).toLocaleString("es-CO")}
      </td>
      <td className="px-3 py-2 text-muted-foreground text-xs">No es venta</td>
    </tr>
  );
}

function FulfillmentRow({ row }: { row: FulfillmentEvent }) {
  return (
    <tr className="border-b hover:bg-muted/30">
      <td className="px-3 py-2">{FULFILLMENT_KIND_LABEL[row.kind]}</td>
      <td className="px-3 py-2">
        <EncargoLink encargoId={row.encargoId} />
      </td>
      <td className="px-3 py-2 text-muted-foreground text-xs">
        {new Date(row.occurredAt).toLocaleString("es-CO")}
      </td>
      <td className="px-3 py-2 text-muted-foreground text-xs">
        {row.isProductSale ? "Venta de producto" : "No es venta"}
      </td>
    </tr>
  );
}

export function MargenesTab({
  data,
  isLoading,
}: {
  data?: InventoryReport;
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <Card>
        <CardContent className="py-16 text-center text-muted-foreground text-sm">
          Cargando márgenes de materiales...
        </CardContent>
      </Card>
    );
  }
  if (!data) {
    return (
      <Card>
        <CardContent className="py-16 text-center">
          <p className="font-medium text-sm">
            No hay márgenes en el período seleccionado
          </p>
        </CardContent>
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-muted-foreground text-sm">{data.disclaimer}</p>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Margen histórico de materiales
          </CardTitle>
          <p className="text-muted-foreground text-sm">
            Cantidad acordada × costo original publicado. Un cambio posterior de
            receta, precio o valoración no reescribe estas filas.
          </p>
        </CardHeader>
        <CardContent className="p-0">
          {data.historicalMargins.length === 0 ? (
            <p className="px-4 py-8 text-center text-muted-foreground text-sm">
              No hay ventas de producto en el período.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="px-3 py-2 text-left font-medium">
                      Artículo
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      Cantidad
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      Venta acordada
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      Costo publicado
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      Margen materiales
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.historicalMargins.map((row) => (
                    <MarginRow key={row.saleMovementId} row={row} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Estimación actual de receta
          </CardTitle>
          <p className="text-muted-foreground text-sm">
            Receta y costos de hoy. No es el margen histórico ni la utilidad
            total del negocio.
          </p>
        </CardHeader>
        <CardContent className="p-0">
          {data.currentEstimates.length === 0 ? (
            <p className="px-4 py-8 text-center text-muted-foreground text-sm">
              No hay estimaciones para las ventas del período.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="px-3 py-2 text-left font-medium">
                      Producto
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      Cantidad
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      Precio actual
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      Costo actual
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      Margen estimado
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.currentEstimates.map((row) => (
                    <EstimateRow key={row.productId} row={row} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Eventos de caja — no son ventas de producto
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {data.monetaryEvents.length === 0 ? (
            <p className="px-4 py-8 text-center text-muted-foreground text-sm">
              No hay cobros, devoluciones ni retenciones en el período.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="px-3 py-2 text-left font-medium">Tipo</th>
                    <th className="px-3 py-2 text-left font-medium">
                      Historial
                    </th>
                    <th className="px-3 py-2 text-right font-medium">Monto</th>
                    <th className="px-3 py-2 text-left font-medium">
                      Fecha de caja
                    </th>
                    <th className="px-3 py-2 text-left font-medium">Notas</th>
                  </tr>
                </thead>
                <tbody>
                  {data.monetaryEvents.map((row) => (
                    <CashEventRow key={row.id} row={row} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Cumplimiento — el despacho no es la venta
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {data.fulfillmentEvents.length === 0 ? (
            <p className="px-4 py-8 text-center text-muted-foreground text-sm">
              No hay despachos ni entregas en el período.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="px-3 py-2 text-left font-medium">Evento</th>
                    <th className="px-3 py-2 text-left font-medium">
                      Historial
                    </th>
                    <th className="px-3 py-2 text-left font-medium">
                      Fecha de cumplimiento
                    </th>
                    <th className="px-3 py-2 text-left font-medium">Notas</th>
                  </tr>
                </thead>
                <tbody>
                  {data.fulfillmentEvents.map((row) => (
                    <FulfillmentRow key={row.id} row={row} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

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
  items: Array<{ id: string; name: string }>;
  onDateFromChange: (value: string) => void;
  onDateToChange: (value: string) => void;
  onItemIdChange: (value: string | undefined) => void;
  onProductIdChange: (value: string | undefined) => void;
  productId?: string;
  products: Array<{ id: string; name: string }>;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Filtros de inventario</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="grid gap-1.5">
          <label className="font-medium text-sm" htmlFor="inventory-date-from">
            Desde
          </label>
          <input
            className="h-9 rounded-md border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            id="inventory-date-from"
            max={dateTo}
            onChange={(event) => onDateFromChange(event.target.value)}
            type="date"
            value={dateFrom}
          />
        </div>
        <div className="grid gap-1.5">
          <label className="font-medium text-sm" htmlFor="inventory-date-to">
            Hasta
          </label>
          <input
            className="h-9 rounded-md border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            id="inventory-date-to"
            min={dateFrom}
            onChange={(event) => onDateToChange(event.target.value)}
            type="date"
            value={dateTo}
          />
        </div>
        <div className="grid gap-1.5">
          <label className="font-medium text-sm" htmlFor="inventory-item">
            Artículo
          </label>
          <select
            className="h-9 rounded-md border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            id="inventory-item"
            onChange={(event) =>
              onItemIdChange(event.target.value || undefined)
            }
            value={itemId ?? ""}
          >
            <option value="">Todos</option>
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <label className="font-medium text-sm" htmlFor="inventory-product">
            Producto
          </label>
          <select
            className="h-9 rounded-md border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
        </div>
      </CardContent>
    </Card>
  );
}
