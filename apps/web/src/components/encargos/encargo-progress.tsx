import type { AppRouter } from "@alina/api/routers/index";
import { Badge } from "@alina/ui/components/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import type { inferRouterOutputs } from "@trpc/server";

import { displayQuantity } from "@/components/inventory/stock-detail";

type Encargo = inferRouterOutputs<AppRouter>["encargos"]["detail"];

function requirementCaption(row: Encargo["requirements"][number]) {
  if (row.state === "consumed") {
    return `Consumido ${displayQuantity(row.consumedQuantity)}`;
  }
  if (row.state === "settled") {
    return "Cubierto por el producto preparado";
  }
  if (row.state === "needed") {
    return `Asignado ${displayQuantity(row.allocatedQuantity)} · Faltante ${displayQuantity(row.shortageQuantity)}`;
  }
  return `Requerido ${displayQuantity(row.requiredQuantity)} · Disponible ${displayQuantity(row.availableQuantity)} · Sin reservar`;
}

function reservationStatus(status: Encargo["reservations"][number]["status"]) {
  if (status === "active") {
    return "Reservado";
  }
  if (status === "shortage") {
    return "Faltante";
  }
  if (status === "consumed") {
    return "Consumido";
  }
  return "Liberado";
}

export function EncargoRequirements({ encargo }: { encargo: Encargo }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Requerimientos y faltantes</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        {encargo.requirements.length ? (
          encargo.requirements.map((row) => (
            <div className="flex justify-between gap-3" key={row.itemId}>
              <div>
                <p className="font-medium">{row.itemName}</p>
                <p className="text-muted-foreground text-xs">
                  {requirementCaption(row)}
                </p>
              </div>
              {row.shortageQuantity === "0.000000" ? (
                <p>{row.state === "consumed" ? "Consumido" : "Cubierto"}</p>
              ) : (
                <p>Faltante {displayQuantity(row.shortageQuantity)}</p>
              )}
            </div>
          ))
        ) : (
          <p className="text-muted-foreground">
            Este encargo no genera insumos de inventario.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export function EncargoLots({ encargo }: { encargo: Encargo }) {
  const visible = encargo.reservations.filter(
    (row) => row.status !== "released"
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Lotes y compromisos</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        {visible.length ? (
          visible.map((row) => (
            <div className="flex justify-between gap-3" key={row.id}>
              <div>
                <p className="font-medium">{row.itemName}</p>
                <p className="text-muted-foreground text-xs">
                  {row.lotLabel ?? "Sin lote"}
                  {row.expiryDate ? ` · vence ${row.expiryDate}` : ""}
                  {row.plannedUseDate ? ` · uso ${row.plannedUseDate}` : ""}
                </p>
              </div>
              <div className="text-right">
                <p>{displayQuantity(row.quantity)}</p>
                <Badge variant="secondary">
                  {reservationStatus(row.status)}
                </Badge>
              </div>
            </div>
          ))
        ) : (
          <p className="text-muted-foreground">
            Confirmado. La programación en cocina reserva existencias.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export function EncargoProductions({ encargo }: { encargo: Encargo }) {
  if (!encargo.productions.length) {
    return null;
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Producción asignada</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        {encargo.productions.map((row) => (
          <div className="flex justify-between gap-3" key={row.id}>
            <div>
              <p className="font-medium">{row.productName}</p>
              <p className="text-muted-foreground text-xs">
                {row.status === "completed" ? "Completada" : "En preparación"} ·{" "}
                {row.outputItemName}
              </p>
            </div>
            <p>
              {row.outputQuantity
                ? displayQuantity(row.outputQuantity)
                : `Previsto ${displayQuantity(row.quantity)}`}
            </p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
