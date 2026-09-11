import type { AppRouter } from "@alina/api/routers/index";
import { Badge } from "@alina/ui/components/badge";
import { Empty, EmptyHeader, EmptyTitle } from "@alina/ui/components/empty";
import type { inferRouterOutputs } from "@trpc/server";

type StockDetail = inferRouterOutputs<AppRouter>["inventory"]["detail"];

const TRAILING_DECIMAL_ZEROES = /\.?0+$/;
export const displayQuantity = (value: string) =>
  value.includes(".") ? value.replace(TRAILING_DECIMAL_ZEROES, "") : value;

export function StockDetailView({
  item,
  isAdmin,
}: {
  item: StockDetail;
  isAdmin: boolean;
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
            {item.movements.map((movement) => (
              <li
                className="flex flex-col gap-1 border-b pb-3 text-sm"
                key={movement.id}
              >
                <span>
                  Recepción: +{displayQuantity(movement.quantity)}{" "}
                  {item.canonicalUnit}
                </span>
                <span>Referencia: {movement.receiptId}</span>
                <span>Registró: {movement.actorId}</span>
                <time dateTime={new Date(movement.recordedAt).toISOString()}>
                  {new Date(movement.recordedAt).toLocaleString("es-CO")}
                </time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
