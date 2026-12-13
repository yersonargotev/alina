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

export const formatRecordedAt = (recordedAt: string | Date) => {
  const recorded = new Date(recordedAt);
  return {
    iso: recorded.toISOString(),
    local: recorded.toLocaleString("es-CO"),
  };
};

const REMOVAL_LABELS: Record<StockRemoval["reason"], string> = {
  waste: "Desperdicio",
  own_consumption: "Consumo propio",
};

const MOVEMENT_LABELS: Record<string, string> = {
  receipt: "Recepción",
  sale: "Entrega de pedido",
  removal_correction: "Corrección de retiro",
  stock_count_correction: "Ajuste por conteo",
  stock_lot_dates_correction: "Corrección de fechas",
  stock_valuation_correction: "Corrección de valoración",
  production_input: "Consumo de producción",
  production_output: "Producto obtenido",
  portion_conversion_source: "Conversión a porciones",
  portion_conversion_output: "Porciones obtenidas",
  ...REMOVAL_LABELS,
};

function movementReference(movement: StockMovement): string {
  return (
    movement.receiptId ??
    movement.removalId ??
    movement.orderItemId ??
    movement.correctionId ??
    movement.productionId ??
    movement.conversionId ??
    ""
  );
}

export function LotDateChanges({
  before,
  after,
}: {
  before: StockDetail["corrections"][number]["before"]["lots"];
  after: StockDetail["corrections"][number]["after"]["lots"];
}) {
  return after.map((lot) => {
    const previous = before.find((candidate) => candidate.id === lot.id);
    if (
      !previous ||
      (previous.receivedDate === lot.receivedDate &&
        previous.expiryDate === lot.expiryDate)
    ) {
      return null;
    }
    return (
      <div className="flex flex-col gap-1" key={lot.id}>
        <strong>{lot.label}</strong>
        <span>
          Recepción: {previous.receivedDate} → {lot.receivedDate}
        </span>
        <span>
          Vencimiento: {previous.expiryDate ?? "Sin registrar"} →{" "}
          {lot.expiryDate ?? "Sin registrar"}
        </span>
      </div>
    );
  });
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
      {isAdmin ? (
        <section aria-label="Correcciones">
          <h3 className="mb-2 font-semibold">Correcciones de inventario</h3>
          {item.corrections.length === 0 ? (
            <p>Sin correcciones registradas.</p>
          ) : (
            <ul className="flex flex-col gap-4">
              {item.corrections.map((correction) => {
                const recorded = formatRecordedAt(correction.recordedAt);
                return (
                  <li
                    className="flex flex-col gap-1 text-sm"
                    key={correction.id}
                  >
                    <strong>
                      {MOVEMENT_LABELS[`stock_${correction.kind}_correction`]}
                    </strong>
                    <span>{correction.reason}</span>
                    <span>{correction.source}</span>
                    <span>
                      Físico:{" "}
                      {displayQuantity(correction.before.physicalQuantity)} →{" "}
                      {displayQuantity(correction.after.physicalQuantity)}{" "}
                      {item.canonicalUnit}
                    </span>
                    <LotDateChanges
                      after={correction.after.lots}
                      before={correction.before.lots}
                    />
                    <span>Referencia: {correction.id}</span>
                    <span>
                      Valor:{" "}
                      {correction.before.stockValue === null
                        ? "Incompleto"
                        : displayQuantity(correction.before.stockValue)}{" "}
                      →{" "}
                      {correction.after.stockValue === null
                        ? "Incompleto"
                        : displayQuantity(correction.after.stockValue)}{" "}
                      centavos USD
                    </span>
                    <span>Registró: {correction.actorId}</span>
                    <time dateTime={recorded.iso}>{recorded.local}</time>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}
      <section aria-label="Lotes">
        <h3 className="mb-2 font-semibold">Lotes y vencimientos</h3>
        <p className="text-muted-foreground mb-2 text-sm">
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
            {item.receipts.map((receipt) => {
              const recorded = formatRecordedAt(receipt.recordedAt);
              return (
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
                  <time dateTime={recorded.iso}>{recorded.local}</time>
                </li>
              );
            })}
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
              const recorded = formatRecordedAt(movement.recordedAt);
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
                  <time dateTime={recorded.iso}>{recorded.local}</time>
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
            {item.removals.map((removal) => {
              const isCorrection = removal.correctsRemovalId !== null;
              const isCorrected =
                (removal.correctedByRemovalId ?? null) !== null;
              const recorded = formatRecordedAt(removal.recordedAt);
              const showCorrection =
                isAdmin && onCorrectRemoval && !isCorrection && !isCorrected;
              return (
                <li
                  className="flex flex-col gap-1 border-b pb-3 text-sm"
                  key={removal.id}
                >
                  <strong>{REMOVAL_LABELS[removal.reason]}</strong>
                  {isCorrection ? (
                    <Badge variant="secondary">
                      Corrige el retiro {removal.correctsRemovalId}
                    </Badge>
                  ) : null}
                  {isCorrected ? (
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
                  <time dateTime={recorded.iso}>{recorded.local}</time>
                  {showCorrection ? (
                    <Button
                      disabled={correctionPending}
                      onClick={() => onCorrectRemoval?.(removal.id)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      Corregir retiro
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
