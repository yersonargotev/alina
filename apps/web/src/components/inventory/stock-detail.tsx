import type { AppRouter } from "@alina/api/routers/index";
import { Badge } from "@alina/ui/components/badge";
import { Button } from "@alina/ui/components/button";
import { Empty, EmptyHeader, EmptyTitle } from "@alina/ui/components/empty";
import type { inferRouterOutputs } from "@trpc/server";

type StockDetail = inferRouterOutputs<AppRouter>["inventory"]["detail"];
type StockMovement = StockDetail["movements"][number];
type StockRemoval = StockDetail["removals"][number];

const TRAILING_DECIMAL_ZEROES = /\.?0+$/;
const LEADING_MINUS = /^-/;
export const displayQuantity = (value: string) =>
  value.includes(".") ? value.replace(TRAILING_DECIMAL_ZEROES, "") : value;

export const displaySignedQuantity = (value: string) => ({
  sign: value.startsWith("-") ? "−" : "+",
  magnitude: displayQuantity(value.replace(LEADING_MINUS, "")),
});

const MOVEMENT_LABELS: Record<StockMovement["reason"], string> = {
  receipt: "Recepción",
  waste: "Desperdicio",
  own_consumption: "Consumo propio",
  removal_correction: "Corrección de retiro",
};

const REMOVAL_LABELS: Record<StockRemoval["reason"], string> = {
  waste: "Desperdicio",
  own_consumption: "Consumo propio",
};

function movementReference(movement: StockMovement): string {
  return movement.receiptId ?? movement.removalId ?? "";
}

export function StockDetailView({
  item,
  isAdmin,
  onCorrectRemoval,
  correctionPending = false,
}: {
  item: StockDetail;
  isAdmin: boolean;
  onCorrectRemoval?: (removalId: string) => void;
  correctionPending?: boolean;
}) {
  return (
    <div className="flex flex-col gap-5">
      <section aria-label="Lotes">
        <h3 className="mb-2 font-semibold">Lotes y vencimientos</h3>
        <p className="mb-2 text-muted-foreground text-sm">
          La fecha de vencimiento es el último día disponible en Bogotá
          (America/Bogota); el lote vence al comenzar el día siguiente.
        </p>
        {item.lots.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Sin lotes registrados.</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {item.lots.map((lot) => (
              <li
                className="flex flex-col gap-1 border-b pb-3 text-sm"
                key={lot.id}
              >
                <strong>{lot.label}</strong>
                <span>
                  Quedan {displayQuantity(lot.remainingQuantity)} de{" "}
                  {displayQuantity(lot.quantity)} {item.canonicalUnit}
                </span>
                <span>Recibido: {lot.receivedDate}</span>
                <span>Vencimiento: {lot.expiryDate ?? "Sin registrar"}</span>
                {lot.eligibility === "expired" ? (
                  <Badge variant="destructive">Vencido · no disponible</Badge>
                ) : null}
                {lot.eligibility === "unknown" ? (
                  <Badge variant="secondary">Elegibilidad desconocida</Badge>
                ) : null}
                {lot.upcomingExpiry ? (
                  <Badge variant="secondary">Próximo a vencer</Badge>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="Recepciones">
        <h3 className="mb-2 font-semibold">Historial de recepciones</h3>
        {item.receipts.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Sin recepciones registradas.</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {item.receipts.map((receipt) => (
              <li
                className="flex flex-col gap-1 border-b pb-3 text-sm"
                key={receipt.id}
              >
                <strong>{receipt.source}</strong>
                <span>
                  {displayQuantity(receipt.enteredQuantity)}{" "}
                  {receipt.purchaseUnit} × {displayQuantity(receipt.factor)}
                </span>
                <span>
                  Ingresaron {displayQuantity(receipt.canonicalQuantity)}{" "}
                  {item.canonicalUnit}
                </span>
                {isAdmin && receipt.totalCost !== undefined ? (
                  <span>
                    {receipt.totalCost === null
                      ? "Costo incompleto"
                      : `${displayQuantity(receipt.totalCost)} centavos USD`}
                  </span>
                ) : null}
                <span>Registró: {receipt.actorId}</span>
                <time dateTime={new Date(receipt.recordedAt).toISOString()}>
                  {new Date(receipt.recordedAt).toLocaleString("es-CO")}
                </time>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="Movimientos">
        <h3 className="mb-2 font-semibold">Movimientos</h3>
        {item.movements.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Sin movimientos registrados.</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {item.movements.map((movement) => {
              const signed = displaySignedQuantity(movement.quantity);
              return (
                <li
                  className="flex flex-col gap-1 border-b pb-3 text-sm"
                  key={movement.id}
                >
                  <span>
                    {MOVEMENT_LABELS[movement.reason]}: {signed.sign}
                    {signed.magnitude} {item.canonicalUnit}
                  </span>
                  <span>Referencia: {movementReference(movement)}</span>
                  <span>Registró: {movement.actorId}</span>
                  <time dateTime={new Date(movement.recordedAt).toISOString()}>
                    {new Date(movement.recordedAt).toLocaleString("es-CO")}
                  </time>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section aria-label="Retiros">
        <h3 className="mb-2 font-semibold">Retiros no comerciales</h3>
        {item.removals.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Sin retiros registrados.</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {item.removals.map((removal) => (
              <li
                className="flex flex-col gap-1 border-b pb-3 text-sm"
                key={removal.id}
              >
                <strong>{REMOVAL_LABELS[removal.reason]}</strong>
                {removal.correctsRemovalId === null ? null : (
                  <Badge variant="secondary">
                    Corrige el retiro {removal.correctsRemovalId}
                  </Badge>
                )}
                {removal.correctedByRemovalId !== null &&
                removal.correctedByRemovalId !== undefined ? (
                  <Badge variant="secondary">
                    Corregido por {removal.correctedByRemovalId}
                  </Badge>
                ) : null}
                <span>
                  {displayQuantity(removal.quantity)} {item.canonicalUnit}
                </span>
                {isAdmin && removal.value !== undefined ? (
                  <span>
                    {removal.value === null
                      ? "Costo incompleto"
                      : `${displayQuantity(removal.value)} centavos USD`}
                  </span>
                ) : null}
                <span>Registró: {removal.actorId}</span>
                <time dateTime={new Date(removal.recordedAt).toISOString()}>
                  {new Date(removal.recordedAt).toLocaleString("es-CO")}
                </time>
                {isAdmin &&
                onCorrectRemoval &&
                removal.correctsRemovalId === null &&
                (removal.correctedByRemovalId === null ||
                  removal.correctedByRemovalId === undefined) ? (
                  <Button
                    disabled={correctionPending}
                    onClick={() => onCorrectRemoval(removal.id)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    Corregir retiro
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
