import type { AppRouter } from "@alina/api/routers/index";
import { Button } from "@alina/ui/components/button";
import {
  FieldDescription,
  FieldGroup,
  FieldSet,
} from "@alina/ui/components/field";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import { useState } from "react";
import { useTRPC } from "@/utils/trpc";
import { ChoiceField, TextField } from "./fields";
import { displayQuantity, LotDateChanges } from "./stock-detail";

type StockDetail = inferRouterOutputs<AppRouter>["inventory"]["detail"];
type CorrectionInput =
  inferRouterInputs<AppRouter>["inventory"]["correctStock"];
type Preview = inferRouterOutputs<AppRouter>["inventory"]["previewCorrection"];
interface FormProps {
  onCancel: () => void;
  onSubmit: (input: CorrectionInput) => void;
  pending: boolean;
}

export function CorrectionForm({
  itemId,
  ...props
}: FormProps & { itemId: string }) {
  const trpc = useTRPC();
  const detail = useQuery(
    trpc.inventory.detail.queryOptions(
      { id: itemId },
      {
        refetchOnMount: "always",
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      }
    )
  );
  if (detail.isFetching) {
    return <p>Capturando el estado del inventario…</p>;
  }
  if (detail.error || !detail.data) {
    return (
      <p role="alert">
        {detail.error?.message ?? "No se pudo cargar el inventario"}
      </p>
    );
  }
  return (
    <CountForm
      {...props}
      item={detail.data}
      onRestart={() => detail.refetch()}
    />
  );
}

function CountForm({
  item,
  pending,
  onSubmit,
  onCancel,
  onRestart,
}: FormProps & {
  item: StockDetail;
  onRestart: () => Promise<unknown>;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [lotId, setLotId] = useState(item.lots[0]?.id ?? "");
  const [quantity, setQuantity] = useState("");
  const [kind, setKind] = useState<CorrectionInput["kind"]>("count");
  const [receivedDate, setReceivedDate] = useState(
    item.lots[0]?.receivedDate ?? ""
  );
  const [expiryDate, setExpiryDate] = useState(item.lots[0]?.expiryDate ?? "");
  const [stockValue, setStockValue] = useState("");
  const [reason, setReason] = useState("");
  const [source, setSource] = useState("");
  const [review, setReview] = useState<{
    input: CorrectionInput;
    preview: Preview;
  } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = pending || reviewing;

  const preview = async () => {
    if (item.correctionVersion === null) {
      return;
    }
    const common = {
      operationId: crypto.randomUUID(),
      version: item.correctionVersion,
      itemId: item.id,
      reason,
      source,
    };
    let input: CorrectionInput;
    if (kind === "valuation") {
      input = { ...common, kind, stockValue };
    } else if (kind === "lot_dates") {
      input = {
        ...common,
        kind,
        lotId,
        receivedDate,
        expiryDate: expiryDate || null,
      };
    } else {
      input = {
        ...common,
        kind,
        lotId: item.lotTracked ? lotId : null,
        countedQuantity: quantity,
      };
    }
    setReviewing(true);
    setError(null);
    try {
      const result = await queryClient.fetchQuery({
        ...trpc.inventory.previewCorrection.queryOptions(input),
        staleTime: 0,
      });
      setReview({ input, preview: result });
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "No se pudo revisar la corrección"
      );
    } finally {
      setReviewing(false);
    }
  };

  if (review) {
    return (
      <div className="flex flex-col gap-4">
        <CorrectionPreview preview={review.preview} unit={item.canonicalUnit} />
        <p>{review.input.reason}</p>
        <p>{review.input.source}</p>
        <Button disabled={busy} onClick={() => onSubmit(review.input)}>
          Aplicar corrección
        </Button>
        <Button
          disabled={busy}
          onClick={() => setReview(null)}
          variant="outline"
        >
          Volver a editar
        </Button>
        <Button disabled={busy} onClick={onRestart} variant="outline">
          Iniciar nuevo conteo
        </Button>
      </div>
    );
  }
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        await preview();
      }}
    >
      <FieldSet disabled={busy}>
        <FieldGroup>
          <FieldDescription>
            El corte ya está fijado. Cuenta ahora la existencia física. Si se
            registra otra operación, inicia un nuevo conteo. La diferencia
            quedará registrada con su motivo y soporte.
          </FieldDescription>
          {error ? <p role="alert">{error}</p> : null}
          <ChoiceField
            label="Tipo de corrección"
            onChange={(value) => {
              if (
                value === "count" ||
                value === "valuation" ||
                value === "lot_dates"
              ) {
                setKind(value);
              }
            }}
            options={[
              { value: "count", label: "Conteo físico" },
              { value: "valuation", label: "Valoración actual" },
              ...(item.lotTracked
                ? [{ value: "lot_dates", label: "Fechas del lote" }]
                : []),
            ]}
            value={kind}
          />
          {item.lotTracked && kind !== "valuation" ? (
            <ChoiceField
              label="Lote"
              onChange={(value) => {
                setLotId(value);
                const lot = item.lots.find(
                  (candidate) => candidate.id === value
                );
                setReceivedDate(lot?.receivedDate ?? "");
                setExpiryDate(lot?.expiryDate ?? "");
              }}
              options={item.lots.map((lot) => ({
                value: lot.id,
                label: `${lot.label} · ${displayQuantity(lot.remainingQuantity)} ${item.canonicalUnit}`,
              }))}
              value={lotId}
            />
          ) : null}
          {kind === "count" ? (
            <TextField
              label={`Cantidad física contada (${item.canonicalUnit})`}
              onChange={setQuantity}
              value={quantity}
            />
          ) : null}
          {kind === "lot_dates" ? (
            <>
              <TextField
                label="Fecha de recepción corregida"
                onChange={setReceivedDate}
                type="date"
                value={receivedDate}
              />
              <TextField
                label="Vencimiento corregido"
                onChange={setExpiryDate}
                required={false}
                type="date"
                value={expiryDate}
              />
              <FieldDescription>
                Deja el vencimiento vacío si no está documentado. La revisión
                mostrará cómo cambian la disponibilidad y los compromisos.
              </FieldDescription>
            </>
          ) : null}
          {kind === "valuation" ? (
            <>
              <FieldDescription>
                Registra el valor total sustentado de la existencia actual. Las
                cantidades y los costos históricos se conservan.
              </FieldDescription>
              <TextField
                label="Valor total actual (centavos USD)"
                onChange={setStockValue}
                value={stockValue}
              />
            </>
          ) : null}
          <TextField
            label="Motivo de la corrección"
            onChange={setReason}
            value={reason}
          />
          <TextField
            label="Soporte o referencia"
            onChange={setSource}
            value={source}
          />
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} type="submit">
              Revisar corrección
            </Button>
            <Button
              disabled={busy}
              onClick={onRestart}
              type="button"
              variant="outline"
            >
              Iniciar nuevo conteo
            </Button>
            <Button
              disabled={busy}
              onClick={onCancel}
              type="button"
              variant="outline"
            >
              Cancelar
            </Button>
          </div>
        </FieldGroup>
      </FieldSet>
    </form>
  );
}

export function CorrectionPreview({
  preview,
  unit,
}: {
  preview: Preview;
  unit: string;
}) {
  return (
    <section
      aria-label="Revisión de la corrección"
      className="flex flex-col gap-3 text-sm"
    >
      <h3 className="font-semibold">Resultado de la corrección</h3>
      <p>
        Físico: {displayQuantity(preview.before.physicalQuantity)} →{" "}
        {displayQuantity(preview.after.physicalQuantity)} {unit}
      </p>
      <p>
        Disponible: {displayQuantity(preview.before.availableQuantity)} →{" "}
        {displayQuantity(preview.after.availableQuantity)} {unit}
      </p>
      <p>
        Reservado: {displayQuantity(preview.before.reservedQuantity)} →{" "}
        {displayQuantity(preview.after.reservedQuantity)} {unit}
      </p>
      <p>
        Valor:{" "}
        {preview.before.stockValue === null
          ? "Incompleto"
          : displayQuantity(preview.before.stockValue)}{" "}
        →{" "}
        {preview.after.stockValue === null
          ? "Incompleto"
          : displayQuantity(preview.after.stockValue)}{" "}
        centavos USD
      </p>
      {preview.after.lots.map((lot) => (
        <p key={lot.id}>
          {lot.label}: {displayQuantity(lot.remainingQuantity)} {unit} ·
          recepción {lot.receivedDate} · vencimiento{" "}
          {lot.expiryDate ?? "Sin registrar"}
        </p>
      ))}
      <LotDateChanges after={preview.after.lots} before={preview.before.lots} />
      <h4 className="font-semibold">Compromisos después de corregir</h4>
      {preview.after.commitments.length === 0 ? (
        <p>Sin compromisos afectados.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {preview.after.commitments.map((commitment) => (
            <li
              key={`${commitment.orderItemId}:${commitment.lotId}:${commitment.status}`}
            >
              Línea {commitment.orderItemId}:{" "}
              {displayQuantity(commitment.quantity)} {unit} ·{" "}
              {commitment.status === "shortage" ? "Faltante" : "Reservado"} ·
              lote{" "}
              {preview.after.lots.find((lot) => lot.id === commitment.lotId)
                ?.label ?? "Sin lote"}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
